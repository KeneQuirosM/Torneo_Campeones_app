// 5E-3 · Sincronización sin conexión contra PostgreSQL real (base torneo_test_gw, datos sintéticos). La cola local se prueba con la lógica de dominio
// (`@torneo/domain`: Cola + sincronizar) conectada al endpoint real `/rpc/sincronizar_lote`; la base sigue siendo la autoridad (sesión, rol,
// asignación, versión e idempotencia se validan al sincronizar). Cubre: reconexión, reenvío duplicado, dos usuarios, conflicto de versión,
// revocación antes de sincronizar, lote parcial, persistencia tras reinicio, límite/retención, aislamiento entre usuarios y regresión de rutas existentes.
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
import { AlmacenMemoria, Cola, faltaJugador, alertaSinEditor, posibleDuplicado, ErrorCola, RETENCION_DIAS, MAX_OPERACIONES, MAX_LOTE, exportarResumen, resumenAlCapturar, resumenDeCaptura, sePuedeReaplicar, venceEn, versionServidor, proyectar, sincronizar, SinConexion, SesionInvalida, type OperacionLocal, type ResultadoLote } from "../../../packages/domain/src/index.ts";

const BD = process.env["DEV_DB"] ?? "torneo_test_gw";
const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", `fixtures.${BD}.json`), "utf8")) as Fixtures;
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
const cacheTokens = new Map<string, string>();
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
let dueno: string, ed: string, ed2: string, ed3: string;
beforeAll(async () => {
  process.env["DEV_DB"] = BD;
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: BD });
  await admin.connect();
  dueno = await entrar("dueno_off5e3"); ed = await entrar("editor_off5e3"); ed2 = await entrar("editor2_off5e3"); ed3 = await entrar("editor3_off5e3");
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

interface Partido { id: string; local: { id: string }; visitante: { id: string }; estado: string; version: number; goles_local: number | null; goles_visitante: number | null }
interface Armado { id: string; equipos: string[]; jugadores: string[][]; partidos: Partido[] }
/** 4 equipos con 2 jugadores; editor_off5e3 y editor2_off5e3 son editores del torneo (asignados a partidos por cada prueba). */
async function armar(): Promise<Armado> {
  const t = await rpc("crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: `Liga ${randomUUID().slice(0, 8)}`, temporada: "2026", vueltas: 1 });
  const id = t.json!["resultado"].torneo.id as string;
  const equipos: string[] = [];
  for (let i = 0; i < 4; i++) {
    const e = await rpc("inscribir_equipo", dueno, { torneo_id: id, nombre: `Equipo ${LETRAS[i]} ${id.slice(0, 4)}`, abreviatura: `O${LETRAS[i]}${LETRAS[(i * 3) % 16]}`, color_principal: "#0A2358", color_secundario: "#FFFFFF" });
    expect(e.estado, `equipo ${i}`).toBe(200);
    equipos.push(e.json!["equipo"].id as string);
  }
  const d = usuario("dueno_off5e3").id;
  for (const k of ["editor_off5e3", "editor2_off5e3", "editor3_off5e3"]) await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1,$2,'editor','dueno',$3,'sintético')", [id, usuario(k).id, d]);
  const c = await rpc("confirmar_calendario", dueno, { torneo_id: id, modo: "manual", orden: equipos });
  expect(c.estado, c.texto).toBe(200);
  const jugadores: string[][] = [];
  for (let i = 0; i < 4; i++) {
    jugadores.push([]);
    for (const [k, nombre] of [[1, "Uno"], [2, "Dos"]] as const) {
      const r = await rpc("operar_jugador", dueno, { torneo_id: id, inscripcion_id: equipos[i], operacion: "alta", clave_idempotencia: randomUUID(), datos: { nombre: `Jug${LETRAS[i]}${nombre}`, apellidos: `Apellido${LETRAS[i]}${k}`, es_menor: false, dorsal: k } });
      expect(r.estado, r.texto).toBe(200);
      jugadores[i]!.push(r.json!["jugador_id"] as string);
    }
  }
  const v = await rpc("obtener_resultados", dueno, { torneo_id: id });
  return { id, equipos, jugadores, partidos: (v.json!["jornadas"] as { partidos: Partido[] }[]).flatMap((j) => j.partidos) };
}
const asignar = async (a: Armado, p: Partido, k: string) => { const r = await rpc("asignar_editor", dueno, { torneo_id: a.id, partido_id: p.id, editor_id: usuario(k).id }); expect(r.estado, r.texto).toBe(200); };
const vigente = async (a: Armado, p: Partido): Promise<Partido> => ((await rpc("obtener_resultados", dueno, { torneo_id: a.id })).json!["jornadas"] as { partidos: Partido[] }[]).flatMap((j) => j.partidos).find((x) => x.id === p.id)!;
const eqIdx = (a: Armado, p: Partido): [number, number] => [a.equipos.indexOf(p.local.id), a.equipos.indexOf(p.visitante.id)];

/** Dispositivo simulado: cola + conexión que puede estar caída; envía lotes al endpoint real con el token vigente. */
function dispositivo(token: string, usuarioId: string, almacen = new AlmacenMemoria()) {
  const est = { enLinea: true, token, llamadas: 0 };
  const abrir = () => Cola.abrir(almacen, usuarioId);
  const enviar = async (par: { torneo_id: string; partido_id: string }, lote: OperacionLocal[]): Promise<ResultadoLote[]> => {
    if (!est.enLinea) throw new SinConexion();
    est.llamadas++;
    const r = await rpc("sincronizar_lote", est.token, { ...par, serie: lote[0]!.serie, operaciones: lote.map((o) => ({ clave_idempotencia: o.id, secuencia: o.secuencia, tipo: o.tipo, operacion: o.operacion, version_base: o.version_base, datos: o.datos })) });
    if (r.estado === 401) throw new SesionInvalida();
    if (r.estado !== 200) throw Object.assign(new Error(`lote ${r.estado} ${r.texto}`), { estado: r.estado });
    return r.json!["resultados"] as ResultadoLote[];
  };
  return { est, almacen, abrir, sync: async (cola: Cola) => sincronizar(cola, { enviar }) };
}
const nuevo = (a: Armado, p: Partido, tipo: "partido" | "evento", operacion: string, version: number, datos: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) =>
  ({ torneo_id: a.id, partido_id: p.id, tipo, operacion, version_base: version, datos, meta });

describe("lote: esquema cerrado y autenticación", () => {
  it("sin token 401; operaciones solo-en-línea, huecos, duplicados, tamaño y claves extra → 422", async () => {
    const a = await armar(); const p = a.partidos[0]!;
    expect((await rpc("sincronizar_lote", undefined, { torneo_id: a.id, partido_id: p.id, operaciones: [] })).estado).toBe(401);
    const op = (o: Record<string, unknown>) => ({ clave_idempotencia: randomUUID(), secuencia: 1, tipo: "partido", operacion: "iniciar", version_base: 1, datos: {}, ...o });
    const SERIE = randomUUID();
    const c = (extra: Record<string, unknown>) => ({ torneo_id: a.id, partido_id: p.id, serie: SERIE, operaciones: [op({})], ...extra });
    const malos: unknown[] = [
      c({ operaciones: [] }), c({ operaciones: [op({ operacion: "wo" })] }), c({ operaciones: [op({ operacion: "corregir" })] }),
      c({ operaciones: [op({ tipo: "evento", operacion: "anular" })] }), c({ operaciones: [op({}), op({ secuencia: 3 })] }),
      c({ operaciones: [op({ clave_idempotencia: "x" })] }), c({ operaciones: [op({ extra: 1 })] }), c({ extra: 1 }),
      c({ operaciones: Array.from({ length: MAX_LOTE + 1 }, (_, i) => op({ secuencia: i + 1 })) }),
      c({ serie: "no-uuid" }), c({ serie: undefined }),
    ];
    for (const m of malos) expect((await rpc("sincronizar_lote", ed, m)).estado, JSON.stringify(m).slice(0, 90)).toBe(422);
  });
});

