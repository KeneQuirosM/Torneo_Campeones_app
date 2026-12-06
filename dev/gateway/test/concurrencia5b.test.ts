// Concurrencia de las restricciones de 5B (hito 1) contra PostgreSQL real (base torneo_test_gw, datos sintéticos).
// Cada caso usa conexiones distintas y transacciones abiertas para forzar el cruce, sincronizado con pg_blocking_pids (sin esperas fijas). Las funciones públicas llegan en el hito 2.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { RAIZ } from "../../scripts/comun.ts";
import type { Fixtures } from "../../scripts/sembrar.ts";

const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", "fixtures.torneo_test_gw.json"), "utf8")) as Fixtures;
const env = JSON.parse(readFileSync(join(RAIZ, ".dev", "env.json"), "utf8")) as { admin_password: string; host: string; port: number };
const DUENO = fx.usuarios["dueno_con_mfa"]!.id;
const ORG = fx.usuarios["organizador_con_mfa"]!.id;
const conectar = async (): Promise<pg.Client> => {
  const c = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await c.connect();
  return c;
};
const abiertas: pg.Client[] = [];
const pids = new WeakMap<pg.Client, number>();
const nueva = async () => {
  const c = await conectar();
  pids.set(c, (await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid as number);
  abiertas.push(c);
  return c;
};
// Sincronización determinista: espera hasta que PostgreSQL informe que el backend de `c` está bloqueado por otro
// (pg_blocking_pids no vacío) mientras su consulta `p` sigue sin resolverse. El tiempo límite (10 s) es solo una
// salvaguarda contra cuelgues; en el camino normal el sondeo termina en cuanto el bloqueo existe.
const LIMITE_SEGURIDAD_MS = 10_000;
const bloqueada = async (c: pg.Client, p: Promise<unknown>): Promise<boolean> => {
  let resuelta = false;
  void p.then(() => { resuelta = true; }, () => { resuelta = true; });
  const t0 = Date.now();
  while (!resuelta && Date.now() - t0 < LIMITE_SEGURIDAD_MS) {
    const r = await admin.query("SELECT cardinality(pg_blocking_pids($1)) AS n", [pids.get(c)]);
    if ((r.rows[0].n as number) > 0) return !resuelta;
    await new Promise((ok) => setImmediate(ok));
  }
  return false;
};
const codigo = (e: unknown): string => String((e as { code?: string }).code ?? "");

let admin: pg.Client;
let maximoOriginal = 20;
let seq = 0;
async function crearTorneo(): Promise<string> {
  const id = randomUUID();
  seq += 1;
  await admin.query("BEGIN");
  await admin.query("INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ($1, $2, '2026', 1, $3)", [id, `Torneo concurrente ${seq}-${id.slice(0, 6)}`, DUENO]);
  await admin.query("INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ($1, 1, ARRAY['resolucion_manual'], 'inicial', $2, true)", [id, DUENO]);
  await admin.query("COMMIT");
  return id;
}
const inscribir = (c: pg.Client, torneo: string, nombre: string, abrev: string) =>
  c.query("INSERT INTO app.inscripcion (torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES ($1, $2, $3, '#0A2358', '#FFFFFF', $4)", [torneo, nombre, abrev, DUENO]);

beforeAll(async () => {
  admin = await conectar();
  maximoOriginal = (await admin.query("SELECT valor_entero FROM app.parametro_plataforma WHERE clave = 'max_equipos_por_torneo'")).rows[0].valor_entero as number;
});
afterAll(async () => {
  await admin.query("UPDATE app.parametro_plataforma SET valor_entero = $1 WHERE clave = 'max_equipos_por_torneo'", [maximoOriginal]);
  await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 90 WHERE clave = 'idempotencia_retencion_dias'");
  for (const c of abiertas) { try { await c.query("ROLLBACK"); } catch { /* sin transacción */ } await c.end(); }
  await admin.end();
});

describe("concurrencia de las restricciones de 5B", () => {
  it("cupo de equipos: dos inscripciones simultáneas con un solo lugar libre → exactamente una entra", async () => {
    await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 2 WHERE clave = 'max_equipos_por_torneo'");
    const t = await crearTorneo();
    await inscribir(admin, t, "Primero", "PRI");
    const a = await nueva(), b = await nueva();
    await a.query("BEGIN"); await b.query("BEGIN");
    await inscribir(a, t, "Segundo", "SEG");
    const pb = inscribir(b, t, "Tercero", "TER");           // espera el bloqueo del torneo
    expect(await bloqueada(b, pb)).toBe(true);
    await a.query("COMMIT");
    await expect(pb).rejects.toMatchObject({ code: "TC409", message: "cupo_equipos_agotado" });
    await b.query("ROLLBACK");
    expect((await admin.query("SELECT count(*)::int AS n FROM app.inscripcion WHERE torneo_id = $1", [t])).rows[0].n).toBe(2);
  });

  it("nombres duplicados simultáneos (mayúsculas y tildes distintas): solo uno entra", async () => {
    await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 20 WHERE clave = 'max_equipos_por_torneo'");
    const t = await crearTorneo();
    const a = await nueva(), b = await nueva();
    await a.query("BEGIN"); await b.query("BEGIN");
    await inscribir(a, t, "Atlético Güímar", "AGU");
    const pb = inscribir(b, t, "ATLETICO GUIMAR", "AGM");
    expect(await bloqueada(b, pb)).toBe(true);
    await a.query("COMMIT");
    await expect(pb).rejects.toMatchObject({ code: "23505" });
    await b.query("ROLLBACK");
    expect((await admin.query("SELECT count(*)::int AS n FROM app.inscripcion WHERE torneo_id = $1", [t])).rows[0].n).toBe(1);
  });

  it("reglamento: dos versiones simultáneas con la misma base → una gana, la otra recibe TC409; sin huecos ni dos vigentes", async () => {
    const t = await crearTorneo();
    const a = await nueva(), b = await nueva();
    const sql = "INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ($1, 2, ARRAY['puntos','resolucion_manual'], $2, $3, true)";
    await a.query("BEGIN"); await b.query("BEGIN");
    await a.query(sql, [t, "cambio A", DUENO]);
    const pb = b.query(sql, [t, "cambio B", DUENO]);
    expect(await bloqueada(b, pb)).toBe(true);
    await a.query("COMMIT");
    await expect(pb).rejects.toMatchObject({ code: "TC409", message: "version_fuera_de_secuencia" });
    await b.query("ROLLBACK");
    const r = await admin.query("SELECT version, vigente, motivo FROM app.reglamento_version WHERE torneo_id = $1 ORDER BY version", [t]);
    expect(r.rows.map((x) => x.version)).toEqual([1, 2]);
    expect(r.rows.filter((x) => x.vigente)).toHaveLength(1);
    expect(r.rows[1].motivo).toBe("cambio A");
  });

  it("asignación de organizador: dos altas simultáneas idénticas → una sola activa", async () => {
    const t = await crearTorneo();
    const a = await nueva(), b = await nueva();
    const sql = "INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1, $2, 'organizador', 'dueno', $3, 'designación')";
    await a.query("BEGIN"); await b.query("BEGIN");
    await a.query(sql, [t, ORG, DUENO]);
    const pb = b.query(sql, [t, ORG, DUENO]);
    expect(await bloqueada(b, pb)).toBe(true);
    await a.query("COMMIT");
    await expect(pb).rejects.toSatisfy((e) => codigo(e) === "23505");
    await b.query("ROLLBACK");
    expect((await admin.query("SELECT count(*)::int AS n FROM app.rol_torneo WHERE torneo_id = $1 AND estado = 'activa'", [t])).rows[0].n).toBe(1);
  });

  it("alta en curso y revocación del rol global: la revocación espera a que la alta cierre", async () => {
    const t = await crearTorneo();
    const lector = await nueva(), revocador = await nueva();
    // El alta toma FOR SHARE sobre el rol; una revocación concurrente debe esperar a que el alta cierre (y viceversa).
    await lector.query("BEGIN");
    await lector.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1, $2, 'organizador', 'dueno', $3, 'designación')", [t, ORG, DUENO]);
    await revocador.query("BEGIN");
    const pr = revocador.query("UPDATE app.rol_usuario SET estado = 'revocado' WHERE usuario_id = $1 AND rol = 'organizador'", [ORG]);
    expect(await bloqueada(revocador, pr)).toBe(true);                  // la revocación espera al alta en curso
    await lector.query("COMMIT");
    await pr;
    await revocador.query("ROLLBACK");                       // no se deja la revocación en la base de pruebas
  });

  it("revocación del rol global confirmada antes que el alta: la alta espera y se rechaza (sin autoridad residual)", async () => {
    const t = await crearTorneo();
    const revocador = await nueva(), alta = await nueva();
    try {
      await revocador.query("BEGIN");
      await revocador.query("UPDATE app.rol_usuario SET estado = 'revocado' WHERE usuario_id = $1 AND rol = 'organizador'", [ORG]);
      await alta.query("BEGIN");
      const pa = alta.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1, $2, 'organizador', 'dueno', $3, 'designación')", [t, ORG, DUENO]);
      expect(await bloqueada(alta, pa)).toBe(true);
      await revocador.query("COMMIT");
      await expect(pa).rejects.toMatchObject({ code: "TC403", message: "destino_sin_rol_organizador" });
      await alta.query("ROLLBACK");
      expect((await admin.query("SELECT count(*)::int AS n FROM app.rol_torneo WHERE torneo_id = $1", [t])).rows[0].n).toBe(0);
    } finally {
      // 5C: una revocación es definitiva (registro solo anexado). Se restablece la base de pruebas con una concesión NUEVA, nunca reabriendo la fila.
      await admin.query("INSERT INTO app.rol_usuario (usuario_id, rol) SELECT $1, 'organizador' WHERE NOT EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = $1 AND rol = 'organizador' AND estado = 'vigente')", [ORG]);
    }
  });

  it("limpieza de idempotencia: salta las filas que un reintento concurrente está leyendo y luego las borra", async () => {
    const t = await crearTorneo();
    await admin.query("DELETE FROM app.solicitud_idempotente");
    const clave = randomUUID();
    await admin.query("INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id, creada_en) VALUES ($1, 'crear_torneo', $2, sha256('x'::bytea), '{\"resultado\":{}}', $3, now() - interval '120 days')", [DUENO, clave, t]);
    const lector = await nueva();
    await lector.query("BEGIN");
    await lector.query("SELECT 1 FROM app.solicitud_idempotente WHERE usuario_id = $1 AND operacion = 'crear_torneo' AND clave = $2 FOR SHARE", [DUENO, clave]);
    const durante = await admin.query("SELECT app.purgar_solicitudes_idempotentes() AS n");
    expect(durante.rows[0].n).toBe(0);                       // fila en uso: se salta, sin esperar
    await lector.query("COMMIT");
    const despues = await admin.query("SELECT app.purgar_solicitudes_idempotentes() AS n");
    expect(despues.rows[0].n).toBe(1);
    expect((await admin.query("SELECT count(*)::int AS n FROM app.torneo WHERE id = $1", [t])).rows[0].n).toBe(1);   // el torneo no se toca
  });

  it("una creación a medias no deja nada y el reintento procede (atomicidad por transacción)", async () => {
    const id = randomUUID();
    await admin.query("BEGIN");
    await admin.query("INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ($1, 'Torneo a medias', '2026', 1, $2)", [id, DUENO]);
    await expect(admin.query("COMMIT")).rejects.toMatchObject({ code: "TC409", message: "torneo_sin_reglamento_vigente" });   // sin reglamento v1 no se confirma
    expect((await admin.query("SELECT count(*)::int AS n FROM app.torneo WHERE id = $1", [id])).rows[0].n).toBe(0);
    await admin.query("BEGIN");
    await admin.query("INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ($1, 'Torneo a medias', '2026', 1, $2)", [id, DUENO]);
    await admin.query("INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ($1, 1, ARRAY['resolucion_manual'], 'inicial', $2, true)", [id, DUENO]);
    await admin.query("COMMIT");
    expect((await admin.query("SELECT count(*)::int AS n FROM app.torneo WHERE id = $1", [id])).rows[0].n).toBe(1);
  });
});

