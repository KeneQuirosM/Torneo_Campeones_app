// 5E-2 (incremento 1) · Jugadores y plantillas contra PostgreSQL real (base torneo_test_gw, datos sintéticos): esquemas cerrados, permisos del delegado
// sobre su propio equipo, dorsal único, homónimos (concurrentes y entre equipos), verificación con RT-14, idempotencia, versión, bajas con historial,
// P-A, aislamiento entre torneos y ausencia de datos personales en auditoría.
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
let dueno: string, org: string, org2: string, del1: string, del2: string, del3: string, ed: string;
beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
  dueno = await entrar("dueno_5e2"); org = await entrar("organizador_5e2"); org2 = await entrar("organizador2_5e2");
  del1 = await entrar("delegado_5e2"); del2 = await entrar("delegado2_5e2"); del3 = await entrar("delegado3_5e2"); ed = await entrar("editor_5e2");
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

interface Armado { id: string; equipos: string[] }
/** Torneo con 4 equipos. Delegados: del1→E0, del2→E1, org→E2 (para RT-14 al verificar). Editor de torneo sin partidos asignados. */
async function armar(): Promise<Armado> {
  const t = await rpc("crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: `Liga ${randomUUID().slice(0, 8)}`, temporada: "2026", vueltas: 1 });
  const id = t.json!["resultado"].torneo.id as string;
  const equipos: string[] = [];
  for (let i = 0; i < 4; i++) {
    const e = await rpc("inscribir_equipo", dueno, { torneo_id: id, nombre: `Equipo ${LETRAS[i]} ${id.slice(0, 4)}`, abreviatura: `E${LETRAS[i]}${LETRAS[(i * 3) % 16]}`, color_principal: "#0A2358", color_secundario: "#FFFFFF" });
    expect(e.estado, `equipo ${i}`).toBe(200);
    equipos.push(e.json!["equipo"].id as string);
  }
  for (const k of ["organizador_5e2", "organizador2_5e2"]) expect((await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: usuario(k).id, motivo: "sintético" })).estado).toBe(200);
  const d = usuario("dueno_5e2").id;
  await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1,$2,'editor','dueno',$3,'sintético')", [id, usuario("editor_5e2").id, d]);
  for (const [k, i] of [["delegado_5e2", 0], ["delegado2_5e2", 1], ["organizador_5e2", 2]] as const)
    await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES ($1,$2,'delegado',$3,'dueno',$4,'sintético')", [id, usuario(k).id, equipos[i], d]);
  return { id, equipos };
}
const alta = (token: string, a: Armado, eq: number, datos: Record<string, unknown>, clave: string = randomUUID()): Promise<Resp> =>
  rpc("operar_jugador", token, { torneo_id: a.id, inscripcion_id: a.equipos[eq], operacion: "alta", clave_idempotencia: clave, datos });
const oper = (token: string, a: Armado, eq: number, operacion: string, jugador: string, version: number, datos?: Record<string, unknown>, clave: string = randomUUID()): Promise<Resp> =>
  rpc("operar_jugador", token, { torneo_id: a.id, inscripcion_id: a.equipos[eq], operacion, jugador_id: jugador, version_base: version, clave_idempotencia: clave, ...(datos ? { datos } : {}) });
const fila = async (id: string) => (await admin.query("SELECT estado, version, dorsal FROM app.jugador WHERE id = $1", [id])).rows[0] as { estado: string; version: number; dorsal: number | null };
const n = async (sql: string, args: unknown[]): Promise<number> => Number((await admin.query(sql, args)).rows[0].n);
const intentos = async (torneo: string) =>
  (await admin.query<{ operacion: string; resultado: string | null; codigo: string | null }>(
    "SELECT i.operacion, r.resultado, r.codigo FROM app.intento_operacion i LEFT JOIN app.resultado_intento r ON r.intento_id = i.id WHERE i.torneo_id = $1 ORDER BY i.creado_en", [torneo])).rows;
const J = (nombre: string, apellidos: string, extra: Record<string, unknown> = {}) => ({ nombre, apellidos, es_menor: false, ...extra });

