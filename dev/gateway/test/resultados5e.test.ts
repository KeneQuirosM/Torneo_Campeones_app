// 5E-1 · Resultados en línea contra PostgreSQL real (base torneo_test_gw, datos sintéticos): esquemas cerrados, ciclo completo, idempotencia
// (secuencial y simultánea), concurrencia por versión, rollback sin cambios parciales, P-A (rechazos que sobreviven), RT-14, matriz de roles,
// W.O. individual y doble, corrección, historial, inicio irreversible y aislamiento entre torneos.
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
let dueno: string, dueno2: string, org: string, org2: string, ed1: string, ed2: string, ed3: string;
beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
  dueno = await entrar("dueno_5e"); dueno2 = await entrar("dueno2_5e"); org = await entrar("organizador_5e"); org2 = await entrar("organizador2_5e");
  ed1 = await entrar("editor_5e"); ed2 = await entrar("editor2_5e"); ed3 = await entrar("editor3_5e");
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

interface Partido { id: string; local: { id: string }; visitante: { id: string }; estado: string; version: number; goles_local: number | null; goles_visitante: number | null }
interface Armado { id: string; equipos: string[]; partidos: Partido[] }
/** Torneo con 4 equipos, calendario manual confirmado y editores de torneo (rol_torneo por la vía administrativa de prueba: el alta de roles es de 5C). */
async function armar(opciones: { delegadoDe?: { usuario: string; equipo: number }[]; reglamento?: { ganador: number; perdedor: number } } = {}): Promise<Armado> {
  const t = await rpc("crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: `Liga ${randomUUID().slice(0, 8)}`, temporada: "2026", vueltas: 1 });
  const id = t.json!["resultado"].torneo.id as string;
  const equipos: string[] = [];
  for (let i = 0; i < 4; i++) {
    const e = await rpc("inscribir_equipo", dueno, { torneo_id: id, nombre: `Equipo ${LETRAS[i]} ${id.slice(0, 4)}`, abreviatura: `E${LETRAS[i]}${LETRAS[(i * 3) % 16]}`, color_principal: "#0A2358", color_secundario: "#FFFFFF" });
    expect(e.estado, `equipo ${i}`).toBe(200);
    equipos.push(e.json!["equipo"].id as string);
  }
  if (opciones.reglamento) {
    const r = await rpc("crear_version_reglamento", dueno, { torneo_id: id, version_base: 1, criterios: ["puntos", "resolucion_manual"], wo_activo: true, wo_marcador_ganador: opciones.reglamento.ganador, wo_marcador_perdedor: opciones.reglamento.perdedor, motivo: "sintético" });
    expect(r.estado).toBe(200);
  }
  for (const k of ["organizador_5e", "organizador2_5e"]) expect((await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: usuario(k).id, motivo: "sintético" })).estado).toBe(200);
  const d = usuario("dueno_5e").id;
  for (const k of ["editor_5e", "editor2_5e", "editor3_5e"]) {
    await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1,$2,'editor','dueno',$3,'sintético')", [id, usuario(k).id, d]);
  }
  const c = await rpc("confirmar_calendario", dueno, { torneo_id: id, modo: "manual", orden: equipos });
  expect(c.estado, c.texto).toBe(200);
  // Los delegados se dan DESPUÉS de generar el calendario: con conflicto (RT-14) ni el dueño podría generarlo.
  for (const x of opciones.delegadoDe ?? []) {
    await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES ($1,$2,'delegado',$3,'dueno',$4,'sintético')", [id, usuario(x.usuario).id, equipos[x.equipo], usuario(x.usuario === "dueno_5e" ? "dueno2_5e" : "dueno_5e").id]);
  }
  return { id, equipos, partidos: await partidos(id) };
}
async function partidos(id: string): Promise<Partido[]> {
  const v = await rpc("obtener_resultados", dueno, { torneo_id: id });
  expect(v.estado, v.texto).toBe(200);
  return (v.json!["jornadas"] as { partidos: Partido[] }[]).flatMap((j) => j.partidos);
}
const op = (token: string, a: Armado, p: Partido | string, operacion: string, version: number, datos?: Record<string, unknown>, clave: string = randomUUID()): Promise<Resp> =>
  rpc("operar_partido", token, { torneo_id: a.id, partido_id: typeof p === "string" ? p : p.id, operacion, version_base: version, clave_idempotencia: clave, ...(datos ? { datos } : {}) });
