// Integración de las rutas de 5B (POST /rpc/<operacion>) contra PostgreSQL real (base torneo_test_gw, datos sintéticos).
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
import { OPERACIONES_5B, validar } from "../src/rutas5b.ts";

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

beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
});
afterAll(async () => {
  await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 20 WHERE clave = 'max_equipos_por_torneo'");
  await pasarela.cerrar(); await admin.end();
});

describe("validación de esquemas cerrados (sin base de datos)", () => {
  it("rechaza campos desconocidos, tipos erróneos y faltantes; acepta opcionales ausentes", () => {
    const e = OPERACIONES_5B["obtener_torneo"]!.esquema;
    expect(validar(e, { torneo_id: randomUUID() })).toHaveLength(1);
    expect(() => validar(e, { torneo_id: randomUUID(), rol: "dueno" })).toThrow();
    expect(() => validar(e, { torneo_id: "no-es-uuid" })).toThrow();
    expect(() => validar(e, {})).toThrow();
    expect(() => validar(e, { torneo_id: randomUUID(), __proto__: { x: 1 }, constructor: 1 })).toThrow();
    const l = OPERACIONES_5B["listar_torneos"]!.esquema;
    expect(validar(l, {})).toEqual([null, null]);
    expect(() => validar(l, { limite: 0 })).toThrow(); expect(() => validar(l, { limite: 101 })).toThrow(); expect(() => validar(l, { limite: 1.5 })).toThrow();
    const c = OPERACIONES_5B["crear_version_reglamento"]!.esquema;
    expect(() => validar(c, { torneo_id: randomUUID(), version_base: 1, criterios: "puntos", wo_activo: true, wo_marcador_ganador: 3, wo_marcador_perdedor: 0, motivo: "x" })).toThrow();
  });
  it("las 14 operaciones coinciden con la lista blanca de la base", async () => {
    const r = await admin.query<{ n: string }>("SELECT proname AS n FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')");
    const enBase = new Set(r.rows.map((x) => x.n));
    for (const op of Object.values(OPERACIONES_5B)) expect(enBase.has(op.funcion), op.funcion).toBe(true);
    expect(Object.keys(OPERACIONES_5B)).toHaveLength(14);
  });
});

describe("autenticación y entradas", () => {
  it("sin token, con token alterado o con GET: 401 / 404; nunca se llega a la base", async () => {
    expect((await rpc("listar_torneos", undefined)).estado).toBe(401);
    expect((await rpc("listar_torneos", "abc.def.ghi")).estado).toBe(401);
    const token = await entrar("dueno_5b");
    const alterado = token.slice(0, -3) + (token.endsWith("AAA") ? "BBB" : "AAA");
    expect((await rpc("crear_torneo", alterado, { clave_idempotencia: randomUUID(), nombre: "Liga alterada", temporada: "2026", vueltas: 1 })).estado).toBe(401);
    expect((await fetch(`${base}/rpc/listar_torneos`)).status).toBe(404);
    expect((await rpc("operacion_inexistente", token)).estado).toBe(404);
  });
  it("campos no permitidos (identidad, rol o ámbito enviados por el cliente) y tipos inválidos: 422", async () => {
    const t = await entrar("dueno_5b");
    for (const extra of [{ usuario_id: randomUUID() }, { rol: "dueno" }, { actor_id: randomUUID() }, { creado_por: randomUUID() }, { aal: "aal2" }]) {
      const r = await crear(t, extra);
      expect(r.estado, JSON.stringify(extra)).toBe(422); expect(r.json).toEqual({ codigo: "entrada_invalida" });
    }
    expect((await rpc("listar_torneos", t, { limite: 101 })).estado).toBe(422);
    expect((await rpc("obtener_torneo", t, { torneo_id: "x" })).estado).toBe(422);
    expect((await crear(t, { vueltas: 3 })).estado).toBe(422);
    expect((await crear(t, { nombre: "ab" })).json).toEqual({ codigo: "entrada_invalida" });
    expect((await rpc("listar_torneos", t, { cursor: "no-valido" })).estado).toBe(422);
  });
});

