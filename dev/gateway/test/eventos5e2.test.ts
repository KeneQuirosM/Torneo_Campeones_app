// 5E-2 (incremento 2) · Eventos y reconciliación marcador–eventos contra PostgreSQL real (base torneo_test_gw, datos sintéticos): esquemas cerrados,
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
const LETRAS = "ABCDEFGHIJKLMNOP";
let dueno: string, org: string, org2: string, del1: string, ed: string, ed2: string;
beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
  dueno = await entrar("dueno_ev5e2"); org = await entrar("organizador_ev5e2"); org2 = await entrar("organizador2_ev5e2");
  del1 = await entrar("delegado_5e2"); ed = await entrar("editor_5e2"); ed2 = await entrar("delegado3_5e2");
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

interface Partido { id: string; local: { id: string }; visitante: { id: string }; estado: string; version: number; goles_local: number | null; goles_visitante: number | null; reconciliacion: Record<string, any> | null }
interface Armado { id: string; equipos: string[]; jugadores: string[][]; partidos: Partido[] }
/** Torneo con 4 equipos y 2 jugadores por equipo (dorsales 1 y 2), calendario manual. org es delegado del equipo 3 (RT-14). editor_5e2 es editor del torneo. */
async function armar(): Promise<Armado> {
  const t = await rpc("crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: `Liga ${randomUUID().slice(0, 8)}`, temporada: "2026", vueltas: 1 });
  const id = t.json!["resultado"].torneo.id as string;
  const equipos: string[] = [];
  for (let i = 0; i < 4; i++) {
    const e = await rpc("inscribir_equipo", dueno, { torneo_id: id, nombre: `Equipo ${LETRAS[i]} ${id.slice(0, 4)}`, abreviatura: `E${LETRAS[i]}${LETRAS[(i * 3) % 16]}`, color_principal: "#0A2358", color_secundario: "#FFFFFF" });
    expect(e.estado, `equipo ${i}`).toBe(200);
    equipos.push(e.json!["equipo"].id as string);
  }
  for (const k of ["organizador_ev5e2", "organizador2_ev5e2"]) expect((await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: usuario(k).id, motivo: "sintético" })).estado).toBe(200);
  const d = usuario("dueno_ev5e2").id;
  await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1,$2,'editor','dueno',$3,'sintético')", [id, usuario("editor_5e2").id, d]);
  const c = await rpc("confirmar_calendario", dueno, { torneo_id: id, modo: "manual", orden: equipos });
  expect(c.estado, c.texto).toBe(200);
  await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES ($1,$2,'delegado',$3,'dueno',$4,'sintético')", [id, usuario("organizador_ev5e2").id, equipos[3], d]);
  const jugadores: string[][] = [];
  for (let i = 0; i < 4; i++) {
    jugadores.push([]);
    for (const [k, nombre] of [[1, "Uno"], [2, "Dos"]] as const) {
      const r = await rpc("operar_jugador", dueno, { torneo_id: id, inscripcion_id: equipos[i], operacion: "alta", clave_idempotencia: randomUUID(), datos: { nombre: `Jug${LETRAS[i]}${nombre}`, apellidos: `Apellido${LETRAS[i]}${k}`, es_menor: false, dorsal: k } });
      expect(r.estado, r.texto).toBe(200);
      jugadores[i]!.push(r.json!["jugador_id"] as string);
    }
  }
  return { id, equipos, jugadores, partidos: await partidos(id) };
}
async function partidos(id: string): Promise<Partido[]> {
  const v = await rpc("obtener_resultados", dueno, { torneo_id: id });
  expect(v.estado, v.texto).toBe(200);
  return (v.json!["jornadas"] as { partidos: Partido[] }[]).flatMap((j) => j.partidos);
}
const partidoDe = async (a: Armado, p: Partido): Promise<Partido> => (await partidos(a.id)).find((x) => x.id === p.id)!;
const opP = (token: string, a: Armado, p: Partido | string, operacion: string, version: number, datos?: Record<string, unknown>, clave: string = randomUUID()): Promise<Resp> =>
  rpc("operar_partido", token, { torneo_id: a.id, partido_id: typeof p === "string" ? p : p.id, operacion, version_base: version, clave_idempotencia: clave, ...(datos ? { datos } : {}) });
