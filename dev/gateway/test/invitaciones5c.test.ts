// 5C · Roles, permisos e invitaciones a través de la pasarela contra PostgreSQL real (base torneo_test_gw, datos sintéticos).
// Verifica: esquemas cerrados, token solo en la respuesta de «invitar» y nunca en la base ni en los registros, un solo uso, aceptación
// atómica y concurrente, cuenta nueva por invitación, revocación inmediata, vencimiento y protección del último dueño.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { RAIZ } from "../../scripts/comun.ts";
import type { Fixtures } from "../../scripts/sembrar.ts";
import { cargarConfig } from "../src/config.ts";
import { iniciarPasarela, type Pasarela } from "../src/server.ts";
import { codigo, paso } from "../src/totp.ts";
import { OPERACIONES_5C, TOKEN_FORMATO, generarToken, hashToken } from "../src/invitaciones.ts";
import { validar } from "../src/rutas5b.ts";

const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", "fixtures.torneo_test_gw.json"), "utf8")) as Fixtures;
const env = JSON.parse(readFileSync(join(RAIZ, ".dev", "env.json"), "utf8")) as { admin_password: string; token_key_hex: string; port: number; host: string };

let pasarela: Pasarela, base: string, admin: pg.Client;
type Resp = { estado: number; json: Record<string, any> | null; texto: string };
const post = async (ruta: string, token: string | undefined, cuerpo: unknown): Promise<Resp> => {
  const r = await fetch(base + ruta, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const texto = await r.text();
  return { estado: r.status, json: texto ? JSON.parse(texto) : null, texto };
};
const rpc = (op: string, token: string | undefined, cuerpo: unknown = {}) => post(`/rpc/${op}`, token, cuerpo);
const u = (k: string) => fx.usuarios[k]!;
const cache = new Map<string, string>();
const entrar = async (k: string): Promise<string> => {
  if (cache.has(k)) return cache.get(k)!;
  const r = await post("/dev-auth/iniciar-sesion", undefined, { correo: u(k).correo, contrasena: u(k).contrasena });
  expect(r.estado, `login ${k}`).toBe(200);
  let token = r.json!["token"] as string;
  if (u(k).mfa) {
    const v = await post("/dev-auth/mfa/verificar", token, { codigo: codigo(Buffer.from(u(k).secreto_hex!, "hex"), paso(Date.now(), 30), 6) });
    expect(v.estado, `mfa ${k}`).toBe(200);
    token = v.json!["token"] as string;
  }
  cache.set(k, token);
  return token;
};
const uniq = () => randomUUID().slice(0, 8);
const correoNuevo = () => `inv.${uniq()}@ejemplo.invalid`;
async function crearTorneo(creador = u("dueno_5c").id): Promise<string> {
  const id = randomUUID();
  await admin.query("BEGIN");
  await admin.query("INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ($1, $2, '2026', 1, $3)", [id, `Torneo 5C ${uniq()}`, creador]);
  await admin.query("INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ($1, 1, ARRAY['resolucion_manual'], 'inicial', $2, true)", [id, creador]);
  await admin.query("COMMIT");
  return id;
}
async function crearEquipo(torneo: string, abrev: string): Promise<string> {
  const r = await admin.query("INSERT INTO app.inscripcion (torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES ($1, $2, $3, '#0A2358', '#FFFFFF', $4) RETURNING id",
    [torneo, `Equipo ${abrev} ${uniq()}`, abrev, u("dueno_5c").id]);
  return r.rows[0].id as string;
}
const asignarOrg = (torneo: string, org: string) =>
  admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1, $2, 'organizador', 'dueno', $3, 'designación sintética')", [torneo, org, u("dueno_5c").id]);
const tokenDe = (r: Resp): string => (r.json!["enlace_simulado"] as string).replace("#/invitacion/", "");

const registros: string[] = [];
beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw"; process.env["GATEWAY_PORT"] = "0";
  vi.spyOn(console, "log").mockImplementation((...a) => { registros.push(a.join(" ")); });
  vi.spyOn(console, "error").mockImplementation((...a) => { registros.push(a.join(" ")); });
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); vi.restoreAllMocks(); });