const fila = async (id: string) => (await admin.query("SELECT estado, goles_local, goles_visitante, wo_tipo, version FROM app.partido WHERE id = $1", [id])).rows[0] as { estado: string; goles_local: number | null; goles_visitante: number | null; wo_tipo: string | null; version: number };
const n = async (sql: string, args: unknown[]): Promise<number> => Number((await admin.query(sql, args)).rows[0].n);
const historial = (p: string) => n("SELECT count(*) AS n FROM app.historial_resultado WHERE partido_id = $1", [p]);
const auditoria = (accion: string, torneo: string) => n("SELECT count(*) AS n FROM app.auditoria WHERE accion = $1 AND torneo_id = $2", [accion, torneo]);
const inicios = (torneo: string) => n("SELECT count(*) AS n FROM app.inicio_torneo WHERE torneo_id = $1", [torneo]);
const intentos = async (torneo: string) =>
  (await admin.query<{ operacion: string; resultado: string | null; motivo: string | null; codigo: string | null }>(
    "SELECT i.operacion, r.resultado, r.motivo, r.codigo FROM app.intento_operacion i LEFT JOIN app.resultado_intento r ON r.intento_id = i.id WHERE i.torneo_id = $1 ORDER BY i.creado_en", [torneo])).rows;

describe("esquemas cerrados y autenticación", () => {
  it("sin token 401; claves, operaciones, tipos y rangos inválidos 422 sin tocar la base", async () => {
    const a = await armar();
    const p = a.partidos[0]!;
    for (const r of ["obtener_resultados", "mis_partidos", "historial_partido", "operar_partido"]) expect((await rpc(r, undefined, {})).estado, r).toBe(401);
    const base_ = { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: 1, clave_idempotencia: randomUUID() };
    for (const cuerpo of [
      { ...base_, estado: "finalizado" },                                   // el cliente no impone el estado
      { ...base_, operacion: "jugar" }, { ...base_, operacion: undefined },
      { ...base_, version_base: 0 }, { ...base_, version_base: 1.5 }, { ...base_, version_base: "1" },
      { ...base_, clave_idempotencia: "no-es-uuid" }, { ...base_, clave_idempotencia: undefined },
      { ...base_, partido_id: "x" }, { ...base_, torneo_id: undefined },
      { ...base_, datos: [] }, { ...base_, datos: { goles_local: 1 } },       // iniciar no admite datos
      { ...base_, operacion: "marcador", datos: { goles_local: 100, goles_visitante: 0 } },
      { ...base_, operacion: "marcador", datos: { goles_local: -1, goles_visitante: 0 } },
      { ...base_, operacion: "marcador", datos: { goles_local: 1.2, goles_visitante: 0 } },
      { ...base_, operacion: "marcador", datos: { goles_local: "1", goles_visitante: 0 } },
      { ...base_, operacion: "finalizar", datos: { confirma: "si" } },
      { ...base_, operacion: "wo", datos: { tipo: "ambos", motivo: "motivo suficiente" } },
      { ...base_, operacion: "wo", datos: { tipo: "doble", motivo: "x".repeat(201) } },
      { ...base_, operacion: "wo", datos: { tipo: "doble", motivo: "motivo suficiente", goles_local: 5, goles_visitante: 0 } },   // el cliente no impone el marcador del W.O.
    ]) {
      const r = await rpc("operar_partido", dueno, cuerpo);
      expect(r.estado, JSON.stringify(cuerpo)).toBe(422); expect(r.json).toEqual({ codigo: "entrada_invalida" });
    }
    expect((await rpc("obtener_resultados", dueno, { torneo_id: a.id, extra: 1 })).estado).toBe(422);
    expect((await rpc("historial_partido", dueno, { torneo_id: a.id })).estado).toBe(422);
    expect((await rpc("mis_partidos", ed1, { torneo_id: a.id })).estado).toBe(422);
    expect(await historial(p.id)).toBe(0);
    expect((await fila(p.id)).estado).toBe("programado");
    expect((await intentos(a.id)).filter((i) => i.operacion.startsWith("partido.") && i.operacion !== "partido.ajustar")).toHaveLength(0);   // el esquema se valida antes de abrir intentos
  });
});