describe("roles y niveles de garantía (HTTP 403 con motivo genérico)", () => {
  it("editor, sin rol y dueño sin segundo factor verificado son denegados con su motivo", async () => {
    const editor = await entrar("editor_5b", false);
    const r1 = await rpc("listar_torneos", editor);
    expect(r1.estado).toBe(403); expect(r1.json).toEqual({ codigo: "acceso_denegado", motivo: "sin_rol_administrativo" });
    const sinRol = await entrar("sin_rol", false);
    expect((await crear(sinRol)).json).toEqual({ codigo: "acceso_denegado", motivo: "sin_rol_administrativo" });
    const aal1 = await entrar("dueno_5b", false);
    expect((await crear(aal1)).json).toEqual({ codigo: "acceso_denegado", motivo: "garantia_insuficiente" });
    const ev = await admin.query("SELECT count(*)::int AS n FROM app.evento_seguridad WHERE tipo = 'acceso.denegado' AND detalle ->> 'origen' = '5b'");
    expect(ev.rows[0].n).toBeGreaterThanOrEqual(3);
  });
});

describe("flujo completo del dueño", () => {
  it("crea (201), reintenta (200 idéntico), versiona el reglamento, inscribe y corrige equipos, pagina y audita", async () => {
    const t = await entrar("dueno_5b");
    const clave = randomUUID(), nom = nombre("Liga Nacional");
    const cuerpo = { clave_idempotencia: clave, nombre: nom, temporada: "2026-2027", descripcion: "Torneo de demostración", vueltas: 2 };
    const a = await rpc("crear_torneo", t, cuerpo);
    expect(a.estado).toBe(201); expect(a.json!["meta"]).toEqual({ reutilizada: false });
    const b = await rpc("crear_torneo", t, cuerpo);
    expect(b.estado).toBe(200); expect(b.json!["meta"]).toEqual({ reutilizada: true });
    expect(b.json!["resultado"]).toEqual(a.json!["resultado"]);
    const id = a.json!["resultado"].torneo.id as string;
    const mismaClaveOtroCuerpo = await rpc("crear_torneo", t, { ...cuerpo, vueltas: 1 });
    expect(mismaClaveOtroCuerpo.estado).toBe(409); expect(mismaClaveOtroCuerpo.json).toEqual({ codigo: "clave_idempotencia_reutilizada" });
    const dup = await rpc("crear_torneo", t, { ...cuerpo, clave_idempotencia: randomUUID(), nombre: nom.toUpperCase() });
    expect(dup.estado).toBe(409); expect(dup.json).toEqual({ codigo: "torneo_duplicado" });
    expect((await admin.query("SELECT count(*)::int AS n FROM app.torneo WHERE id = $1", [id])).rows[0].n).toBe(1);

    const ficha = await rpc("obtener_torneo", t, { torneo_id: id });
    expect(ficha.estado).toBe(200); expect(ficha.json!["rol_efectivo"]).toBe("dueno"); expect(ficha.json!["torneo"].estado).toBe("borrador");

    // Reglamento
    const v2 = await rpc("crear_version_reglamento", t, { torneo_id: id, version_base: 1, criterios: ["puntos", "diferencia_goles", "resolucion_manual"], wo_activo: true, wo_marcador_ganador: 3, wo_marcador_perdedor: 0, motivo: "Se simplifica el desempate" });
    expect(v2.estado).toBe(200); expect(v2.json!["reglamento"].version).toBe(2);
    const viejo = await rpc("crear_version_reglamento", t, { torneo_id: id, version_base: 1, criterios: ["puntos", "resolucion_manual"], wo_activo: true, wo_marcador_ganador: 3, wo_marcador_perdedor: 0, motivo: "Base vieja" });
    expect(viejo.estado).toBe(409); expect(viejo.json).toEqual({ codigo: "version_desactualizada" });
    const hist = await rpc("listar_reglamentos", t, { torneo_id: id });
    expect(hist.json!["items"].map((x: { version: number }) => x.version)).toEqual([2, 1]);

    // Equipos
    const e1 = await rpc("inscribir_equipo", t, { torneo_id: id, nombre: "Peña FC", abreviatura: "pen", color_principal: "#0a2358", color_secundario: "#ffffff" });
    expect(e1.estado).toBe(200); expect(e1.json!["equipo"].abreviatura).toBe("PEN");
    expect((await rpc("inscribir_equipo", t, { torneo_id: id, nombre: "Pena FC", abreviatura: "PNA", color_principal: "#112233", color_secundario: "#FFFFFF" })).estado).toBe(200);
    const dupEquipo = await rpc("inscribir_equipo", t, { torneo_id: id, nombre: "PEÑA FC", abreviatura: "XXX", color_principal: "#112233", color_secundario: "#FFFFFF" });
    expect(dupEquipo.estado).toBe(409); expect(dupEquipo.json).toEqual({ codigo: "equipo_nombre_duplicado" });
    const eq = e1.json!["equipo"] as { id: string; version: number };
    const corr = await rpc("corregir_equipo", t, { inscripcion_id: eq.id, version_base: 1, nombre: "Peña Fútbol Club", abreviatura: "PFC", color_principal: "#0A2358", color_secundario: "#FFD700" });
    expect(corr.estado).toBe(200); expect(corr.json!["equipo"].version).toBe(2);
    const rep = await rpc("corregir_equipo", t, { inscripcion_id: eq.id, version_base: 1, nombre: "Otra vez", abreviatura: "PFC", color_principal: "#0A2358", color_secundario: "#FFD700" });
    expect(rep.estado).toBe(409); expect(rep.json).toEqual({ codigo: "version_desactualizada" });
    const p1 = await rpc("listar_equipos", t, { torneo_id: id, limite: 1 });
    expect(p1.json!["items"]).toHaveLength(1); expect(typeof p1.json!["siguiente"]).toBe("string");
    const p2 = await rpc("listar_equipos", t, { torneo_id: id, limite: 1, cursor: p1.json!["siguiente"] });
    expect(p2.json!["items"]).toHaveLength(1); expect(p2.json!["items"][0].id).not.toBe(p1.json!["items"][0].id);
    expect((await rpc("obtener_equipo", t, { inscripcion_id: eq.id })).json!["equipo"].nombre).toBe("Peña Fútbol Club");

    // Cupo (409) con un máximo reducido; se restaura al terminar
    await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 2 WHERE clave = 'max_equipos_por_torneo'");
    const lleno = await rpc("inscribir_equipo", t, { torneo_id: id, nombre: "Tercero", abreviatura: "TER", color_principal: "#112233", color_secundario: "#FFFFFF" });
    await admin.query("UPDATE app.parametro_plataforma SET valor_entero = 20 WHERE clave = 'max_equipos_por_torneo'");
    expect(lleno.estado).toBe(409); expect(lleno.json).toEqual({ codigo: "cupo_equipos_agotado" });

    // Auditoría y ausencia de secretos
    const aud = await admin.query<{ accion: string }>("SELECT accion FROM app.auditoria WHERE torneo_id = $1 ORDER BY id", [id]);
    expect(aud.rows.map((x) => x.accion)).toEqual(["torneo.creado", "reglamento.version_creada", "inscripcion.creada", "inscripcion.creada", "inscripcion.modificada"]);
    for (const r of [a, b, ficha, v2, hist, e1]) expect(r.texto).not.toMatch(/contrasena|password|secreto|token/i);
    const permisos = await rpc("consultar_permisos", t, { torneo_id: id });
    expect(permisos.json!["acciones"].gestionar_organizadores).toBe(true);
  });
});

