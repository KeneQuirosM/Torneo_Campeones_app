// 5F público (gateway) · lecturas sin sesión, visibilidad torneo+jornada, lista blanca, publicación con permisos y ausencia de datos personales ·  y reconciliación marcador–eventos contra PostgreSQL real (base torneo_test_gw, datos sintéticos): esquemas cerrados,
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
let dueno: string, org: string, org2: string, ed: string;
beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
  dueno = await entrar("dueno_pub5f"); org = await entrar("organizador_pub5f"); org2 = await entrar("organizador2_pub5f"); ed = await entrar("editor_pub5f");
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

const pub = (ruta: string, cuerpo: unknown = {}): Promise<Resp> => post(`/publico/${ruta}`, undefined, cuerpo);
interface Partido { id: string; local: { id: string }; visitante: { id: string }; version: number }
interface Armado { id: string; equipos: string[]; partidos: Partido[]; jornadas: { id: string; numero: number }[]; nombre: string }
async function armar(): Promise<Armado> {
  const nombre = `Liga ${randomUUID().slice(0, 8)}`;
  const t = await rpc("crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre, temporada: "2026", vueltas: 1 });
  const id = t.json!["resultado"].torneo.id as string;
  const equipos: string[] = [];
  for (let i = 0; i < 4; i++) {
    const e = await rpc("inscribir_equipo", dueno, { torneo_id: id, nombre: `Equipo ${LETRAS[i]} ${id.slice(0, 4)}`, abreviatura: `E${LETRAS[i]}${LETRAS[(i * 3) % 4]}`, color_principal: "#0A2358", color_secundario: "#FFFFFF" });
    expect(e.estado, `equipo ${i}`).toBe(200); equipos.push(e.json!["equipo"].id as string);
  }
  expect((await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: usuario("organizador_pub5f").id, motivo: "sintético" })).estado).toBe(200);
  await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1,$2,'editor','dueno',$3,'sintético')", [id, usuario("editor_pub5f").id, usuario("dueno_pub5f").id]);
  expect((await rpc("confirmar_calendario", dueno, { torneo_id: id, modo: "manual", orden: equipos })).estado).toBe(200);
  const v = await rpc("obtener_resultados", dueno, { torneo_id: id });
  const jornadas = v.json!["jornadas"] as { id: string; numero: number; partidos: Partido[] }[];
  return { id, equipos, nombre, partidos: jornadas.flatMap((j) => j.partidos), jornadas: jornadas.map((j) => ({ id: j.id, numero: j.numero })) };
}
const op = (a: Armado, p: Partido, operacion: string, version: number, datos?: Record<string, unknown>): Promise<Resp> =>
  rpc("operar_partido", dueno, { torneo_id: a.id, partido_id: p.id, operacion, version_base: version, clave_idempotencia: randomUUID(), datos });
async function jugar(a: Armado, p: Partido, gl: number, gv: number): Promise<void> {
  const i = await op(a, p, "iniciar", p.version); expect(i.estado, i.texto).toBe(200);
  const f = await op(a, p, "finalizar", i.json!["partido"].version, { goles_local: gl, goles_visitante: gv, confirma: true }); expect(f.estado, f.texto).toBe(200);
}
const publicarTorneo = async (a: Armado): Promise<void> => { const r = await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: true }); expect(r.estado, r.texto).toBe(200); };
const publicarJornada = async (a: Armado, n: number): Promise<void> => { const r = await rpc("publicar_jornada", dueno, { jornada_id: a.jornadas.find((j) => j.numero === n)!.id, publicar: true }); expect(r.estado, r.texto).toBe(200); };
const tabla = async (a: Armado, hasta?: number) => ((await pub("clasificacion", { torneo_id: a.id, ...(hasta ? { hasta_jornada: hasta } : {}) })).json!["filas"] as Record<string, any>[]);
const sum = (f: Record<string, any>[], k: string): number => f.reduce((s, x) => s + x[k], 0);