describe("esquemas cerrados y formato del token (sin base de datos)", () => {
  it("las operaciones de 5C rechazan campos desconocidos y no aceptan identidad ni rol del cliente", () => {
    expect(() => validar(OPERACIONES_5C["listar_accesos"]!.esquema, { torneo_id: randomUUID(), rol: "dueno" })).toThrow();
    expect(() => validar(OPERACIONES_5C["revocar_acceso"]!.esquema, { usuario_id: randomUUID(), rol: "editor", motivo: "x", actor_id: randomUUID() })).toThrow();
    expect(validar(OPERACIONES_5C["mis_accesos"]!.esquema, {})).toEqual([]);
  });
  it("el token son 256 bits aleatorios en base64url y su hash es SHA-256 hexadecimal", () => {
    const a = generarToken(), b = generarToken();
    expect(a).toMatch(TOKEN_FORMATO); expect(a).not.toBe(b);
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("invitar", () => {
  it("el dueño invita; el token solo aparece en la respuesta, nunca en la base de datos ni en los registros", async () => {
    const t = await crearTorneo();
    const dueno = await entrar("dueno_5c");
    const r = await rpc("invitar", dueno, { correo: correoNuevo(), rol: "editor", torneo_id: t, motivo: "apoyo" });
    expect(r.estado).toBe(201);
    expect(r.json!["invitacion"].estado).toBe("pendiente");
    expect(r.json!["aviso"]).toMatch(/SIMULADA/);
    const token = tokenDe(r);
    expect(token).toMatch(TOKEN_FORMATO);
    // En la base solo existe el hash.
    const filas = await admin.query("SELECT encode(token_hash, 'hex') AS h FROM app.invitacion WHERE id = $1", [r.json!["invitacion"].id]);
    expect(filas.rows[0].h).toBe(hashToken(token));
    for (const q of ["SELECT row_to_json(a)::text AS t FROM app.auditoria a", "SELECT row_to_json(e)::text AS t FROM app.evento_seguridad e", "SELECT row_to_json(i)::text AS t FROM app.invitacion i"]) {
      const todo = (await admin.query(q)).rows.map((x) => x.t as string).join("\n");
      expect(todo.includes(token), q).toBe(false);
    }
    // La respuesta de listado tampoco lo contiene.
    const l = await rpc("listar_invitaciones", dueno, { torneo_id: t });
    expect(l.estado).toBe(200);
    expect(l.texto.includes(token)).toBe(false); expect(l.texto.includes(hashToken(token))).toBe(false);
    expect(registros.join("\n").includes(token)).toBe(false);
  });
  it("RF-ADM-05: reenviar da un enlace nuevo, invalida el anterior y, a la vez, solo se aplica uno; el token no se guarda ni se registra", async () => {
    const t = await crearTorneo(), dueno = await entrar("dueno_5c"), correo = correoNuevo();
    await asignarOrg(t, u("organizador_5c").id);
    const org = await entrar("organizador_5c");
    const primera = await rpc("invitar", org, { correo, rol: "editor", torneo_id: t });
    const inv = primera.json!["invitacion"].id as string;
    for (const malo of [{}, { invitacion_id: "x" }, { invitacion_id: inv, correo: correoNuevo() }, { invitacion_id: inv, rol: "dueno" }]) expect((await rpc("reenviar_invitacion", org, malo)).estado).toBe(422);
    expect((await rpc("reenviar_invitacion", undefined, { invitacion_id: inv })).estado).toBe(401);
    const varias = await Promise.all([org, dueno, org, dueno].map((q) => rpc("reenviar_invitacion", q, { invitacion_id: inv })));
    expect(varias.map((x) => x.estado).sort()).toEqual([201, 409, 409, 409]);
    const r = varias.find((x) => x.estado === 201)!, token = tokenDe(r);
    expect(token).toMatch(TOKEN_FORMATO); expect(token).not.toBe(tokenDe(primera));
    expect(r.json!["invitacion"]).toMatchObject({ correo, rol: "editor", torneo_id: t, estado: "pendiente" });
    const filas = (await admin.query("SELECT estado, encode(token_hash, 'hex') AS h FROM app.invitacion WHERE correo = $1 ORDER BY estado", [correo])).rows;
    expect(filas).toEqual([{ estado: "pendiente", h: hashToken(token) }, { estado: "revocada", h: hashToken(tokenDe(primera)) }]);
    expect(registros.join("\n").includes(token)).toBe(false);
    const canjear = (tk: string) => post("/dev-auth/invitaciones/canjear", undefined, { token: tk, contrasena: `ficticia-${uniq()}-${uniq()}` });
    expect((await canjear(tokenDe(primera))).estado).not.toBe(201);
    expect((await canjear(token)).estado).toBe(201);
    expect((await rpc("reenviar_invitacion", org, { invitacion_id: r.json!["invitacion"].id })).estado).toBe(409);   // ya aceptada
  });
  it("campos desconocidos o rol inventado se rechazan; el cliente no fija quién invita", async () => {
    const dueno = await entrar("dueno_5c"), t = await crearTorneo();
    expect((await rpc("invitar", dueno, { correo: correoNuevo(), rol: "editor", torneo_id: t, invitado_por: randomUUID() })).estado).toBe(422);
    expect((await rpc("invitar", dueno, { correo: correoNuevo(), rol: "superusuario", torneo_id: t })).estado).toBe(422);
    expect((await rpc("invitar", dueno, { correo: "no-es-correo", rol: "editor", torneo_id: t })).estado).toBe(422);
    expect((await rpc("invitar", undefined, { correo: correoNuevo(), rol: "editor", torneo_id: t })).estado).toBe(401);
  });
  it("matriz de permisos: organizador del torneo invita editor y delegado; no invita organizadores ni dueños; el de otro torneo y el invitado sin rol, nada", async () => {
    const t = await crearTorneo(), t2 = await crearTorneo();
    const equipo = await crearEquipo(t, "AAA");
    await asignarOrg(t, u("organizador_5c").id); await asignarOrg(t2, u("organizador2_5c").id);
    const org = await entrar("organizador_5c"), org2 = await entrar("organizador2_5c"), nadie = await entrar("invitado_5c");
    expect((await rpc("invitar", org, { correo: correoNuevo(), rol: "editor", torneo_id: t })).estado).toBe(201);
    expect((await rpc("invitar", org, { correo: correoNuevo(), rol: "delegado", torneo_id: t, inscripcion_id: equipo })).estado).toBe(201);
    for (const rol of ["organizador", "dueno"]) {
      const r = await rpc("invitar", org, { correo: correoNuevo(), rol, motivo: "x" });
      expect(r.estado, rol).toBe(403); expect(r.json!["codigo"]).toBe("acceso_denegado");
    }
    expect((await rpc("invitar", org2, { correo: correoNuevo(), rol: "editor", torneo_id: t })).estado).toBe(403);
    expect((await rpc("invitar", nadie, { correo: correoNuevo(), rol: "editor", torneo_id: t })).estado).toBe(403);
    // Cada intento sin facultad dejó un evento de escalada, sin el token ni datos personales.
    const n = await admin.query("SELECT count(*)::int AS n FROM app.evento_seguridad WHERE tipo = 'escalada.denegada'");
    expect(n.rows[0].n).toBeGreaterThanOrEqual(4);
  });
  it("nadie se invita a sí mismo y una invitación pendiente no se duplica", async () => {
    const dueno = await entrar("dueno_5c"), t = await crearTorneo();
    const propia = await rpc("invitar", dueno, { correo: u("dueno_5c").correo, rol: "editor", torneo_id: t });
    expect(propia.estado).toBe(403); expect(propia.json!["motivo"]).toBe("autoinvitacion");
    const c = correoNuevo();
    expect((await rpc("invitar", dueno, { correo: c, rol: "editor", torneo_id: t })).estado).toBe(201);
    const dup = await rpc("invitar", dueno, { correo: c, rol: "editor", torneo_id: t });
    expect(dup.estado).toBe(409); expect(dup.json!["codigo"]).toBe("invitacion_duplicada");
  });
});

describe("aceptación con una cuenta existente", () => {
  it("ciclo completo: invitar → aceptar → consultar permisos → revocar → acceso denegado; un solo uso", async () => {
    const t = await crearTorneo();
    await asignarOrg(t, u("organizador_5c").id);
    const org = await entrar("organizador_5c"), invitado = await entrar("invitado_5c");
    const inv = await rpc("invitar", org, { correo: u("invitado_5c").correo, rol: "editor", torneo_id: t, motivo: "apoyo editorial" });
    expect(inv.estado).toBe(201);
    const token = tokenDe(inv);
    expect((await rpc("mis_accesos", invitado)).json!["por_torneo"].filter((x: any) => x.torneo_id === t)).toHaveLength(0);   // invitar no concede
    const ok = await rpc("aceptar_invitacion", invitado, { token });
    expect(ok.estado).toBe(200); expect(ok.json!["acceso"].rol).toBe("editor");
    const mis = (await rpc("mis_accesos", invitado)).json!;
    expect(mis["por_torneo"].filter((x: any) => x.torneo_id === t && x.rol === "editor")).toHaveLength(1);
    const reuso = await rpc("aceptar_invitacion", invitado, { token });
    expect(reuso.estado).toBe(403); expect(reuso.json!["motivo"]).toBe("invitacion_no_valida");
    // El editor opera solo dentro de su ámbito: no ve usuarios ni auditoría, no invita, no administra.
    expect((await rpc("listar_accesos", invitado, { torneo_id: t })).estado).toBe(403);
    expect((await rpc("listar_auditoria", invitado, { torneo_id: t })).estado).toBe(403);
    expect((await rpc("invitar", invitado, { correo: correoNuevo(), rol: "editor", torneo_id: t })).estado).toBe(403);
    expect((await rpc("crear_torneo", invitado, { clave_idempotencia: randomUUID(), nombre: "No", temporada: "2026", vueltas: 1 })).estado).toBe(403);
    expect((await post("/rpc/acceso_panel", invitado, {})).estado).toBe(403);
    // Revocación: efecto inmediato.
    const rev = await rpc("revocar_acceso", org, { usuario_id: u("invitado_5c").id, rol: "editor", torneo_id: t, motivo: "fin de la colaboración" });
    expect(rev.estado).toBe(200);
    expect((await rpc("mis_accesos", invitado)).json!["por_torneo"].filter((x: any) => x.torneo_id === t)).toHaveLength(0);
    expect((await rpc("revocar_acceso", org, { usuario_id: u("invitado_5c").id, rol: "editor", torneo_id: t, motivo: "otra vez" })).estado).toBe(422);
    const hist = await admin.query("SELECT estado FROM app.rol_torneo WHERE torneo_id = $1 AND usuario_id = $2", [t, u("invitado_5c").id]);
    expect(hist.rows.map((x) => x.estado)).toEqual(["revocada"]);
    // La auditoría del torneo registra el ciclo, visible para el organizador del torneo.
    const aud = await rpc("listar_auditoria", org, { torneo_id: t, limite: 50 });
    const acciones = (aud.json!["items"] as { accion: string }[]).map((x) => x.accion);
    expect(acciones).toEqual(expect.arrayContaining(["invitacion.creada", "invitacion.aceptada", "rol.concedido", "rol.revocado"]));
    expect(aud.texto.includes(token)).toBe(false);
  });
  it("la cuenta equivocada no puede usar el enlace (poseerlo no prueba la identidad) y la respuesta es genérica", async () => {
    const t = await crearTorneo();
    const dueno = await entrar("dueno_5c"), otro = await entrar("invitado2_5c");
    const inv = await rpc("invitar", dueno, { correo: u("invitado3_5c").correo, rol: "editor", torneo_id: t });
    const r = await rpc("aceptar_invitacion", otro, { token: tokenDe(inv) });
    expect(r.estado).toBe(403); expect(r.json).toEqual({ codigo: "invitacion_rechazada", motivo: "invitacion_no_valida" });
    const desconocido = await rpc("aceptar_invitacion", otro, { token: generarToken() });
    expect(desconocido.json).toEqual(r.json);                                       // mismo cuerpo: no se distingue «ajena» de «inexistente»
    expect((await rpc("aceptar_invitacion", otro, { token: "corto" })).estado).toBe(422);
    expect((await rpc("aceptar_invitacion", otro, { token: generarToken(), rol: "dueno" })).estado).toBe(422);
    const ev = await admin.query("SELECT detalle FROM app.evento_seguridad WHERE tipo = 'invitacion.rechazada' ORDER BY id DESC LIMIT 2");
    expect(ev.rows.map((x) => x.detalle.motivo)).toEqual(expect.arrayContaining(["correo_distinto", "no_valida"]));
  });
  it("aceptación simultánea del mismo enlace: exactamente una tiene éxito", async () => {
    const t = await crearTorneo();
    const dueno = await entrar("dueno_5c"), invitado = await entrar("invitado3_5c");
    const inv = await rpc("invitar", dueno, { correo: u("invitado3_5c").correo, rol: "editor", torneo_id: t });
    const token = tokenDe(inv);
    const rs = await Promise.all([1, 2, 3, 4].map(() => rpc("aceptar_invitacion", invitado, { token })));
    expect(rs.filter((x) => x.estado === 200)).toHaveLength(1);
    expect(rs.filter((x) => x.estado === 403)).toHaveLength(3);
    const n = await admin.query("SELECT count(*)::int AS n FROM app.rol_torneo WHERE torneo_id = $1 AND usuario_id = $2 AND estado = 'activa'", [t, u("invitado3_5c").id]);
    expect(n.rows[0].n).toBe(1);
  });
  it("vencida o revocada: no se acepta; tras vencer se puede reinvitar", async () => {
    const t = await crearTorneo();
    const dueno = await entrar("dueno_5c"), invitado = await entrar("invitado2_5c");
    const a = await rpc("invitar", dueno, { correo: u("invitado2_5c").correo, rol: "editor", torneo_id: t });
    await admin.query("ALTER TABLE app.invitacion DISABLE TRIGGER USER");
    await admin.query("UPDATE app.invitacion SET creada_en = now() - interval '9 days', vence_en = now() - interval '2 days' WHERE id = $1", [a.json!["invitacion"].id]);
    await admin.query("ALTER TABLE app.invitacion ENABLE TRIGGER USER");
    expect((await rpc("aceptar_invitacion", invitado, { token: tokenDe(a) })).json!["motivo"]).toBe("invitacion_no_valida");
    const lista = await rpc("listar_invitaciones", dueno, { torneo_id: t });
    expect(lista.json!["items"][0].estado).toBe("vencida");
    const b = await rpc("invitar", dueno, { correo: u("invitado2_5c").correo, rol: "editor", torneo_id: t });
    expect(b.estado).toBe(201);
    const rev = await rpc("revocar_invitacion", dueno, { invitacion_id: b.json!["invitacion"].id, motivo: "ya no hace falta" });
    expect(rev.json!["invitacion"].estado).toBe("revocada");
    expect((await rpc("aceptar_invitacion", invitado, { token: tokenDe(b) })).estado).toBe(403);
    expect((await rpc("revocar_invitacion", dueno, { invitacion_id: b.json!["invitacion"].id, motivo: "otra vez" })).estado).toBe(409);
  });
});

describe("cuenta nueva por invitación (alta solo por invitación, RF-ACC-01)", () => {
  it("canjea con contraseña válida, crea la cuenta con el correo invitado y permite iniciar sesión; segundo canje y contraseñas débiles se rechazan", async () => {
    const t = await crearTorneo();
    const dueno = await entrar("dueno_5c");
    const correo = correoNuevo();
    const inv = await rpc("invitar", dueno, { correo, rol: "editor", torneo_id: t });
    const token = tokenDe(inv);
    expect((await post("/dev-auth/invitaciones/canjear", undefined, { token, contrasena: "corta" })).estado).toBe(422);
    expect((await post("/dev-auth/invitaciones/canjear", undefined, { token, contrasena: "una-clave-sintetica-larga", correo: "otro@ejemplo.invalid" })).estado).toBe(422);
    expect((await admin.query("SELECT estado FROM app.invitacion WHERE id = $1", [inv.json!["invitacion"].id])).rows[0].estado).toBe("pendiente");
    const clave = `ficticia-${uniq()}-${uniq()}`;
    const ok = await post("/dev-auth/invitaciones/canjear", undefined, { token, contrasena: clave });
    expect(ok.estado).toBe(201);
    expect(ok.texto.includes(clave)).toBe(false);
    const login = await post("/dev-auth/iniciar-sesion", undefined, { correo, contrasena: clave });
    expect(login.estado).toBe(200); expect(login.json!["siguiente"]).toBe("ninguno");
    const mis = await rpc("mis_accesos", login.json!["token"], {});
    expect(mis.json!["por_torneo"][0].rol).toBe("editor");
    const dos = await post("/dev-auth/invitaciones/canjear", undefined, { token, contrasena: clave });
    expect(dos.estado).toBe(403); expect(dos.json!["motivo"]).toBe("invitacion_no_valida");
    expect((await admin.query("SELECT count(*)::int AS n FROM app.usuario WHERE correo = $1", [correo])).rows[0].n).toBe(1);
    const h = (await admin.query("SELECT c.hash FROM dev.credencial c JOIN app.usuario x ON x.id = c.usuario_id WHERE x.correo = $1", [correo])).rows[0].hash as string;
    expect(h.startsWith("$2")).toBe(true); expect(h.includes(clave)).toBe(false);          // contraseña con hash, nunca en claro
    expect(registros.join("\n").includes(clave) || registros.join("\n").includes(token)).toBe(false);
  });
  it("una cuenta que ya existe no puede crearse otra vez con el enlace; un token desconocido no revela nada", async () => {
    const t = await crearTorneo();
    const dueno = await entrar("dueno_5c");
    const inv = await rpc("invitar", dueno, { correo: u("invitado_5c").correo, rol: "editor", torneo_id: t });
    const r = await post("/dev-auth/invitaciones/canjear", undefined, { token: tokenDe(inv), contrasena: "una-clave-sintetica-larga" });
    expect(r.estado).toBe(403); expect(r.json!["motivo"]).toBe("invitacion_no_valida");
    const d = await post("/dev-auth/invitaciones/canjear", undefined, { token: generarToken(), contrasena: "una-clave-sintetica-larga" });
    expect(d.json).toEqual(r.json);
  });
  it("un dueño invitado a cuenta nueva queda obligado a enrolar el segundo factor al iniciar sesión", async () => {
    const dueno = await entrar("dueno_5c");
    const correo = correoNuevo();
    const inv = await rpc("invitar", dueno, { correo, rol: "dueno", motivo: "segundo dueño sintético" });
    expect(inv.estado).toBe(201);
    const clave = `ficticia-${uniq()}-${uniq()}`;
    expect((await post("/dev-auth/invitaciones/canjear", undefined, { token: tokenDe(inv), contrasena: clave })).estado).toBe(201);
    const login = await post("/dev-auth/iniciar-sesion", undefined, { correo, contrasena: clave });
    expect(login.json!["siguiente"]).toBe("enrolar_mfa");
    // Con sesión sin segundo factor, el nuevo dueño no obtiene autoridad alguna.
    expect((await rpc("listar_accesos", login.json!["token"], {})).estado).toBe(403);
  });
});

describe("accesos, auditoría y último dueño", () => {
  it("el dueño lista accesos de torneo y globales; el organizador solo los de su torneo; auditoría paginada por cursor", async () => {
    const t = await crearTorneo(), t2 = await crearTorneo();
    await asignarOrg(t, u("organizador_5c").id);
    const dueno = await entrar("dueno_5c"), org = await entrar("organizador_5c");
    expect((await rpc("listar_accesos", dueno, {})).json!["items"].length).toBeGreaterThan(0);
    expect((await rpc("listar_accesos", org, {})).estado).toBe(403);
    expect((await rpc("listar_accesos", org, { torneo_id: t })).estado).toBe(200);
    expect((await rpc("listar_accesos", org, { torneo_id: t2 })).estado).toBe(403);
    expect((await rpc("listar_auditoria", org, { torneo_id: t2 })).estado).toBe(403);
    expect((await rpc("listar_auditoria", org, {})).estado).toBe(403);
    const p1 = await rpc("listar_auditoria", dueno, { limite: 3 });
    expect(p1.json!["items"]).toHaveLength(3); expect(p1.json!["siguiente"]).toBeTruthy();
    const p2 = await rpc("listar_auditoria", dueno, { limite: 3, cursor: p1.json!["siguiente"] });
    const ids1 = new Set((p1.json!["items"] as { id: number }[]).map((x) => x.id));
    expect((p2.json!["items"] as { id: number }[]).every((x) => !ids1.has(x.id))).toBe(true);
    expect((await rpc("listar_auditoria", dueno, { cursor: "no-valido" })).estado).toBe(422);
  });
  it("RF-ADM-03: filtra por entidad, autor y fecha dentro del alcance de cada rol; valida la entrada", async () => {
    const t = await crearTorneo(), t2 = await crearTorneo();
    await asignarOrg(t, u("organizador_5c").id);
    const dueno = await entrar("dueno_5c"), org = await entrar("organizador_5c");
    for (const [quien, torneo] of [[dueno, t], [org, t], [dueno, t2]] as const) expect((await rpc("invitar", quien, { correo: correoNuevo(), rol: "editor", torneo_id: torneo })).estado).toBe(201);
    const pedir = async (token: string, f: object) => (await rpc("listar_auditoria", token, { limite: 100, ...f })).json!;
    const hoy = new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 10), ayer = new Date(Date.now() - 30 * 3600_000).toISOString().slice(0, 10);
    const propias = await pedir(org, { torneo_id: t, entidad: "invitacion", autor_id: u("organizador_5c").id });
    expect(propias["items"]).toHaveLength(1); expect(propias["items"][0]).toMatchObject({ entidad: "invitacion", actor: u("organizador_5c").correo, torneo_id: t });
    expect((await pedir(dueno, { torneo_id: t, entidad: "invitacion" }))["items"]).toHaveLength(2);
    expect((await pedir(dueno, { torneo_id: t, entidad: "invitacion", hasta: ayer }))["items"]).toHaveLength(0);
    expect((await pedir(dueno, { torneo_id: t, entidad: "invitacion", desde: ayer, hasta: hoy }))["items"]).toHaveLength(2);
    expect((propias["opciones"] as { torneos: unknown[] }).torneos).toEqual([]);                       // el organizador no recibe otros torneos
    expect((await rpc("listar_auditoria", org, { torneo_id: t2, entidad: "invitacion" })).estado).toBe(403);
    expect((await rpc("listar_auditoria", org, { autor_id: u("organizador_5c").id })).estado).toBe(403); // sin torneo: solo el dueño
    for (const malo of [{ desde: "2026-02-30" }, { desde: "ayer" }, { hasta: 20260101 }, { autor_id: "x" }, { actor_id: u("dueno_5c").id }, { desde: hoy, hasta: ayer }])
      expect((await rpc("listar_auditoria", dueno, malo)).estado, JSON.stringify(malo)).toBe(422);
  });
  it("revocar organizador: lo hace solo el dueño; el organizador pierde alcance de inmediato", async () => {
    const t = await crearTorneo();
    await asignarOrg(t, u("organizador2_5c").id);
    const dueno = await entrar("dueno_5c"), org = await entrar("organizador2_5c");
    expect((await rpc("listar_accesos", org, { torneo_id: t })).estado).toBe(200);
    expect((await rpc("revocar_acceso", org, { usuario_id: u("organizador2_5c").id, rol: "organizador", torneo_id: t, motivo: "auto" })).estado).toBe(403);
    expect((await rpc("revocar_acceso", dueno, { usuario_id: u("organizador2_5c").id, rol: "organizador", torneo_id: t, motivo: "fin del encargo" })).estado).toBe(200);
    expect((await rpc("listar_accesos", org, { torneo_id: t })).estado).toBe(403);
  });
  it("último dueño activo: dos dueños que se revocan mutuamente al mismo tiempo no pueden dejar la plataforma sin dueño", async () => {
    const dueno = await entrar("dueno_5c"), dueno2 = await entrar("dueno_e2e_5c");
    const x = u("dueno_5c").id, y = u("dueno_e2e_5c").id;
    const otros = (await admin.query("SELECT usuario_id FROM app.rol_usuario WHERE rol = 'dueno' AND estado = 'vigente' AND usuario_id NOT IN ($1, $2)", [x, y])).rows.map((r) => r.usuario_id as string);
    try {
      for (const o of otros) await admin.query("UPDATE app.rol_usuario SET estado = 'revocado', hasta = now(), revocado_por = $2, motivo_revocacion = 'preparación de la prueba' WHERE usuario_id = $1 AND rol = 'dueno' AND estado = 'vigente'", [o, x]);
      const [ra, rb] = await Promise.all([
        rpc("revocar_acceso", dueno, { usuario_id: y, rol: "dueno", motivo: "rotación A" }),
        rpc("revocar_acceso", dueno2, { usuario_id: x, rol: "dueno", motivo: "rotación B" }),
      ]);
      const estados = [ra.estado, rb.estado].sort();
      expect(estados.filter((e) => e === 200).length).toBeLessThanOrEqual(1);          // nunca ambas
      const vivos = await admin.query("SELECT count(*)::int AS n FROM app.rol_usuario WHERE rol = 'dueno' AND estado = 'vigente'");
      expect(vivos.rows[0].n).toBeGreaterThanOrEqual(1);
      const perdedor = [ra, rb].find((r) => r.estado !== 200);
      if (perdedor) expect([409, 403]).toContain(perdedor.estado);
    } finally {
      // Una revocación es definitiva: se restablece la base de pruebas con concesiones NUEVAS.
      for (const id of [...otros, x, y]) await admin.query("INSERT INTO app.rol_usuario (usuario_id, rol) SELECT $1::uuid, 'dueno' WHERE NOT EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = $1::uuid AND rol = 'dueno' AND estado = 'vigente')", [id]);
    }
  });
  it("revocar al único dueño restante devuelve 409 ultimo_dueno", async () => {
    const dueno = await entrar("dueno_5c");
    const x = u("dueno_5c").id;
    const otros = (await admin.query("SELECT usuario_id FROM app.rol_usuario WHERE rol = 'dueno' AND estado = 'vigente' AND usuario_id <> $1", [x])).rows.map((r) => r.usuario_id as string);
    try {
      for (const o of otros) await admin.query("UPDATE app.rol_usuario SET estado = 'revocado', hasta = now(), revocado_por = $2, motivo_revocacion = 'preparación de la prueba' WHERE usuario_id = $1 AND rol = 'dueno' AND estado = 'vigente'", [o, x]);
      const r = await rpc("revocar_acceso", dueno, { usuario_id: x, rol: "dueno", motivo: "intento" });
      expect(r.estado).toBe(409); expect(r.json!["motivo"]).toBe("ultimo_dueno");
    } finally {
      for (const id of otros) await admin.query("INSERT INTO app.rol_usuario (usuario_id, rol) SELECT $1::uuid, 'dueno' WHERE NOT EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = $1::uuid AND rol = 'dueno' AND estado = 'vigente')", [id]);
    }
  });
});