describe("esquemas cerrados y autenticación", () => {
  it("sin token 401; claves, tipos y rangos inválidos 422 sin abrir intentos ni tocar la base", async () => {
    const a = await armar();
    for (const r of ["obtener_plantillas", "mis_plantillas", "operar_jugador"]) expect((await rpc(r, undefined, {})).estado, r).toBe(401);
    const b = { torneo_id: a.id, inscripcion_id: a.equipos[0], operacion: "alta", clave_idempotencia: randomUUID(), datos: J("Ana", "Rojas") };
    for (const cuerpo of [
      { ...b, estado: "activo" }, { ...b, operacion: "fichar" }, { ...b, clave_idempotencia: "x" }, { ...b, inscripcion_id: "x" },
      { ...b, jugador_id: randomUUID() }, { ...b, version_base: 1 },                                   // el alta no lleva jugador ni versión
      { ...b, datos: { ...J("Ana", "Rojas"), documento: "123" } }, { ...b, datos: { ...J("Ana", "Rojas"), correo: "a@ejemplo.invalid" } },
      { ...b, datos: { ...J("Ana", "Rojas"), telefono: "1" } }, { ...b, datos: { ...J("Ana", "Rojas"), fecha_nacimiento: "2010-01-01" } },
      { ...b, datos: { ...J("Ana", "Rojas"), foto: "x" } }, { ...b, datos: { ...J("Ana", "Rojas"), estado: "activo" } },
      { ...b, datos: { ...J("Ana", "Rojas"), dorsal: 100 } }, { ...b, datos: { ...J("Ana", "Rojas"), dorsal: -1 } }, { ...b, datos: { ...J("Ana", "Rojas"), dorsal: "7" } },
      { ...b, datos: { ...J("Ana", "Rojas"), posicion: "extremo" } }, { ...b, datos: { ...J("Ana", "Rojas"), es_menor: "no" } },
      { ...b, datos: { ...J("", "Rojas") } }, { ...b, datos: { ...J("A".repeat(61), "Rojas") } }, { ...b, datos: { ...J("Ana\u0007", "Rojas") } },
      { ...b, operacion: "baja", jugador_id: randomUUID(), version_base: 1, datos: { motivo: "x".repeat(201) } },
      { ...b, operacion: "verificar", jugador_id: randomUUID(), version_base: 1, datos: { decision: "quizá" } },
      { ...b, operacion: "editar", jugador_id: randomUUID(), version_base: 0, datos: { dorsal: 3 } },
    ]) {
      const r = await rpc("operar_jugador", dueno, cuerpo);
      expect(r.estado, JSON.stringify(cuerpo)).toBe(422); expect(r.json).toEqual({ codigo: "entrada_invalida" });
    }
    expect((await rpc("obtener_plantillas", dueno, { torneo_id: a.id, extra: 1 })).estado).toBe(422);
    expect((await rpc("mis_plantillas", del1, { torneo_id: a.id })).estado).toBe(422);
    expect(await n("SELECT count(*) AS n FROM app.jugador WHERE torneo_id = $1", [a.id])).toBe(0);
    expect((await intentos(a.id)).filter((i) => i.operacion.startsWith("jugador."))).toHaveLength(0);
  });
});