describe("esquemas cerrados y ausencia de sesión", () => {
  it("rutas públicas: claves desconocidas, tipos y rangos inválidos 422; sin token funcionan; un token no abre nada más", async () => {
    const a = await armar();
    expect((await pub("torneos", { x: 1 })).estado).toBe(422);
    for (const c of [{}, { torneo_id: "x" }, { torneo_id: a.id, otro: 1 }]) expect((await pub("torneo", c)).estado, JSON.stringify(c)).toBe(422);
    for (const c of [{ torneo_id: a.id, hasta_jornada: 0 }, { torneo_id: a.id, hasta_jornada: "1" }, { torneo_id: a.id, hasta_jornada: 201 }]) expect((await pub("clasificacion", c)).estado, JSON.stringify(c)).toBe(422);
    expect((await pub("torneos")).estado).toBe(200);
    expect((await post("/publico/torneos", dueno, {})).estado).toBe(200);             // el token se ignora: la respuesta es la misma pública
    expect((await post("/publico/jugadores", undefined, { torneo_id: a.id })).estado).toBe(404);   // no existen rutas públicas fuera de la lista blanca
    for (const r of ["obtener_clasificacion", "publicar_torneo", "obtener_resultados"]) expect((await rpc(r, undefined, { torneo_id: a.id })).estado, r).toBe(401);
    const m = await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: "si" }); expect(m.estado).toBe(422);
    expect((await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: true, extra: 1 })).estado).toBe(422);
  });
});

describe("publicación de torneo: permisos", () => {
  it("dueño y organizador asignado publican; editor y organizador no asignado, no; estado sin cambio 409; despublicar exige motivo", async () => {
    const a = await armar();
    for (const t of [ed, org2]) expect([403]).toContain((await rpc("publicar_torneo", t, { torneo_id: a.id, publicar: true })).estado);
    expect((await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: true, motivo: "no pedido" })).estado).toBe(422);
    const ok = await rpc("publicar_torneo", org, { torneo_id: a.id, publicar: true }); expect(ok.estado, ok.texto).toBe(200);
    expect(ok.json!["torneo"]).toMatchObject({ id: a.id, estado: "publicado" });
    const igual = await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: true }); expect(igual.estado).toBe(409); expect(igual.json).toEqual({ codigo: "estado_sin_cambio" });
    expect((await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: false })).estado).toBe(422);
    expect((await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: false, motivo: "Se corrige el nombre" })).estado).toBe(200);
    const aud = await admin.query("SELECT accion, motivo FROM app.auditoria WHERE torneo_id = $1 AND accion LIKE 'torneo.%publicado' ORDER BY id", [a.id]);
    expect(aud.rows.map((r) => r.accion)).toEqual(["torneo.publicado", "torneo.despublicado"]);
  });
});