describe("ciclo completo, historial y auditoría", () => {
  it("iniciar → marcador → suspender → reanudar → finalizar (confirmación) → corregir; cada paso con versión, historial y auditoría", async () => {
    const a = await armar();
    const p = a.partidos[0]!;
    expect(await inicios(a.id)).toBe(0);                                    // generar el calendario no inicia el torneo
    const v0 = (await rpc("obtener_resultados", org, { torneo_id: a.id })).json!;
    expect(v0["torneo_iniciado"]).toBe(false); expect(v0["resumen"]).toMatchObject({ total: 6, programados: 6 });
    const i = await op(org, a, p, "iniciar", 1);
    expect(i.estado, i.texto).toBe(200);
    expect(i.json!["partido"]).toMatchObject({ estado: "en_juego", goles_local: 0, goles_visitante: 0, version: 2 });
    expect(i.json).toMatchObject({ inicio_registrado: true, torneo_iniciado: true, repetida: false });
    expect(await inicios(a.id)).toBe(1);
    expect((await op(org, a, p, "marcador", 2, { goles_local: 1, goles_visitante: 0 })).json!["partido"].version).toBe(3);
    expect((await op(org, a, p, "suspender", 3, { motivo: "Tormenta eléctrica" })).json!["partido"].estado).toBe("suspendido");
    expect((await op(org, a, p, "marcador", 4, { goles_local: 2, goles_visitante: 0 })).estado).toBe(409);       // suspendido: sin cambios de marcador
    expect((await op(org, a, p, "reanudar", 4)).json!["partido"].estado).toBe("en_juego");
    const sin = await op(org, a, p, "finalizar", 5, { goles_local: 2, goles_visitante: 1 });
    expect(sin.estado).toBe(409); expect(sin.json).toEqual({ codigo: "confirmacion_requerida" });
    expect((await fila(p.id)).estado).toBe("en_juego");
    const f = await op(org, a, p, "finalizar", 5, { goles_local: 2, goles_visitante: 1, confirma: true });
    expect(f.json!["partido"]).toMatchObject({ estado: "finalizado", goles_local: 2, goles_visitante: 1, version: 6 });
    const corto = await op(org, a, p, "corregir", 6, { goles_local: 2, goles_visitante: 2, motivo: "corto" });
    expect(corto.estado).toBe(422); expect(corto.json).toEqual({ codigo: "motivo_obligatorio" });
    const c = await op(org, a, p, "corregir", 6, { goles_local: 2, goles_visitante: 2, motivo: "Gol anulado por error de acta" });
    expect(c.json!["partido"]).toMatchObject({ estado: "finalizado", goles_local: 2, goles_visitante: 2, version: 7 });
    expect(await historial(p.id)).toBe(6);
    const h = (await rpc("historial_partido", org, { torneo_id: a.id, partido_id: p.id })).json!["items"] as Record<string, any>[];
    expect(h.map((x) => x["operacion"])).toEqual(["corregir", "finalizar", "reanudar", "suspender", "marcador", "iniciar"]);
    expect(h[0]).toMatchObject({ goles_local_antes: 2, goles_visitante_antes: 1, goles_local_despues: 2, goles_visitante_despues: 2, motivo: "Gol anulado por error de acta", rol_actor: "organizador", origen: "en_linea", actor: usuario("organizador_5e").correo });
    for (const [accion, esperado] of [["partido.iniciado", 1], ["partido.marcador_registrado", 1], ["partido.suspendido", 1], ["partido.reanudado", 1], ["partido.finalizado", 1], ["resultado.corregido", 1], ["torneo.iniciado", 1]] as const) {
      expect(await auditoria(accion, a.id), accion).toBe(esperado);
    }
    expect((await rpc("obtener_resultados", org, { torneo_id: a.id })).json!["resumen"]).toMatchObject({ finalizados: 1, programados: 5 });
    // Auditoría y respuestas sin datos personales ni secretos.
    const aud = JSON.stringify((await admin.query("SELECT antes, despues FROM app.auditoria WHERE torneo_id = $1 AND accion LIKE 'partido.%'", [a.id])).rows);
    expect(aud).not.toMatch(/@ejemplo\.invalid|contrasena|secreto|token/i);
    // Todos los intentos exitosos quedaron cerrados como ejecutados; ninguno huérfano.
    const it = (await intentos(a.id)).filter((x) => x.operacion.startsWith("partido.") && x.operacion !== "partido.ajustar");
    expect(it.filter((x) => x.resultado === null)).toHaveLength(0);
    expect(it.filter((x) => x.resultado === "ejecutada")).toHaveLength(6);   // iniciar, marcador, suspender, reanudar, finalizar y corregir
    expect(it.filter((x) => x.resultado === "fallida")).toHaveLength(3);     // marcador suspendido, finalizar sin confirmar y corrección con motivo corto
  });
});