describe("captura sin conexión y reconexión", () => {
  it("pérdida de conexión a mitad del partido: se captura local, se sincroniza al volver y la base queda con el estado oficial", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p);
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    d.est.enLinea = false;
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    await cola.agregar(nuevo(a, p, "evento", "registrar", p.version, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo", minuto: 10 }, { lado: "local" }), randomUUID());
    await cola.agregar(nuevo(a, p, "partido", "marcador", p.version, { goles_local: 1, goles_visitante: 1 }), randomUUID());
    // Offline: nada llegó a la base; la proyección local no es oficial.
    expect((await vigente(a, p)).estado).toBe("programado");
    const proy = proyectar({ estado: "programado", goles_local: null, goles_visitante: null, version: p.version }, cola.ops);
    expect(proy).toMatchObject({ estado: "en_juego", goles_local: 1, goles_visitante: 1, hayLocal: true });
    const sinRed = await d.sync(cola);
    expect(sinRed.interrumpida).toBe("sin_conexion");
    expect(cola.pendientes()).toHaveLength(3);          // todo sigue pendiente, nada se perdió
    d.est.enLinea = true;
    const inf = await d.sync(cola);
    expect(inf).toMatchObject({ confirmadas: 3, conflictos: 0, rechazadas: 0, interrumpida: null });
    const v = await vigente(a, p);
    expect(v).toMatchObject({ estado: "en_juego", goles_local: 1, goles_visitante: 1 });
    expect(cola.resumen().confirmada).toBe(3);
    expect(cola.pendientes()).toHaveLength(0);
    // Un gol nuevo + marcador manual: el marcador del evento y el posterior manual coinciden (sin doble conteo).
    const ev = await admin.query("SELECT count(*)::int AS n FROM app.evento_partido WHERE partido_id = $1 AND estado = 'activo'", [p.id]);
    expect(ev.rows[0].n).toBe(1);
  });

  it("reenvío duplicado (mismo lote dos veces y en paralelo): sin duplicados; la base responde repetida", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p);
    const claves = [randomUUID(), randomUUID(), randomUUID()];
    const ops = [
      { clave_idempotencia: claves[0], secuencia: 1, tipo: "partido", operacion: "iniciar", version_base: p.version, datos: {} },
      { clave_idempotencia: claves[1], secuencia: 2, tipo: "evento", operacion: "registrar", version_base: p.version, datos: { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" } },
      { clave_idempotencia: claves[2], secuencia: 3, tipo: "partido", operacion: "marcador", version_base: p.version, datos: { goles_local: 2, goles_visitante: 0 } },
    ];
    const cuerpo = { torneo_id: a.id, partido_id: p.id, serie: randomUUID(), operaciones: ops };
    const [r1, r2] = await Promise.all([rpc("sincronizar_lote", ed, cuerpo), rpc("sincronizar_lote", ed, cuerpo)]);
    expect(r1.estado, r1.texto).toBe(200); expect(r2.estado, r2.texto).toBe(200);
    // Cada operación quedó confirmada en ambas respuestas (una la aplicó y la otra la repitió) o, si la concurrencia chocó, en conflicto de versión sin duplicar.
    const r3 = await rpc("sincronizar_lote", ed, cuerpo);
    expect(r3.json!["resultados"].map((x: any) => `${x.estado}:${x.codigo}`)).toEqual(["confirmada:null", "confirmada:null", "confirmada:null"]);
    expect(r3.json!["resultados"].every((x: any) => x.repetida)).toBe(true);
    const n = await admin.query("SELECT count(*)::int AS n FROM app.evento_partido WHERE partido_id = $1", [p.id]);
    expect(n.rows[0].n).toBe(1);
    expect((await vigente(a, p)).goles_local).toBe(2);
  });

  it("reanudación tras reinicio: una operación «enviando» persistida vuelve a pendiente y no duplica", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const almacen = new AlmacenMemoria();
    const d = dispositivo(ed, usuario("editor_off5e3").id, almacen);
    let cola = await d.abrir();
    const o = await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    await cola.marcarEnviando([o.id]);                    // la app se cerró a mitad de envío
    // El servidor sí lo aplicó (respuesta perdida):
    await rpc("operar_partido", ed, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: o.id });
    cola = await d.abrir();                               // «reabrir»: se relee del almacén serializado
    expect(cola.ops[0]!.estado).toBe("enviando");
    const inf = await d.sync(cola);
    expect(inf.confirmadas).toBe(1);
    expect(cola.ops[0]).toMatchObject({ estado: "confirmada" });
    expect((await admin.query("SELECT count(*)::int AS n FROM app.historial_resultado WHERE partido_id = $1 AND operacion = 'iniciar'", [p.id])).rows[0].n).toBe(1);
  });
});

