// SOLO DESARROLLO. La pasarela y el emisor se niegan a arrancar fuera de un entorno de desarrollo local.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { RAIZ } from "../../scripts/comun.ts";

export interface ConfigPasarela {
  host: string; puerto: number; bd: string; pgHost: string; pgPuerto: number; pgPassword: string;
  claveToken: Buffer; origenesPermitidos: string[];
}

export function cargarConfig(entorno: NodeJS.ProcessEnv = process.env): ConfigPasarela {
  if (entorno["TORNEO_ENTORNO"] !== "desarrollo") {
    throw new Error("Pasarela de desarrollo: TORNEO_ENTORNO debe ser «desarrollo». Rechazado.");
  }
  const host = entorno["GATEWAY_HOST"] ?? "127.0.0.1";
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error("Pasarela de desarrollo: solo puede escuchar en la interfaz local. Rechazado.");
  }
  const bd = entorno["DEV_DB"] ?? "torneo_dev";
  if (!/^torneo_(dev|test)[a-z0-9_]*$/.test(bd)) throw new Error("Pasarela de desarrollo: nombre de base no permitido.");
  const pgHost = entorno["PGHOST"] ?? "127.0.0.1";
  if (!["127.0.0.1", "localhost", "::1"].includes(pgHost)) throw new Error("Pasarela de desarrollo: base no local. Rechazado.");
  const archivo = join(RAIZ, ".dev", "env.json");
  if (!existsSync(archivo)) throw new Error("Falta .dev/env.json: ejecute «pnpm dev:preparar».");
  const env = JSON.parse(readFileSync(archivo, "utf8")) as { gateway_password: string; token_key_hex: string; port: number };
  const claveToken = Buffer.from(entorno["DEV_TOKEN_KEY_HEX"] ?? env.token_key_hex, "hex");
  if (claveToken.length < 32) throw new Error("Clave de tokens de desarrollo demasiado corta.");
  return {
    host, puerto: Number(entorno["GATEWAY_PORT"] ?? 8787), bd, pgHost, pgPuerto: env.port,
    pgPassword: env.gateway_password, claveToken,
    origenesPermitidos: (entorno["WEB_ORIGINS"] ?? "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173,http://localhost:4173").split(","),
  };
}
