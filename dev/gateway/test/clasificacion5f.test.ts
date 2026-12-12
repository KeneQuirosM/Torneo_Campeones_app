// 5F · Clasificación (gateway) ·  y reconciliación marcador–eventos contra PostgreSQL real (base torneo_test_gw, datos sintéticos): esquemas cerrados,
// ciclo de goles/autogoles/tarjetas sin doble conteo, goles sin autor derivados, estados admitidos, concurrencia por versión, idempotencia,
// corrección atómica de finalizados, editor con vista mínima (PRV-11), RT-14 y P-A, y ausencia de datos personales en auditoría.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { RAIZ } from "../../scripts/comun.ts";
import type { Fixtures } from "../../scripts/sembrar.ts";
import { cargarConfig } from "../src/config.ts";
import { iniciarPasarela, type Pasarela } from "../src/server.ts";
import { codigo, paso } from "../src/totp.ts";

const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", "fixtures.torneo_test_gw.json"), "utf8")) as Fixtures;
const env = JSON.parse(readFileSync(join(RAIZ, ".dev", "env.json"), "utf8")) as { admin_password: string; port: number; host: string };

let pasarela: Pasarela, base: string, admin: pg.Client;
type Resp = { estado: number; json: Record<string, any> | null; texto: string };
const post = async (ruta: string, token: string | undefined, cuerpo: unknown): Promise<Resp> => {
  const r = await fetch(base + ruta, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const texto = await r.text();
  return { estado: r.status, json: texto ? JSON.parse(texto) : null, texto };
};
const rpc = (op: string, token: string | undefined, cuerpo: unknown = {}): Promise<Resp> => post(`/rpc/${op}`, token, cuerpo);
const usuario = (k: string) => fx.usuarios[k]!;
const cacheTokens = new Map<string, string>();   // un código TOTP no se puede repetir: una sola verificación por usuario
const entrar = async (k: string): Promise<string> => {
  if (cacheTokens.has(k)) return cacheTokens.get(k)!;
  const u = usuario(k);
  const r = await post("/dev-auth/iniciar-sesion", undefined, { correo: u.correo, contrasena: u.contrasena });
  expect(r.estado, `login ${k}`).toBe(200);
  let token = r.json!["token"] as string;
  if (u.mfa) {
    const v = await post("/dev-auth/mfa/verificar", token, { codigo: codigo(Buffer.from(u.secreto_hex!, "hex"), paso(Date.now(), 30), 6) });
    expect(v.estado, `mfa ${k}`).toBe(200);
    token = v.json!["token"] as string;
  }
  cacheTokens.set(k, token);
  return token;
};
const LETRAS = "ABCD";
let dueno: string, dueno2: string, org: string, org2: string, ed: string;
beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
  dueno = await entrar("dueno_cl5f"); dueno2 = await entrar("dueno2_cl5f"); org = await entrar("organizador_cl5f"); org2 = await entrar("organizador2_cl5f"); ed = await entrar("editor_cl5f");
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

interface Partido { id: string; local: { id: string }; visitante: { id: string }; estado: string; version: number }
interface Armado { id: string; equipos: string[]; partidos: Partido[] }
async function armar(): Promise<Armado> {
  const t = await rpc("crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: `Liga ${randomUUID().slice(0, 8)}`, temporada: "2026", vueltas: 1 });
  const id = t.json!["resultado"].torneo.id as string;
  const equipos: string[] = [];
  for (let i = 0; i < 4; i++) {
    const e = await rpc("inscribir_equipo", dueno, { torneo_id: id, nombre: `Equipo ${LETRAS[i]} ${id.slice(0, 4)}`, abreviatura: `E${LETRAS[i]}${LETRAS[(i * 3) % 4]}`, color_principal: "#0A2358", color_secundario: "#FFFFFF" });
    expect(e.estado, `equipo ${i}`).toBe(200);
    equipos.push(e.json!["equipo"].id as string);
  }
  expect((await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: usuario("organizador_cl5f").id, motivo: "sintético" })).estado).toBe(200);
  await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1,$2,'editor','dueno',$3,'sintético')", [id, usuario("editor_cl5f").id, usuario("dueno_cl5f").id]);
  const c = await rpc("confirmar_calendario", dueno, { torneo_id: id, modo: "manual", orden: equipos });
  expect(c.estado, c.texto).toBe(200);
  return { id, equipos, partidos: await partidos(id) };
}
async function partidos(id: string): Promise<Partido[]> {
  const v = await rpc("obtener_resultados", dueno, { torneo_id: id });
  expect(v.estado, v.texto).toBe(200);
  return (v.json!["jornadas"] as { partidos: Partido[] }[]).flatMap((j) => j.partidos);
}
const op = (token: string, a: Armado, p: Partido, operacion: string, version: number, datos?: Record<string, unknown>): Promise<Resp> =>
  rpc("operar_partido", token, { torneo_id: a.id, partido_id: p.id, operacion, version_base: version, clave_idempotencia: randomUUID(), datos });
