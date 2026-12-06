// Pruebas de integración de la pasarela de desarrollo contra PostgreSQL real (base torneo_test_gw, datos sintéticos).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { RAIZ } from "../../scripts/comun.ts";
import type { Fixtures } from "../../scripts/sembrar.ts";
import { cargarConfig } from "../src/config.ts";
import { AUDIENCIA, EMISOR, firmar, type Reclamos } from "../src/jwt.ts";
import { iniciarPasarela, type Pasarela } from "../src/server.ts";
import { codigo, paso } from "../src/totp.ts";

const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", "fixtures.torneo_test_gw.json"), "utf8")) as Fixtures;
const env = JSON.parse(readFileSync(join(RAIZ, ".dev", "env.json"), "utf8")) as { admin_password: string; token_key_hex: string; port: number; host: string };
const CLAVE = Buffer.from(env.token_key_hex, "hex");
const secretosVistos: string[] = [];   // tokens, contraseñas y códigos usados: no deben aparecer en eventos

let pasarela: Pasarela, base: string, admin: pg.Client;

type Resp = { estado: number; json: Record<string, unknown> | null; cabeceras: Headers };
const llamar = async (ruta: string, opciones: { token?: string; cuerpo?: unknown; cabeceras?: Record<string, string>; crudo?: string } = {}): Promise<Resp> => {
  const r = await fetch(base + ruta, {
    method: "POST",
    headers: { "content-type": "application/json", ...(opciones.token ? { authorization: `Bearer ${opciones.token}` } : {}), ...(opciones.cabeceras ?? {}) },
    body: opciones.crudo ?? JSON.stringify(opciones.cuerpo ?? {}),
  });
  const t = await r.text();
  return { estado: r.status, json: t ? (JSON.parse(t) as Record<string, unknown>) : null, cabeceras: r.headers };
};
const usuario = (k: string) => fx.usuarios[k]!;
const login = async (k: string): Promise<{ token: string; siguiente: string }> => {
  const u = usuario(k);
  secretosVistos.push(u.contrasena);
  const r = await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: u.correo, contrasena: u.contrasena } });
  expect(r.estado, `login ${k}`).toBe(200);
  const token = r.json!["token"] as string;
  secretosVistos.push(token);
  return { token, siguiente: r.json!["siguiente"] as string };
};
const codigoActual = (hex: string, delta = 0): string => {
  const c = codigo(Buffer.from(hex, "hex"), paso(Date.now(), 30) + delta, 6);
  secretosVistos.push(c);
  return c;
};
const sql = async <T extends pg.QueryResultRow>(q: string, v: unknown[] = []): Promise<T[]> => (await admin.query<T>(q, v)).rows;

beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw";
  process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
});
afterAll(async () => { await pasarela.cerrar(); await admin.end(); });