describe("visibilidad pública (§9.6)", () => {
  it("borrador: no aparece, y su detalle y tabla responden igual que un torneo inexistente (404)", async () => {
    const a = await armar();
    const lista = await pub("torneos"); expect((lista.json!["items"] as { id: string }[]).some((x) => x.id === a.id)).toBe(false);
    const d = await pub("torneo", { torneo_id: a.id }), c = await pub("clasificacion", { torneo_id: a.id });
    const x = await pub("torneo", { torneo_id: randomUUID() });
    expect([d.estado, c.estado]).toEqual([404, 404]); expect(d.json).toEqual(x.json); expect(d.json).toEqual({ codigo: "no_encontrado" });
  });
  it("torneo publicado: visible, pero sin jornadas publicadas no revela partidos ni resultados", async () => {
    const a = await armar(); await jugar(a, a.partidos[0]!, 4, 0); await publicarTorneo(a);
    const lista = await pub("torneos"); expect((lista.json!["items"] as { id: string; nombre: string }[]).find((x) => x.id === a.id)?.nombre).toBe(a.nombre);
    const d = await pub("torneo", { torneo_id: a.id }); expect(d.estado).toBe(200);
    expect(d.json!["jornadas"]).toEqual([]);
    const f = await tabla(a); expect(f).toHaveLength(4); expect(sum(f, "pj")).toBe(0); expect(sum(f, "pts")).toBe(0);     // el 4-0 de una jornada no publicada no se filtra
    const pr = (await pub("clasificacion", { torneo_id: a.id })).json!["progreso"];
    expect(pr.jornadas_total).toBe(0); expect(pr.partidos_total).toBe(0);
  });
  it("jornada publicada visible, jornada no publicada invisible; resultados y clasificación coherentes; correcciones y W.O. reflejados", async () => {
    const a = await armar(); const [p0, p1, p2, p3] = a.partidos as [Partido, Partido, Partido, Partido];
    await jugar(a, p0, 3, 1); await jugar(a, p1, 0, 0);
    await publicarTorneo(a); await publicarJornada(a, 1);
    const d = (await pub("torneo", { torneo_id: a.id })).json!;
    expect((d["jornadas"] as unknown[]).length).toBe(1);
    const partidos = (d["jornadas"] as { partidos: Record<string, any>[] }[])[0]!.partidos;
    expect(partidos.map((p) => `${p.goles_local}-${p.goles_visitante}`).sort()).toEqual(["0-0", "3-1"]);
    const f = await tabla(a);
    expect(sum(f, "pj")).toBe(4); expect(sum(f, "pts")).toBe(5); expect(sum(f, "gf")).toBe(sum(f, "gc"));
    // Jornada 2 sin publicar: un resultado de esa jornada no cambia la vista pública.
    await jugar(a, p2, 5, 0);
    expect(await tabla(a)).toEqual(f);
    await publicarJornada(a, 2);
    expect(sum(await tabla(a), "pj")).toBe(6);
    // Corrección: el 3-1 pasa a 1-1 y la vista pública lo refleja de inmediato.
    const v = (await rpc("obtener_resultados", dueno, { torneo_id: a.id })).json!["jornadas"].flatMap((j: { partidos: Partido[] }) => j.partidos).find((p: Partido) => p.id === p0.id) as Partido;
    const antesCorr = sum(await tabla(a), "pts");
    expect((await op(a, p0, "corregir", v.version, { goles_local: 1, goles_visitante: 1, motivo: "Gol anulado por el árbitro" })).estado).toBe(200);
    expect(sum(await tabla(a), "pts")).toBe(antesCorr - 1);     // 3-1 (3 pts) pasa a 1-1 (2 pts)
    const nombreLocal = (await pub("torneo", { torneo_id: a.id })).json!["jornadas"][0].partidos.find((p: Record<string, any>) => p.goles_local === 1 && p.goles_visitante === 1);
    expect(nombreLocal).toBeTruthy();
    // Doble W.O. en la jornada 2 publicada (p3 aún programado): 0 puntos y PJ para ambos.
    const antes = sum(await tabla(a), "pts");
    const w = await op(a, p3, "wo", p3.version, { tipo: "doble", motivo: "Ninguno de los dos se presentó" }); expect(w.estado, w.texto).toBe(200);
    const h = await tabla(a); expect(sum(h, "pts")).toBe(antes); expect(sum(h, "wo")).toBe(2);
    const d2 = (await pub("torneo", { torneo_id: a.id })).json!;
    expect(JSON.stringify(d2)).toContain('"wo_tipo":"doble"');
    // Despublicar una jornada la retira de la vista pública sin tocar el cálculo administrativo.
    const j2 = a.jornadas.find((j) => j.numero === 2)!;
    expect((await rpc("publicar_jornada", dueno, { jornada_id: j2.id, publicar: false, motivo: "Se corrige la sede" })).estado).toBe(200);
    expect((await pub("torneo", { torneo_id: a.id })).json!["jornadas"]).toHaveLength(1);
    expect(sum(await tabla(a), "pj")).toBe(4);
    expect((await rpc("obtener_clasificacion", dueno, { torneo_id: a.id })).json!["progreso"].partidos_total).toBe(6);
  });
  it("aislamiento entre torneos: la tabla y el detalle de uno no incluyen equipos ni partidos de otro", async () => {
    const a = await armar(), b = await armar();
    await jugar(a, a.partidos[0]!, 2, 0); await publicarTorneo(a); await publicarTorneo(b); await publicarJornada(a, 1); await publicarJornada(b, 1);
    const fa = await tabla(a), fb = await tabla(b);
    expect(fa.map((x) => x.equipo.nombre).every((n: string) => n.endsWith(a.id.slice(0, 4)))).toBe(true);
    expect(fb.map((x) => x.equipo.nombre).every((n: string) => n.endsWith(b.id.slice(0, 4)))).toBe(true);
    expect(sum(fb, "pj")).toBe(0);
  });
});

