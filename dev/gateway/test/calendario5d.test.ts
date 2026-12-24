// 5D · Integración de las rutas del calendario contra PostgreSQL real (base torneo_test_gw, datos sintéticos): vista previa sin persistencia,
// determinismo, confirmación atómica, RT-14 con P-A, ajustes, publicación, editores, regeneración, concurrencia y aislamiento.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { RAIZ } from "../../scripts/comun.ts";
import type { Fixtures } from "../../scripts/sembrar.ts";
import { cargarConfig } from "../src/config.ts";
import { firmar, type Reclamos } from "../src/jwt.ts";
import { iniciarPasarela, type Pasarela } from "../src/server.ts";
import { codigo, paso } from "../src/totp.ts";

const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", "fixtures.torneo_test_gw.json"), "utf8")) as Fixtures;
const env = JSON.parse(readFileSync(join(RAIZ, ".dev", "env.json"), "utf8")) as { admin_password: string; token_key_hex: string; port: number; host: string };
const CLAVE = Buffer.from(env.token_key_hex, "hex");

let pasarela: Pasarela, base: string, admin: pg.Client;
type Resp = { estado: number; json: Record<string, any> | null; texto: string };
const rpc = async (op: string, token: string | undefined, cuerpo: unknown = {}): Promise<Resp> => {
  const r = await fetch(`${base}/rpc/${op}`, {
    method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  return { estado: r.status, json: texto ? JSON.parse(texto) : null, texto };
};
const post = async (ruta: string, token: string | undefined, cuerpo: unknown): Promise<Resp> => {
  const r = await fetch(base + ruta, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const texto = await r.text();
  return { estado: r.status, json: texto ? JSON.parse(texto) : null, texto };
};
const usuario = (k: string) => fx.usuarios[k]!;
/** Inicia sesión y, si el usuario tiene factor, lo verifica: devuelve un token aal2 (o aal1 si no tiene factor). */
const cacheTokens = new Map<string, string>();   // un código TOTP no se puede repetir: se verifica una sola vez por usuario
const entrar = async (k: string, verificar = true): Promise<string> => {
  const u = usuario(k);
  const llave = `${k}:${verificar}`;
  if (cacheTokens.has(llave)) return cacheTokens.get(llave)!;
  const r = await post("/dev-auth/iniciar-sesion", undefined, { correo: u.correo, contrasena: u.contrasena });
  expect(r.estado, `login ${k}`).toBe(200);
  let token = r.json!["token"] as string;
  if (verificar && u.mfa) {
    const v = await post("/dev-auth/mfa/verificar", token, { codigo: codigo(Buffer.from(u.secreto_hex!, "hex"), paso(Date.now(), 30), 6) });
    expect(v.estado, `mfa ${k}`).toBe(200);
    token = v.json!["token"] as string;
  }
  cacheTokens.set(llave, token);
  return token;
};
const tokenConFactorAntiguo = (token: string, segundos: number): string => {
  const [, cuerpo] = token.split(".");
  const rec = JSON.parse(Buffer.from(cuerpo!, "base64url").toString("utf8")) as Reclamos;
  const ahora = Math.floor(Date.now() / 1000);
  rec.amr = [{ method: "password", timestamp: ahora - segundos - 60 }, { method: "totp", timestamp: ahora - segundos }] as Reclamos["amr"];
  return firmar(rec, CLAVE);
};
const nombre = (p: string) => `${p} ${randomUUID().slice(0, 8)}`;
const crear = (token: string, extra: Record<string, unknown> = {}) =>
  rpc("crear_torneo", token, { clave_idempotencia: randomUUID(), nombre: nombre("Liga"), temporada: "2026", vueltas: 1, ...extra });


const LETRAS = "ABCDEFGHIJKLMNOP";
let dueno: string, org: string, org2: string, dueno2: string;
beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
  dueno = await entrar("dueno_5d"); dueno2 = await entrar("dueno2_5d"); org = await entrar("organizador_5d"); org2 = await entrar("organizador2_5d");
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

interface Armado { id: string; equipos: string[] }
/** Torneo con n equipos y organizadores asignados; delegado/editores por la vía administrativa de prueba (el alta de roles es de 5C). */
async function armar(n: number, vueltas: 1 | 2 = 1, opciones: { delegadoDe?: number } = {}): Promise<Armado> {
  const t = await crear(dueno, { vueltas });
  const id = t.json!["resultado"].torneo.id as string;
  const equipos: string[] = [];
  for (let i = 0; i < n; i++) {
    const e = await rpc("inscribir_equipo", dueno, { torneo_id: id, nombre: `Equipo ${LETRAS[i]} ${id.slice(0, 4)}`, abreviatura: `E${LETRAS[i]}${LETRAS[(i * 3) % 16]}`, color_principal: "#0A2358", color_secundario: "#FFFFFF" });
    expect(e.estado, `equipo ${i}`).toBe(200);
    equipos.push(e.json!["equipo"].id as string);
  }
  expect((await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: usuario("organizador_5d").id, motivo: "sintético" })).estado).toBe(200);
  expect((await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: usuario("organizador2_5d").id, motivo: "sintético" })).estado).toBe(200);
  const dueño = usuario("dueno_5d").id;
  for (const k of ["editor_5d", "editor2_5d"]) {
    await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1,$2,'editor','dueno',$3,'sintético')", [id, usuario(k).id, dueño]);
  }
  if (opciones.delegadoDe !== undefined) {
    await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES ($1,$2,'delegado',$3,'dueno',$4,'sintético')",
      [id, usuario("organizador2_5d").id, equipos[opciones.delegadoDe], dueño]);
  }
  return { id, equipos };
}
const filasPartido = async (id: string): Promise<number> => Number((await admin.query("SELECT count(*) AS n FROM app.partido WHERE torneo_id = $1", [id])).rows[0].n);
const calendarios = async (id: string): Promise<number> => Number((await admin.query("SELECT count(*) AS n FROM app.calendario WHERE torneo_id = $1", [id])).rows[0].n);
const resultadosIntento = async (id: string) =>
  (await admin.query<{ operacion: string; resultado: string; motivo: string | null }>(
    "SELECT i.operacion, r.resultado, r.motivo FROM app.intento_operacion i LEFT JOIN app.resultado_intento r ON r.intento_id = i.id WHERE i.torneo_id = $1 ORDER BY i.creado_en", [id])).rows;