describe("arranque y guardas de entorno", () => {
  it("responde /salud", async () => {
    const r = await fetch(base + "/salud"); expect(r.status).toBe(200);
  });
  it("se niega a arrancar fuera de «desarrollo», en interfaz no local o con base/host no permitidos", () => {
    expect(() => cargarConfig({ ...process.env, TORNEO_ENTORNO: "produccion" })).toThrow(/desarrollo/);
    expect(() => cargarConfig({ ...process.env, TORNEO_ENTORNO: undefined })).toThrow(/desarrollo/);
    expect(() => cargarConfig({ ...process.env, TORNEO_ENTORNO: "desarrollo", GATEWAY_HOST: "0.0.0.0" })).toThrow(/local/);
    expect(() => cargarConfig({ ...process.env, TORNEO_ENTORNO: "desarrollo", DEV_DB: "torneo_produccion" })).toThrow(/base/);
    expect(() => cargarConfig({ ...process.env, TORNEO_ENTORNO: "desarrollo", PGHOST: "db.ejemplo.com" })).toThrow(/local/);
    expect(() => cargarConfig({ ...process.env, TORNEO_ENTORNO: "desarrollo", DEV_TOKEN_KEY_HEX: "abcd" })).toThrow(/corta/);
  });
  it("no arranca si la base no tiene la marca de entorno de desarrollo", async () => {
    await sql("DELETE FROM dev.marca_entorno");
    try { await expect(iniciarPasarela({ ...cargarConfig(), puerto: 0 })).rejects.toThrow(/marca de entorno/); }
    finally { await sql("INSERT INTO dev.marca_entorno VALUES ('desarrollo')"); }
  });
  it("la pasarela no puede leer ni escribir tablas directamente", async () => {
    await expect(pasarela.bd.consulta("SELECT * FROM app.usuario")).rejects.toThrow(/permission denied/);
    await expect(pasarela.bd.consulta("INSERT INTO app.rol_usuario (usuario_id, rol) VALUES (gen_random_uuid(), 'dueno')")).rejects.toThrow(/permission denied/);
    await expect(pasarela.bd.consulta("SELECT * FROM dev.credencial")).rejects.toThrow(/permission denied/);
  });
  it("CORS: solo orígenes permitidos; cabeceras de seguridad", async () => {
    const ok = await fetch(base + "/salud", { headers: { origin: "http://127.0.0.1:5173" } });
    expect(ok.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:5173");
    const mal = await fetch(base + "/salud", { headers: { origin: "https://sitio-ajeno.example" } });
    expect(mal.headers.get("access-control-allow-origin")).toBeNull();
    expect(mal.headers.get("cache-control")).toBe("no-store"); expect(mal.headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("inicio de sesión sintético", () => {
  it("acepta credenciales válidas e indica el siguiente paso según el rol", async () => {
    expect((await login("editor")).siguiente).toBe("ninguno");
    expect((await login("sin_rol")).siguiente).toBe("ninguno");
    expect((await login("dueno_sin_mfa")).siguiente).toBe("enrolar_mfa");
    expect((await login("dueno_con_mfa")).siguiente).toBe("verificar_mfa");
    expect((await login("organizador_con_mfa")).siguiente).toBe("verificar_mfa");
  });
  it("credenciales inválidas, usuario inexistente y usuario desactivado reciben la misma respuesta", async () => {
    const mal = await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: usuario("editor").correo, contrasena: "incorrecta" } });
    const inex = await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: "nadie@ejemplo.invalid", contrasena: "incorrecta" } });
    const des = await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: usuario("desactivado").correo, contrasena: usuario("desactivado").contrasena } });
    for (const r of [mal, inex, des]) { expect(r.estado).toBe(401); expect(r.json).toEqual({ codigo: "credenciales_invalidas" }); }
  });
  it("valida la entrada (campos faltantes, JSON inválido, cuerpo grande)", async () => {
    expect((await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: "a@ejemplo.invalid" } })).estado).toBe(422);
    expect((await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: 5, contrasena: [] } })).estado).toBe(422);
    expect((await llamar("/dev-auth/iniciar-sesion", { crudo: "{no es json" })).estado).toBe(400);
    expect((await llamar("/dev-auth/iniciar-sesion", { crudo: JSON.stringify({ correo: "x".repeat(6000), contrasena: "y" }) })).estado).toBe(413);
  });
  it("bloquea tras superar el límite de intentos (parámetro de desarrollo configurable)", async () => {
    await sql("UPDATE dev.configuracion SET valor = '2' WHERE clave = 'intentos_max'");
    try {
      const u = usuario("bloqueo");
      for (let i = 0; i < 2; i++) expect((await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: u.correo, contrasena: "mal" } })).estado).toBe(401);
      const r = await llamar("/dev-auth/iniciar-sesion", { cuerpo: { correo: u.correo, contrasena: u.contrasena } });
      expect(r.estado).toBe(429); expect(r.json).toEqual({ codigo: "intentos_excedidos" });
    } finally { await sql("UPDATE dev.configuracion SET valor = '5' WHERE clave = 'intentos_max'"); await sql("DELETE FROM dev.intento_login"); }
  });
});