const ev = (token: string, a: Armado, p: Partido | string, operacion: string, version: number, datos?: Record<string, unknown>, clave: string = randomUUID()): Promise<Resp> =>
  rpc("operar_evento", token, { torneo_id: a.id, partido_id: typeof p === "string" ? p : p.id, operacion, version_base: version, clave_idempotencia: clave, ...(datos ? { datos } : {}) });
const n = async (sql: string, args: unknown[]): Promise<number> => Number((await admin.query(sql, args)).rows[0].n);
const activos = (p: string) => n("SELECT count(*) AS n FROM app.evento_partido WHERE partido_id = $1 AND estado = 'activo'", [p]);
const intentos = async (torneo: string) =>
  (await admin.query<{ operacion: string; resultado: string | null; codigo: string | null }>(
    "SELECT i.operacion, r.resultado, r.codigo FROM app.intento_operacion i LEFT JOIN app.resultado_intento r ON r.intento_id = i.id WHERE i.torneo_id = $1 ORDER BY i.creado_en", [torneo])).rows;
/** Partido 0 (equipos 0 y 1) iniciado por el dueño: devuelve su versión vigente. */
async function enJuego(a: Armado, p: Partido = a.partidos[0]!): Promise<number> {
  const i = await opP(dueno, a, p, "iniciar", p.version);
  expect(i.estado, i.texto).toBe(200);
  return i.json!["partido"].version as number;
}
const eqIdx = (a: Armado, p: Partido): [number, number] => [a.equipos.indexOf(p.local.id), a.equipos.indexOf(p.visitante.id)];

describe("esquemas cerrados y autenticación", () => {
  it("sin token 401; claves, tipos, modos, minutos y listas inválidas 422 sin abrir intentos", async () => {
    const a = await armar(); const p = a.partidos[0]!;
    for (const r of ["listar_eventos", "operar_evento"]) expect((await rpc(r, undefined, {})).estado, r).toBe(401);
    const j = a.jugadores[0]![0]!;
    const b = { torneo_id: a.id, partido_id: p.id, operacion: "registrar", version_base: 2, clave_idempotencia: randomUUID(), datos: { tipo: "gol", jugador_id: j, modo: "nuevo" } };
    for (const cuerpo of [
      { ...b, operacion: "borrar" }, { ...b, version_base: 0 }, { ...b, clave_idempotencia: "x" }, { ...b, estado: "en_juego" },
      { ...b, datos: { ...b.datos, tipo: "penal" } }, { ...b, datos: { ...b.datos, modo: "auto" } }, { ...b, datos: { ...b.datos, minuto: 151 } }, { ...b, datos: { ...b.datos, minuto: -1 } },
      { ...b, datos: { ...b.datos, minuto: "5" } }, { ...b, datos: { ...b.datos, jugador_id: "x" } }, { ...b, datos: { ...b.datos, nombre: "Pepe" } }, { ...b, datos: { ...b.datos, goles_local: 3 } },
      { ...b, operacion: "anular", datos: { evento_id: randomUUID(), efecto: "borrar", motivo: "Motivo suficiente" } }, { ...b, operacion: "anular", datos: { evento_id: "x", motivo: "Motivo suficiente" } },
      { ...b, operacion: "corregir", datos: { goles_local: 100, goles_visitante: 0, motivo: "Motivo suficiente" } },
      { ...b, operacion: "corregir", datos: { goles_local: 1, goles_visitante: 0, motivo: "Motivo suficiente", anular: "x" } },
      { ...b, operacion: "corregir", datos: { goles_local: 1, goles_visitante: 0, motivo: "Motivo suficiente", nuevos: [{ tipo: "gol", jugador_id: j, extra: 1 }] } },
      { ...b, operacion: "corregir", datos: { goles_local: 1, goles_visitante: 0, motivo: "Motivo suficiente", anular: Array.from({ length: 21 }, () => randomUUID()) } },
    ]) {
      const r = await rpc("operar_evento", dueno, cuerpo);
      expect(r.estado, JSON.stringify(cuerpo).slice(0, 120)).toBe(422); expect(r.json).toEqual({ codigo: "entrada_invalida" });
    }
    expect((await rpc("listar_eventos", dueno, { torneo_id: a.id })).estado).toBe(422);
    expect(await n("SELECT count(*) AS n FROM app.evento_partido WHERE torneo_id = $1", [a.id])).toBe(0);
    expect((await intentos(a.id)).filter((i) => i.operacion.startsWith("partido.evento_"))).toHaveLength(0);
  });
});