describe("permisos y aislamiento", () => {
  it("el delegado gestiona solo su equipo; editor y usuarios sin rol no; organizador y dueño sí; roles ajenos al torneo no", async () => {
    const a = await armar();
    const r1 = await alta(del1, a, 0, J("Luis", "Vega", { dorsal: 9, posicion: "delantero" }));
    expect(r1.estado, r1.texto).toBe(200); expect(r1.json).toMatchObject({ ok: true, repetida: false, estado: "activo", version: 1, requiere_verificacion: false });
    expect((await alta(del1, a, 1, J("Pedro", "Mora"))).estado).toBe(403);          // equipo ajeno
    expect((await alta(del2, a, 0, J("Pedro", "Mora"))).estado).toBe(403);
    expect((await alta(ed, a, 0, J("Pedro", "Mora"))).estado).toBe(403);            // el editor no gestiona plantillas
    expect((await alta(del3, a, 0, J("Pedro", "Mora"))).estado).toBe(403);          // delegado sin rol en este torneo
    const o = await alta(org2, a, 1, J("Pedro", "Mora", { dorsal: 9 }));
    expect(o.estado, o.texto).toBe(200);
    const d = await alta(dueno, a, 3, J("Raúl", "Solano"));
    expect(d.estado, d.texto).toBe(200);
    const otro = await armar();
    expect((await alta(dueno, otro, 0, J("Hugo", "Brenes"))).estado).toBe(200);
    expect((await rpc("operar_jugador", dueno, { torneo_id: a.id, inscripcion_id: otro.equipos[0], operacion: "alta", clave_idempotencia: randomUUID(), datos: J("Cruz", "Zeta") })).estado).toBe(422);   // equipo de otro torneo
    expect((await rpc("obtener_plantillas", del1, { torneo_id: a.id })).estado).toBe(403);   // el delegado no ve el panel administrativo
    expect((await rpc("obtener_plantillas", dueno, { torneo_id: otro.id })).estado).toBe(200);
    const mis = await rpc("mis_plantillas", del1);
    expect(mis.estado).toBe(200);
    const items = (mis.json!["items"] as { torneo: { id: string }; equipo: { id: string }; jugadores: { nombre: string }[] }[]).filter((i) => i.torneo.id === a.id);   // el delegado de prueba pudo serlo en otros torneos
    expect(items.map((i) => i.equipo.id)).toEqual([a.equipos[0]]);
    expect(items[0]!.jugadores.map((j) => j.nombre)).toEqual(["Luis"]);              // solo su equipo
    expect((await rpc("mis_plantillas", ed)).json!["items"]).toEqual([]);
    expect((await rpc("mis_plantillas", org2)).json!["items"]).toEqual([]);
    const todos = JSON.stringify((await rpc("mis_plantillas", del2)).json);
    expect(todos).not.toContain("Luis");
    // La base registra cada rechazo (P-A), también el del delegado.
    const it = (await intentos(a.id)).filter((i) => i.operacion === "jugador.alta");
    expect(it.filter((i) => i.resultado === "denegada").length).toBeGreaterThanOrEqual(4);
    expect(it.every((i) => i.resultado !== null)).toBe(true);
  });
});