describe("tokens alterados, vencidos o inválidos", () => {
  const rechazados = async (token: string | undefined, codigoEsperado: string): Promise<void> => {
    const r = await llamar("/rpc/perfil_actual", token ? { token } : {});
    expect(r.estado).toBe(401); expect(r.json).toEqual({ codigo: codigoEsperado });
  };
  const forjar = (extra: Partial<Reclamos>): string => {
    const ahora = Math.floor(Date.now() / 1000);
    return firmar({ iss: EMISOR, aud: AUDIENCIA, sub: usuario("editor").id, sid: "33333333-3333-4333-8333-333333333333", iat: ahora, exp: ahora + 600, aal: "aal1", amr: [], ...extra }, CLAVE);
  };
  it("sin token o con cabecera mal formada", async () => {
    await rechazados(undefined, "token_invalido");
    const r = await llamar("/rpc/perfil_actual", { cabeceras: { authorization: "Basic abc" } }); expect(r.estado).toBe(401);
  });
  it("token alterado", async () => {
    const { token } = await login("editor");
    const [h, c, f] = token.split(".") as [string, string, string];
    const carga = JSON.parse(Buffer.from(c, "base64url").toString()) as Reclamos;
    const alterado = `${h}.${Buffer.from(JSON.stringify({ ...carga, sub: usuario("dueno_con_mfa").id, aal: "aal2" })).toString("base64url")}.${f}`;
    await rechazados(alterado, "token_invalido");
    await rechazados(token.slice(0, -3) + "AAA", "token_invalido");
  });
  it("firmado con otra clave, alg=none, emisor o audiencia incorrectos", async () => {
    await rechazados(firmar({ iss: EMISOR, aud: AUDIENCIA, sub: usuario("editor").id, sid: "44444444-4444-4444-8444-444444444444", iat: 0, exp: 9_999_999_999, aal: "aal1", amr: [] }, Buffer.alloc(32, 7)), "token_invalido");
    const h = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const c = Buffer.from(JSON.stringify({ iss: EMISOR, aud: AUDIENCIA, sub: usuario("dueno_con_mfa").id, sid: "44444444-4444-4444-8444-444444444444", iat: 0, exp: 9_999_999_999, aal: "aal2", amr: [] })).toString("base64url");
    await rechazados(`${h}.${c}.`.replace(/\.$/, ".x"), "token_invalido");
    await rechazados(forjar({ iss: "otro-emisor" }), "token_invalido");
    await rechazados(forjar({ aud: "otra-audiencia" }), "token_invalido");
  });
  it("token vencido (exp en el pasado)", async () => {
    await rechazados(forjar({ iat: 1, exp: 2 }), "token_vencido");
  });
  it("token vencido por el TTL configurable (parámetro de desarrollo)", async () => {
    await sql("UPDATE dev.configuracion SET valor = '1' WHERE clave = 'token_ttl_segundos'");
    try {
      const { token } = await login("editor");
      expect((await llamar("/rpc/perfil_actual", { token })).estado).toBe(200);
      await new Promise((ok) => setTimeout(ok, 2300));
      await rechazados(token, "token_vencido");
    } finally { await sql("UPDATE dev.configuracion SET valor = '900' WHERE clave = 'token_ttl_segundos'"); }
  });
  it("token válido para una sesión inexistente", async () => { await rechazados(forjar({}), "sesion_no_vigente"); });
});