describe("conflictos y permisos al sincronizar", () => {
  it("dos usuarios sobre el mismo partido: el marcador con versión vieja queda en conflicto sin sobrescribir; el evento se acepta (fila 1)", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p);
    const i = await rpc("operar_partido", ed, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: randomUUID() });
    expect(i.estado, i.texto).toBe(200);
    const v0 = i.json!["partido"].version as number;
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "evento", "registrar", v0, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" }, { lado: "local" }), randomUUID());
    // Mientras tanto, el dueño cambia el marcador (otra persona) → la versión avanza.
    const o = await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "marcador", version_base: v0, clave_idempotencia: randomUUID(), datos: { goles_local: 0, goles_visitante: 2 } });
    expect(o.estado, o.texto).toBe(200);
    const a1 = await d.sync(cola);
    expect(a1.confirmadas).toBe(1);                       // el evento se rebasó y se aceptó
    await cola.agregar(nuevo(a, p, "partido", "marcador", v0, { goles_local: 5, goles_visitante: 5 }), randomUUID());
    const a2 = await d.sync(cola);
    expect(a2.conflictos).toBe(1);
    const c = cola.porEstado("en_conflicto")[0]!;
    expect(c.codigo).toBe("version_desactualizada"); expect(c.version_servidor).toBeGreaterThan(v0);
    const v = await vigente(a, p);
    expect(v.goles_visitante).toBe(2);                    // el cambio ajeno no se sobrescribió
    expect(v.goles_local).not.toBe(5);
    // Resolución segura por una persona: reaplicar sobre la versión vigente (nunca automático).
    expect(await cola.reaplicar(c.id)).toBe(true);
    expect((await d.sync(cola)).confirmadas).toBe(1);
    expect((await vigente(a, p)).goles_local).toBe(5);
  });

  it("OFF-09: un evento aceptado sobre un cambio ajeno no arrastra al marcador siguiente; no se sobrescribe en silencio, tampoco si se perdió la respuesta", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p);
    const v0 = (await rpc("operar_partido", ed, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: randomUUID() })).json!["partido"].version as number;
    const almacen = new AlmacenMemoria();
    const d = dispositivo(ed, usuario("editor_off5e3").id, almacen); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "evento", "registrar", v0, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" }, { lado: "local" }), randomUUID());
    await cola.agregar(nuevo(a, p, "partido", "marcador", v0, { goles_local: 1, goles_visitante: 0 }), randomUUID());
    expect((await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "marcador", version_base: v0, clave_idempotencia: randomUUID(), datos: { goles_local: 0, goles_visitante: 2 } })).estado).toBe(200);
    const antes = almacen.datos;
    const comprobar = async (c: Cola): Promise<void> => {
      expect(c.ops.map((o) => [o.estado, o.codigo])).toEqual([["confirmada", null], ["en_conflicto", "version_desactualizada"]]);
      expect(await vigente(a, p)).toMatchObject({ goles_local: 1, goles_visitante: 2 });   // gol sumado sobre lo oficial; el 0-2 ajeno no se pisó
    };
    await d.sync(cola); await comprobar(cola);
    const d2 = dispositivo(ed, usuario("editor_off5e3").id, new AlmacenMemoria(antes)); const c2 = await d2.abrir();   // la respuesta se perdió: se reenvía todo
    await d2.sync(c2); await comprobar(c2);
    expect(c2.ops[1]!.meta["servidor"]).toMatchObject({ estado: "en_juego", goles_local: 1, goles_visitante: 2 });
    expect(await c2.reaplicar(c2.ops[1]!.id)).toBe(true);
    expect((await d2.sync(c2)).confirmadas).toBe(1);
    expect(await vigente(a, p)).toMatchObject({ goles_local: 1, goles_visitante: 0 });      // solo tras decidirlo la persona
  });

  it("OFF-06: un gol aplicado sobre un cambio ajeno se reconoce al reenviarlo aunque la serie no llegara a marcarse, y en envíos simultáneos; nunca se rechaza ni se duplica", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p);
    const v0 = (await rpc("operar_partido", ed, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: randomUUID() })).json!["partido"].version as number;
    const m = await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "marcador", version_base: v0, clave_idempotencia: randomUUID(), datos: { goles_local: 0, goles_visitante: 2 } });
    const v1 = m.json!["partido"].version as number;
    const goles = async () => (await admin.query("SELECT count(*)::int AS n FROM app.evento_partido WHERE partido_id = $1", [p.id])).rows[0].n as number;
    const op = (clave: string, secuencia: number, datos: Record<string, unknown>) => ({ clave_idempotencia: clave, secuencia, tipo: "evento", operacion: "registrar", version_base: v0, datos });
    const gol = { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" }, k1 = randomUUID(), serie = randomUUID();
    // La pasarela se cortó justo después de aplicar el gol con la versión vigente y antes de anotar la serie.
    expect((await rpc("operar_evento", ed, { torneo_id: a.id, partido_id: p.id, operacion: "registrar", version_base: v1, clave_idempotencia: k1, datos: gol })).estado).toBe(200);
    const lote = (operaciones: unknown[]) => ({ torneo_id: a.id, partido_id: p.id, serie, operaciones });
    for (let i = 0; i < 3; i++) {
      const r = await rpc("sincronizar_lote", ed, lote([op(k1, 1, gol)]));
      expect(r.json!["resultados"][0]).toMatchObject({ estado: "confirmada", repetida: true, cambio_ajeno: true, version_servidor: v1 + 1 });
    }
    expect(await goles()).toBe(1);
    // La misma clave con otros datos sigue sin aceptarse como si fuera la original.
    const otra = await rpc("sincronizar_lote", ed, { ...lote([op(k1, 1, { ...gol, jugador_id: a.jugadores[l]![1] })]) });
    expect(otra.json!["resultados"][0]).toMatchObject({ estado: "rechazada", codigo: "clave_idempotencia_reutilizada" });
    // Varios envíos simultáneos del mismo gol: el resultado puede requerir reintento, pero nunca es «rechazada» y hay un solo efecto.
    for (let vuelta = 0; vuelta < 6; vuelta++) {
      const k = randomUUID(), cuerpo = lote([op(k, vuelta + 2, gol)]);
      const rs = await Promise.all(Array.from({ length: 4 }, () => rpc("sincronizar_lote", ed, cuerpo)));
      for (const r of rs) if (r.estado === 200) expect(r.json!["resultados"][0].estado, r.texto).not.toBe("rechazada"); else expect(r.estado, r.texto).toBeGreaterThanOrEqual(409);
      expect((await rpc("sincronizar_lote", ed, cuerpo)).json!["resultados"][0]).toMatchObject({ estado: "confirmada", repetida: true });
      expect(await goles()).toBe(vuelta + 2);
    }
    expect(await vigente(a, p)).toMatchObject({ goles_local: 7, goles_visitante: 2 });
  });

  it("OFF-06: si se perdió la respuesta y luego la asignación, lo ya aplicado consta como confirmado y lo no aplicado se rechaza", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p);
    const almacen = new AlmacenMemoria(); const d = dispositivo(ed, usuario("editor_off5e3").id, almacen); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    await cola.agregar(nuevo(a, p, "evento", "registrar", p.version, { tipo: "gol", jugador_id: a.jugadores[l]![0], modo: "nuevo" }, { lado: "local" }), randomUUID());
    const antes = almacen.datos;
    expect((await d.sync(cola)).confirmadas).toBe(2);
    expect((await rpc("quitar_editor", dueno, { torneo_id: a.id, partido_id: p.id, motivo: "sintético" })).estado).toBe(200);
    const d2 = dispositivo(ed, usuario("editor_off5e3").id, new AlmacenMemoria(antes)); const c2 = await d2.abrir();
    await c2.agregar(nuevo(a, p, "partido", "marcador", p.version, { goles_local: 9, goles_visitante: 9 }), randomUUID());
    await d2.sync(c2);
    expect(c2.ops.map((o) => [o.estado, o.codigo])).toEqual([["confirmada", null], ["confirmada", null], ["rechazada", "acceso_denegado"]]);
    expect(await vigente(a, p)).toMatchObject({ estado: "en_juego", goles_local: 1, goles_visitante: 0 });
  });

  it("OFF-14: no se deshace una operación ya enviada cuya respuesta se perdió; al reenviarla consta una sola vez", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    const o = await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    await sincronizar(cola, { enviar: async (par, lote) => {       // el servidor la aplica, pero la respuesta no llega
      await rpc("sincronizar_lote", ed, { ...par, serie: lote[0]!.serie, operaciones: lote.map((x) => ({ clave_idempotencia: x.id, secuencia: x.secuencia, tipo: x.tipo, operacion: x.operacion, version_base: x.version_base, datos: x.datos })) });
      throw new SinConexion();
    } });
    expect(cola.ops[0]!.estado).toBe("pendiente");
    expect(await cola.deshacer(o.id)).toBe(false);
    expect((await d.sync(cola)).confirmadas).toBe(1);
    expect((await vigente(a, p)).estado).toBe("en_juego");
  });

  it("OFF-09 fila 6: jugador dado de baja → conflicto; al elegir otro se aplica una sola vez y lo capturado después continúa", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p); const [baja, otro] = a.jugadores[l]! as [string, string];
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    const g = await cola.agregar(nuevo(a, p, "evento", "registrar", p.version, { tipo: "gol", jugador_id: baja, modo: "nuevo" }, { lado: "local" }), randomUUID());
    await cola.agregar(nuevo(a, p, "partido", "marcador", p.version, { goles_local: 1, goles_visitante: 1 }), randomUUID());
    const b = await rpc("operar_jugador", dueno, { torneo_id: a.id, inscripcion_id: a.equipos[l], jugador_id: baja, operacion: "baja", version_base: 1, clave_idempotencia: randomUUID(), datos: { motivo: "Baja sintética" } });
    expect(b.estado, b.texto).toBe(200);
    await d.sync(cola);
    expect(cola.ops.map((o) => [o.estado, o.codigo])).toEqual([["confirmada", null], ["en_conflicto", "jugador_no_activo"], ["pendiente", null]]);
    expect(faltaJugador(cola.ops[1]!)).toBe(true);
    expect(await cola.cambiarJugador(g.id, baja)).toBe(false);
    expect(await cola.cambiarJugador(g.id, otro)).toBe(true);
    await d.sync(cola);
    expect(cola.ops.map((o) => o.estado)).toEqual(["confirmada", "confirmada", "confirmada"]);
    expect((await admin.query("SELECT jugador_id FROM app.evento_partido WHERE partido_id = $1", [p.id])).rows).toEqual([{ jugador_id: otro }]);
    expect(await vigente(a, p)).toMatchObject({ goles_local: 1, goles_visitante: 1 });
    expect(await cola.cambiarJugador(g.id, baja)).toBe(false);      // ya confirmada: no se toca
  });

  it("OFF-09: el cambio ajeno también se respeta entre lotes distintos, y un partido finalizado en el servidor no ofrece reaplicar", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const [l] = eqIdx(a, p);
    const v0 = (await rpc("operar_partido", ed, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: randomUUID() })).json!["partido"].version as number;
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    // Más operaciones que un lote: el marcador viaja en el segundo, detrás de otro evento.
    for (let i = 0; i < MAX_LOTE + 1; i++) await cola.agregar(nuevo(a, p, "evento", "registrar", v0, { tipo: "amarilla", jugador_id: a.jugadores[l]![0], minuto: i + 1 }), randomUUID());
    await cola.agregar(nuevo(a, p, "partido", "marcador", v0, { goles_local: 7, goles_visitante: 7 }), randomUUID());
    const m = await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "marcador", version_base: v0, clave_idempotencia: randomUUID(), datos: { goles_local: 0, goles_visitante: 2 } });
    expect(m.estado, m.texto).toBe(200);
    expect(await d.sync(cola)).toMatchObject({ confirmadas: MAX_LOTE + 1, conflictos: 1 });
    expect(await vigente(a, p)).toMatchObject({ goles_local: 0, goles_visitante: 2 });
    const c = cola.porEstado("en_conflicto")[0]!;
    expect(sePuedeReaplicar(c)).toBe(true);
    // Mientras decide, el dueño finaliza: reaplicar vuelve a chocar, muestra lo nuevo y ya no se ofrece.
    const f = await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "finalizar", version_base: (await vigente(a, p)).version, clave_idempotencia: randomUUID(), datos: { goles_local: 0, goles_visitante: 3, confirma: true } });
    expect(f.estado, f.texto).toBe(200);
    await cola.reaplicar(c.id);
    expect((await d.sync(cola)).conflictos).toBe(1);
    expect(versionServidor(cola.porEstado("en_conflicto")[0]!)).toMatchObject({ estado: "finalizado", goles_local: 0, goles_visitante: 3 });
    expect(sePuedeReaplicar(cola.porEstado("en_conflicto")[0]!)).toBe(false);
    expect(await vigente(a, p)).toMatchObject({ estado: "finalizado", goles_local: 0, goles_visitante: 3 });
  });

  it("revocación antes de sincronizar: el editor quitado queda rechazado, sin permisos antiguos, y no altera el partido", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    expect((await rpc("quitar_editor", dueno, { torneo_id: a.id, partido_id: p.id, motivo: "sintético" })).estado).toBe(200);        // desasignado mientras estaba sin conexión
    const inf = await d.sync(cola);
    expect(inf.rechazadas).toBe(1);
    expect(cola.ops[0]!.estado).toBe("rechazada");
    expect((await vigente(a, p)).estado).toBe("programado");
    // Rol de torneo revocado por completo:
    const p2 = a.partidos[1]!; await asignar(a, p2, "editor2_off5e3");
    const d2 = dispositivo(ed2, usuario("editor2_off5e3").id); const c2 = await d2.abrir();
    await c2.agregar(nuevo(a, p2, "partido", "iniciar", p2.version), randomUUID());
    await admin.query("UPDATE app.rol_torneo SET estado='revocada', hasta=now(), revocado_por=$3, motivo_revocacion='sintético' WHERE torneo_id=$1 AND usuario_id=$2 AND rol='editor'", [a.id, usuario("editor2_off5e3").id, usuario("dueno_off5e3").id]);
    expect((await d2.sync(c2)).rechazadas).toBe(1);
    expect((await vigente(a, p2)).estado).toBe("programado");
  });

  it("sesión inválida: 401, todo queda pendiente y se reanuda con una sesión válida", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const d = dispositivo("token.invalido.x", usuario("editor_off5e3").id); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    expect((await d.sync(cola)).interrumpida).toBe("sesion");
    expect(cola.ops[0]!.estado).toBe("pendiente");       // nada se pierde ni se da por confirmado
    expect((await vigente(a, p)).estado).toBe("programado");
    d.est.token = ed;
    expect((await d.sync(cola)).confirmadas).toBe(1);
  });

  it("lote parcial: el primer error bloquea el resto de ESE partido; otros partidos continúan", async () => {
    const a = await armar(); const p = a.partidos[0]!, q = a.partidos[2]!;
    await asignar(a, p, "editor_off5e3"); await asignar(a, q, "editor_off5e3");
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    await cola.agregar(nuevo(a, p, "partido", "reanudar", p.version, { motivo: "x" }), randomUUID());   // en_juego no se reanuda: la base lo rechaza
    await cola.agregar(nuevo(a, p, "partido", "suspender", p.version, { motivo: "lluvia" }), randomUUID());
    await cola.agregar(nuevo(a, q, "partido", "iniciar", q.version), randomUUID());
    const inf = await d.sync(cola);
    expect(inf.confirmadas).toBe(2); expect(inf.conflictos).toBe(1);
    const ps = cola.deUsuario(p.id).map((o) => o.estado);
    expect(ps).toEqual(["confirmada", "en_conflicto", "pendiente"]);
    expect(cola.bloqueada(cola.deUsuario(p.id)[2]!)).toBe(true);        // «bloqueada por operación anterior»
    expect(cola.lote(p.id)).toHaveLength(0);                            // no se reintenta nada de ese partido
    expect((await vigente(a, p)).estado).toBe("en_juego");              // la suspensión posterior NO se aplicó
    expect((await vigente(a, q)).estado).toBe("en_juego");              // el otro partido continuó
    // Descartar el conflicto es explícito y quita también lo posterior (OFF-25); lo confirmado se conserva.
    expect(await cola.descartar(cola.deUsuario(p.id)[1]!.id)).toBe(2);
    expect(cola.deUsuario(p.id)).toHaveLength(1);
  });
});