describe("organizadores, asignaciones y aislamiento entre torneos", () => {
  it("el organizador crea y queda asignado solo a su torneo; no ve ni toca torneos ajenos; respuesta idéntica a «inexistente»", async () => {
    const dueno = await entrar("dueno_5b");
    const org = await entrar("organizador_5b");
    const ajeno = (await crear(dueno)).json!["resultado"].torneo.id as string;
    const propio = await crear(org);
    expect(propio.estado).toBe(201); expect(propio.json!["resultado"].asignacion.origen).toBe("creacion");
    const miId = propio.json!["resultado"].torneo.id as string;
    expect((await rpc("obtener_torneo", org, { torneo_id: miId })).json!["rol_efectivo"]).toBe("organizador");
    const lista = (await rpc("listar_torneos", org)).json!["items"].map((x: { id: string }) => x.id);
    expect(lista).toContain(miId); expect(lista).not.toContain(ajeno);
    const denegados = await Promise.all([
      rpc("obtener_torneo", org, { torneo_id: ajeno }), rpc("obtener_torneo", org, { torneo_id: randomUUID() }),
    ]);
    for (const d of denegados) { expect(d.estado).toBe(403); expect(d.json).toEqual({ codigo: "acceso_denegado", motivo: "sin_permiso" }); }
    for (const [op, cuerpo] of [
      ["listar_equipos", { torneo_id: ajeno }], ["listar_reglamentos", { torneo_id: ajeno }],
      ["inscribir_equipo", { torneo_id: ajeno, nombre: "Intruso", abreviatura: "INT", color_principal: "#112233", color_secundario: "#FFFFFF" }],
      ["crear_version_reglamento", { torneo_id: ajeno, version_base: 1, criterios: ["resolucion_manual"], wo_activo: true, wo_marcador_ganador: 3, wo_marcador_perdedor: 0, motivo: "x" }],
      ["listar_asignaciones", { torneo_id: miId }], ["listar_candidatos_organizador", { torneo_id: miId }],
      ["asignar_organizador", { torneo_id: miId, usuario_id: usuario("organizador2_5b").id, motivo: "intento" }],
    ] as const) {
      const r = await rpc(op, org, cuerpo);
      expect(r.estado, op).toBe(403); expect((r.json as { motivo: string }).motivo, op).toBe("sin_permiso");
    }
    // Una inscripción ajena tampoco se consulta por identificador
    const eq = (await rpc("inscribir_equipo", dueno, { torneo_id: ajeno, nombre: "Equipo ajeno", abreviatura: "AJE", color_principal: "#112233", color_secundario: "#FFFFFF" })).json!["equipo"].id as string;
    expect((await rpc("obtener_equipo", org, { inscripcion_id: eq })).json).toEqual({ codigo: "acceso_denegado", motivo: "sin_permiso" });
    expect((await rpc("corregir_equipo", org, { inscripcion_id: eq, version_base: 1, nombre: "Hack", abreviatura: "HCK", color_principal: "#112233", color_secundario: "#FFFFFF" })).estado).toBe(403);
  });

  it("el dueño asigna y revoca (segundo factor reciente); la revocación surte efecto en la siguiente operación", async () => {
    const dueno = await entrar("dueno_5b");
    const org2 = await entrar("organizador2_5b");
    const id = (await crear(dueno)).json!["resultado"].torneo.id as string;
    const u2 = usuario("organizador2_5b").id;
    expect((await rpc("obtener_torneo", org2, { torneo_id: id })).estado).toBe(403);
    const cand = await rpc("listar_candidatos_organizador", dueno, { torneo_id: id });
    expect(cand.json!["items"].map((x: { usuario_id: string }) => x.usuario_id)).toContain(u2);
    const antiguo = tokenConFactorAntiguo(dueno, 3600);
    const sinFactor = await rpc("asignar_organizador", antiguo, { torneo_id: id, usuario_id: u2, motivo: "Apoyo" });
    expect(sinFactor.estado).toBe(403); expect(sinFactor.json).toEqual({ codigo: "acceso_denegado", motivo: "mfa_no_reciente" });
    const ok = await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: u2, motivo: "Apoyo en la liga" });
    expect(ok.estado).toBe(200);
    const dup = await rpc("asignar_organizador", dueno, { torneo_id: id, usuario_id: u2, motivo: "otra vez" });
    expect(dup.estado).toBe(409); expect(dup.json).toEqual({ codigo: "asignacion_duplicada" });
    expect((await rpc("obtener_torneo", org2, { torneo_id: id })).json!["rol_efectivo"]).toBe("organizador");
    expect((await rpc("listar_asignaciones", dueno, { torneo_id: id })).json!["items"][0].estado).toBe("activa");
    expect((await rpc("revocar_organizador", antiguo, { torneo_id: id, usuario_id: u2, motivo: "x" })).json).toEqual({ codigo: "acceso_denegado", motivo: "mfa_no_reciente" });
    expect((await rpc("revocar_organizador", dueno, { torneo_id: id, usuario_id: u2, motivo: "Fin del apoyo" })).estado).toBe(200);
    expect((await rpc("obtener_torneo", org2, { torneo_id: id })).estado).toBe(403);   // misma sesión y mismo token: sin autoridad residual
    expect((await rpc("revocar_organizador", dueno, { torneo_id: id, usuario_id: u2, motivo: "otra vez" })).estado).toBe(422);
    const auds = await admin.query<{ accion: string }>("SELECT accion FROM app.auditoria WHERE torneo_id = $1 AND accion LIKE 'torneo.organizador%' ORDER BY id", [id]);
    expect(auds.rows.map((x) => x.accion)).toEqual(["torneo.organizador_asignado", "torneo.organizador_revocado"]);
  });
});