describe("idempotencia y concurrencia", () => {
  it("la misma operación 1, 2 y 10 veces (secuencial) produce un efecto, un registro de historial y una auditoría", async () => {
    const a = await armar();
    const p = a.partidos[1]!;
    const clave = randomUUID();
    const primera = await op(org, a, p, "iniciar", 1, undefined, clave);
    expect(primera.json!["repetida"]).toBe(false);
    for (let k = 0; k < 9; k++) {
      const r = await op(org, a, p, "iniciar", 1, undefined, clave);
      expect(r.estado).toBe(200); expect(r.json!["repetida"]).toBe(true);
      expect({ ...r.json, repetida: false }).toEqual(primera.json);
    }
    expect(await historial(p.id)).toBe(1); expect(await auditoria("partido.iniciado", a.id)).toBe(1);
    expect((await fila(p.id)).version).toBe(2);
    const otra = await op(org, a, p, "marcador", 2, { goles_local: 1, goles_visitante: 0 }, clave);   // misma clave, otra solicitud
    expect(otra.estado).toBe(409); expect(otra.json).toEqual({ codigo: "clave_idempotencia_reutilizada" });
    expect((await op(org2, a, p, "iniciar", 1, undefined, clave)).estado).toBe(409);                // la clave es por usuario: org2 usa su propia clave y ve una versión nueva
  });
  it("diez envíos SIMULTÁNEOS con la misma clave producen exactamente un efecto", async () => {
    const a = await armar();
    const p = a.partidos[2]!;
    const clave = randomUUID();
    const rs = await Promise.all(Array.from({ length: 10 }, () => op(org, a, p, "iniciar", 1, undefined, clave)));
    expect(rs.map((r) => r.estado)).toEqual(Array(10).fill(200));
    expect(rs.filter((r) => r.json!["repetida"] === false)).toHaveLength(1);
    expect(await historial(p.id)).toBe(1); expect(await auditoria("partido.iniciado", a.id)).toBe(1); expect(await inicios(a.id)).toBe(1);
    expect((await fila(p.id)).version).toBe(2);
    expect((await intentos(a.id)).filter((x) => x.resultado === null)).toHaveLength(0);
  });
  it("dos sesiones sobre la misma versión: una gana, la otra recibe conflicto y no se sobrescribe nada", async () => {
    const a = await armar();
    const p = a.partidos[3]!;
    expect((await op(org, a, p, "iniciar", 1)).estado).toBe(200);
    const [r1, r2] = await Promise.all([
      op(org, a, p, "marcador", 2, { goles_local: 3, goles_visitante: 0 }),
      op(org2, a, p, "marcador", 2, { goles_local: 0, goles_visitante: 4 }),
    ]);
    const estados = [r1.estado, r2.estado].sort();
    expect(estados).toEqual([200, 409]);
    const perdedor = r1.estado === 409 ? r1 : r2;
    expect(perdedor.json!["codigo"]).toBe("version_desactualizada");
    expect(perdedor.json!["version_vigente"]).toBe(3);                    // RD-RES-04: la respuesta lleva la versión vigente (la de quien ganó)
    const f = await fila(p.id);
    expect(f.version).toBe(3);
    expect([f.goles_local, f.goles_visitante]).toEqual(r1.estado === 200 ? [3, 0] : [0, 4]);
    expect(await historial(p.id)).toBe(2);
    expect(await auditoria("partido.marcador_registrado", a.id)).toBe(1);
  });
  it("veinte claves distintas simultáneas sobre la misma versión: exactamente una prospera", async () => {
    const a = await armar();
    const p = a.partidos[4]!;
    const rs = await Promise.all(Array.from({ length: 20 }, () => op(org, a, p, "iniciar", 1)));
    expect(rs.filter((r) => r.estado === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.estado === 409).every((r) => r.json!["codigo"] === "version_desactualizada" || r.json!["codigo"] === "transicion_no_permitida")).toBe(true);
    expect(await historial(p.id)).toBe(1);
    expect((await intentos(a.id)).filter((x) => x.resultado === null)).toHaveLength(0);
  });
});

describe("rollback sin cambios parciales y rechazos que sobreviven (P-A)", () => {
  it("una operación rechazada no deja estado, historial, inicio ni auditoría; el rechazo queda registrado en una unidad independiente", async () => {
    const a = await armar();
    const p = a.partidos[0]!;
    // Transición inválida, versión vieja, marcador inválido y confirmación faltante: nada cambia.
    for (const [operacion, version, datos] of [["finalizar", 1, { confirma: true }], ["marcador", 1, { goles_local: 1, goles_visitante: 0 }], ["reanudar", 1, undefined], ["corregir", 1, { goles_local: 1, goles_visitante: 0, motivo: "motivo suficientemente largo" }], ["iniciar", 7, undefined]] as const) {
      const r = await op(org, a, p, operacion, version, datos as Record<string, unknown> | undefined);
      expect([409, 422]).toContain(r.estado);
    }
    expect(await fila(p.id)).toMatchObject({ estado: "programado", goles_local: null, version: 1 });
    expect(await historial(p.id)).toBe(0); expect(await inicios(a.id)).toBe(0); expect(await auditoria("partido.iniciado", a.id)).toBe(0);
    const it = (await intentos(a.id)).filter((x) => x.operacion.startsWith("partido.") && x.operacion !== "partido.ajustar");
    expect(it).toHaveLength(5);
    expect(it.every((x) => x.resultado === "fallida")).toBe(true);          // cada rechazo quedó registrado aunque la operación se revirtió
  });
  it("un rechazo por permiso o conflicto persiste como 'denegada' con evento de seguridad; sin intentos huérfanos", async () => {
    const a = await armar({ delegadoDe: [{ usuario: "organizador2_5e", equipo: 0 }] });
    const propio = a.partidos.find((p) => p.local.id === a.equipos[0] || p.visitante.id === a.equipos[0])!;
    const ajeno = a.partidos.find((p) => p.local.id !== a.equipos[0] && p.visitante.id !== a.equipos[0])!;
    const eventos0 = await n("SELECT count(*) AS n FROM app.evento_seguridad", []);
    const r = await op(org2, a, propio, "iniciar", 1);
    expect(r.estado).toBe(403); expect(r.json).toEqual({ codigo: "conflicto_interes", motivo: "rt14" });
    expect(await fila(propio.id)).toMatchObject({ estado: "programado", version: 1 });
    const it = (await intentos(a.id)).filter((x) => x.operacion === "partido.iniciar");
    expect(it).toHaveLength(1); expect(it[0]).toMatchObject({ resultado: "denegada", codigo: "conflicto_interes" });
    expect(await auditoria("conflicto.rechazado", a.id)).toBe(1);
    expect(await n("SELECT count(*) AS n FROM app.evento_seguridad", [])).toBeGreaterThan(eventos0);
    const hu = await rpc("intentos_sin_resultado", org, { torneo_id: a.id });
    expect(hu.estado).toBe(404);                                             // la verificación no es una ruta de la pasarela; se comprueba por SQL
    expect(await n("SELECT count(*) AS n FROM app.intento_operacion i WHERE i.torneo_id = $1 AND NOT EXISTS (SELECT 1 FROM app.resultado_intento r WHERE r.intento_id = i.id)", [a.id])).toBe(0);
    // Sobre un partido ajeno al equipo en conflicto, la misma persona sí opera.
    expect((await op(org2, a, ajeno, "iniciar", 1)).estado).toBe(200);
  });
});