describe("cola local: persistencia, límites, retención y aislamiento", () => {
  it("persistencia serializada, aislamiento entre usuarios, límite, retención de 30 días y deshacer", async () => {
    const almacen = new AlmacenMemoria();
    let ahora = 1_700_000_000_000;
    const reloj = () => ahora;
    const c1 = await Cola.abrir(almacen, "u1", reloj), c2 = await Cola.abrir(almacen, "u2", reloj);
    const base = { torneo_id: randomUUID(), partido_id: randomUUID(), tipo: "partido" as const, operacion: "iniciar", version_base: 1 };
    const o1 = await c1.agregar(base, randomUUID());
    await c1.agregar({ ...base, operacion: "marcador", datos: { goles_local: 1, goles_visitante: 0 } }, randomUUID());
    expect((await Cola.abrir(almacen, "u1", reloj)).ops).toHaveLength(2);       // persiste tras «reiniciar»
    expect((await Cola.abrir(almacen, "u2", reloj)).ops).toHaveLength(0);       // aislamiento: u2 no ve nada de u1
    expect(c2.ops).toHaveLength(0);
    await c2.agregar({ ...base, partido_id: base.partido_id }, randomUUID());
    expect(c2.ops[0]!.secuencia).toBe(1);                                       // la secuencia es por usuario y partido
    await expect(c1.agregar({ ...base, operacion: "wo" }, randomUUID())).rejects.toBeInstanceOf(ErrorCola);   // OFF-01: solo operaciones permitidas
    // Deshacer: solo la última pendiente y dentro de 10 s
    expect(await c1.deshacer(o1.id)).toBe(false);                                // no es la última
    const ultima = c1.ops.at(-1)!;
    ahora += 11_000; expect(await c1.deshacer(ultima.id)).toBe(false);          // pasaron >10 s
    ahora += 0; const o3 = await c1.agregar({ ...base, operacion: "suspender", datos: { motivo: "x" } }, randomUUID());
    expect(await c1.deshacer(o3.id)).toBe(true);
    // Retención: en conflicto >30 días se elimina con constancia; avisos a 7 y 1 día
    c1.ops[1]!.estado = "en_conflicto"; await c1.aplicar([]);
    ahora += 24 * 24 * 3600_000; expect(c1.avisos().some((x) => x.nivel === 7)).toBe(true);
    ahora += 5.5 * 24 * 3600_000; expect(c1.avisos().some((x) => x.nivel === 1)).toBe(true);
    ahora += 3 * 24 * 3600_000;
    const r = await c1.depurar();
    expect(r.eliminadas).toBeGreaterThanOrEqual(1);
    expect(r.constancia.length).toBeGreaterThanOrEqual(1);
    // Límite de almacenamiento
    const c3 = await Cola.abrir(new AlmacenMemoria(), "u3", reloj);
    for (let i = 0; i < MAX_OPERACIONES; i++) await c3.agregar({ ...base, partido_id: base.partido_id, operacion: "marcador", datos: { goles_local: 0, goles_visitante: 0 } }, randomUUID());
    await expect(c3.agregar({ ...base, operacion: "marcador", datos: { goles_local: 0, goles_visitante: 0 } }, randomUUID())).rejects.toMatchObject({ codigo: "cola_llena" });
    await c1.eliminarTodo(); expect(c1.ops).toHaveLength(0); expect(c2.ops).toHaveLength(1);
  });
});

