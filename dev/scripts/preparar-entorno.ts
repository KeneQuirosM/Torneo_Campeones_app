// SOLO DESARROLLO. Prepara PostgreSQL 16 + pgTAP locales a la sesión, roles, base y migraciones. Idempotente.
// Uso: TORNEO_ENTORNO=desarrollo node dev/scripts/preparar-entorno.ts [--db torneo_dev] [--recrear] [--solo-app] [--sin-semillas]
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { RAIZ, cargarOCrearEnv, comillas, exigirEntornoDesarrollo, exigirNombreBdDesarrollo, sh, type EnvDev } from "./comun.ts";

export function asegurarPaquetesYServidor(): void {
  const instalado = sh("dpkg", ["-s", "postgresql-16", "postgresql-16-pgtap"], { tolerar: true });
  if (!instalado) {
    console.log("Instalando postgresql-16 y postgresql-16-pgtap (paquetes del entorno)…");
    sh("apt-get", ["install", "-y", "-qq", "postgresql-16", "postgresql-16-pgtap"]);
  }
  const estado = sh("pg_lsclusters", ["-h"], { tolerar: true });
  if (!/online/.test(estado)) {
    sh("pg_ctlcluster", ["16", "main", "start"], { tolerar: true });
    sh("sleep", ["3"]);
  }
  if (!/online/.test(sh("pg_lsclusters", ["-h"], { tolerar: true }))) {
    throw new Error("El clúster PostgreSQL 16 no está en línea.");
  }
}

function psqlComoPostgres(sql: string): string {
  return sh("su", ["postgres", "-c", "psql -X -q -v ON_ERROR_STOP=1 -At"], { entrada: sql });
}

export function prepararRoles(env: EnvDev): void {
  // Los roles son del servidor, no de cada base: se serializa para que varias suites puedan prepararse a la vez.
  psqlComoPostgres(`
BEGIN;
DO $$ BEGIN PERFORM pg_advisory_xact_lock(520241); END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner')     THEN CREATE ROLE app_owner NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          THEN CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_gateway')   THEN CREATE ROLE app_gateway LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'torneo_dev_admin') THEN CREATE ROLE torneo_dev_admin LOGIN SUPERUSER; END IF;
END $$;
ALTER ROLE app_gateway PASSWORD ${comillas(env.gateway_password)};
ALTER ROLE torneo_dev_admin PASSWORD ${comillas(env.admin_password)};
-- La pasarela solo puede ASUMIR anon/authenticated (SET ROLE); no hereda sus privilegios.
GRANT anon, authenticated TO app_gateway WITH INHERIT FALSE, SET TRUE;
COMMIT;
`);
}

export function adminClient(env: EnvDev, base = "postgres"): pg.Client {
  return new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: base });
}

/** Únicas bases que las pruebas pueden borrar y recrear (lista cerrada, autorizada por el propietario; sin patrones). */
export const BASES_DE_PRUEBA: readonly string[] = ["torneo_test_bd", "torneo_test_soloapp", "torneo_test_gw", "torneo_test_e2e", "torneo_test_prep", "torneo_test_prep_ajena"];

export async function recrearBase(env: EnvDev, base: string): Promise<void> {
  exigirNombreBdDesarrollo(base);
  // La base de trabajo no es de pruebas: solo se recrea si quien la usa lo pide en ese momento.
  if (!BASES_DE_PRUEBA.includes(base) && !(base === "torneo_dev" && process.env["TORNEO_RECREAR_DEV"] === "1")) {
    throw new Error(`La base ${base} no está en la lista de bases recreables: no se borra.${base === "torneo_dev" ? " Para recrear su base de trabajo use TORNEO_RECREAR_DEV=1." : ""}`);
  }
  if (!["127.0.0.1", "localhost", "::1"].includes(env.host)) throw new Error(`El servidor ${env.host} no es local: no se borra ninguna base.`);
  const c = adminClient(env);
  await c.connect();
  // Solo se destruye una base desechable: inexistente o con la marca de desarrollo. Cualquier otra se conserva.
  if ((await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [base])).rowCount) {
    const b = adminClient(env, base);
    await b.connect();
    let desechable = false;
    try {
      const r = await b.query("SELECT to_regclass('dev.marca_entorno') IS NOT NULL AS existe");
      desechable = r.rows[0]?.existe === true && (await b.query("SELECT 1 FROM dev.marca_entorno WHERE entorno = 'desarrollo'")).rowCount === 1;
    } finally { await b.end(); }
    if (!desechable) { await c.end(); throw new Error(`La base ${base} existe y no se identifica como desechable de desarrollo: no se recrea.`); }
  }
  await c.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
  await c.query(`CREATE DATABASE ${base} OWNER torneo_dev_admin`);
  await c.end();
}