describe("dorsal, edición, versión, idempotencia y bajas", () => {
  it("dorsal único por equipo; mismo dorsal en otro equipo permitido; edición con versión; baja libera el dorsal y conserva el historial", async () => {
    const a = await armar();
    const j1 = (await alta(del1, a, 0, J("Marco", "Salas", { dorsal: 10 }))).json!;
    const dup = await alta(del1, a, 0, J("Iván", "Quesada", { dorsal: 10 }));
    expect(dup.estado).toBe(409); expect(dup.json).toEqual({ codigo: "dorsal_duplicado" });
    expect((await alta(dueno, a, 1, J("Iván", "Quesada", { dorsal: 10 }))).estado).toBe(200);
    const ed1 = await oper(del1, a, 0, "editar", j1["jugador_id"], 1, { posicion: "portero" });
    expect(ed1.json).toMatchObject({ ok: true, version: 2, estado: "activo" });
    const vieja = await oper(del1, a, 0, "editar", j1["jugador_id"], 1, { dorsal: 11 });
    expect(vieja.estado).toBe(409); expect(vieja.json).toEqual({ codigo: "version_desactualizada" });
    const sin = await oper(del1, a, 0, "editar", j1["jugador_id"], 2, { posicion: "portero" });
    expect(sin.estado).toBe(409); expect(sin.json).toEqual({ codigo: "sin_cambios" });
    const baja = await oper(del1, a, 0, "baja", j1["jugador_id"], 2, { motivo: "se mudó" });
    expect(baja.json).toMatchObject({ ok: true, estado: "baja", version: 3 });
    expect((await fila(j1["jugador_id"])).estado).toBe("baja");                    // baja lógica: el registro permanece
    expect(await n("SELECT count(*) AS n FROM app.historial_jugador WHERE jugador_id = $1", [j1["jugador_id"]])).toBe(3);
    expect((await oper(del1, a, 0, "editar", j1["jugador_id"], 3, { dorsal: 4 })).json).toEqual({ codigo: "jugador_no_editable" });
    expect((await alta(del1, a, 0, J("Nuevo", "Jugador", { dorsal: 10 }))).estado).toBe(200);   // el dorsal de una baja queda libre
    const mod = await admin.query("UPDATE app.historial_jugador SET motivo = 'x' WHERE jugador_id = $1", [j1["jugador_id"]]).then(() => "ok", (e: { code?: string }) => e.code);
    expect(mod).toBe("TC403");                                                      // el historial es inmutable
  });
  it("idempotencia: misma clave y solicitud → la respuesta original sin efectos nuevos; misma clave con otra solicitud → 409; simultáneas → un solo registro", async () => {
    const a = await armar();
    const clave = randomUUID();
    const r1 = await alta(del1, a, 0, J("Ana", "Pérez", { dorsal: 5 }), clave);
    const r2 = await alta(del1, a, 0, J("Ana", "Pérez", { dorsal: 5 }), clave);
    expect(r2.estado).toBe(200); expect(r2.json).toMatchObject({ jugador_id: r1.json!["jugador_id"], repetida: true });
    expect(await n("SELECT count(*) AS n FROM app.jugador WHERE torneo_id = $1", [a.id])).toBe(1);
    const otra = await alta(del1, a, 0, J("Ana", "Pérez", { dorsal: 6 }), clave);
    expect(otra.estado).toBe(409); expect(otra.json).toEqual({ codigo: "clave_idempotencia_reutilizada" });
    const c2 = randomUUID();
    const rs = await Promise.all([1, 2, 3, 4].map(() => alta(del1, a, 0, J("Sara", "Cruz", { dorsal: 7 }), c2)));
    expect(rs.every((r) => r.estado === 200)).toBe(true);
    expect(await n("SELECT count(*) AS n FROM app.jugador WHERE torneo_id = $1 AND nombre = 'Sara'", [a.id])).toBe(1);
    // Rollback: una alta rechazada por dorsal no deja registros, historial ni auditoría.
    const antes = await n("SELECT count(*) AS n FROM app.historial_jugador WHERE torneo_id = $1", [a.id]);
    expect((await alta(del1, a, 0, J("Otra", "Persona", { dorsal: 7 }))).estado).toBe(409);
    expect(await n("SELECT count(*) AS n FROM app.historial_jugador WHERE torneo_id = $1", [a.id])).toBe(antes);
    expect(await n("SELECT count(*) AS n FROM app.jugador WHERE torneo_id = $1 AND nombre = 'Otra'", [a.id])).toBe(0);
  });
  it("dos ediciones simultáneas con la misma versión: una gana y la otra recibe version_desactualizada", async () => {
    const a = await armar();
    const j = (await alta(del1, a, 0, J("Beto", "Lara", { dorsal: 2 }))).json!;
    const rs = await Promise.all([oper(del1, a, 0, "editar", j["jugador_id"], 1, { dorsal: 12 }), oper(dueno, a, 0, "editar", j["jugador_id"], 1, { dorsal: 13 })]);
    expect(rs.map((r) => r.estado).sort()).toEqual([200, 409]);
    expect((await fila(j["jugador_id"])).version).toBe(2);
  });
});

