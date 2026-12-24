// SOLO DESARROLLO. Siembra identidades y roles SINTÉTICOS. Las contraseñas y secretos se generan al azar,
// se guardan únicamente en .dev/ (ignorado por Git) y nunca se registran en el repositorio.
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import pg from "pg";
import { DIR_DEV, exigirNombreBdDesarrollo, type EnvDev } from "./comun.ts";
import { base32, generarSecreto } from "../gateway/src/totp.ts";

interface Plan { clave: string; rol: string | null; mfa: boolean; estado?: "activo" | "desactivado" }
const PLAN: Plan[] = [
  { clave: "dueno_con_mfa", rol: "dueno", mfa: true },
  { clave: "dueno_con_mfa_axe", rol: "dueno", mfa: true },
  { clave: "dueno_sin_mfa", rol: "dueno", mfa: false },
  { clave: "dueno_sin_mfa_axe", rol: "dueno", mfa: false },
  { clave: "organizador_con_mfa", rol: "organizador", mfa: true },
  // 5B: identidades propias para que las pruebas de la pasarela y los flujos e2e no compartan códigos TOTP (anti-repetición).
  { clave: "dueno_5b", rol: "dueno", mfa: true },
  { clave: "dueno_e2e", rol: "dueno", mfa: true },
  { clave: "dueno_estados_e2e", rol: "dueno", mfa: true },
  { clave: "organizador_5b", rol: "organizador", mfa: true },
  { clave: "organizador2_5b", rol: "organizador", mfa: true },
  { clave: "organizador_e2e", rol: "organizador", mfa: true },
  // Identidad que NINGUNA prueba asigna a un torneo: permite comprobar el estado vacío sin depender de los datos de otros archivos.
  { clave: "organizador_vacio_e2e", rol: "organizador", mfa: true },
  { clave: "organizador2_e2e", rol: "organizador", mfa: true },
  // 5C: identidades propias (pasarela, e2e y demostración) para no compartir códigos TOTP (anti-repetición).
  { clave: "dueno_5c", rol: "dueno", mfa: true },
  { clave: "dueno_e2e_5c", rol: "dueno", mfa: true },
  { clave: "dueno_demo_5c", rol: "dueno", mfa: true },
  { clave: "organizador_5c", rol: "organizador", mfa: true },
  { clave: "organizador2_5c", rol: "organizador", mfa: true },
  { clave: "organizador_e2e_5c", rol: "organizador", mfa: true },
  { clave: "organizador_demo_5c", rol: "organizador", mfa: true },
  { clave: "invitado_5c", rol: null, mfa: false },
  { clave: "invitado2_5c", rol: null, mfa: false },
  { clave: "invitado3_5c", rol: null, mfa: false },
  { clave: "invitado_e2e_5c", rol: null, mfa: false },
  { clave: "invitado2_e2e_5c", rol: null, mfa: false },
  { clave: "invitado_demo_5c", rol: null, mfa: false },
  // 5D: identidades propias por capa de prueba (P-A, pasarela, e2e y demostración) para no compartir códigos TOTP (anti-repetición).
  { clave: "dueno_pa", rol: "dueno", mfa: true },
  { clave: "organizador_pa", rol: "organizador", mfa: true },
  { clave: "organizador2_pa", rol: "organizador", mfa: true },
  { clave: "dueno_5d", rol: "dueno", mfa: true },
  { clave: "dueno2_5d", rol: "dueno", mfa: true },
  { clave: "organizador_5d", rol: "organizador", mfa: true },
  { clave: "organizador2_5d", rol: "organizador", mfa: true },
  { clave: "organizador3_5d", rol: "organizador", mfa: true },
  { clave: "editor_5d", rol: null, mfa: false },
  { clave: "editor2_5d", rol: null, mfa: false },
  { clave: "dueno_e2e_5d", rol: "dueno", mfa: true },
  { clave: "dueno2_e2e_5d", rol: "dueno", mfa: true },
  { clave: "organizador_e2e_5d", rol: "organizador", mfa: true },
  { clave: "organizador2_e2e_5d", rol: "organizador", mfa: true },
  { clave: "dueno_demo_5d", rol: "dueno", mfa: true },
  { clave: "organizador_demo_5d", rol: "organizador", mfa: true },
  { clave: "organizador2_demo_5d", rol: "organizador", mfa: true },
  // 5E-1: identidades propias por capa de prueba (pasarela, e2e y demostración) para no compartir códigos TOTP (anti-repetición).
  { clave: "dueno_5e", rol: "dueno", mfa: true },
  { clave: "dueno2_5e", rol: "dueno", mfa: true },
  { clave: "organizador_5e", rol: "organizador", mfa: true },
  { clave: "organizador2_5e", rol: "organizador", mfa: true },
  { clave: "editor_5e", rol: null, mfa: false },
  { clave: "editor2_5e", rol: null, mfa: false },
  { clave: "editor3_5e", rol: null, mfa: false },
  { clave: "dueno_e2e_5e", rol: "dueno", mfa: true },
  { clave: "organizador_e2e_5e", rol: "organizador", mfa: true },
  { clave: "organizador2_e2e_5e", rol: "organizador", mfa: true },
  { clave: "editor_e2e_5e", rol: null, mfa: false },
  { clave: "dueno_demo_5e", rol: "dueno", mfa: true },
  { clave: "organizador_demo_5e", rol: "organizador", mfa: true },
  { clave: "organizador2_demo_5e", rol: "organizador", mfa: true },
  { clave: "editor_demo_5e", rol: null, mfa: false },
  // 5E-2: identidades propias por capa de prueba (jugadores y plantillas).
  { clave: "dueno_5e2", rol: "dueno", mfa: true },
  { clave: "organizador_5e2", rol: "organizador", mfa: true },
  { clave: "organizador2_5e2", rol: "organizador", mfa: true },
  { clave: "delegado_5e2", rol: null, mfa: false },
  { clave: "delegado2_5e2", rol: null, mfa: false },
  { clave: "delegado3_5e2", rol: null, mfa: false },
  { clave: "editor_5e2", rol: null, mfa: false },
  { clave: "dueno_ev5e2", rol: "dueno", mfa: true },
  { clave: "organizador_ev5e2", rol: "organizador", mfa: true },
  { clave: "organizador2_ev5e2", rol: "organizador", mfa: true },
  { clave: "dueno_e2e_ev5e2", rol: "dueno", mfa: true },
  { clave: "dueno_cl5f", rol: "dueno", mfa: true },
  { clave: "dueno2_cl5f", rol: "dueno", mfa: true },
  { clave: "organizador_cl5f", rol: "organizador", mfa: true },
  { clave: "organizador2_cl5f", rol: "organizador", mfa: true },
  { clave: "editor_cl5f", rol: null, mfa: false },
  { clave: "dueno_e2e_cl5f", rol: "dueno", mfa: true },
  { clave: "dueno_pub5f", rol: "dueno", mfa: true },
  { clave: "organizador_pub5f", rol: "organizador", mfa: true },
  { clave: "organizador2_pub5f", rol: "organizador", mfa: true },
  { clave: "editor_pub5f", rol: null, mfa: false },
  { clave: "dueno_e2e_pub5f", rol: "dueno", mfa: true },
  { clave: "dueno_off5e3", rol: "dueno", mfa: true },
  { clave: "editor_off5e3", rol: null, mfa: false },
  { clave: "editor2_off5e3", rol: null, mfa: false },
  { clave: "editor3_off5e3", rol: null, mfa: false },
  { clave: "dueno_e2e_off5e3", rol: "dueno", mfa: true },
  { clave: "editor_e2e_off5e3", rol: null, mfa: false },
  { clave: "editor2_e2e_off5e3", rol: null, mfa: false },
  { clave: "dueno_e2e_5g", rol: "dueno", mfa: true },
  { clave: "dueno2_e2e_5g", rol: "dueno", mfa: true },
  { clave: "editor_e2e_5g", rol: null, mfa: false },
  { clave: "dueno_e2e_inicio", rol: "dueno", mfa: true },
  { clave: "dueno2_e2e_inicio", rol: "dueno", mfa: true },
  { clave: "dueno3_e2e_inicio", rol: "dueno", mfa: true },
  { clave: "dueno4_e2e_inicio", rol: "dueno", mfa: true },
  { clave: "organizador_e2e_inicio", rol: "organizador", mfa: true },
  { clave: "dueno_e2e_vig", rol: "dueno", mfa: true },
  { clave: "organizador_e2e_vig", rol: "organizador", mfa: true },
  { clave: "editor_e2e_vig", rol: null, mfa: false },
  { clave: "editor2_e2e_vig", rol: null, mfa: false },
  { clave: "dueno_e2e_ret", rol: "dueno", mfa: true },
  { clave: "editor_e2e_ret", rol: null, mfa: false },
  { clave: "editor_e2e_inicio", rol: null, mfa: false },
  { clave: "delegado_e2e_inicio", rol: null, mfa: false },
  { clave: "dueno_e2e_5e2", rol: "dueno", mfa: true },
  { clave: "organizador_e2e_5e2", rol: "organizador", mfa: true },
  { clave: "organizador2_e2e_5e2", rol: "organizador", mfa: true },
  { clave: "delegado_e2e_5e2", rol: null, mfa: false },
  { clave: "delegado2_e2e_5e2", rol: null, mfa: false },
  { clave: "delegado3_e2e_5e2", rol: null, mfa: false },
  { clave: "editor_e2e_5e2", rol: null, mfa: false },
  { clave: "dueno_demo_5e2", rol: "dueno", mfa: true },
  { clave: "organizador_demo_5e2", rol: "organizador", mfa: true },
  { clave: "organizador2_demo_5e2", rol: "organizador", mfa: true },
  { clave: "delegado_demo_5e2", rol: null, mfa: false },
  { clave: "delegado2_demo_5e2", rol: null, mfa: false },
  { clave: "delegado3_demo_5e2", rol: null, mfa: false },
  { clave: "editor_demo_5e2", rol: null, mfa: false },
  { clave: "editor_5b", rol: "editor", mfa: false },
  { clave: "editor", rol: "editor", mfa: false },
  { clave: "delegado", rol: "delegado", mfa: false },
  { clave: "sin_rol", rol: null, mfa: false },
  { clave: "bloqueo", rol: null, mfa: false },
  { clave: "desactivado", rol: null, mfa: false, estado: "desactivado" },
];