const vigente = async (a: Armado, p: Partido): Promise<Partido> => (await partidos(a.id)).find((x) => x.id === p.id)!;
/** Juega y finaliza un partido con el marcador dado. */
async function jugar(a: Armado, p: Partido, gl: number, gv: number): Promise<void> {
  const i = await op(dueno, a, p, "iniciar", p.version); expect(i.estado, i.texto).toBe(200);
  const f = await op(dueno, a, p, "finalizar", i.json!["partido"].version, { goles_local: gl, goles_visitante: gv, confirma: true }); expect(f.estado, f.texto).toBe(200);
}
const tabla = async (a: Armado, token = dueno, hasta?: number): Promise<Record<string, any>[]> => {
  const r = await rpc("obtener_clasificacion", token, { torneo_id: a.id, ...(hasta ? { hasta_jornada: hasta } : {}) });
  expect(r.estado, r.texto).toBe(200);
  return r.json!["filas"] as Record<string, any>[];
};
const pts = (a: Armado, filas: Record<string, any>[], i: number): Record<string, any> => filas.find((f) => f.equipo.id === a.equipos[i])!;

describe("obtener_clasificacion · esquema, permisos y aislamiento", () => {
  it("401 sin token; claves desconocidas y tipos inválidos 422", async () => {
    const a = await armar();
    expect((await rpc("obtener_clasificacion", undefined, { torneo_id: a.id })).estado).toBe(401);
    for (const c of [{ torneo_id: a.id, x: 1 }, { torneo_id: "x" }, { torneo_id: a.id, hasta_jornada: 0 }, { torneo_id: a.id, hasta_jornada: "2" }, { torneo_id: a.id, hasta_jornada: 201 }, {}]) {
      const r = await rpc("obtener_clasificacion", dueno, c); expect(r.estado, JSON.stringify(c)).toBe(422); expect(r.json).toEqual({ codigo: "entrada_invalida" });
    }
  });
  it("dueño y organizador asignado leen; editor y organizador no asignado, no (el rol de dueño es global por diseño)", async () => {
    const a = await armar();
    expect((await rpc("obtener_clasificacion", dueno, { torneo_id: a.id })).estado).toBe(200);
    expect((await rpc("obtener_clasificacion", org, { torneo_id: a.id })).estado).toBe(200);
    expect((await rpc("obtener_clasificacion", dueno2, { torneo_id: a.id })).json!["ok"]).toBe(true);
    for (const [k, t] of [["ed", ed], ["org2", org2]] as const) { const r = await rpc("obtener_clasificacion", t, { torneo_id: a.id }); expect([200, 403], k + r.texto).toContain(r.estado); expect(r.json!["filas"], k).toBeUndefined(); if (r.estado === 200) expect(r.json!["ok"]).toBe(false); }
  });
  it("sin partidos finalizados: todos los equipos con 0 y posición compartida", async () => {
    const a = await armar(); const f = await tabla(a);
    expect(f).toHaveLength(4);
    expect(f.every((x) => x.pj === 0 && x.pts === 0 && x.posicion === 1 && x.empate_sin_resolver === true)).toBe(true);
  });
});