describe("publicar y despublicar solo afectan la visibilidad", () => {
  const huella = async (a: Armado): Promise<string> => JSON.stringify([
    (await admin.query("SELECT id, estado, goles_local, goles_visitante, wo_tipo, version FROM app.partido WHERE torneo_id = $1 ORDER BY id", [a.id])).rows,
    (await admin.query("SELECT id, estado, numero FROM app.jornada WHERE torneo_id = $1 ORDER BY id", [a.id])).rows,
    (await admin.query("SELECT id, version, estado FROM app.calendario WHERE torneo_id = $1 ORDER BY id", [a.id])).rows,
    (await admin.query("SELECT count(*)::int AS n FROM app.historial_resultado WHERE torneo_id = $1", [a.id])).rows,
  ]);
  it("despublicar y volver a publicar no altera partidos, jornadas, calendario ni historial; la auditoría anterior se conserva y se anexa; la vista vuelve idéntica", async () => {
    const a = await armar(); await jugar(a, a.partidos[0]!, 2, 1); await publicarTorneo(a); await publicarJornada(a, 1);
    const antes = await huella(a); const vistaAntes = (await pub("clasificacion", { torneo_id: a.id })).json!["filas"];
    const aud0 = (await admin.query("SELECT id, accion FROM app.auditoria WHERE torneo_id = $1 ORDER BY id", [a.id])).rows;
    expect((await rpc("publicar_torneo", dueno, { torneo_id: a.id, publicar: false, motivo: "Corrección de datos" })).estado).toBe(200);
    expect((await pub("torneo", { torneo_id: a.id })).estado).toBe(404); expect((await pub("clasificacion", { torneo_id: a.id })).estado).toBe(404);
    expect(await huella(a)).toBe(antes);                                                            // nada deportivo cambió
    expect((await admin.query("SELECT publicado_en FROM app.torneo WHERE id = $1", [a.id])).rows[0].publicado_en).toBeNull();
    expect((await admin.query("SELECT count(*)::int AS n FROM app.jornada WHERE torneo_id = $1 AND estado = 'publicada'", [a.id])).rows[0].n).toBe(1);   // la jornada sigue publicada, pero inalcanzable
    expect((await pub("torneos")).texto).not.toContain(a.id);
    await publicarTorneo(a);
    expect(await huella(a)).toBe(antes);
    expect((await pub("clasificacion", { torneo_id: a.id })).json!["filas"]).toEqual(vistaAntes);
    const aud1 = (await admin.query("SELECT id, accion, motivo FROM app.auditoria WHERE torneo_id = $1 ORDER BY id", [a.id])).rows;
    expect(aud1.slice(0, aud0.length).map((r) => [r.id, r.accion])).toEqual(aud0.map((r) => [r.id, r.accion]));   // lo anterior intacto
    expect(aud1.slice(aud0.length).map((r) => r.accion)).toEqual(["torneo.despublicado", "torneo.publicado"]);
    expect(aud1.find((r) => r.accion === "torneo.despublicado")!.motivo).toBe("Corrección de datos");           // el motivo queda registrado
  });
  it("una jornada publicada de un torneo en borrador no es alcanzable públicamente; un partido en juego no publica marcador", async () => {
    const a = await armar(); await publicarJornada(a, 1);                                          // torneo SIN publicar
    expect((await pub("torneo", { torneo_id: a.id })).estado).toBe(404);
    expect((await pub("clasificacion", { torneo_id: a.id })).estado).toBe(404);
    expect(((await pub("torneos")).json!["items"] as { id: string }[]).some((x) => x.id === a.id)).toBe(false);
    const p = a.partidos[0]!;
    const i = await op(a, p, "iniciar", p.version); expect(i.estado).toBe(200);
    expect((await op(a, p, "marcador", i.json!["partido"].version, { goles_local: 2, goles_visitante: 0 })).estado).toBe(200);
    await publicarTorneo(a);
    const j = (await pub("torneo", { torneo_id: a.id })).json!["jornadas"] as { partidos: Record<string, any>[] }[];
    const enJuego = j.flatMap((x) => x.partidos).filter((x) => x.estado === "en_juego");
    expect(enJuego.length).toBe(1);
    for (const x of enJuego) expect([x.goles_local, x.goles_visitante]).toEqual([null, null]);
    expect(sum(await tabla(a), "gf")).toBe(0);
  });
  it("el editor y el público no pueden publicar", async () => {
    const a = await armar();
    expect((await rpc("publicar_torneo", ed, { torneo_id: a.id, publicar: true })).estado).toBe(403);
    expect((await post("/rpc/publicar_torneo", undefined, { torneo_id: a.id, publicar: true })).estado).toBe(401);
    expect((await admin.query("SELECT estado FROM app.torneo WHERE id = $1", [a.id])).rows[0].estado).toBe("borrador");
  });
});