describe("contratos marcador–eventos (B3) y estados (B4)", () => {
  it("gol nuevo, atribución de un gol sin autor, autogol al rival, anulación y reconciliación visible; sin doble conteo", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l, v] = eqIdx(a, p);
    const [lj1, lj2] = a.jugadores[l]! as [string, string]; const [vj1] = a.jugadores[v]! as [string];
    let ver = await enJuego(a, p);
    // 1) gol nuevo: marcador +1 y un evento
    const g = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: lj1, minuto: 10, modo: "nuevo" });
    expect(g.estado, g.texto).toBe(200);
    expect(g.json!["partido"]).toMatchObject({ goles_local: 1, goles_visitante: 0, version: ver + 1, reconciliacion: { eventos_local: 1, sin_autor_local: 0, consistente: true } });
    ver = g.json!["partido"].version;
    const eg = g.json!["evento_id"] as string;
    // 2) modo obligatorio en goles: nada se suma solo
    const sinModo = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: lj1 });
    expect(sinModo.estado).toBe(422); expect(sinModo.json).toEqual({ codigo: "modo_obligatorio" });
    // marcador manual 3-0 → 2 goles sin autor derivados; atribuir uno no cambia el marcador
    const m = await opP(dueno, a, p, "marcador", ver, { goles_local: 3, goles_visitante: 0 });
    expect(m.json!["partido"].reconciliacion).toMatchObject({ sin_autor_local: 2, consistente: false });
    ver = m.json!["partido"].version;
    const at = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: lj2, modo: "atribuir" });
    expect(at.json!["partido"]).toMatchObject({ goles_local: 3, reconciliacion: { eventos_local: 2, sin_autor_local: 1 } });
    ver = at.json!["partido"].version;
    // 3) autogol de un jugador local → suma al visitante
    const au = await ev(dueno, a, p, "registrar", ver, { tipo: "autogol", jugador_id: lj2, modo: "nuevo" });
    expect(au.json!["partido"]).toMatchObject({ goles_local: 3, goles_visitante: 1, reconciliacion: { eventos_visitante: 1, sin_autor_visitante: 0 } });
    ver = au.json!["partido"].version;
    // atribuir sin goles sin autor del visitante → 409
    const nada = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: vj1, modo: "atribuir" });
    expect(nada.estado).toBe(409); expect(nada.json).toEqual({ codigo: "sin_gol_sin_autor" });
    // 4) anular con efecto explícito
    const sinEfecto = await ev(dueno, a, p, "anular", ver, { evento_id: eg, motivo: "Motivo suficiente" });
    expect(sinEfecto.estado).toBe(422); expect(sinEfecto.json).toEqual({ codigo: "efecto_obligatorio" });
    const sinMotivo = await ev(dueno, a, p, "anular", ver, { evento_id: eg, efecto: "conservar" });
    expect(sinMotivo.estado).toBe(422); expect(sinMotivo.json).toEqual({ codigo: "motivo_obligatorio" });
    expect((await ev(dueno, a, p, "anular", ver, { evento_id: eg, efecto: "conservar", motivo: "corto" })).json).toEqual({ codigo: "motivo_obligatorio" });
    const cons = await ev(dueno, a, p, "anular", ver, { evento_id: eg, efecto: "conservar", motivo: "Autor equivocado" });
    expect(cons.json!["partido"]).toMatchObject({ goles_local: 3, reconciliacion: { eventos_local: 1, sin_autor_local: 2 } });
    ver = cons.json!["partido"].version;
    const dos = await ev(dueno, a, p, "anular", ver, { evento_id: eg, efecto: "restar", motivo: "Motivo suficiente" });
    expect(dos.estado).toBe(409); expect(dos.json).toEqual({ codigo: "evento_ya_anulado" });
    // 5) Q-30 B: el marcador manual puede quedar por debajo de los goles atribuidos (exceso de eventos, solo se advierte)
    const bajo = await opP(dueno, a, p, "marcador", ver, { goles_local: 0, goles_visitante: 0 });
    expect(bajo.estado, bajo.texto).toBe(200);
    expect(bajo.json!["partido"].reconciliacion).toMatchObject({ eventos_local: 1, sin_autor_local: 0, exceso_eventos_local: 1, consistente: false });
    const atr = await ev(dueno, a, p, "registrar", bajo.json!["partido"].version, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "atribuir" });
    expect(atr.estado).toBe(409); expect(atr.json).toEqual({ codigo: "sin_gol_sin_autor" });            // no quedan goles sin autor
    const resto = await opP(dueno, a, p, "marcador", bajo.json!["partido"].version, { goles_local: 3, goles_visitante: 0 });
    expect(resto.estado, resto.texto).toBe(200); ver = resto.json!["partido"].version;
    // la lectura administrativa muestra nombres y la diferencia
    const lista = await rpc("listar_eventos", dueno, { torneo_id: a.id, partido_id: p.id });
    expect(lista.estado, lista.texto).toBe(200);
    expect(lista.json!["partido"].reconciliacion).toMatchObject({ sin_autor_local: 2, sin_autor_visitante: 0 });
    expect((lista.json!["eventos"] as any[]).map((x) => x.estado).sort()).toEqual(["activo", "activo", "anulado"]);
    expect(lista.json!["jugadores"][0]).toHaveProperty("nombre");
    // B2: finalizar con diferencia está permitido con confirmación y la diferencia sigue visible; no hay jugadores ficticios
    const fin = await opP(dueno, a, p, "finalizar", ver, { confirma: true });
    expect(fin.estado, fin.texto).toBe(200);
    expect(fin.json!["partido"]).toMatchObject({ estado: "finalizado", goles_local: 3, reconciliacion: { sin_autor_local: 2, consistente: false } });
    expect(await activos(p.id)).toBe(2);
    expect(await n("SELECT count(*) AS n FROM app.evento_partido WHERE partido_id = $1 AND jugador_id IS NULL", [p.id])).toBe(0);
  });
  it("Q-30 B: finalizar con eventos excedentes se permite con advertencia; «restar» no deja negativos; el 409 trae la versión vigente", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l] = eqIdx(a, p);
    let ver = await enJuego(a, p);
    const g = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" });
    expect(g.estado, g.texto).toBe(200); ver = g.json!["partido"].version;
    const bajo = await opP(dueno, a, p, "marcador", ver, { goles_local: 0, goles_visitante: 0 });
    expect(bajo.estado, bajo.texto).toBe(200); const vBajo = bajo.json!["partido"].version;
    const neg = await ev(dueno, a, p, "anular", vBajo, { evento_id: g.json!["evento_id"], efecto: "restar", motivo: "Motivo suficiente" });
    expect(neg.estado).toBe(409); expect(neg.json).toEqual({ codigo: "marcador_negativo" });
    expect((await partidoDe(a, p)).version).toBe(vBajo);                                               // el rechazo no consumió versión
    const viejo = await opP(dueno, a, p, "finalizar", ver, { confirma: true });
    expect(viejo.estado).toBe(409); expect(viejo.json).toMatchObject({ codigo: "version_desactualizada", version_vigente: vBajo });
    const fin = await opP(dueno, a, p, "finalizar", vBajo, { confirma: true });
    expect(fin.estado, fin.texto).toBe(200);                                                           // no se bloquea por la diferencia
    expect(fin.json!["partido"]).toMatchObject({ estado: "finalizado", goles_local: 0, goles_visitante: 0, reconciliacion: { eventos_local: 1, exceso_eventos_local: 1, sin_autor_local: 0, consistente: false } });
  });
  it("máximo 99: un gol nuevo con 99 y el autogol que acreditaría el 100 se rechazan; atribuir sigue siendo válido", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l, v] = eqIdx(a, p);
    let ver = await enJuego(a, p);
    ver = (await opP(dueno, a, p, "marcador", ver, { goles_local: 99, goles_visitante: 0 })).json!["partido"].version;
    const r1 = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" });
    expect(r1.estado).toBe(409); expect(r1.json).toEqual({ codigo: "marcador_maximo" });
    const r2 = await ev(dueno, a, p, "registrar", ver, { tipo: "autogol", jugador_id: a.jugadores[v]![0], modo: "nuevo" });
    expect(r2.estado).toBe(409); expect(r2.json).toEqual({ codigo: "marcador_maximo" });
    expect((await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "atribuir" })).estado).toBe(200);
    expect((await partidoDe(a, p)).goles_local).toBe(99);
  });
  it("solo en juego: programado, suspendido, finalizado y wo rechazan registrar y anular; el 409 no deja efectos", async () => {
    const a = await armar(); const [p0, , p2] = a.partidos as [Partido, Partido, Partido];
    const [l] = eqIdx(a, p0); const j = a.jugadores[l]![0]!;
    const prog = await ev(dueno, a, p0, "registrar", 1, { tipo: "amarilla", jugador_id: j });
    expect(prog.estado).toBe(409); expect(prog.json).toEqual({ codigo: "partido_no_admite_eventos" });
    let ver = await enJuego(a, p0);
    const r = await ev(dueno, a, p0, "registrar", ver, { tipo: "gol", jugador_id: j, modo: "nuevo" });
    ver = r.json!["partido"].version; const idEv = r.json!["evento_id"] as string;
    ver = (await opP(dueno, a, p0, "suspender", ver)).json!["partido"].version;
    for (const cuerpo of [["registrar", { tipo: "amarilla", jugador_id: j }], ["anular", { evento_id: idEv, efecto: "restar" }]] as const) {
      const s = await ev(dueno, a, p0, cuerpo[0], ver, cuerpo[1] as Record<string, unknown>);
      expect(s.estado, cuerpo[0]).toBe(409); expect(s.json).toEqual({ codigo: "partido_no_admite_eventos" });
    }
    ver = (await opP(dueno, a, p0, "reanudar", ver)).json!["partido"].version;
    ver = (await opP(dueno, a, p0, "finalizar", ver, { confirma: true })).json!["partido"].version;
    expect((await ev(dueno, a, p0, "registrar", ver, { tipo: "amarilla", jugador_id: j })).json).toEqual({ codigo: "partido_no_admite_eventos" });
    expect((await ev(dueno, a, p0, "anular", ver, { evento_id: idEv, efecto: "restar" })).json).toEqual({ codigo: "partido_no_admite_eventos" });
    expect(await activos(p0.id)).toBe(1);
    // W.O. (el reglamento de prueba lo habilita por omisión): sin eventos y exento de reconciliación
    const w = await opP(dueno, a, p2, "wo", p2.version, { tipo: "doble", motivo: "Ninguno se presentó" });
    if (w.estado === 200) {
      const e2 = await ev(dueno, a, p2, "registrar", w.json!["partido"].version, { tipo: "amarilla", jugador_id: a.jugadores[eqIdx(a, p2)[0]]![0] });
      expect(e2.estado).toBe(409); expect(e2.json).toEqual({ codigo: "partido_no_admite_eventos" });
      expect(w.json!["partido"].reconciliacion).toBeNull();
    }
    // jugadores no válidos
    const a2 = await armar(); const q = a2.partidos[0]!; const ver2 = await enJuego(a2, q);
    const ajenoIdx = [0, 1, 2, 3].find((i) => !eqIdx(a2, q).includes(i))!;
    const fuera = await ev(dueno, a2, q, "registrar", ver2, { tipo: "amarilla", jugador_id: a2.jugadores[ajenoIdx]![0] });
    expect(fuera.estado).toBe(422); expect(fuera.json).toEqual({ codigo: "jugador_fuera_del_partido" });
    const ajeno = await ev(dueno, a2, q, "registrar", ver2, { tipo: "amarilla", jugador_id: a.jugadores[0]![0] });   // jugador de OTRO torneo
    expect(ajeno.estado).toBe(422); expect(ajeno.json).toEqual({ codigo: "entrada_invalida" });
  });
});

