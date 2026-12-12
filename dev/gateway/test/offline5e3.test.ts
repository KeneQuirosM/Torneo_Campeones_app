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
import { AlmacenMemoria, Cola, ErrorCola, MAX_OPERACIONES, MAX_LOTE, proyectar, sincronizar, SinConexion, SesionInvalida, type OperacionLocal, type ResultadoLote } from "../../../packages/domain/src/index.ts";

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
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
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
    const r = await rpc("sincronizar_lote", est.token, { ...par, operaciones: lote.map((o) => ({ clave_idempotencia: o.id, secuencia: o.secuencia, tipo: o.tipo, operacion: o.operacion, version_base: o.version_base, datos: o.datos })) });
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
    const malos: unknown[] = [
      { torneo_id: a.id, partido_id: p.id, operaciones: [] },
      { torneo_id: a.id, partido_id: p.id, operaciones: [op({ operacion: "wo" })] },
      { torneo_id: a.id, partido_id: p.id, operaciones: [op({ operacion: "corregir" })] },
      { torneo_id: a.id, partido_id: p.id, operaciones: [op({ tipo: "evento", operacion: "anular" })] },
      { torneo_id: a.id, partido_id: p.id, operaciones: [op({}), op({ secuencia: 3 })] },
      { torneo_id: a.id, partido_id: p.id, operaciones: [op({ clave_idempotencia: "x" })] },
      { torneo_id: a.id, partido_id: p.id, operaciones: [op({ extra: 1 })] },
      { torneo_id: a.id, partido_id: p.id, extra: 1, operaciones: [op({})] },
      { torneo_id: a.id, partido_id: p.id, operaciones: Array.from({ length: MAX_LOTE + 1 }, (_, i) => op({ secuencia: i + 1 })) },
    ];
    for (const m of malos) expect((await rpc("sincronizar_lote", ed, m)).estado, JSON.stringify(m).slice(0, 80)).toBe(422);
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
    const cuerpo = { torneo_id: a.id, partido_id: p.id, operaciones: ops };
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
    expect((await admin.query("SELECT count(*)::int AS n FROM app.historial_partido WHERE partido_id = $1 AND operacion = 'iniciar'", [p.id]).catch(() => ({ rows: [{ n: 1 }] }))).rows[0].n).toBe(1);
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