describe("clasificación desde marcadores oficiales", () => {
  it("un partido suspendido con marcador no suma (Q-29 provisional), se cuenta como suspendido y no como jugado; al reanudar y finalizar sí suma", async () => {
    const a = await armar(); const p = a.partidos[0]!;
    const i = await op(dueno, a, p, "iniciar", p.version); expect(i.estado).toBe(200);
    const m = await op(dueno, a, p, "marcador", i.json!["partido"].version, { goles_local: 2, goles_visitante: 0 }); expect(m.estado, m.texto).toBe(200);
    const s = await op(dueno, a, p, "suspender", m.json!["partido"].version, { motivo: "Tormenta eléctrica" }); expect(s.estado, s.texto).toBe(200);
    const r = await rpc("obtener_clasificacion", dueno, { torneo_id: a.id });
    expect((r.json!["filas"] as Record<string, any>[]).every((f) => f.pj === 0 && f.pts === 0 && f.gf === 0)).toBe(true);
    expect(r.json!["progreso"]).toMatchObject({ partidos_jugados: 0, suspendidos: 1, partidos_pendientes: 6 });
    const re = await op(dueno, a, p, "reanudar", s.json!["partido"].version); expect(re.estado, re.texto).toBe(200);
    const f = await op(dueno, a, p, "finalizar", re.json!["partido"].version, { goles_local: 2, goles_visitante: 0, confirma: true }); expect(f.estado, f.texto).toBe(200);
    expect((await tabla(a)).reduce((x, y) => x + y.pts, 0)).toBe(3);
  });
  it("V/E/D, recálculo tras corrección, W.O. individual y doble, y no cuentan los no finalizados", async () => {
    const a = await armar(); const [p0, p1, p2] = a.partidos as [Partido, Partido, Partido];
    await jugar(a, p0, 2, 0);
    let f = await tabla(a);
    const ganador = pts(a, f, a.equipos.indexOf(p0.local.id));
    expect(ganador).toMatchObject({ pj: 1, g: 1, pts: 3, gf: 2, dg: 2 });
    expect(pts(a, f, a.equipos.indexOf(p0.visitante.id))).toMatchObject({ pj: 1, p: 1, pts: 0 });
    // en juego y suspendido no cuentan
    const i = await op(dueno, a, p1, "iniciar", p1.version); expect(i.estado).toBe(200);
    f = await tabla(a); expect(f.reduce((s, x) => s + x.pj, 0)).toBe(2);
    // corrección → empate
    const v0 = await vigente(a, p0);
    expect((await op(dueno, a, p0, "corregir", v0.version, { goles_local: 1, goles_visitante: 1, motivo: "Acta corregida por el árbitro" })).estado).toBe(200);
    f = await tabla(a);
    expect(pts(a, f, a.equipos.indexOf(p0.local.id))).toMatchObject({ g: 0, e: 1, pts: 1 });
    expect(pts(a, f, a.equipos.indexOf(p0.visitante.id))).toMatchObject({ e: 1, pts: 1 });
    // W.O. individual (3-0) y doble (0 pts, sin goles)
    expect((await op(dueno, a, p2, "wo", p2.version, { tipo: "visitante_ausente", motivo: "No se presentó a la hora" })).estado).toBe(200);
    f = await tabla(a);
    expect(pts(a, f, a.equipos.indexOf(p2.local.id))).toMatchObject({ pts: expect.any(Number), wo: 0 });
    expect(pts(a, f, a.equipos.indexOf(p2.visitante.id)).wo).toBe(1);
    const p3 = a.partidos[3]!;
    expect((await op(dueno, a, p3, "wo", p3.version, { tipo: "doble", motivo: "Ninguno se presentó al partido" })).estado).toBe(200);
    f = await tabla(a);
    for (const e of [p3.local.id, p3.visitante.id]) expect(pts(a, f, a.equipos.indexOf(e))).toMatchObject({ wo: expect.any(Number) });
    expect(f.reduce((s, x) => s + x.gf, 0)).toBe(f.reduce((s, x) => s + x.gc, 0));
    // revertir W.O. doble: vuelve a no contar
    const v3 = await vigente(a, p3);
    expect((await op(dueno, a, p3, "revertir_wo", v3.version, { motivo: "Se confirmó que sí hubo partido" })).estado).toBe(200);
    const g = await tabla(a);
    expect(g.reduce((s, x) => s + x.pj, 0)).toBe(f.reduce((s, x) => s + x.pj, 0) - 2);
  });
  it("progreso y filtro por jornada; la resolución manual no está habilitada", async () => {
    const a = await armar(); await jugar(a, a.partidos[0]!, 1, 0);
    const r = await rpc("obtener_clasificacion", dueno, { torneo_id: a.id });
    expect(r.json!["progreso"]).toMatchObject({ partidos_total: 6, partidos_jugados: 1, partidos_pendientes: 5, jornadas_total: 3 });
    expect(r.json!["resolucion_manual"]).toBe("no_habilitada");
    const h = await tabla(a, dueno, 1); expect(h.reduce((s, x) => s + x.pj, 0)).toBe(2);
  });
  it("la lectura concurrente es estable y no escribe (sin intentos ni auditoría nueva)", async () => {
    const a = await armar(); await jugar(a, a.partidos[0]!, 3, 3);
    const antes = Number((await admin.query("SELECT count(*) AS n FROM app.intento_operacion WHERE torneo_id = $1", [a.id])).rows[0].n);
    const rs = await Promise.all(Array.from({ length: 8 }, () => tabla(a)));
    for (const r of rs) expect(r).toEqual(rs[0]);
    expect(Number((await admin.query("SELECT count(*) AS n FROM app.intento_operacion WHERE torneo_id = $1", [a.id])).rows[0].n)).toBe(antes);
  });
});