describe("RT-14 y matriz de roles", () => {
  it("el dueño también queda restringido por su equipo; el conflicto histórico persiste; se evalúa por efecto sobre los dos equipos del partido", async () => {
    const a = await armar({ delegadoDe: [{ usuario: "dueno_5e", equipo: 1 }] });
    const propio = a.partidos.find((p) => p.local.id === a.equipos[1] || p.visitante.id === a.equipos[1])!;
    const r = await op(dueno, a, propio, "wo", 1, { tipo: "doble", motivo: "ninguno de los dos se presentó" });
    expect(r.estado).toBe(403); expect(r.json!["codigo"]).toBe("conflicto_interes");
    expect((await fila(propio.id)).estado).toBe("programado");
    // Revocar el rol de delegado no levanta la restricción (Q-45 C; RF-ACC-17 sin implementar).
    await admin.query("UPDATE app.rol_torneo SET estado='revocada', hasta=now(), revocado_por=$1, motivo_revocacion='sintético' WHERE torneo_id=$2 AND usuario_id=$1 AND rol='delegado'", [usuario("dueno_5e").id, a.id]);
    expect((await op(dueno, a, propio, "iniciar", 1)).estado).toBe(403);
    // La vista no ofrece acciones sobre esos partidos.
    const v = (await rpc("obtener_resultados", dueno, { torneo_id: a.id })).json!;
    expect(v["conflicto"]).toMatchObject({ puede_ejecutar: false });
    const pv = (await partidos(a.id)).find((p) => p.id === propio.id) as unknown as { acciones: string[] };
    expect(pv.acciones).toEqual([]);
    // Otro dueño sin conflicto sí opera.
    expect((await op(dueno2, a, propio, "iniciar", 1)).estado).toBe(200);
  });
  it("editor asignado: solo sus partidos y sus transiciones; sin W.O., reversión ni corrección; sin vista administrativa", async () => {
    const a = await armar({ delegadoDe: [{ usuario: "editor3_5e", equipo: 2 }] });
    const [p1, p2, p3] = a.partidos as [Partido, Partido, Partido];
    expect((await rpc("asignar_editor", dueno, { torneo_id: a.id, partido_id: p1.id, editor_id: usuario("editor_5e").id })).estado).toBe(200);
    expect((await rpc("asignar_editor", dueno, { torneo_id: a.id, partido_id: p2.id, editor_id: usuario("editor2_5e").id })).estado).toBe(200);
    const mis = (await rpc("mis_partidos", ed1)).json!["items"] as { torneo: { id: string }; partido: Partido; acciones: string[] }[];
    expect(mis.map((m) => m.partido.id)).toEqual([p1.id]); expect(mis[0]!.acciones).toEqual(["iniciar", "finalizar"]);
    expect(((await rpc("mis_partidos", ed3)).json!["items"] as unknown[])).toHaveLength(0);
    expect((await rpc("obtener_resultados", ed1, { torneo_id: a.id })).estado).toBe(403);
    expect((await op(ed1, a, p2, "iniciar", 1)).estado).toBe(403);                   // partido de otro editor
    expect((await op(ed1, a, p3, "iniciar", 1)).estado).toBe(403);                   // partido sin asignar
    expect((await op(ed3, a, p1, "iniciar", 1)).estado).toBe(403);                   // editor del torneo sin asignación
    const noWo = await op(ed1, a, p1, "wo", 1, { tipo: "doble", motivo: "motivo suficientemente largo" });
    expect(noWo.estado).toBe(403); expect(noWo.json).toEqual({ codigo: "acceso_denegado", motivo: "sin_permiso" });
    expect((await op(ed1, a, p1, "iniciar", 1)).json!["partido"].estado).toBe("en_juego");
    expect((await op(ed1, a, p1, "marcador", 2, { goles_local: 1, goles_visitante: 0 })).estado).toBe(200);
    expect((await op(ed1, a, p1, "suspender", 3)).estado).toBe(200);
    expect((await op(ed1, a, p1, "finalizar", 4, { goles_local: 1, goles_visitante: 0, confirma: true })).estado).toBe(409);   // suspendido → finalizado no habilitada
    expect((await op(ed1, a, p1, "reanudar", 4)).estado).toBe(200);
    expect((await op(ed1, a, p1, "finalizar", 5, { goles_local: 1, goles_visitante: 0, confirma: true })).json!["partido"].estado).toBe("finalizado");
    const corr = await op(ed1, a, p1, "corregir", 6, { goles_local: 2, goles_visitante: 0, motivo: "corrección no autorizada" });
    expect(corr.estado).toBe(403);
    expect((await op(ed1, a, p1, "iniciar", 6)).estado).toBe(409);                   // finalizado no se reabre en 5E-1
    expect((await fila(p1.id))).toMatchObject({ estado: "finalizado", goles_local: 1, version: 6 });
    // Historial: el editor ve los cambios de su partido sin la identidad de los actores; no ve el de otros.
    const h = (await rpc("historial_partido", ed1, { torneo_id: a.id, partido_id: p1.id })).json!["items"] as Record<string, any>[];
    expect(h).toHaveLength(5); expect(h.every((x) => x["actor"] === null && x["rol_actor"] === "editor")).toBe(true);
    expect((await rpc("historial_partido", ed1, { torneo_id: a.id, partido_id: p2.id })).estado).toBe(403);
    expect(await auditoria("partido.finalizado", a.id)).toBe(1);
    // Un editor con conflicto histórico (delegado de un equipo del partido) es denegado aunque esté asignado.
    const pc = a.partidos.find((p) => (p.local.id === a.equipos[2] || p.visitante.id === a.equipos[2]) && ![p1.id, p2.id].includes(p.id))!;
    expect((await rpc("asignar_editor", dueno, { torneo_id: a.id, partido_id: pc.id, editor_id: usuario("editor3_5e").id })).estado).toBe(409);   // RT-05 en la asignación
    await admin.query("INSERT INTO app.asignacion_editor_partido (torneo_id, partido_id, editor_id, asignado_por) VALUES ($1,$2,$3,$4)", [a.id, pc.id, usuario("editor3_5e").id, usuario("dueno_5e").id]);
    const rc = await op(ed3, a, pc, "iniciar", 1);
    expect(rc.estado).toBe(403); expect(rc.json!["codigo"]).toBe("conflicto_interes");
    expect(await auditoria("conflicto.rechazado", a.id)).toBe(1);                 // el rechazo del editor también se audita
  });
});