const par = (p: { local: string; visitante: string; jornada: number; vuelta: number }) => `${p.jornada}|${p.vuelta}|${p.local}|${p.visitante}`;

describe("esquemas cerrados y autenticación", () => {
  it("sin token 401; campos no permitidos (incluidos emparejamientos del cliente) 422; tipos inválidos 422", async () => {
    const a = await armar(4);
    expect((await rpc("obtener_calendario", undefined, { torneo_id: a.id })).estado).toBe(401);
    for (const cuerpo of [
      { torneo_id: a.id, modo: "manual", partidos: [{ jornada: 1, local: a.equipos[0], visitante: a.equipos[1] }] },
      { torneo_id: a.id, modo: "manual", rol: "dueno" },
      { torneo_id: a.id, modo: "otro" },
      { torneo_id: a.id, modo: "sorteo", semilla: -1 },
      { torneo_id: a.id, modo: "sorteo", semilla: 2 ** 32 },
      { torneo_id: a.id, modo: "manual", orden: ["no-es-uuid"] },
      { torneo_id: a.id, modo: "sorteo", orden: a.equipos },
    ]) {
      const r = await rpc("confirmar_calendario", dueno, cuerpo);
      expect(r.estado, JSON.stringify(cuerpo)).toBe(422); expect(r.json).toEqual({ codigo: "entrada_invalida" });
    }
    expect(await calendarios(a.id)).toBe(0);
    expect((await rpc("ajustar_partido", dueno, { torneo_id: a.id, partido_id: a.equipos[0], version_base: 1, cambios: { estado: "jugado" } })).estado).toBe(422);
    expect((await rpc("ajustar_partido", dueno, { torneo_id: a.id, partido_id: a.equipos[0], version_base: 1, cambios: { sede: "X" }, intento: "x" })).estado).toBe(422);
  });
});