describe("concurrencia e idempotencia", () => {
  it("dos goles nuevos simultáneos con la misma versión: uno gana, el otro recibe 409 con la versión vigente; el marcador sube una sola vez", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l] = eqIdx(a, p);
    const ver = await enJuego(a, p);
    const rs = await Promise.all([
      ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" }),
      ev(org2, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![1], modo: "nuevo" }),
    ]);
    expect(rs.map((r) => r.estado).sort()).toEqual([200, 409]);
    const perdedor = rs.find((r) => r.estado === 409)!;
    expect(perdedor.json).toMatchObject({ codigo: "version_desactualizada", version_vigente: ver + 1, partido: { goles_local: 1, version: ver + 1 } });
    expect(await activos(p.id)).toBe(1);
    expect((await partidoDe(a, p)).goles_local).toBe(1);
  });
  it("evento y marcador manual simultáneos con la misma versión: una sola operación gana y la reconciliación sigue coherente", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l] = eqIdx(a, p);
    const ver = await enJuego(a, p);
    const rs = await Promise.all([
      ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" }),
      opP(org2, a, p, "marcador", ver, { goles_local: 2, goles_visitante: 0 }),
    ]);
    expect(rs.map((r) => r.estado).sort()).toEqual([200, 409]);
    const x = await partidoDe(a, p);
    expect(x.reconciliacion!["sin_autor_local"]).toBe((x.goles_local ?? 0) - (await activos(p.id)));
    expect(x.reconciliacion!["sin_autor_local"]).toBeGreaterThanOrEqual(0);
  });
  it("la misma clave enviada varias veces a la vez crea un solo evento; reenvío secuencial devuelve la respuesta original; clave con otra solicitud → 409", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l] = eqIdx(a, p);
    const ver = await enJuego(a, p);
    const clave = randomUUID(); const datos = { tipo: "gol", jugador_id: a.jugadores[l]![0], minuto: 5, modo: "nuevo" };
    const rs = await Promise.all([1, 2, 3, 4].map(() => ev(dueno, a, p, "registrar", ver, datos, clave)));
    expect(rs.every((r) => r.estado === 200)).toBe(true);
    expect(await activos(p.id)).toBe(1);
    const otra = await ev(dueno, a, p, "registrar", ver, { ...datos, minuto: 6 }, clave);
    expect(otra.estado).toBe(409); expect(otra.json).toEqual({ codigo: "clave_idempotencia_reutilizada" });
    expect((await partidoDe(a, p)).goles_local).toBe(1);
  });
});