describe("regresión: las rutas en línea siguen igual", () => {
  it("operar_partido y operar_evento en línea siguen operando y rechazando como antes", async () => {
    const a = await armar(); const p = a.partidos[0]!;
    const i = await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: randomUUID() });
    expect(i.estado, i.texto).toBe(200);
    const mal = await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: 1, clave_idempotencia: randomUUID() });
    expect([409, 422]).toContain(mal.estado);
  });
});

// ===================== Cierre focalizado: secuencia entre lotes, revocación y límites =====================
const filas = async (partido: string, serie?: string, resultado?: string): Promise<number> =>
  Number((await admin.query("SELECT count(*)::int AS n FROM app.secuencia_sin_conexion WHERE partido_id = $1 AND ($2::uuid IS NULL OR serie = $2) AND ($3::text IS NULL OR resultado = $3)", [partido, serie ?? null, resultado ?? null])).rows[0].n);
const marcadorOp = (i: number) => ({ goles_local: Math.ceil(i / 2), goles_visitante: Math.floor(i / 2) });
/** Construye la cola local de un partido: iniciar + (n-1) marcadores que siempre cambian el resultado. `reanudarEn` mete una reanudación inválida (conflicto) en esa posición. */
async function colaLarga(cola: Cola, a: Armado, p: Partido, n: number, reanudarEn?: number): Promise<OperacionLocal[]> {
  const out: OperacionLocal[] = [await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID())];
  for (let i = 1; i < n; i++) {
    out.push(reanudarEn === i + 1
      ? await cola.agregar(nuevo(a, p, "partido", "reanudar", p.version, { motivo: "x" }), randomUUID())
      : await cola.agregar(nuevo(a, p, "partido", "marcador", p.version, marcadorOp(i)), randomUUID()));
  }
  return out;
}
const enLote = (ops: OperacionLocal[]) => ops.map((o) => ({ clave_idempotencia: o.id, secuencia: o.secuencia, tipo: o.tipo, operacion: o.operacion, version_base: o.version_base, datos: o.datos }));