describe("vista previa sin persistencia y determinismo", () => {
  it("la vista previa no persiste, el sorteo devuelve la semilla y repetirla da el mismo calendario; manual respeta el orden", async () => {
    const a = await armar(5);
    const p1 = await rpc("previsualizar_calendario", dueno, { torneo_id: a.id, modo: "sorteo" });
    expect(p1.estado).toBe(200);
    const semilla = p1.json!["calendario"].semilla as number;
    expect(Number.isInteger(semilla)).toBe(true);
    const p2 = await rpc("previsualizar_calendario", dueno, { torneo_id: a.id, modo: "sorteo", semilla });
    expect(p2.json!["calendario"]).toEqual(p1.json!["calendario"]);
    expect(p1.json!["calendario"].jornadas).toBe(5);            // n impar: n jornadas, un descanso por equipo
    expect(p1.json!["informe"]).toHaveLength(5);
    expect((p1.json!["informe"] as { descansos: number[] }[]).every((i) => i.descansos.length === 1)).toBe(true);
    const m = await rpc("previsualizar_calendario", dueno, { torneo_id: a.id, modo: "manual", orden: [...a.equipos].reverse() });
    expect(m.json!["calendario"].orden).toEqual([...a.equipos].reverse());
    expect(await calendarios(a.id)).toBe(0); expect(await filasPartido(a.id)).toBe(0);
    expect((await resultadosIntento(a.id))).toHaveLength(0);   // consultar no abre intentos
  });
  it("de 2 a 16 equipos: la confirmación persiste exactamente n(n-1)/2 partidos por vuelta (con 1 y 2 vueltas)", async () => {
    for (const [n, v] of [[2, 1], [3, 2], [4, 2], [7, 1], [8, 1], [11, 2], [16, 1]] as const) {
      const a = await armar(n, v);
      const r = await rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "sorteo", semilla: n * 7919 });
      expect(r.estado, `n=${n} v=${v}`).toBe(200);
      expect(await filasPartido(a.id)).toBe((n * (n - 1) / 2) * v);
      const o = await rpc("obtener_calendario", dueno, { torneo_id: a.id });
      expect(o.json!["partidos"]).toBe((n * (n - 1) / 2) * v);
      expect(o.json!["sin_editor"]).toBe((n * (n - 1) / 2) * v);
    }
  }, 60_000);
});