describe("lista blanca y privacidad", () => {
  it("las respuestas públicas no contienen identificadores internos, correos, usuarios, editores ni jugadores", async () => {
    const a = await armar();
    // Un jugador y un evento reales en el torneo: no deben aparecer nunca en la vista pública.
    const j = await rpc("operar_jugador", dueno, { torneo_id: a.id, inscripcion_id: a.equipos[0], operacion: "alta", clave_idempotencia: randomUUID(), datos: { nombre: "Zoilo", apellidos: "Quesada Ficticio", es_menor: true, dorsal: 9 } });
    expect(j.estado, j.texto).toBe(200);
    await admin.query("INSERT INTO app.asignacion_editor_partido (torneo_id, partido_id, editor_id, asignado_por) SELECT $1, $2, $3, $4", [a.id, a.partidos[0]!.id, usuario("editor_pub5f").id, usuario("dueno_pub5f").id]);
    await jugar(a, a.partidos[0]!, 1, 0); await publicarTorneo(a); await publicarJornada(a, 1);
    const todo = (await pub("torneos")).texto + (await pub("torneo", { torneo_id: a.id })).texto + (await pub("clasificacion", { torneo_id: a.id })).texto;
    for (const prohibido of [/ejemplo\.invalid/i, /Zoilo/, /Quesada/, /jugador/i, /correo/i, /editor/i, /usuario/i, /token/i, /sesion/i, /creado_por/i, /version/i, /es_menor/i, /dorsal/i]) expect(todo, String(prohibido)).not.toMatch(prohibido);
    for (const id of [...a.equipos, ...a.partidos.map((p) => p.id), j.json!["jugador_id"]]) if (id) expect(todo, id).not.toContain(id);
    const partido = ((await pub("torneo", { torneo_id: a.id })).json!["jornadas"][0].partidos[0]) as Record<string, unknown>;
    expect(Object.keys(partido).sort()).toEqual(["estado", "fecha", "goles_local", "goles_visitante", "hora", "local", "sede", "visitante", "wo_tipo"]);
    expect(Object.keys((await pub("clasificacion", { torneo_id: a.id })).json!).sort()).toEqual(["calendario", "criterios", "filas", "generado_en", "hasta_jornada", "ok", "progreso", "reglas_provisionales"]);
  });
  it("la lectura pública no escribe nada (sin intentos ni auditoría) y es estable en paralelo", async () => {
    const a = await armar(); await publicarTorneo(a);
    const cuenta = async (): Promise<number> => Number((await admin.query("SELECT (SELECT count(*) FROM app.intento_operacion WHERE torneo_id = $1) + (SELECT count(*) FROM app.auditoria WHERE torneo_id = $1) AS n", [a.id])).rows[0].n);
    const antes = await cuenta();
    const rs = await Promise.all(Array.from({ length: 8 }, () => pub("clasificacion", { torneo_id: a.id })));
    for (const r of rs) { expect(r.estado).toBe(200); expect(r.json!["filas"]).toEqual(rs[0]!.json!["filas"]); }
    expect(await cuenta()).toBe(antes);
  });
});