describe("corrección atómica de un finalizado", () => {
  it("marcador explícito + anular + nuevos en una operación con motivo; los rechazos no dejan cambios parciales; el historial lo registra", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l, v] = eqIdx(a, p);
    let ver = await enJuego(a, p);
    const g1 = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" }); ver = g1.json!["partido"].version;
    const g2 = await ev(dueno, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![1], modo: "nuevo" }); ver = g2.json!["partido"].version;
    ver = (await opP(dueno, a, p, "finalizar", ver, { confirma: true })).json!["partido"].version;
    const MOT = "Corrección tras revisar el acta";
    const corto = await ev(dueno, a, p, "corregir", ver, { goles_local: 1, goles_visitante: 0, motivo: "corto" });
    expect(corto.estado).toBe(422); expect(corto.json).toEqual({ codigo: "motivo_obligatorio" });
    const bajo = await ev(dueno, a, p, "corregir", ver, { goles_local: 1, goles_visitante: 0, motivo: MOT });
    expect(bajo.estado, bajo.texto).toBe(200);                                                        // Q-30 B: se permite y se informa el exceso
    expect(bajo.json!["partido"].reconciliacion).toMatchObject({ eventos_local: 2, exceso_eventos_local: 1, sin_autor_local: 0, consistente: false });
    ver = bajo.json!["partido"].version;
    const mal = await ev(dueno, a, p, "corregir", ver, { goles_local: 2, goles_visitante: 0, motivo: MOT, anular: [randomUUID()], nuevos: [{ tipo: "gol", jugador_id: a.jugadores[v]![0] }] });
    expect(mal.estado).toBe(422);
    expect(await activos(p.id)).toBe(2); expect((await partidoDe(a, p)).version).toBe(ver);          // todo o nada
    const ok = await ev(dueno, a, p, "corregir", ver, { goles_local: 1, goles_visitante: 1, motivo: MOT, anular: [g2.json!["evento_id"]], nuevos: [{ tipo: "gol", jugador_id: a.jugadores[v]![0], minuto: 70 }] });
    expect(ok.estado, ok.texto).toBe(200);
    expect(ok.json!["partido"]).toMatchObject({ estado: "finalizado", goles_local: 1, goles_visitante: 1, version: ver + 1, reconciliacion: { consistente: true } });
    expect(ok.json).toMatchObject({ eventos_anulados: 1 }); expect(ok.json!["eventos_nuevos"]).toHaveLength(1);
    expect(await n("SELECT count(*) AS n FROM app.historial_evento WHERE partido_id = $1 AND via = 'correccion' AND motivo = $2", [p.id, MOT])).toBe(2);
    expect(await n("SELECT count(*) AS n FROM app.historial_resultado WHERE partido_id = $1 AND operacion = 'corregir'", [p.id])).toBe(2);
    expect(await n("SELECT count(*) AS n FROM app.auditoria WHERE accion = 'evento.corregido' AND torneo_id = $1", [a.id])).toBe(2);
    // el editor no corrige
    const sinPermiso = await ev(ed, a, p, "corregir", ver + 1, { goles_local: 1, goles_visitante: 2, motivo: MOT });
    expect(sinPermiso.estado).toBe(403);
    const h = (await rpc("historial_partido", dueno, { torneo_id: a.id, partido_id: p.id })).json!["items"] as { operacion: string }[];
    expect(h.map((x) => x.operacion)).toContain("evento");
    expect(h[0]!.operacion).toBe("corregir");
  });
});