describe("W.O. individual y doble, reversión e inicio irreversible", () => {
  it("W.O. con el marcador del reglamento (configurable), doble 0-0, motivo obligatorio, sin eventos de jugador y reversible con motivo", async () => {
    const a = await armar({ reglamento: { ganador: 5, perdedor: 1 } });
    const [p1, p2, p3] = a.partidos as [Partido, Partido, Partido];
    expect((await op(org, a, p1, "wo", 1, { tipo: "local_ausente" })).json).toEqual({ codigo: "motivo_obligatorio" });
    const w1 = await op(org, a, p1, "wo", 1, { tipo: "local_ausente", motivo: "El equipo local no se presentó" });
    expect(w1.json!["partido"]).toMatchObject({ estado: "wo", wo_tipo: "local_ausente", goles_local: 1, goles_visitante: 5 });   // el marcador lo fija el reglamento (5-1)
    expect(w1.json!["inicio_registrado"]).toBe(true);
    const w2 = await op(org, a, p2, "wo", 1, { tipo: "visitante_ausente", motivo: "El visitante no se presentó" });
    expect(w2.json!["partido"]).toMatchObject({ goles_local: 5, goles_visitante: 1 });
    const w3 = await op(dueno2, a, p3, "wo", 1, { tipo: "doble", motivo: "Ningún equipo se presentó" });
    expect(w3.json!["partido"]).toMatchObject({ estado: "wo", wo_tipo: "doble", goles_local: 0, goles_visitante: 0 });
    expect(w3.json!["inicio_registrado"]).toBe(false);
    expect((await op(org, a, p1, "iniciar", 2)).estado).toBe(409);
    expect((await op(org, a, p1, "marcador", 2, { goles_local: 1, goles_visitante: 0 })).estado).toBe(409);
    expect((await op(org, a, p1, "revertir_wo", 2, { motivo: "corto" })).json).toEqual({ codigo: "motivo_obligatorio" });
    const rev = await op(org, a, p1, "revertir_wo", 2, { motivo: "Declarado por error del árbitro" });
    expect(rev.json!["partido"]).toMatchObject({ estado: "programado", wo_tipo: null, goles_local: null, goles_visitante: null, version: 3 });
    expect(await historial(p1.id)).toBe(2);
    expect(await auditoria("partido.wo_declarado", a.id)).toBe(3); expect(await auditoria("partido.wo_revertido", a.id)).toBe(1);
    expect(await n("SELECT count(*) AS n FROM app.historial_resultado WHERE torneo_id = $1 AND operacion IN ('wo','revertir_wo') AND motivo IS NULL", [a.id])).toBe(0);
    // W.O. solo desde programado.
    expect((await op(org, a, p1, "iniciar", 3)).estado).toBe(200);
    expect((await op(org, a, p1, "wo", 4, { tipo: "doble", motivo: "ya empezó y está en juego" })).estado).toBe(409);
  });
  it("revertir el único W.O. no deshace el inicio del torneo; la regeneración del calendario sigue bloqueada", async () => {
    const a = await armar();
    const p = a.partidos[0]!;
    expect((await op(org, a, p, "wo", 1, { tipo: "doble", motivo: "Ningún equipo se presentó" })).json!["inicio_registrado"]).toBe(true);
    expect((await op(org, a, p, "revertir_wo", 2, { motivo: "Se declaró por error en el acta" })).json!["partido"].estado).toBe("programado");
    expect(await inicios(a.id)).toBe(1);
    expect((await rpc("obtener_resultados", org, { torneo_id: a.id })).json).toMatchObject({ torneo_iniciado: true, resumen: { programados: 6 } });
    const ctx = (await rpc("contexto_calendario", dueno, { torneo_id: a.id })).json!;
    expect(ctx["consecuencias"].todos_programados).toBe(false);
    const regenerar = await rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "sorteo", semilla: 7, regenerar: true, acepta: true, motivo: "intento de regeneración tras el inicio" });
    expect(regenerar.estado).toBe(409);
    expect(await admin.query("SELECT count(*)::int AS n FROM app.calendario WHERE torneo_id = $1", [a.id]).then((r) => r.rows[0].n)).toBe(1);
    // El reglamento tampoco se edita tras el inicio (RD-REG-02).
    const reg = await rpc("crear_version_reglamento", dueno, { torneo_id: a.id, version_base: 1, criterios: ["puntos", "resolucion_manual"], wo_activo: true, wo_marcador_ganador: 4, wo_marcador_perdedor: 0, motivo: "x" });
    expect(reg.estado).toBe(409);
  });
  it("W.O. deshabilitado por el reglamento: rechazado; un torneo no afecta el inicio de otro", async () => {
    const a = await armar();
    const b = await armar();
    const r = await rpc("crear_version_reglamento", dueno, { torneo_id: a.id, version_base: 1, criterios: ["puntos", "resolucion_manual"], wo_activo: false, wo_marcador_ganador: 3, wo_marcador_perdedor: 0, motivo: "sin W.O." });
    expect(r.estado, r.texto).toBe(200);
    const w = await op(org, a, a.partidos[0]!, "wo", 1, { tipo: "doble", motivo: "Ningún equipo se presentó" });
    expect(w.estado).toBe(409); expect(w.json).toEqual({ codigo: "wo_no_habilitado" });
    expect((await op(org, b, b.partidos[0]!, "iniciar", 1)).estado).toBe(200);
    expect(await inicios(a.id)).toBe(0); expect(await inicios(b.id)).toBe(1);
  });
});