describe("confirmación atómica y P-A", () => {
  it("lo confirmado es EXACTAMENTE lo previsualizado con la misma semilla; segunda confirmación 409 con intento «fallida» y sin cambios", async () => {
    const a = await armar(6, 2);
    const prev = await rpc("previsualizar_calendario", dueno, { torneo_id: a.id, modo: "sorteo", semilla: 12345 });
    const c = await rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "sorteo", semilla: 12345 });
    expect(c.estado).toBe(200);
    const o = await rpc("obtener_calendario", dueno, { torneo_id: a.id });
    const persistido = (o.json!["jornadas"] as { numero: number; vuelta: number; partidos: { local: { id: string }; visitante: { id: string } }[] }[])
      .flatMap((j) => j.partidos.map((p) => par({ jornada: j.numero, vuelta: j.vuelta, local: p.local.id, visitante: p.visitante.id }))).sort();
    const previsto = (prev.json!["calendario"].partidos as { local: string; visitante: string; jornada: number; vuelta: number }[]).map(par).sort();
    expect(persistido).toEqual(previsto);
    const otra = await rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "manual" });
    expect(otra.estado).toBe(409); expect(otra.json).toEqual({ codigo: "calendario_existente" });
    expect(await calendarios(a.id)).toBe(1);
    const r = await resultadosIntento(a.id);
    expect(r.map((x) => x.resultado)).toEqual(["ejecutada", "fallida"]);
    expect((await admin.query("SELECT count(*) AS n FROM app.intento_operacion i LEFT JOIN app.resultado_intento r ON r.intento_id = i.id WHERE i.torneo_id = $1 AND r.intento_id IS NULL", [a.id])).rows[0].n).toBe("0");
    const aud = await admin.query("SELECT accion, despues FROM app.auditoria WHERE torneo_id = $1 AND accion = 'calendario.generado'", [a.id]);
    expect(aud.rows).toHaveLength(1);
    expect(aud.rows[0].despues.semilla).toBe(12345);
  });
  it("concurrencia: dos confirmaciones simultáneas → exactamente un calendario vigente", async () => {
    const a = await armar(8);
    const rs = await Promise.all([1, 2, 3].map((k) => rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "sorteo", semilla: 100 + k })));
    expect(rs.filter((r) => r.estado === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.estado === 409)).toHaveLength(2);
    expect(await calendarios(a.id)).toBe(1);
    expect(await filasPartido(a.id)).toBe(28);
    expect((await resultadosIntento(a.id)).every((x) => x.resultado !== null)).toBe(true);
  });
  it("sin rol sobre el torneo (usuario sin rol y editor): 403 y ningún intento ni cambio", async () => {
    const a = await armar(4);
    for (const k of ["sin_rol", "editor"]) {
      const t = await entrar(k);
      expect((await rpc("obtener_calendario", t, { torneo_id: a.id })).estado, k).toBe(403);
      expect((await rpc("confirmar_calendario", t, { torneo_id: a.id, modo: "manual" })).estado, k).toBe(403);
    }
    expect(await calendarios(a.id)).toBe(0);
    expect(await resultadosIntento(a.id)).toHaveLength(0);   // un actor sin rol no llega a abrir intento: la base lo deniega antes (sin rastro de operación)
  });
  it("aislamiento: un organizador no asignado a un torneo no lo consulta ni lo opera (misma respuesta que inexistente)", async () => {
    const a = await armar(4);
    await admin.query("UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = $2, motivo_revocacion = 'sintético' WHERE torneo_id = $1 AND usuario_id = $3 AND rol = 'organizador'", [a.id, usuario("dueno_5d").id, usuario("organizador_5d").id]);
    const r1 = await rpc("obtener_calendario", org, { torneo_id: a.id });
    const r2 = await rpc("obtener_calendario", org, { torneo_id: "00000000-0000-4000-8000-00000000beef" });
    expect(r1.estado).toBe(403); expect(r1.json).toEqual(r2.json);
    const c = await rpc("confirmar_calendario", org, { torneo_id: a.id, modo: "manual" });
    expect(c.estado).toBe(403);
    expect(await calendarios(a.id)).toBe(0);
  });
});