describe("vigencia de la sesión", () => {
  it("cerrar sesión revoca: el mismo token deja de valer y no se puede cerrar dos veces", async () => {
    const { token } = await login("editor");
    expect((await llamar("/rpc/perfil_actual", { token })).estado).toBe(200);
    expect((await llamar("/dev-auth/cerrar-sesion", { token })).estado).toBe(204);
    const r = await llamar("/rpc/perfil_actual", { token });
    expect(r.estado).toBe(401); expect(r.json).toEqual({ codigo: "sesion_no_vigente" });
    expect((await llamar("/dev-auth/cerrar-sesion", { token })).estado).toBe(401);
  });
  it("sesión revocada directamente en la base (revocación administrativa simulada)", async () => {
    const { token } = await login("delegado");
    await sql("UPDATE dev.sesion SET revocada_en = now() WHERE usuario_id = $1 AND revocada_en IS NULL", [usuario("delegado").id]);
    expect((await llamar("/rpc/perfil_actual", { token })).json).toEqual({ codigo: "sesion_no_vigente" });
  });
  it("sesión vencida por el parámetro de vigencia", async () => {
    const { token } = await login("sin_rol");
    await sql("UPDATE dev.sesion SET expira_en = now() - interval '1 second' WHERE usuario_id = $1", [usuario("sin_rol").id]);
    expect((await llamar("/rpc/acceso_panel", { token })).json).toEqual({ codigo: "sesion_no_vigente" });
  });
  it("usuario desactivado después de iniciar sesión", async () => {
    const { token } = await login("editor");
    await sql("UPDATE app.usuario SET estado = 'desactivado' WHERE id = $1", [usuario("editor").id]);
    try { expect((await llamar("/rpc/perfil_actual", { token })).json).toEqual({ codigo: "sesion_no_vigente" }); }
    finally { await sql("UPDATE app.usuario SET estado = 'activo' WHERE id = $1", [usuario("editor").id]); }
  });
});

describe("segundo factor de desarrollo y acceso al panel", () => {
  it("dueño con factor: aal1 no basta; código incorrecto o repetido se rechaza; con código válido accede", async () => {
    const u = usuario("dueno_con_mfa");
    const { token } = await login("dueno_con_mfa");
    const antes = await llamar("/rpc/acceso_panel", { token });
    expect(antes.estado).toBe(403); expect(antes.json).toEqual({ codigo: "acceso_denegado", motivo: "garantia_insuficiente" });
    const mal = await llamar("/dev-auth/mfa/verificar", { token, cuerpo: { codigo: "000000" } });
    expect(mal.estado).toBe(401); expect(mal.json).toEqual({ codigo: "mfa_invalido" });
    const c = codigoActual(u.secreto_hex!);
    const ok = await llamar("/dev-auth/mfa/verificar", { token, cuerpo: { codigo: c } });
    expect(ok.estado).toBe(200);
    const t2 = ok.json!["token"] as string; secretosVistos.push(t2);
    expect((await llamar("/rpc/acceso_panel", { token: t2 })).estado).toBe(200);
    const perfil = (await llamar("/rpc/perfil_actual", { token: t2 })).json as { nivel_garantia: string };
    expect(perfil.nivel_garantia).toBe("aal2");
    const repetido = await llamar("/dev-auth/mfa/verificar", { token: t2, cuerpo: { codigo: c } });
    expect(repetido.estado).toBe(401);
  });
  it("el token aal1 original sigue siendo aal1 tras elevar la sesión (el nivel va en el token validado)", async () => {
    const u = usuario("organizador_con_mfa");
    const { token } = await login("organizador_con_mfa");
    const ok = await llamar("/dev-auth/mfa/verificar", { token, cuerpo: { codigo: codigoActual(u.secreto_hex!) } });
    expect(ok.estado).toBe(200);
    const viejo = (await llamar("/rpc/perfil_actual", { token })).json as { nivel_garantia: string; panel: { acceso: boolean } };
    expect(viejo.nivel_garantia).toBe("aal1"); expect(viejo.panel.acceso).toBe(false);
  });
  it("dueño sin factor: panel denegado, verificar no procede, enrolar + confirmar eleva a aal2", async () => {
    const { token } = await login("dueno_sin_mfa");
    expect((await llamar("/rpc/acceso_panel", { token })).json).toEqual({ codigo: "acceso_denegado", motivo: "mfa_no_enrolado" });
    expect((await llamar("/dev-auth/mfa/verificar", { token, cuerpo: { codigo: "123456" } })).json).toEqual({ codigo: "mfa_no_enrolado" });
    expect((await llamar("/dev-auth/mfa/confirmar", { token, cuerpo: { codigo: "123456" } })).json).toEqual({ codigo: "sin_enrolamiento_pendiente" });
    const e = await llamar("/dev-auth/mfa/enrolar", { token });
    expect(e.estado).toBe(200);
    const secretoB32 = e.json!["secreto_base32"] as string; secretosVistos.push(secretoB32);
    const hex = (await sql<{ secreto: Buffer }>("SELECT secreto FROM dev.factor_totp WHERE usuario_id = $1", [usuario("dueno_sin_mfa").id]))[0]!.secreto.toString("hex");
    const malo = await llamar("/dev-auth/mfa/confirmar", { token, cuerpo: { codigo: "000000" } });
    expect(malo.estado).toBe(401);
    expect((await sql<{ confirmado: boolean }>("SELECT confirmado FROM dev.factor_totp WHERE usuario_id = $1", [usuario("dueno_sin_mfa").id]))[0]!.confirmado).toBe(false);
    const ok = await llamar("/dev-auth/mfa/confirmar", { token, cuerpo: { codigo: codigoActual(hex) } });
    expect(ok.estado).toBe(200);
    const t2 = ok.json!["token"] as string; secretosVistos.push(t2);
    expect((await llamar("/rpc/acceso_panel", { token: t2 })).estado).toBe(200);
    expect((await llamar("/dev-auth/mfa/enrolar", { token: t2 })).json).toEqual({ codigo: "mfa_ya_enrolado" });
  });
  it("organizador con factor pero sin verificar (aal1): panel denegado por garantía insuficiente", async () => {
    const { token } = await login("organizador_con_mfa");
    expect((await llamar("/rpc/acceso_panel", { token })).json).toEqual({ codigo: "acceso_denegado", motivo: "garantia_insuficiente" });
  });
  it("editor, delegado y autenticado sin rol: sin panel en 5A", async () => {
    for (const k of ["editor", "delegado", "sin_rol"]) {
      const { token } = await login(k);
      const r = await llamar("/rpc/acceso_panel", { token });
      expect(r.estado).toBe(403); expect(r.json).toEqual({ codigo: "acceso_denegado", motivo: "sin_rol_administrativo" });
    }
  });
});