export async function asegurarBase(env: EnvDev, base: string): Promise<void> {
  exigirNombreBdDesarrollo(base);
  const c = adminClient(env);
  await c.connect();
  const r = await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [base]);
  if (r.rowCount === 0) await c.query(`CREATE DATABASE ${base} OWNER torneo_dev_admin`);
  await c.end();
  const b = adminClient(env, base);
  await b.connect();
  await b.query(`REVOKE ALL ON DATABASE ${base} FROM PUBLIC`);
  await b.query(`GRANT CONNECT ON DATABASE ${base} TO app_gateway`);
  await b.query(`GRANT CREATE ON DATABASE ${base} TO app_owner`);
  await b.end();
}

export async function aplicarMigraciones(env: EnvDev, base: string, incluirDev: boolean): Promise<string[]> {
  exigirNombreBdDesarrollo(base);
  const c = adminClient(env, base);
  await c.connect();
  await c.query("CREATE TABLE IF NOT EXISTS public.migraciones_aplicadas (nombre text PRIMARY KEY, aplicada_en timestamptz NOT NULL DEFAULT now())");
  const aplicadas: string[] = [];
  const grupos = incluirDev ? ["app", "dev"] : ["app"];
  for (const grupo of grupos) {
    const dir = join(RAIZ, "db", "migrations", grupo);
    for (const archivo of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const nombre = `${grupo}/${archivo}`;
      const ya = await c.query("SELECT 1 FROM public.migraciones_aplicadas WHERE nombre = $1", [nombre]);
      if (ya.rowCount) continue;
      await c.query("BEGIN");
      try {
        await c.query(readFileSync(join(dir, archivo), "utf8"));
        await c.query("RESET ROLE");
        await c.query("INSERT INTO public.migraciones_aplicadas (nombre) VALUES ($1)", [nombre]);
        await c.query("COMMIT");
        aplicadas.push(nombre);
      } catch (e) {
        await c.query("ROLLBACK");
        await c.end();
        throw new Error(`Migración ${nombre} falló: ${(e as Error).message}`);
      }
    }
  }
  await c.end();
  return aplicadas;
}

async function principal(): Promise<void> {
  exigirEntornoDesarrollo();
  const args = process.argv.slice(2);
  const base = args.includes("--db") ? (args[args.indexOf("--db") + 1] ?? "torneo_dev") : "torneo_dev";
  const env = cargarOCrearEnv();
  asegurarPaquetesYServidor();
  prepararRoles(env);
  if (args.includes("--recrear")) await recrearBase(env, base);
  await asegurarBase(env, base);
  const aplicadas = await aplicarMigraciones(env, base, !args.includes("--solo-app"));
  console.log(`Base ${base}: migraciones aplicadas ahora: ${aplicadas.length ? aplicadas.join(", ") : "ninguna (al día)"}`);
  if (!args.includes("--sin-semillas") && !args.includes("--solo-app")) {
    const { sembrar } = await import("./sembrar.ts");
    const archivo = await sembrar(env, base);
    console.log(`Semillas sintéticas listas (fixtures locales: ${archivo})`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  principal().catch((e) => { console.error(String((e as Error).message)); process.exit(1); });
}