describe("RT-14 con P-A (organizador que además es delegado)", () => {
  it("generar y regenerar se deniegan (afectan a todos); el rechazo queda registrado aparte; consultar, previsualizar y publicar se permiten", async () => {
    const a = await armar(4, 1, { delegadoDe: 0 });
    const den = await rpc("confirmar_calendario", org2, { torneo_id: a.id, modo: "manual" });
    expect(den.estado).toBe(403); expect(den.json).toEqual({ codigo: "conflicto_interes", motivo: "rt14" });
    expect(await calendarios(a.id)).toBe(0); expect(await filasPartido(a.id)).toBe(0);
    const r = await resultadosIntento(a.id);
    expect(r).toEqual([{ operacion: "calendario.confirmar", resultado: "denegada", motivo: "rt14" }]);
    const ev = await admin.query("SELECT count(*) AS n FROM app.auditoria WHERE torneo_id = $1 AND accion = 'conflicto.rechazado'", [a.id]);
    expect(ev.rows[0].n).toBe("1");
    expect((await rpc("previsualizar_calendario", org2, { torneo_id: a.id, modo: "manual" })).estado).toBe(200);
    expect((await rpc("contexto_calendario", org2, { torneo_id: a.id })).json!["conflicto"].puede_ejecutar).toBe(false);
    // El dueño (sin conflicto) genera; luego el organizador en conflicto solo ajusta partidos AJENOS a su equipo.
    expect((await rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "manual" })).estado).toBe(200);
    const o = (await rpc("obtener_calendario", org2, { torneo_id: a.id })).json!;
    const partidos = (o["jornadas"] as { partidos: { id: string; version: number; local: { id: string }; visitante: { id: string } }[] }[]).flatMap((j) => j.partidos);
    const propio = partidos.find((p) => p.local.id === a.equipos[0] || p.visitante.id === a.equipos[0])!;
    const ajeno = partidos.find((p) => p.local.id !== a.equipos[0] && p.visitante.id !== a.equipos[0])!;
    const x = await rpc("ajustar_partido", org2, { torneo_id: a.id, partido_id: propio.id, version_base: propio.version, cambios: { sede: "Estadio" } });
    expect(x.estado).toBe(403); expect(x.json).toEqual({ codigo: "conflicto_interes", motivo: "rt14" });
    const y = await rpc("ajustar_partido", org2, { torneo_id: a.id, partido_id: ajeno.id, version_base: ajeno.version, cambios: { sede: "Estadio" } });
    expect(y.estado).toBe(200);
    const g = await rpc("confirmar_calendario", org2, { torneo_id: a.id, modo: "sorteo", semilla: 7, regenerar: true, acepta: true, motivo: "rehacer" });
    expect(g.estado).toBe(403);
    expect((await calendarios(a.id))).toBe(1);
    const jornada1 = (o["jornadas"] as { id: string }[])[0]!.id;
    expect((await rpc("publicar_jornada", org2, { jornada_id: jornada1, publicar: true })).estado).toBe(200);
    const asig = await rpc("asignar_editor", org2, { torneo_id: a.id, partido_id: propio.id, editor_id: usuario("editor_5d").id });
    expect(asig.estado).toBe(403);
    expect((await resultadosIntento(a.id)).filter((z) => z.resultado === null)).toHaveLength(0);   // ningún intento huérfano
  });
  it("RF-ACC-17: la restricción persiste al revocar al delegado, solo otro dueño la levanta (una vez, también en simultáneo) y entonces puede operar", async () => {
    const a = await armar(4, 1, { delegadoDe: 0 });
    const datos = { torneo_id: a.id, usuario_id: usuario("organizador2_5d").id, equipo_id: a.equipos[0], motivo: "Ya no representa al equipo" };
    const generar = () => rpc("confirmar_calendario", org2, { torneo_id: a.id, modo: "manual" });
    expect((await rpc("levantar_conflicto", dueno, datos)).json).toEqual({ codigo: "delegado_vigente" });
    expect((await rpc("revocar_acceso", dueno, { usuario_id: datos.usuario_id, rol: "delegado", torneo_id: a.id, motivo: "cambio" })).estado).toBe(200);
    expect((await generar()).json).toEqual({ codigo: "conflicto_interes", motivo: "rt14" });
    for (const t of [org, org2]) expect((await rpc("levantar_conflicto", t, datos)).estado).toBe(403);
    expect((await rpc("levantar_conflicto", undefined, datos)).estado).toBe(401);
    expect((await rpc("levantar_conflicto", dueno, { ...datos, aprobado_por: datos.usuario_id })).estado).toBe(422);
    expect((await rpc("levantar_conflicto", dueno, { ...datos, usuario_id: usuario("dueno_5d").id })).json).toEqual({ codigo: "levantamiento_rechazado", motivo: "autoaprobacion" });
    expect((await generar()).estado).toBe(403);
    const dos = await Promise.all([rpc("levantar_conflicto", dueno, datos), rpc("levantar_conflicto", dueno2, datos)]);
    expect(dos.map((r) => r.estado).sort()).toEqual([200, 409]);
    expect((await admin.query("SELECT count(*) AS n FROM app.auditoria WHERE torneo_id = $1 AND accion = 'conflicto.levantado'", [a.id])).rows[0].n).toBe("1");
    expect((await rpc("listar_conflictos", org2, { torneo_id: a.id })).json!["items"][0]).toMatchObject({ estado: "levantado", motivo: datos.motivo, puede_levantar: false });
    expect((await generar()).estado).toBe(200);
  });
  it("P-A bajo concurrencia: N rechazos RT-14 simultáneos dejan N intentos «denegada» y N auditorías; sin cambios y sin huérfanos", async () => {
    const a = await armar(4, 1, { delegadoDe: 1 });
    const N = 6;
    const rs = await Promise.all(Array.from({ length: N }, (_, k) => rpc("confirmar_calendario", org2, { torneo_id: a.id, modo: "sorteo", semilla: 50 + k })));
    expect(rs.every((r) => r.estado === 403 && r.json!["codigo"] === "conflicto_interes")).toBe(true);
    expect(await calendarios(a.id)).toBe(0); expect(await filasPartido(a.id)).toBe(0);
    const r = await resultadosIntento(a.id);
    expect(r).toHaveLength(N); expect(r.every((x) => x.resultado === "denegada" && x.motivo === "rt14")).toBe(true);
    expect(Number((await admin.query("SELECT count(*) AS n FROM app.auditoria WHERE torneo_id = $1 AND accion = 'conflicto.rechazado'", [a.id])).rows[0].n)).toBe(N);
  });
});