describe("secuencia entre lotes (OFF-25, OFF-07, D4-05)", () => {
  it("más de 50 operaciones: se envían en lotes contiguos; una interrupción entre lotes se reanuda sin duplicar ni saltar", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    const ops = await colaLarga(cola, a, p, 120);
    const tamanos: number[] = [];
    let n = 0;
    const enviar = async (par: { torneo_id: string; partido_id: string }, lote: OperacionLocal[]): Promise<ResultadoLote[]> => {
      n++; if (n === 2) throw new SinConexion();                      // se corta la red entre el primer y el segundo lote
      tamanos.push(lote.length);
      const r = await rpc("sincronizar_lote", ed, { ...par, serie: lote[0]!.serie, operaciones: enLote(lote) });
      expect(r.estado, r.texto).toBe(200);
      return r.json!["resultados"] as ResultadoLote[];
    };
    const inf = await sincronizar(cola, { enviar });
    expect(inf.interrumpida).toBe("sin_conexion");
    expect(tamanos).toEqual([50]);
    expect(cola.resumen()).toMatchObject({ confirmada: 50, pendiente: 70 });
    expect(await filas(p.id, ops[0]!.serie, "aplicada")).toBe(50);
    expect((await vigente(a, p))).toMatchObject({ estado: "en_juego", goles_local: 25, goles_visitante: 24 });   // marcador de la operación 50 (i = 49)
    const fin = await sincronizar(cola, { enviar });
    expect(fin).toMatchObject({ confirmadas: 70, conflictos: 0, rechazadas: 0, interrumpida: null });
    expect(tamanos).toEqual([50, 50, 20]);
    expect(await filas(p.id, ops[0]!.serie, "aplicada")).toBe(120);
    expect((await vigente(a, p))).toMatchObject({ goles_local: 60, goles_visitante: 59 });
    const hist = await admin.query("SELECT count(*)::int AS n FROM app.historial_resultado WHERE partido_id = $1", [p.id]);
    expect(hist.rows[0].n).toBe(120);                                // una entrada de historial por operación: sin duplicados
    expect(new Set(ops.map((o) => o.serie)).size).toBe(1);
  });

  it("dos lotes del mismo partido llegan fuera de orden: el posterior no se aplica; luego se aplican en orden y los reenvíos son idempotentes", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const cola = await Cola.abrir(new AlmacenMemoria(), usuario("editor_off5e3").id); const ops = await colaLarga(cola, a, p, 100);
    const serie = ops[0]!.serie;
    const A = ops.slice(0, 50), B = ops.slice(50);
    const cuerpo = (l: OperacionLocal[], v?: number) => ({ torneo_id: a.id, partido_id: p.id, serie, operaciones: enLote(l).map((o, i) => (i === 0 && v ? { ...o, version_base: v } : o)) });
    const b1 = await rpc("sincronizar_lote", ed, cuerpo(B));
    expect(b1.estado, b1.texto).toBe(200);
    expect(b1.json!["resultados"][0]).toMatchObject({ estado: "en_conflicto", codigo: "secuencia_con_hueco" });
    expect(b1.json!["resultados"].slice(1).every((x: any) => x.estado === "bloqueada")).toBe(true);
    expect((await vigente(a, p)).estado).toBe("programado");          // nada de B se aplicó
    expect(await filas(p.id)).toBe(0);
    const a1 = await rpc("sincronizar_lote", ed, cuerpo(A));
    expect(a1.json!["resultados"].every((x: any) => x.estado === "confirmada")).toBe(true);
    const vA = a1.json!["resultados"].at(-1).partido.version as number;
    const b2 = await rpc("sincronizar_lote", ed, cuerpo(B, vA));
    expect(b2.json!["resultados"].every((x: any) => x.estado === "confirmada")).toBe(true);
    const antes = await vigente(a, p);
    const rep = await rpc("sincronizar_lote", ed, cuerpo(A));       // reenvío del primer lote tras haberse aplicado el segundo
    expect(rep.json!["resultados"].every((x: any) => x.estado === "confirmada" && x.repetida === true)).toBe(true);
    expect(await vigente(a, p)).toEqual(antes);
    expect(await filas(p.id, serie, "aplicada")).toBe(100);
  });

  it("una operación anterior en conflicto bloquea los lotes posteriores (cliente y servidor); descartar abre una serie nueva sin reutilizar secuencias", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    const ops = await colaLarga(cola, a, p, 60, 30);                   // la operación 30 es una reanudación inválida (el partido está en juego)
    const inf = await d.sync(cola);
    expect(inf).toMatchObject({ confirmadas: 29, conflictos: 1 });
    expect(cola.ops[29]!).toMatchObject({ estado: "en_conflicto", codigo: "transicion_no_permitida" });
    expect(cola.ops.slice(30).every((o) => o.estado === "pendiente" && cola.bloqueada(o))).toBe(true);
    const llamadas = d.est.llamadas;
    await d.sync(cola);                                                // reintento: el cliente no envía nada mientras haya un conflicto anterior
    expect(d.est.llamadas).toBe(llamadas);
    // Un cliente que ignora el bloqueo y manda el lote siguiente: el servidor tampoco lo aplica.
    const ya = (await vigente(a, p));
    const forzado = await rpc("sincronizar_lote", ed, { torneo_id: a.id, partido_id: p.id, serie: ops[0]!.serie, operaciones: enLote(ops.slice(50)) });
    expect(forzado.json!["resultados"][0]).toMatchObject({ estado: "en_conflicto", codigo: "secuencia_con_hueco" });
    expect(await vigente(a, p)).toEqual(ya);
    // La persona descarta el conflicto y lo posterior: lo confirmado se conserva y lo nuevo usa otra serie desde 1.
    expect(await cola.descartar(cola.ops[29]!.id)).toBe(31);
    const nueva = await cola.agregar(nuevo(a, p, "partido", "marcador", ya.version, { goles_local: 7, goles_visitante: 7 }), randomUUID());
    expect(nueva).toMatchObject({ secuencia: 1 }); expect(nueva.serie).not.toBe(ops[0]!.serie);
    expect((await d.sync(cola)).confirmadas).toBe(1);
    expect((await vigente(a, p))).toMatchObject({ goles_local: 7, goles_visitante: 7 });
  });

  it("la misma secuencia con otra clave, o la misma clave con otra secuencia, se rechaza como secuencia reutilizada", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const serie = randomUUID(); const k1 = randomUUID();
    const op = (clave: string, secuencia: number, tipo = "iniciar", datos: Record<string, unknown> = {}) => ({ clave_idempotencia: clave, secuencia, tipo: "partido", operacion: tipo, version_base: p.version, datos });
    const r1 = await rpc("sincronizar_lote", ed, { torneo_id: a.id, partido_id: p.id, serie, operaciones: [op(k1, 1)] });
    expect(r1.json!["resultados"][0].estado).toBe("confirmada");
    const r2 = await rpc("sincronizar_lote", ed, { torneo_id: a.id, partido_id: p.id, serie, operaciones: [op(randomUUID(), 1, "marcador", { goles_local: 3, goles_visitante: 3 })] });
    expect(r2.json!["resultados"][0]).toMatchObject({ estado: "en_conflicto", codigo: "secuencia_reutilizada" });
    const r3 = await rpc("sincronizar_lote", ed, { torneo_id: a.id, partido_id: p.id, serie, operaciones: [op(k1, 2)] });
    expect(r3.json!["resultados"][0]).toMatchObject({ estado: "en_conflicto", codigo: "secuencia_reutilizada" });
    expect((await vigente(a, p)).goles_local).not.toBe(3);
  });
});