describe("RD-RES-04: conflicto de versión con la versión vigente", () => {
  it("409 con versión vigente y estado actual autorizado; el resultado confirmado se conserva y no se filtra nada interno", async () => {
    const a = await armar();
    const p = a.partidos[0]!;
    expect((await op(org, a, p, "iniciar", 1)).estado).toBe(200);
    expect((await op(org, a, p, "marcador", 2, { goles_local: 2, goles_visitante: 1 })).estado).toBe(200);
    // org2 sigue con la versión 2 (la que vio antes) e intenta pisar el marcador ya confirmado.
    const antes = await historial(p.id);
    const r = await op(org2, a, p, "marcador", 2, { goles_local: 9, goles_visitante: 9 });
    expect(r.estado).toBe(409);
    expect(r.json!["codigo"]).toBe("version_desactualizada");
    expect(r.json!["version_vigente"]).toBe(3);
    const v = r.json!["partido"] as Record<string, unknown>;
    expect(v["id"]).toBe(p.id);
    expect(v["version"]).toBe(3);
    expect(v["estado"]).toBe("en_juego");
    expect([v["goles_local"], v["goles_visitante"]]).toEqual([2, 1]);
    expect(Object.keys(r.json!).sort()).toEqual(["codigo", "partido", "version_vigente"]);
    expect(Object.keys(v).sort()).toEqual(["estado", "fecha", "goles_local", "goles_visitante", "hora", "id", "jornada", "jornada_id", "local", "sede", "version", "visitante", "vuelta", "wo_tipo"]);
    expect(r.texto).not.toMatch(/@|correo|editor|SELECT|constraint|violates|TC4|torneo_id/i);   // sin datos personales ni detalle SQL
    // Nada se sobrescribió ni se registró como éxito.
    const f = await fila(p.id);
    expect([f.version, f.goles_local, f.goles_visitante]).toEqual([3, 2, 1]);
    expect(await historial(p.id)).toBe(antes);
    // La recuperación: reintentar con la versión vigente que devolvió el conflicto funciona.
    const ok = await op(org2, a, p, "marcador", r.json!["version_vigente"] as number, { goles_local: 2, goles_visitante: 2 });
    expect(ok.estado).toBe(200);
    expect((await fila(p.id)).goles_visitante).toBe(2);
    // El rechazo quedó registrado como fallida en P-A (no huérfano).
    const fallidas = (await intentos(a.id)).filter((i) => i.resultado === "fallida");
    expect(fallidas.length).toBeGreaterThanOrEqual(1);
    expect((await intentos(a.id)).filter((i) => i.resultado === null)).toHaveLength(0);
  });
  it("la idempotencia sigue primero: repetir la solicitud ya aplicada devuelve la respuesta original, no un conflicto", async () => {
    const a = await armar();
    const p = a.partidos[1]!;
    const clave = randomUUID();
    const r1 = await op(org, a, p, "iniciar", 1, undefined, clave);
    const r2 = await op(org, a, p, "iniciar", 1, undefined, clave);
    expect(r1.estado).toBe(200); expect(r2.estado).toBe(200); expect(r2.json!["repetida"]).toBe(true);
    const r3 = await op(org, a, p, "iniciar", 1);   // clave nueva con versión vieja: conflicto con versión vigente
    expect(r3.estado).toBe(409); expect(r3.json!["version_vigente"]).toBe(2);
  });
  it("sin autorización o en un torneo ajeno no se devuelve ningún dato del partido", async () => {
    const a = await armar();
    const p = a.partidos[2]!;
    expect((await op(org, a, p, "iniciar", 1)).estado).toBe(200);
    // Editor del torneo sin asignación a este partido: la autorización falla ANTES que la versión.
    const sinAsignar = await op(ed3, a, p, "marcador", 1, { goles_local: 1, goles_visitante: 0 });
    expect(sinAsignar.estado).toBe(403);
    expect(sinAsignar.json).not.toHaveProperty("partido"); expect(sinAsignar.json).not.toHaveProperty("version_vigente");
    // Torneo ajeno (sin rol): 403 sin datos aunque la versión sea errónea.
    const t = await rpc("crear_torneo", dueno2, { clave_idempotencia: randomUUID(), nombre: `Liga ${randomUUID().slice(0, 8)}`, temporada: "2026", vueltas: 1 });
    const idAjeno = t.json!["resultado"].torneo.id as string;
    const ajeno = await rpc("operar_partido", org, { torneo_id: idAjeno, partido_id: p.id, operacion: "iniciar", version_base: 1, clave_idempotencia: randomUUID() });
    expect(ajeno.estado).toBe(403);
    expect(ajeno.texto).not.toMatch(/partido|version_vigente|estado/);
    // Partido de otro torneo con el torneo propio: 422, sin datos.
    const otro = await armar();
    const cruz = await op(org, a, otro.partidos[0]!, "iniciar", 99);
    expect(cruz.estado).toBe(422); expect(cruz.json).toEqual({ codigo: "entrada_invalida" });
    expect((await fila(otro.partidos[0]!.id)).estado).toBe("programado");
  });
  it("el editor asignado recibe el estado vigente sin el correo de otros editores", async () => {
    const a = await armar();
    const p = a.partidos[0]!;
    await admin.query("INSERT INTO app.asignacion_editor_partido (torneo_id, partido_id, editor_id, asignado_por) VALUES ($1,$2,$3,$4)", [a.id, p.id, usuario("editor_5e").id, usuario("dueno_5e").id]);
    expect((await op(org, a, p, "iniciar", 1)).estado).toBe(200);
    const r = await op(ed1, a, p, "iniciar", 1);
    expect(r.estado).toBe(409);
    expect(r.json!["version_vigente"]).toBe(2);
    expect(r.texto).not.toMatch(/@|correo/i);
  });
});

describe("aislamiento entre torneos", () => {
  it("un partido de otro torneo no se alcanza con el torneo propio; el organizador solo ve y opera sus torneos", async () => {
    const a = await armar();
    const ajeno = await armar();
    const t = await rpc("crear_torneo", dueno2, { clave_idempotencia: randomUUID(), nombre: `Liga ${randomUUID().slice(0, 8)}`, temporada: "2026", vueltas: 1 });
    const idAjeno = t.json!["resultado"].torneo.id as string;
    expect((await rpc("obtener_resultados", org, { torneo_id: idAjeno })).estado).toBe(403);
    const cruz = await rpc("operar_partido", org, { torneo_id: a.id, partido_id: ajeno.partidos[0]!.id, operacion: "iniciar", version_base: 1, clave_idempotencia: randomUUID() });
    expect(cruz.estado).toBe(422);
    expect((await rpc("historial_partido", org, { torneo_id: a.id, partido_id: ajeno.partidos[0]!.id })).estado).toBe(422);
    expect((await fila(ajeno.partidos[0]!.id)).estado).toBe("programado");
    expect(await historial(ajeno.partidos[0]!.id)).toBe(0);
  });
});
