// Pruebas de la preparación local repetible (base torneo_test_prep, solo datos sintéticos).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import pg from "pg";
import { cargarOCrearEnv } from "../../scripts/comun.ts";
import { adminClient, aplicarMigraciones, asegurarBase, recrearBase } from "../../scripts/preparar-entorno.ts";
import { sembrar } from "../../scripts/sembrar.ts";

const BASE = "torneo_test_prep";
const AJENA = "torneo_test_prep_ajena";
const env = cargarOCrearEnv();
let admin: pg.Client;
const consulta = async (sql: string, base = BASE) => { const c = adminClient(env, base); await c.connect(); try { return await c.query(sql); } finally { await c.end(); } };

beforeAll(async () => {
  await recrearBase(env, BASE); await asegurarBase(env, BASE); await aplicarMigraciones(env, BASE, true);
  admin = adminClient(env); await admin.connect();
});
afterAll(async () => {
  await admin.query(`DROP DATABASE IF EXISTS ${AJENA} WITH (FORCE)`);
  await admin.end();
});

describe("preparación repetible con eventos de seguridad", () => {
  it("la semilla se puede ejecutar varias veces, con eventos de por medio, sin borrar usuarios ni eventos", async () => {
    const rutaFx = await sembrar(env, BASE);
    const nUsuarios = Object.keys((JSON.parse(readFileSync(rutaFx, "utf8")) as { usuarios: object }).usuarios).length;
    const id = (await consulta("SELECT id FROM app.usuario ORDER BY correo LIMIT 1")).rows[0].id as string;
    await consulta(`SELECT app.registrar_evento('acceso.denegado', '${id}', NULL, 'denegado', '{"motivo":"sin_rol_administrativo"}')`);
    const antes = (await consulta("SELECT count(*)::int AS n FROM app.evento_seguridad")).rows[0].n as number;
    expect(antes).toBe(1);
    await sembrar(env, BASE);
    await sembrar(env, BASE);
    expect((await consulta("SELECT count(*)::int AS n FROM app.evento_seguridad")).rows[0].n).toBe(1);
    expect((await consulta("SELECT count(*)::int AS n FROM app.usuario")).rows[0].n).toBe(nUsuarios);
    expect((await consulta(`SELECT count(*)::int AS n FROM app.usuario WHERE id = '${id}'`)).rows[0].n).toBe(1);
  });

  it("la auditoría sigue siendo de solo anexado y las claves foráneas permanecen", async () => {
    await expect(consulta("DELETE FROM app.evento_seguridad")).rejects.toThrow(/registro_solo_anexado/);
    await expect(consulta("UPDATE app.evento_seguridad SET resultado = 'permitido'")).rejects.toThrow(/registro_solo_anexado/);
    await expect(consulta("DELETE FROM app.usuario WHERE id IN (SELECT usuario_id FROM app.evento_seguridad)")).rejects.toThrow(/foreign key|registro_solo_anexado/);
    const fk = await consulta("SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'app.evento_seguridad'::regclass AND contype = 'f'");
    expect(fk.rows[0].n).toBeGreaterThan(0);
  });
});

describe("protección frente a bases no desechables", () => {
  it("no recrea ni siembra una base sin la marca de desarrollo", async () => {
    await admin.query(`DROP DATABASE IF EXISTS ${AJENA} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${AJENA} OWNER torneo_dev_admin`);
    await consulta("CREATE TABLE public.dato_ajeno (x int); INSERT INTO public.dato_ajeno VALUES (1)", AJENA);
    await expect(recrearBase(env, AJENA)).rejects.toThrow(/no se identifica como desechable/);
    await expect(sembrar(env, AJENA)).rejects.toThrow(/marca de entorno/);
    expect((await consulta("SELECT count(*)::int AS n FROM public.dato_ajeno", AJENA)).rows[0].n).toBe(1);
  });
  it("rechaza nombres de base que no son de desarrollo", async () => {
    await expect(recrearBase(env, "produccion")).rejects.toThrow(/no permitido/);
    for (const b of ["torneo_dev", "torneo_test_otra", "torneo_test_gw2"]) await expect(recrearBase(env, b)).rejects.toThrow(/no está en la lista/);
    await expect(recrearBase({ ...env, host: "bd.ejemplo.invalid" }, BASE)).rejects.toThrow(/no es local/);
    await expect(sembrar(env, "app_prod")).rejects.toThrow(/no permitido/);
  });
});