describe("el cliente no es fuente de confianza", () => {
  it("ignora rol, nivel de garantía, usuario y ámbito enviados en cabeceras, cuerpo o consulta", async () => {
    const { token } = await login("editor");
    const falsas = { "x-rol": "dueno", "x-aal": "aal2", "x-usuario": usuario("dueno_con_mfa").id, "x-forwarded-user": usuario("dueno_con_mfa").id };
    const cuerpo = { rol: "dueno", aal: "aal2", sub: usuario("dueno_con_mfa").id, usuario_id: usuario("dueno_con_mfa").id, ambito: "torneo:1", amr: [{ method: "totp", timestamp: 1 }] };
    for (const ruta of ["/rpc/perfil_actual", "/rpc/perfil_actual?sub=" + usuario("dueno_con_mfa").id + "&rol=dueno", "/rpc/acceso_panel"]) {
      const r = await llamar(ruta, { token, cabeceras: falsas, cuerpo });
      if (ruta.endsWith("acceso_panel")) { expect(r.estado).toBe(403); expect(r.json).toMatchObject({ motivo: "sin_rol_administrativo" }); }
      else {
        const p = r.json as { usuario: { id: string }; roles: { rol: string }[]; nivel_garantia: string };
        expect(p.usuario.id).toBe(usuario("editor").id); expect(p.roles.map((x) => x.rol)).toEqual(["editor"]); expect(p.nivel_garantia).toBe("aal1");
      }
    }
  });
  it("un token firmado con aal2 sobre una sesión que solo alcanzó aal1 no eleva el nivel", async () => {
    const { token } = await login("organizador_con_mfa");
    const sid = (JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as Reclamos).sid;
    const ahora = Math.floor(Date.now() / 1000);
    const forjado = firmar({ iss: EMISOR, aud: AUDIENCIA, sub: usuario("organizador_con_mfa").id, sid, iat: ahora, exp: ahora + 600, aal: "aal2",
      amr: [{ method: "password", timestamp: ahora }, { method: "totp", timestamp: ahora }] }, CLAVE);
    const r = await llamar("/rpc/acceso_panel", { token: forjado });
    expect(r.estado).toBe(403); expect(r.json).toMatchObject({ motivo: "garantia_insuficiente" });
  });
  it("un token de un usuario con la sesión de otro se rechaza", async () => {
    const a = await login("editor"); const b = await login("delegado");
    const sidB = (JSON.parse(Buffer.from(b.token.split(".")[1]!, "base64url").toString()) as Reclamos).sid;
    const ahora = Math.floor(Date.now() / 1000);
    const mezcla = firmar({ iss: EMISOR, aud: AUDIENCIA, sub: usuario("editor").id, sid: sidB, iat: ahora, exp: ahora + 600, aal: "aal1", amr: [] }, CLAVE);
    expect((await llamar("/rpc/perfil_actual", { token: mezcla })).json).toEqual({ codigo: "sesion_no_vigente" });
    expect((await llamar("/rpc/perfil_actual", { token: a.token })).estado).toBe(200);
  });
});