describe("revocación, aislamiento y reintentos inseguros", () => {
  it("una operación rechazada no se vuelve válida al reenviarla aunque la persona recupere la asignación; lo nuevo exige una serie nueva", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    const [i1, m2] = [await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID()), await cola.agregar(nuevo(a, p, "partido", "marcador", p.version, { goles_local: 1, goles_visitante: 0 }), randomUUID())];
    expect((await rpc("quitar_editor", dueno, { torneo_id: a.id, partido_id: p.id, motivo: "sintético" })).estado).toBe(200);
    expect((await d.sync(cola)).rechazadas).toBe(1);
    expect(cola.ops.map((o) => o.estado)).toEqual(["rechazada", "pendiente"]);
    expect(cola.ops[0]!.codigo).toBe("acceso_denegado");
    await asignar(a, p, "editor_off5e3");                                // la asignación se restablece
    // Reintento «inseguro»: el cliente manipulado vuelve a mandar las mismas operaciones con las mismas claves y la misma serie.
    const re = await rpc("sincronizar_lote", ed, { torneo_id: a.id, partido_id: p.id, serie: i1.serie, operaciones: enLote([i1, m2]) });
    expect(re.json!["resultados"][0]).toMatchObject({ estado: "rechazada", codigo: "operacion_rechazada_previa" });
    expect(re.json!["resultados"][1].estado).toBe("bloqueada");
    expect((await vigente(a, p)).estado).toBe("programado");
    // «Reaplicar» no existe para una rechazada (solo para conflictos de versión).
    expect(await cola.reaplicar(cola.ops[0]!.id)).toBe(false);
    // La persona descarta y vuelve a capturar: serie nueva, autorizada hoy, se aplica.
    await cola.descartar(cola.ops[0]!.id);
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    expect((await d.sync(cola)).confirmadas).toBe(1);
    expect((await vigente(a, p)).estado).toBe("en_juego");
  });

  it("resolver un conflicto exige autorización vigente: reaplicar tras perder la asignación termina rechazado y no toca el partido", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const i = await rpc("operar_partido", ed, { torneo_id: a.id, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: randomUUID() });
    const v0 = i.json!["partido"].version as number;
    const d = dispositivo(ed, usuario("editor_off5e3").id); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "partido", "marcador", v0, { goles_local: 5, goles_visitante: 5 }), randomUUID());
    await rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion: "marcador", version_base: v0, clave_idempotencia: randomUUID(), datos: { goles_local: 0, goles_visitante: 1 } });
    expect((await d.sync(cola)).conflictos).toBe(1);
    expect((await rpc("quitar_editor", dueno, { torneo_id: a.id, partido_id: p.id, motivo: "sintético" })).estado).toBe(200);
    expect(await cola.reaplicar(cola.ops[0]!.id)).toBe(true);
    expect((await d.sync(cola)).rechazadas).toBe(1);
    expect(cola.ops[0]).toMatchObject({ estado: "rechazada", codigo: "acceso_denegado" });
    expect(await vigente(a, p)).toMatchObject({ goles_local: 0, goles_visitante: 1 });   // lo ajeno no se sobrescribió
  });

  it("una sesión revocada no puede sincronizar: 401, todo sigue pendiente y no se aplica nada", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor3_off5e3");
    const d = dispositivo(ed3, usuario("editor3_off5e3").id); const cola = await d.abrir();
    await cola.agregar(nuevo(a, p, "partido", "iniciar", p.version), randomUUID());
    expect((await post("/dev-auth/cerrar-sesion", ed3, {})).estado).toBe(204);     // la sesión se revoca en el servidor
    expect((await d.sync(cola)).interrumpida).toBe("sesion");
    expect(cola.ops[0]!.estado).toBe("pendiente");
    expect((await vigente(a, p)).estado).toBe("programado");
    expect(await filas(p.id)).toBe(0);
  });

  it("aislamiento: la secuencia registrada de un usuario no afecta a otro, y otro usuario no puede aplicar la cola ajena", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const serie = randomUUID(); const k = randomUUID();
    const op = { clave_idempotencia: k, secuencia: 1, tipo: "partido", operacion: "iniciar", version_base: p.version, datos: {} };
    expect((await rpc("sincronizar_lote", ed, { torneo_id: a.id, partido_id: p.id, serie, operaciones: [op] })).json!["resultados"][0].estado).toBe("confirmada");
    // Otro editor (sin asignación) usa la misma serie y clave: su propia cola, sin autorización → rechazado; no hereda ni altera lo del primero.
    const ajeno = await rpc("sincronizar_lote", ed2, { torneo_id: a.id, partido_id: p.id, serie, operaciones: [{ ...op, secuencia: 1 }] });
    expect(ajeno.json!["resultados"][0].estado).toBe("rechazada");
    expect(await filas(p.id, serie, "aplicada")).toBe(1);
    expect(await filas(p.id, serie, "rechazada")).toBe(1);
  });
});

describe("OFF-20: incidencias visibles para la administración", () => {
  const listar = (a: Armado, token: string) => rpc("listar_incidencias_sin_conexion", token, { torneo_id: a.id });
  it("registra conflicto y rechazo recibidos (también del editor reasignado), sin contenido, sin duplicar reenvíos y sin las bloqueadas", async () => {
    const a = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const serie = randomUUID(); const marcador = { goles_local: 7, goles_visitante: 6 };
    const op = (secuencia: number, operacion: string, datos: Record<string, unknown>, version_base: number) => ({ clave_idempotencia: randomUUID(), secuencia, tipo: "partido", operacion, version_base, datos });
    const enviar = (token: string, s: string, operaciones: unknown[]) => rpc("sincronizar_lote", token, { torneo_id: a.id, partido_id: p.id, serie: s, operaciones });
    expect((await enviar(ed, serie, [op(1, "iniciar", {}, p.version)])).json!["resultados"][0].estado).toBe("confirmada");
    expect((await listar(a, dueno)).json).toMatchObject({ ok: true, resumen: { en_conflicto: 0, rechazadas: 0 }, items: [] });   // lo confirmado no es incidencia
    const lote = [op(2, "marcador", marcador, p.version), op(3, "marcador", marcador, p.version)];                               // versión vieja → conflicto; la 3 queda bloqueada
    for (let i = 0; i < 2; i++) expect((await enviar(ed, serie, lote)).json!["resultados"].map((x: { estado: string }) => x.estado)).toEqual(["en_conflicto", "bloqueada"]);
    expect((await rpc("quitar_editor", dueno, { torneo_id: a.id, partido_id: p.id, motivo: "Reasignación sintética" })).estado).toBe(200);
    expect((await enviar(ed, randomUUID(), [op(1, "marcador", marcador, p.version)])).json!["resultados"][0].estado).toBe("rechazada");
    const r = await listar(a, dueno);
    expect(r.json!["resumen"]).toEqual({ en_conflicto: 1, rechazadas: 1 });
    expect(r.json!["items"].map((x: { estado: string; codigo: string }) => [x.estado, x.codigo])).toEqual([["rechazada", "acceso_denegado"], ["en_conflicto", "version_desactualizada"]]);
    expect(r.json!["items"][0]).toMatchObject({ partido_id: p.id, operacion: "marcador", editor: usuario("editor_off5e3").correo });
    expect(r.texto).not.toMatch(/goles|datos/);
  });
  it("aislamiento: un editor no las consulta, no aparecen en otro torneo y quien nunca estuvo en el partido no deja rastro", async () => {
    const a = await armar(), b = await armar(); const p = a.partidos[0]!; await asignar(a, p, "editor_off5e3");
    const lote = { torneo_id: a.id, partido_id: p.id, serie: randomUUID(), operaciones: [{ clave_idempotencia: randomUUID(), secuencia: 1, tipo: "partido", operacion: "iniciar", version_base: p.version, datos: {} }] };
    expect((await rpc("sincronizar_lote", ed2, lote)).json!["resultados"][0].estado).toBe("rechazada");   // editor del torneo, nunca asignado a ESTE partido
    expect((await rpc("sincronizar_lote", ed2, { ...lote, torneo_id: b.id })).json?.["resultados"]?.[0]?.estado).not.toBe("confirmada");
    expect((await listar(b, dueno)).json!["items"]).toEqual([]);
    expect((await listar(a, ed)).estado).toBe(403);
    expect((await rpc("listar_incidencias_sin_conexion", undefined, { torneo_id: a.id })).estado).toBe(401);
    expect((await rpc("listar_incidencias_sin_conexion", dueno, { torneo_id: a.id, extra: 1 })).estado).toBe(422);
  });
});