describe("editor asignado (vista mínima), roles, RT-14 y P-A", () => {
  it("el editor asignado registra y anula sin ver nombres; el editor ajeno y los demás roles reciben 403 registrado; RT-14 bloquea al organizador delegado de un equipo del partido", async () => {
    const a = await armar(); const p = a.partidos[0]!; const [l] = eqIdx(a, p);
    expect((await rpc("asignar_editor", dueno, { torneo_id: a.id, partido_id: p.id, editor_id: usuario("editor_5e2").id })).estado).toBe(200);
    const mis = (await rpc("mis_partidos", ed)).json!["items"] as { torneo: { id: string }; acciones: string[] }[];
    expect(mis.find((m) => m.torneo.id === a.id)!.acciones).toEqual(["iniciar", "finalizar"]);
    let ver = (await opP(ed, a, p, "iniciar", p.version)).json!["partido"].version as number;
    expect((await rpc("mis_partidos", ed)).json!["items"].find((m: any) => m.torneo.id === a.id).acciones).toEqual(["marcador", "evento", "suspender", "finalizar"]);
    const r = await ev(ed, a, p, "registrar", ver, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" });
    expect(r.estado, r.texto).toBe(200); ver = r.json!["partido"].version;
    const lista = await rpc("listar_eventos", ed, { torneo_id: a.id, partido_id: p.id });
    expect(lista.estado, lista.texto).toBe(200);
    expect(lista.texto).not.toMatch(/Jug[A-D](Uno|Dos)|Apellido[A-D]/);                       // PRV-11: solo etiqueta y dorsal
    expect(lista.json!["jugadores"][0]).not.toHaveProperty("nombre");
    expect(lista.json!["jugadores"][0]["etiqueta"]).toMatch(/^Jugador n\.º \d+ \([A-Z]+\)$/);
    expect((await ev(ed, a, p, "anular", ver, { evento_id: r.json!["evento_id"], efecto: "restar", motivo: "Motivo suficiente" })).estado).toBe(200);
    // sin permiso: editor sin asignación, delegado sin rol administrativo y organizador delegado de un equipo del partido
    const ajeno = await rpc("listar_eventos", ed2, { torneo_id: a.id, partido_id: p.id });
    expect(ajeno.estado).toBe(403);
    const p3 = a.partidos.find((x) => x.id !== p.id && eqIdx(a, x).includes(3))!;
    const v3 = await enJuego(a, p3);
    const rt = await ev(org, a, p3, "registrar", v3, { tipo: "amarilla", jugador_id: a.jugadores[eqIdx(a, p3)[0]]![0] });
    expect(rt.estado).toBe(403); expect(rt.json).toMatchObject({ codigo: "conflicto_interes" });
    expect((await ev(del1, a, p, "registrar", ver, { tipo: "amarilla", jugador_id: a.jugadores[l]![0] })).estado).toBe(403);
    expect((await ev(ed2, a, p, "registrar", ver, { tipo: "amarilla", jugador_id: a.jugadores[l]![0] })).estado).toBe(403);
    // P-A: los rechazos quedaron persistidos y ningún intento quedó huérfano
    const it = (await intentos(a.id)).filter((i) => i.operacion.startsWith("partido.evento_"));
    expect(it.filter((i) => i.resultado === "denegada").length).toBeGreaterThanOrEqual(3);
    expect(it.filter((i) => i.resultado === null)).toHaveLength(0);
    expect(await n("SELECT count(*) AS n FROM app.auditoria WHERE accion = 'conflicto.rechazado' AND torneo_id = $1", [a.id])).toBeGreaterThanOrEqual(1);
    // organizador sin conflicto opera; auditoría sin nombres
    expect((await ev(org2, a, p, "registrar", ver + 1, { tipo: "amarilla", jugador_id: a.jugadores[l]![1], minuto: 40 })).estado).toBe(200);
    const aud = JSON.stringify((await admin.query("SELECT antes, despues FROM app.auditoria WHERE torneo_id = $1 AND accion LIKE 'evento.%'", [a.id])).rows);
    expect(aud).not.toMatch(/Jug[A-D](Uno|Dos)|Apellido|@ejemplo\.invalid/);
  });
});