describe("homónimos y verificación", () => {
  it("el mismo nombre normalizado (mayúsculas, tildes, espacios) queda pendiente; el delegado solo ve el estado; RT-14 impide verificar al delegado de uno de los equipos", async () => {
    const a = await armar();
    const j1 = (await alta(del1, a, 0, J("José", "Núñez  Mora", { dorsal: 1 }))).json!;
    expect(j1["estado"]).toBe("activo");
    const j2 = (await alta(del2, a, 1, J("JOSE", "nuñez mora", { dorsal: 1 }))).json!;
    expect(j2).toMatchObject({ estado: "pendiente_verificacion", requiere_verificacion: true });
    // El delegado del equipo 1 ve a su pendiente, sin ningún dato del otro registro.
    const mis = JSON.stringify((await rpc("mis_plantillas", del2)).json);
    expect(mis).toContain("pendiente_verificacion"); expect(mis).not.toContain("Núñez"); expect(mis).not.toMatch(/coincidencia|otro_/);
    // El delegado no verifica; el organizador que además es delegado de un equipo del par (E2 no está en el par) sí puede.
    expect((await oper(del2, a, 1, "verificar", j2["jugador_id"], 1, { decision: "homonimo" })).estado).toBe(403);
    expect((await oper(ed, a, 1, "verificar", j2["jugador_id"], 1, { decision: "homonimo" })).estado).toBe(403);
    const panel = await rpc("obtener_plantillas", org2, { torneo_id: a.id });
    expect(panel.estado, panel.texto).toBe(200);
    const pend = panel.json!["pendientes"] as { puede_resolver: boolean }[];
    expect(pend).toHaveLength(1); expect(pend[0]!.puede_resolver).toBe(true);
    const ok = await oper(org2, a, 1, "verificar", j2["jugador_id"], 1, { decision: "homonimo" });
    expect(ok.json).toMatchObject({ ok: true, estado: "activo", version: 2 });
    expect(await n("SELECT count(*) AS n FROM app.auditoria WHERE accion = 'jugador.duplicado_resuelto' AND torneo_id = $1", [a.id])).toBe(1);
    // Misma persona: el registro duplicado se rechaza y deja de contar.
    const j3 = (await alta(del1, a, 0, J("Kenia", "Rojas", { dorsal: 4 }))).json!;
    const j4 = (await alta(dueno, a, 3, J("Kenia", "Rojas", { dorsal: 4 }))).json!;
    expect(j4["estado"]).toBe("pendiente_verificacion");
    const mp = await oper(dueno, a, 3, "verificar", j4["jugador_id"], 1, { decision: "misma_persona" });
    expect(mp.json).toMatchObject({ ok: true, estado: "rechazado" });
    expect((await fila(j3["jugador_id"])).estado).toBe("activo");
    expect((await oper(dueno, a, 3, "verificar", j4["jugador_id"], 2, { decision: "homonimo" })).estado).toBe(409);   // ya resuelto
  });
  it("RT-14: el organizador que es delegado de un equipo del par no puede verificar; el rechazo queda persistido (P-A)", async () => {
    const a = await armar();
    await alta(dueno, a, 3, J("Mario", "Chaves"));
    const p = (await alta(dueno, a, 2, J("Mario", "Chaves"))).json!;         // E2 es el equipo del que org es delegado
    expect(p["estado"]).toBe("pendiente_verificacion");
    const r = await oper(org, a, 2, "verificar", p["jugador_id"], 1, { decision: "homonimo" });
    expect(r.estado).toBe(403);
    const it = (await intentos(a.id)).filter((i) => i.operacion === "jugador.verificar");
    expect(it.some((i) => i.resultado === "denegada")).toBe(true);
    expect((await fila(p["jugador_id"])).estado).toBe("pendiente_verificacion");
    expect((await oper(org2, a, 2, "verificar", p["jugador_id"], 1, { decision: "homonimo" })).estado).toBe(200);
  });
  it("dos altas simultáneas del mismo nombre: exactamente un activo y un pendiente (sin identidad duplicada)", async () => {
    const a = await armar();
    const rs = await Promise.all([alta(del1, a, 0, J("Gabriel", "Torres")), alta(del2, a, 1, J("Gabriel", "Torres"))]);
    expect(rs.every((r) => r.estado === 200)).toBe(true);
    expect(rs.map((r) => r.json!["estado"]).sort()).toEqual(["activo", "pendiente_verificacion"]);
    expect(await n("SELECT count(*) AS n FROM app.jugador WHERE torneo_id = $1 AND estado = 'activo'", [a.id])).toBe(1);
  });
});

describe("minimización y auditoría", () => {
  it("la auditoría y las respuestas no contienen nombres ni datos personales; no existen columnas de datos personales", async () => {
    const a = await armar();
    const r = await alta(del1, a, 0, J("Zacarías", "Quirós Ulate", { dorsal: 8, es_menor: true }));
    expect(r.texto).not.toMatch(/Zacar|Quir/);
    const aud = JSON.stringify((await admin.query("SELECT antes, despues, motivo FROM app.auditoria WHERE torneo_id = $1 AND accion LIKE 'jugador.%'", [a.id])).rows);
    expect(aud).not.toMatch(/Zacar|Quir|Ulate/);
    const cols = (await admin.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'jugador'")).rows.map((x) => x.column_name as string);
    for (const prohibida of ["documento", "correo", "telefono", "direccion", "foto", "fecha_nacimiento", "nombre_publico"]) expect(cols).not.toContain(prohibida);
    // es_menor es información interna: no sale en la vista del editor (que no ve plantillas) ni de otros delegados.
    expect(JSON.stringify((await rpc("mis_plantillas", del2)).json)).not.toContain("Zacar");
    expect((await intentos(a.id)).every((i) => i.resultado !== null || !i.operacion.startsWith("jugador."))).toBe(true);
  });
});