describe("ajustes, publicación, editores y regeneración", () => {
  it("flujo completo con auditoría, advertencias, versionado optimista y consecuencias de regenerar", async () => {
    const a = await armar(4);
    expect((await rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "manual" })).estado).toBe(200);
    const o = (await rpc("obtener_calendario", dueno, { torneo_id: a.id })).json!;
    const jornadas = o["jornadas"] as { id: string; numero: number; partidos: { id: string; version: number }[] }[];
    const [p1, p2] = [jornadas[0]!.partidos[0]!, jornadas[0]!.partidos[1]!];
    const base = { torneo_id: a.id };
    // Ajuste con advertencia (misma sede y hora): exige confirmación.
    expect((await rpc("ajustar_partido", dueno, { ...base, partido_id: p1.id, version_base: 1, cambios: { fecha: "2026-05-01", hora: "10:00", sede: "Cancha 1" } })).estado).toBe(200);
    const prev = await rpc("previsualizar_ajuste", dueno, { ...base, partido_id: p2.id, cambios: { fecha: "2026-05-01", hora: "10:00", sede: "Cancha 1" } });
    expect((prev.json!["advertencias"] as unknown[]).length).toBeGreaterThan(0);
    const sinConf = await rpc("ajustar_partido", dueno, { ...base, partido_id: p2.id, version_base: 1, cambios: { fecha: "2026-05-01", hora: "10:00", sede: "Cancha 1" } });
    expect(sinConf.estado).toBe(409); expect(sinConf.json).toMatchObject({ codigo: "advertencias_sin_confirmar" });
    expect((await rpc("ajustar_partido", dueno, { ...base, partido_id: p2.id, version_base: 1, cambios: { fecha: "2026-05-01", hora: "10:00", sede: "Cancha 1" }, confirma: true })).estado).toBe(200);
    const vieja = await rpc("ajustar_partido", dueno, { ...base, partido_id: p1.id, version_base: 1, cambios: { sede: "Otra" } });
    expect(vieja.estado).toBe(409); expect(vieja.json).toMatchObject({ codigo: "version_desactualizada" });
    // Mover de jornada (misma vuelta) e intercambiar localía marcan el calendario como modificado.
    expect((await rpc("ajustar_partido", dueno, { ...base, partido_id: p1.id, version_base: 2, cambios: { intercambiar_localia: true }, confirma: true })).estado).toBe(200);
    expect((await rpc("obtener_calendario", dueno, base)).json!["calendario"].modificado_manualmente).toBe(true);
    // Publicación por jornada.
    expect((await rpc("publicar_jornada", dueno, { jornada_id: jornadas[0]!.id, publicar: true })).json!["jornada"].estado).toBe("publicada");
    expect((await rpc("publicar_jornada", dueno, { jornada_id: jornadas[0]!.id, publicar: false })).estado).toBe(422);   // sin motivo
    expect((await rpc("publicar_jornada", dueno, { jornada_id: jornadas[0]!.id, publicar: false, motivo: "error de sede" })).json!["jornada"].estado).toBe("borrador");
    expect((await rpc("publicar_jornada", dueno, { jornada_id: jornadas[0]!.id, publicar: true })).estado).toBe(200);
    // Editores: asignar, reasignar, indicador, quitar.
    expect((await rpc("asignar_editor", dueno, { ...base, partido_id: p1.id, editor_id: usuario("editor_5d").id })).estado).toBe(200);
    expect((await rpc("asignar_editor", dueno, { ...base, partido_id: p1.id, editor_id: usuario("editor2_5d").id })).json!["asignacion"].reasignada).toBe(true);
    expect((await rpc("asignar_editor", dueno, { ...base, partido_id: p1.id, editor_id: usuario("organizador_5d").id })).estado).toBe(409);
    expect((await rpc("obtener_calendario", dueno, base)).json!["sin_editor"]).toBe(5);
    expect((await rpc("listar_editores_torneo", dueno, base)).json!["items"]).toHaveLength(2);
    expect((await rpc("quitar_editor", dueno, { ...base, partido_id: p1.id, motivo: "cambio" })).estado).toBe(200);
    // Informe de localías y descansos.
    const inf = await rpc("informe_calendario", dueno, base);
    expect(inf.json!["equipos"]).toHaveLength(4);
    // Regenerar: con consecuencias exige aceptarlas; luego archiva el anterior.
    const sinAceptar = await rpc("confirmar_calendario", dueno, { ...base, modo: "sorteo", semilla: 9, regenerar: true, motivo: "rehacer" });
    expect(sinAceptar.estado).toBe(409); expect(sinAceptar.json).toMatchObject({ codigo: "consecuencias_sin_aceptar" });
    expect((await calendarios(a.id))).toBe(1);
    const ok = await rpc("confirmar_calendario", dueno, { ...base, modo: "sorteo", semilla: 9, regenerar: true, acepta: true, motivo: "rehacer" });
    expect(ok.estado).toBe(200);
    expect((await admin.query("SELECT estado, version FROM app.calendario WHERE torneo_id = $1 ORDER BY version", [a.id])).rows).toEqual([{ estado: "archivado", version: 1 }, { estado: "vigente", version: 2 }]);
    expect((await rpc("obtener_calendario", dueno, base)).json!["sin_editor"]).toBe(6);
    const acc = await admin.query("SELECT accion FROM app.auditoria WHERE torneo_id = $1 AND accion LIKE ANY (ARRAY['calendario.%','partido.%','jornada.%','editor.%']) ORDER BY id", [a.id]);
    expect(acc.rows.map((z) => z.accion)).toEqual(["calendario.generado", "partido.ajustado", "partido.ajustado", "partido.ajustado", "jornada.publicada", "jornada.despublicada", "jornada.publicada", "editor.asignado", "editor.asignado", "editor.desasignado", "calendario.regenerado"]);
    expect((await resultadosIntento(a.id)).filter((z) => z.resultado === null)).toHaveLength(0);
  });
  it("con un calendario vigente (generado) el reglamento sigue editable: generar no equivale a iniciar el torneo (RD-REG-02)", async () => {
    const a = await armar(3);
    expect((await rpc("confirmar_calendario", dueno, { torneo_id: a.id, modo: "manual" })).estado).toBe(200);
    const r = await rpc("crear_version_reglamento", dueno, { torneo_id: a.id, version_base: 1, criterios: ["puntos", "resolucion_manual"], wo_activo: true, wo_marcador_ganador: 3, wo_marcador_perdedor: 0, motivo: "x" });
    expect(r.estado).toBe(200);
  });
});