describe("autorregistro", () => {
  it("siempre se rechaza, con o sin token, sin crear usuarios y dejando evento", async () => {
    const antes = (await sql<{ n: number }>("SELECT count(*)::int AS n FROM app.usuario"))[0]!.n;
    const eventos0 = (await sql<{ n: number }>("SELECT count(*)::int AS n FROM app.evento_seguridad WHERE tipo = 'registro.rechazado'"))[0]!.n;
    const r1 = await llamar("/rpc/registrar_cuenta", { cuerpo: { correo: "nueva@ejemplo.invalid", contrasena: "clave-ficticia" } });
    expect(r1.estado).toBe(403); expect(r1.json).toEqual({ codigo: "registro_no_permitido" });
    const { token } = await login("editor");
    const r2 = await llamar("/rpc/registrar_cuenta", { token, cuerpo: { correo: "otra@ejemplo.invalid", contrasena: "x", rol: "dueno" } });
    expect(r2.estado).toBe(403);
    expect((await sql<{ n: number }>("SELECT count(*)::int AS n FROM app.usuario"))[0]!.n).toBe(antes);
    expect((await sql<{ n: number }>("SELECT count(*)::int AS n FROM app.evento_seguridad WHERE tipo = 'registro.rechazado'"))[0]!.n).toBe(eventos0 + 2);
  });
});

describe("eventos mínimos de seguridad", () => {
  it("se registraron los tipos esperados y no contienen secretos", async () => {
    const tipos = (await sql<{ tipo: string }>("SELECT DISTINCT tipo FROM app.evento_seguridad")).map((r) => r.tipo);
    for (const t of ["autenticacion.exitosa", "autenticacion.fallida", "autenticacion.bloqueada", "mfa.enrolado", "mfa.verificado", "mfa.fallido", "sesion.cerrada", "sesion.rechazada", "acceso.denegado", "registro.rechazado"]) {
      expect(tipos, `evento ${t}`).toContain(t);
    }
    // 5C activa «escalada.denegada» e «invitacion.rechazada»; cualquier otro tipo debe seguir en el catálogo (la pasarela no emite tipos inexistentes).
    expect(tipos.every((t) => !t.startsWith("invitacion") || t === "invitacion.rechazada")).toBe(true);
    const filas = await sql<{ detalle: Record<string, string>; texto: string }>("SELECT detalle, detalle::text || coalesce(sid::text, '') AS texto FROM app.evento_seguridad");
    expect(filas.length).toBeGreaterThan(20);
    for (const f of filas) for (const k of Object.keys(f.detalle)) expect(["motivo", "metodo", "origen", "codigo_error"]).toContain(k);
    const todo = JSON.stringify(filas);
    for (const s of secretosVistos) expect(todo.includes(s), "un secreto apareció en un evento").toBe(false);
    expect(todo).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);                 // ningún token
    expect(todo).not.toMatch(/@ejemplo\.invalid/);                      // ningún correo
  });
  it("el registro es solo anexado también desde la pasarela", async () => {
    await expect(pasarela.bd.consulta("UPDATE app.evento_seguridad SET resultado = 'exito'")).rejects.toThrow(/permission denied/);
    await expect(sql("UPDATE app.evento_seguridad SET resultado = 'exito'")).rejects.toThrow(/registro_solo_anexado/);
  });
});