// ===== Concurrencia a través de las FUNCIONES PÚBLICAS (rol authenticated, reclamos con sesión real de la base) =====
describe("concurrencia de las funciones públicas de 5B", () => {
  const sesion = async (): Promise<string> => {
    const sid = randomUUID();
    await admin.query("INSERT INTO dev.sesion (sid, usuario_id, expira_en, aal) VALUES ($1, $2, now() + interval '1 hour', 'aal2')", [sid, DUENO]);
    return sid;
  };
  const comoDueno = async (sid: string): Promise<pg.Client> => {
    const c = await nueva();
    const ahora = Math.floor(Date.now() / 1000);
    const claims = { iss: "torneo-dev-emisor", aud: "torneo-app", sub: DUENO, sid, aal: "aal2", amr: [{ method: "password", timestamp: ahora - 30 }, { method: "totp", timestamp: ahora - 5 }] };
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.claims', $1, true)", [JSON.stringify(claims)]);
    await c.query("SET LOCAL ROLE authenticated");
    return c;
  };

  it("reintentos simultáneos con la misma clave: uno crea, el otro espera y recibe la misma respuesta (un solo torneo)", async () => {
    const sid = await sesion();
    const clave = randomUUID(), nom = `Idempotente ${clave.slice(0, 8)}`;
    const a = await comoDueno(sid), b = await comoDueno(sid);
    const llamada = "SELECT app.crear_torneo($1, $2, '2026', NULL, 1) AS r";
    const ra = await a.query(llamada, [clave, nom]);
    const pb = b.query(llamada, [clave, nom]);
    expect(await bloqueada(b, pb)).toBe(true);
    await a.query("COMMIT");
    const rb = await pb; await b.query("COMMIT");
    expect(ra.rows[0].r.meta.reutilizada).toBe(false);
    expect(rb.rows[0].r.meta.reutilizada).toBe(true);
    expect(rb.rows[0].r.resultado).toEqual(ra.rows[0].r.resultado);
    expect((await admin.query("SELECT count(*)::int AS n FROM app.torneo WHERE nombre = $1", [nom])).rows[0].n).toBe(1);
  });

  it("dos inscripciones simultáneas con un solo cupo libre: la segunda recibe TC409 cupo_equipos_agotado", async () => {
    await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 2 WHERE clave = 'max_equipos_por_torneo'");
    try {
      const t = await crearTorneo();
      await inscribir(admin, t, "Existente", "EXI");
      const sid = await sesion();
      const a = await comoDueno(sid), b = await comoDueno(sid);
      const sql = "SELECT app.inscribir_equipo($1, $2, $3, '#0A2358', '#FFFFFF') AS r";
      await a.query(sql, [t, "Equipo A", "EQA"]);
      const pb = b.query(sql, [t, "Equipo B", "EQB"]);
      expect(await bloqueada(b, pb)).toBe(true);
      await a.query("COMMIT");
      await expect(pb).rejects.toMatchObject({ code: "TC409", message: "cupo_equipos_agotado" });
      await b.query("ROLLBACK");
      expect((await admin.query("SELECT count(*)::int AS n FROM app.inscripcion WHERE torneo_id = $1", [t])).rows[0].n).toBe(2);
    } finally { await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 20 WHERE clave = 'max_equipos_por_torneo'"); }
  });

  it("dos ediciones del reglamento con la misma versión base: una gana y la otra recibe TC409 version_desactualizada", async () => {
    const t = await crearTorneo();
    const sid = await sesion();
    const a = await comoDueno(sid), b = await comoDueno(sid);
    const sql = "SELECT app.crear_version_reglamento($1, 1, ARRAY['puntos','resolucion_manual'], true, 3, 0, $2) AS r";
    await a.query(sql, [t, "cambio A"]);
    const pb = b.query(sql, [t, "cambio B"]);
    expect(await bloqueada(b, pb)).toBe(true);
    await a.query("COMMIT");
    await expect(pb).rejects.toMatchObject({ code: "TC409", message: "version_desactualizada" });
    await b.query("ROLLBACK");
    const r = await admin.query("SELECT version, vigente FROM app.reglamento_version WHERE torneo_id = $1 ORDER BY version", [t]);
    expect(r.rows).toEqual([{ version: 1, vigente: false }, { version: 2, vigente: true }]);
  });

  it("dos asignaciones simultáneas del mismo organizador: una sola queda activa (TC409 asignacion_duplicada)", async () => {
    const t = await crearTorneo();
    const sid = await sesion();
    const a = await comoDueno(sid), b = await comoDueno(sid);
    const sql = "SELECT app.asignar_organizador($1, $2, 'Apoyo') AS r";
    await a.query(sql, [t, ORG]);
    const pb = b.query(sql, [t, ORG]);
    expect(await bloqueada(b, pb)).toBe(true);
    await a.query("COMMIT");
    await expect(pb).rejects.toMatchObject({ code: "TC409", message: "asignacion_duplicada" });
    await b.query("ROLLBACK");
    expect((await admin.query("SELECT count(*)::int AS n FROM app.rol_torneo WHERE torneo_id = $1 AND estado = 'activa'", [t])).rows[0].n).toBe(1);
  });
});