describe("errores internos controlados", () => {
  it("RD-REG-02 abierta: con calendario vigente y todos los partidos programados, la guarda falla cerrado (409 decision_pendiente) sin detalle; archivado el calendario, vuelve a funcionar", async () => {
    const t = await entrar("dueno_5b");
    const id = (await crear(t)).json!["resultado"].torneo.id as string;
    const uid = usuario("dueno_5b").id;
    // Contrato 5D: se arma por la vía administrativa de prueba un calendario mínimo vigente (2 equipos, 1 partido «programado»).
    const eq = (await admin.query<{ id: string }>("INSERT INTO app.inscripcion (torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES ($1,'Equipo A','AAA','#0A2358','#FFFFFF',$2), ($1,'Equipo B','BBB','#0A2358','#FFFFFF',$2) RETURNING id", [id, uid])).rows.map((x) => x.id).sort();
    const cal = (await admin.query<{ id: string }>("INSERT INTO app.calendario (torneo_id, version, algoritmo, modo_orden, orden, vueltas, jornadas, partidos, creado_por) VALUES ($1,1,'circulo-v1','manual',$2,1,1,1,$3) RETURNING id", [id, eq, uid])).rows[0]!.id;
    const jor = (await admin.query<{ id: string }>("INSERT INTO app.jornada (torneo_id, calendario_id, numero, vuelta) VALUES ($1,$2,1,1) RETURNING id", [id, cal])).rows[0]!.id;
    await admin.query("INSERT INTO app.partido (torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id) VALUES ($1,$2,$3,1,$4,$5)", [id, cal, jor, eq[0], eq[1]]);
    const cuerpo = { torneo_id: id, version_base: 1, criterios: ["puntos", "resolucion_manual"], wo_activo: true, wo_marcador_ganador: 3, wo_marcador_perdedor: 0, motivo: "bloqueado" };
    const r = await rpc("crear_version_reglamento", t, cuerpo);
    expect(r.estado).toBe(409); expect(r.json).toEqual({ codigo: "decision_pendiente" });
    expect(r.texto).not.toMatch(/partido|contrato|TC501|app\./i);
    await admin.query("UPDATE app.calendario SET estado = 'archivado', archivado_por = $2, archivado_en = now() WHERE id = $1", [cal, uid]);
    expect((await rpc("crear_version_reglamento", t, { ...cuerpo, motivo: "ya sin calendario vigente" })).estado).toBe(200);
  });
  it("sesión revocada: 401 en las rutas de 5B", async () => {
    const t = await entrar("dueno_5b");
    await admin.query("UPDATE dev.sesion SET revocada_en = now() WHERE usuario_id = $1", [usuario("dueno_5b").id]);
    const r = await rpc("listar_torneos", t);
    expect(r.estado).toBe(401);
    await admin.query("UPDATE dev.sesion SET revocada_en = NULL WHERE usuario_id = $1 AND expira_en > now()", [usuario("dueno_5b").id]);
  });
});