describe("avisos (OFF-14, RF-ADM-04 a)", () => {
  it("posible duplicado: mismo tipo y jugador en ≤ 60 s; no con otro tipo, otro jugador o pasado el minuto", async () => {
    let ahora = 1_800_000_000_000; const cola = await Cola.abrir(new AlmacenMemoria(), "u1", () => ahora);
    const gol = { tipo: "gol", jugador_id: "j1", modo: "nuevo" };
    expect(posibleDuplicado(cola.ops, gol, ahora)).toBe(false);
    await cola.agregar({ torneo_id: randomUUID(), partido_id: randomUUID(), tipo: "evento", operacion: "registrar", version_base: 1, datos: gol }, randomUUID());
    ahora += 60_000;
    expect(posibleDuplicado(cola.ops, gol, ahora)).toBe(true);
    expect(posibleDuplicado(cola.ops, { ...gol, tipo: "amarilla" }, ahora)).toBe(false);
    expect(posibleDuplicado(cola.ops, { ...gol, jugador_id: "j2" }, ahora)).toBe(false);
    expect(posibleDuplicado(cola.ops, gol, ahora + 1)).toBe(false);
  });
  it("partido sin editor: ventana de 48 h en hora de Costa Rica; no con editor, sin fecha o ya jugado", () => {
    const p = { estado: "programado", fecha: "2026-12-26", hora: "10:00", editor: null }; const inicio = Date.parse("2026-12-26T16:00:00Z"); const H = 3600_000;
    expect(alertaSinEditor(p, inicio - 48 * H - 1)).toBeNull();
    expect(alertaSinEditor(p, inicio - 48 * H)).toBe("proximo");
    expect(alertaSinEditor(p, inicio)).toBe("vencido");
    expect(alertaSinEditor({ ...p, hora: null }, inicio)).toBe("proximo");
    expect(alertaSinEditor({ ...p, editor: { correo: "x" } }, inicio)).toBeNull();
    expect(alertaSinEditor({ ...p, fecha: null }, inicio)).toBeNull();
    expect(alertaSinEditor({ ...p, estado: "finalizado" }, inicio)).toBeNull();
  });
});

describe("cola local: límites de almacenamiento y retención", () => {
  const base = { torneo_id: randomUUID(), partido_id: randomUUID(), tipo: "partido" as const, operacion: "marcador", version_base: 1, datos: { goles_local: 0, goles_visitante: 0 } };
  it("si el almacenamiento falla, la operación no queda a medias en memoria y la cola sigue consistente", async () => {
    let falla = false; const mem = new AlmacenMemoria();
    const almacen = { leer: () => mem.leer(), escribir: async (o: OperacionLocal[]) => { if (falla) throw new Error("almacenamiento_no_disponible"); await mem.escribir(o); } };
    const cola = await Cola.abrir(almacen, "u1");
    await cola.agregar(base, randomUUID());
    falla = true;
    await expect(cola.agregar(base, randomUUID())).rejects.toThrow("almacenamiento_no_disponible");
    expect(cola.ops).toHaveLength(1);
    falla = false;
    expect((await cola.agregar(base, randomUUID())).secuencia).toBe(2);   // sin hueco por la captura fallida
    expect((await Cola.abrir(almacen, "u1")).ops).toHaveLength(2);
  });
  it("retención: a 29,9 días se conserva con aviso de 1 día; a 30,1 se elimina con constancia mínima y sin tocar a otros usuarios", async () => {
    const mem = new AlmacenMemoria(); let ahora = 1_800_000_000_000; const DIA = 24 * 3600_000;
    const c1 = await Cola.abrir(mem, "u1", () => ahora), c2 = await Cola.abrir(mem, "u2", () => ahora);
    await c1.agregar(base, randomUUID()); await c2.agregar(base, randomUUID());
    c1.ops[0]!.estado = "en_conflicto";
    ahora += 29.9 * DIA;
    expect((await c1.depurar()).eliminadas).toBe(0);
    expect(c1.avisos()).toEqual([expect.objectContaining({ nivel: 1 })]);
    ahora += 0.2 * DIA;
    const r = await c1.depurar();
    expect(r.eliminadas).toBe(1);
    expect(r.constancia[0]).toEqual({ id: expect.any(String), partido_id: base.partido_id, operacion: "marcador", estado: "en_conflicto" });   // sin datos del partido ni de personas
    expect(RETENCION_DIAS).toBe(30);
    expect((await Cola.abrir(mem, "u2", () => ahora)).ops).toHaveLength(1);   // la cola del otro usuario sigue intacta
  });
  it("OFF-24: el resumen conserva el marcador capturado aunque se rechace y solo contiene partido, equipos y marcador; lo confirmado no se informa como vencido", async () => {
    const mem = new AlmacenMemoria(); let ahora = 1_800_000_000_000;
    const c = await Cola.abrir(mem, "u1", () => ahora);
    const partido = { local: "RAL", visitante: "CAR", base: { estado: "en_juego", goles_local: 1, goles_visitante: 0, version: 3 } };
    const capturar = async (n: { tipo?: "partido" | "evento"; operacion: string; datos: Record<string, unknown>; meta?: Record<string, unknown> }) => {
      const op = { ...base, ...n }; const resumen = resumenAlCapturar(partido, c.deUsuario(base.partido_id), op);
      return c.agregar({ ...op, meta: { ...n.meta, resumen } }, randomUUID());
    };
    const m = await capturar({ operacion: "marcador", datos: { goles_local: 3, goles_visitante: 1 } });
    await capturar({ tipo: "evento", operacion: "registrar", datos: { tipo: "gol", jugador_id: "jugador-secreto", modo: "nuevo", minuto: 77 }, meta: { lado: "visitante" } });
    expect(resumenDeCaptura(c.ops)).toEqual({ local: "RAL", visitante: "CAR", goles_local: 3, goles_visitante: 2 });
    for (const o of c.ops) o.estado = "rechazada";
    expect(proyectar(partido.base, c.ops)).toMatchObject({ goles_local: 1, goles_visitante: 0 });            // la pantalla vuelve a lo oficial…
    const r = resumenDeCaptura(c.ops)!; expect(r).toMatchObject({ goles_local: 3, goles_visitante: 2 });      // …pero lo capturado se puede exportar
    const texto = exportarResumen({ partido_id: base.partido_id, ...r }, r);
    expect(texto).toBe(`partido ${base.partido_id}\nRAL 3 - 2 CAR\n(marcador local, no oficial)`);
    expect(texto.replace(base.partido_id, "")).not.toMatch(/jugador|77|gol/);   // el identificador aleatorio puede contener «77»
    expect(venceEn(m)).toBe(m.capturada_en + 30 * 24 * 3600_000);
    c.ops[0]!.estado = "confirmada"; await c.aplicar([]);
    ahora += 2 * 24 * 3600_000;
    expect(await c.depurar()).toEqual({ eliminadas: 1, constancia: [] });
    expect(resumenDeCaptura([])).toBeNull();
  });
});
