// SOLO DESARROLLO. Utilidades compartidas por los scripts del entorno local.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DIR_DEV = join(RAIZ, ".dev");
export const ARCHIVO_ENV = join(DIR_DEV, "env.json");

export interface EnvDev {
  admin_password: string;
  gateway_password: string;
  token_key_hex: string;
  host: string;
  port: number;
}

/** Aborta salvo que el entorno sea explícitamente de desarrollo y local. */
export function exigirEntornoDesarrollo(): void {
  if (process.env["TORNEO_ENTORNO"] !== "desarrollo") {
    throw new Error("Este script solo se ejecuta con TORNEO_ENTORNO=desarrollo (nunca en producción).");
  }
  const host = process.env["PGHOST"] ?? "127.0.0.1";
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(`Host de base de datos no local (${host}): rechazado.`);
  }
}

export function exigirNombreBdDesarrollo(nombre: string): void {
  if (!/^torneo_(dev|test)[a-z0-9_]*$/.test(nombre)) {
    throw new Error(`Nombre de base no permitido para desarrollo: ${nombre}`);
  }
}

export function cargarOCrearEnv(): EnvDev {
  if (existsSync(ARCHIVO_ENV)) return JSON.parse(readFileSync(ARCHIVO_ENV, "utf8")) as EnvDev;
  mkdirSync(DIR_DEV, { recursive: true, mode: 0o700 });
  const env: EnvDev = {
    admin_password: randomBytes(18).toString("hex"),
    gateway_password: randomBytes(18).toString("hex"),
    token_key_hex: randomBytes(32).toString("hex"),
    host: "127.0.0.1",
    port: 5432,
  };
  writeFileSync(ARCHIVO_ENV, JSON.stringify(env, null, 2), { mode: 0o600 });
  chmodSync(ARCHIVO_ENV, 0o600);
  return env;
}

export function sh(cmd: string, args: string[], opciones: { entrada?: string; tolerar?: boolean } = {}): string {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", input: opciones.entrada, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    if (opciones.tolerar) return "";
    throw e;
  }
}

export function comillas(valor: string): string {
  return "'" + valor.replaceAll("'", "''") + "'";
}