export interface Fixtures {
  base: string;
  usuarios: Record<string, { id: string; correo: string; contrasena: string; rol: string | null; mfa: boolean; secreto_base32: string | null; secreto_hex: string | null }>;
}

export async function sembrar(env: EnvDev, base: string): Promise<string> {
  exigirNombreBdDesarrollo(base);
  const c = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: base });
  await c.connect();
  const fx: Fixtures = { base, usuarios: {} };
  // Solo se siembra una base identificada con certeza como de desarrollo (marca creada por la migración dev).
  const marca = await c.query("SELECT to_regclass('dev.marca_entorno') IS NOT NULL AS existe").then(async (r) =>
    r.rows[0]?.existe ? (await c.query("SELECT 1 FROM dev.marca_entorno WHERE entorno = 'desarrollo'")).rowCount === 1 : false);
  if (!marca) { await c.end(); throw new Error(`La base ${base} no tiene la marca de entorno de desarrollo: no se siembra.`); }
  await c.query("BEGIN");
  // Idempotente: se reinician solo credenciales, factores, sesiones, intentos y roles de DESARROLLO.
  // Los usuarios NO se borran (los eventos de seguridad, de solo anexado, los referencian): se reutilizan por correo.
  await c.query("TRUNCATE app.rol_usuario, dev.credencial, dev.factor_totp, dev.sesion, dev.intento_login RESTART IDENTITY");
  for (const p of PLAN) {
    const correo = `${p.clave.replaceAll("_", ".")}@ejemplo.invalid`;
    const contrasena = `ficticia-${randomBytes(9).toString("base64url")}`;
    const estado = p.estado ?? "activo";
    const previo = await c.query<{ id: string }>("SELECT id FROM app.usuario WHERE correo = $1 ORDER BY creado_en LIMIT 1", [correo]);
    let id: string;
    if (previo.rows[0]) {
      id = previo.rows[0].id;
      await c.query("UPDATE app.usuario SET estado = $2 WHERE id = $1", [id, estado]);
    } else {
      id = (await c.query<{ id: string }>("INSERT INTO app.usuario (correo, estado) VALUES ($1, $2) RETURNING id", [correo, estado])).rows[0]!.id;
    }
    await c.query("INSERT INTO dev.credencial (usuario_id, hash) SELECT $1, extensions.crypt($2, extensions.gen_salt('bf', 6))", [id, contrasena]);
    if (p.rol) await c.query("INSERT INTO app.rol_usuario (usuario_id, rol) VALUES ($1, $2)", [id, p.rol]);
    let b32: string | null = null;
    let hex: string | null = null;
    if (p.mfa) {
      const secreto = generarSecreto();
      b32 = base32(secreto);
      hex = secreto.toString("hex");
      await c.query("INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES ($1, $2, true)", [id, secreto]);
    }
    fx.usuarios[p.clave] = { id, correo, contrasena, rol: p.rol, mfa: p.mfa, secreto_base32: b32, secreto_hex: hex };
  }
  await c.query("COMMIT");
  await c.end();
  mkdirSync(DIR_DEV, { recursive: true, mode: 0o700 });
  const archivo = join(DIR_DEV, `fixtures.${base}.json`);
  writeFileSync(archivo, JSON.stringify(fx, null, 2), { mode: 0o600 });
  return archivo;
}
