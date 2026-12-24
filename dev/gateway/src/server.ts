// SOLO DESARROLLO. Pasarela local + emisor de tokens sintéticos.
// Frontera de confianza: valida firma, emisor, audiencia, expiración y vigencia de la sesión ANTES de transmitir una
// identidad a la base. Nada enviado por el cliente (cabeceras, cuerpo) determina identidad, rol, ámbito ni nivel de 2FA.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { cargarConfig, type ConfigPasarela } from "./config.ts";
import { BaseDatos } from "./db.ts";
import { AUDIENCIA, EMISOR, TokenInvalido, firmar, verificar, type Reclamos } from "./jwt.ts";
import { base32, generarSecreto, verificarCodigo } from "./totp.ts";
import { EntradaInvalida, OPERACIONES_5B, sqlOperacion, validar } from "./rutas5b.ts";
import { OperacionRechazada } from "./intentos.ts";
import { ErrorRuta5d, manejar5d } from "./rutas5d.ts";
import { manejar5e, RUTAS_5E } from "./rutas5e.ts";
import { manejar5e2, RUTAS_5E2 } from "./rutas5e2.ts";
import { sincronizarLote, MAX_CUERPO_LOTE } from "./lote.ts";
import { manejarPublico, RUTAS_PUBLICAS } from "./rutaspublicas.ts";
import { ESQUEMA_INVITAR, ESQUEMA_REENVIAR, OPERACIONES_5C, TOKEN_FORMATO, generarToken, hashToken } from "./invitaciones.ts";

const MAX_CUERPO = 4096;

const CAMPOS_PARTIDO = ["id", "jornada_id", "jornada", "vuelta", "local", "visitante", "estado", "goles_local", "goles_visitante", "wo_tipo", "fecha", "hora", "sede", "version"] as const;
const CAMPOS_EQUIPO = ["id", "nombre", "abreviatura", "color_principal", "color_secundario"] as const;
const copiar = (o: Record<string, unknown>, campos: readonly string[]): Record<string, unknown> => Object.fromEntries(campos.map((k) => [k, o[k] ?? null]));
/** Interpreta el DETAIL de `version_desactualizada`: solo el JSON del partido vigente, copiado campo a campo (nunca texto libre de la base). */
function partidoVigente(detalle: string | undefined): Record<string, unknown> | null {
  try {
    const o = JSON.parse(detalle ?? "") as Record<string, unknown>;
    if (typeof o !== "object" || o === null || !Number.isInteger(o["version"])) return null;
    const eq = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null ? copiar(v as Record<string, unknown>, CAMPOS_EQUIPO) : null);
    return { ...copiar(o, CAMPOS_PARTIDO), local: eq(o["local"]), visitante: eq(o["visitante"]) };
  } catch { return null; }
}

class ErrorHttp extends Error {
  readonly estado: number;
  readonly codigo: string;
  readonly extra: Record<string, unknown>;
  constructor(estado: number, codigo: string, extra: Record<string, unknown> = {}) {
    super(codigo);
    this.estado = estado; this.codigo = codigo; this.extra = extra;
  }
}

type Cuerpo = Record<string, unknown>;

export interface Pasarela { servidor: Server; puerto: number; bd: BaseDatos; cerrar: () => Promise<void> }

function cabeceras(res: ServerResponse, origen: string | undefined, permitidos: string[]): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (origen && permitidos.includes(origen)) {
    res.setHeader("Access-Control-Allow-Origin", origen);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "authorization, content-type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
}

async function leerCuerpo(req: IncomingMessage, max = MAX_CUERPO): Promise<Cuerpo> {
  const trozos: Buffer[] = [];
  let total = 0;
  for await (const t of req) {
    total += (t as Buffer).length;
    if (total > max) throw new ErrorHttp(413, "cuerpo_demasiado_grande");
    trozos.push(t as Buffer);
  }
  if (total === 0) return {};
  try {
    const v: unknown = JSON.parse(Buffer.concat(trozos).toString("utf8"));
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("no objeto");
    return v as Cuerpo;
  } catch { throw new ErrorHttp(400, "cuerpo_invalido"); }
}

const texto = (v: unknown, max: number): string => {
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw new ErrorHttp(422, "entrada_invalida");
  return v;
};

/** Traduce una denegación devuelta como valor por la base a su estado HTTP (la autorización siempre la decide la base). */
const estadoDenegacion = (r: Record<string, unknown>): number => (r["codigo"] === "operacion_rechazada" ? 409 : 403);

/** Traduce un error a su respuesta HTTP (sin detalle SQL). Compartido por la respuesta normal y por cada operación de un lote de sincronización. */
export function aHttp(e: unknown): { estado: number; cuerpo: Record<string, unknown> } {
  let estado = 500, cuerpo: Record<string, unknown> = { codigo: "error_interno" };
  if (e instanceof ErrorHttp) { estado = e.estado; cuerpo = { codigo: e.codigo, ...e.extra }; }
  else {
    const code = (e as { code?: string }).code, msg = (e as Error).message;
    if (e instanceof OperacionRechazada) { estado = e.sqlstate === "TC403" ? 403 : 409; cuerpo = { codigo: e.message, motivo: e.detalle }; }
    else if (code === "TC401") { estado = 401; cuerpo = { codigo: msg }; }
    else if (code === "TC403") {
      estado = 403; cuerpo = { codigo: msg };
      // Solo el motivo de acceso (códigos cerrados de la base) se devuelve; nunca detalle SQL.
      const det = (e as { detail?: string }).detail;
      if ((msg === "acceso_denegado" || msg === "conflicto_interes") && typeof det === "string" && /^[a-z0-9_]{1,64}$/.test(det)) cuerpo = { codigo: msg, motivo: det };
    }
    else if (code === "TC409") {   // conflicto: códigos propios de la base, sin detalle SQL
      estado = 409; cuerpo = { codigo: msg };
      // RD-RES-04: la base adjunta el estado vigente del partido (ya autorizado). Se reconstruye con una lista blanca de campos.
      if (msg === "version_desactualizada") { const p = partidoVigente((e as { detail?: string }).detail); if (p) cuerpo = { codigo: msg, version_vigente: p["version"], partido: p }; }
    }
    else if (code === "TC422") { estado = 422; cuerpo = { codigo: ["motivo_obligatorio", "marcador_obligatorio", "modo_obligatorio", "efecto_obligatorio", "jugador_fuera_del_partido"].includes(msg) ? msg : "entrada_invalida" }; }
    else if (code === "TC501") { estado = 409; cuerpo = { codigo: "decision_pendiente" }; }   // RD-REG-02 abierta: falla cerrado, sin detalle
    // Cualquier otro error: 500 genérico, sin revelar información de la base.
  }
  return { estado, cuerpo };
}

export async function iniciarPasarela(cfg: ConfigPasarela = cargarConfig()): Promise<Pasarela> {
  const bd = new BaseDatos(cfg);
  const ok = await bd.consulta<{ ok: boolean }>("SELECT dev.verificar_entorno() AS ok").catch(() => null);
  if (!ok?.rows[0]?.ok) throw new Error("La base no tiene la marca de entorno de desarrollo: la pasarela no arranca.");

  const evento = async (tipo: string, usuario: string | null, sid: string | null, resultado: "exito" | "fallo" | "denegado", detalle: Record<string, string> = {}): Promise<void> => {
    await bd.consulta("SELECT app.registrar_evento($1, $2, $3, $4, $5::jsonb)", [tipo, usuario, sid, resultado, JSON.stringify(detalle)]);
  };
  const config = async (): Promise<Record<string, number>> => {
    const r = await bd.consulta<{ c: Record<string, string> }>("SELECT dev.leer_configuracion() AS c");
    return Object.fromEntries(Object.entries(r.rows[0]?.c ?? {}).map(([k, v]) => [k, Number(v)]));
  };

  /** Valida el token y la sesión. Si falla, registra un evento de seguridad (sin el token) y rechaza. */
  const autenticar = async (req: IncomingMessage): Promise<Reclamos> => {
    const cab = req.headers["authorization"];
    if (typeof cab !== "string" || !/^Bearer [A-Za-z0-9._-]+$/.test(cab)) {
      await evento("sesion.rechazada", null, null, "denegado", { motivo: "sin_token" });
      throw new ErrorHttp(401, "token_invalido");
    }
    let r: Reclamos;
    try { r = verificar(cab.slice(7), cfg.claveToken); }
    catch (e) {
      const motivo = e instanceof TokenInvalido ? e.motivo : "desconocido";
      await evento("sesion.rechazada", null, null, "denegado", { motivo });
      throw new ErrorHttp(401, motivo === "vencido" ? "token_vencido" : "token_invalido");
    }
    const s = await bd.consulta<{ vigente: boolean; usuario_id: string }>("SELECT vigente, usuario_id FROM app_adapter.sesion_info($1)", [r.sid]);
    const fila = s.rows[0];
    if (!fila || !fila.vigente || fila.usuario_id !== r.sub) {
      await evento("sesion.rechazada", fila?.usuario_id ?? null, r.sid, "denegado", { motivo: "sesion_no_vigente" });
      throw new ErrorHttp(401, "sesion_no_vigente");
    }
    return r;
  };

  const emitirToken = async (sub: string, sid: string, aal: "aal1" | "aal2", amr: Reclamos["amr"]): Promise<{ token: string; exp: number }> => {
    const ahora = Math.floor(Date.now() / 1000);
    const ttl = (await config())["token_ttl_segundos"] ?? 900;
    const reclamos: Reclamos = { iss: EMISOR, aud: AUDIENCIA, sub, sid, iat: ahora, exp: ahora + ttl, aal, amr };
    return { token: firmar(reclamos, cfg.claveToken), exp: reclamos.exp };
  };

  const perfil = (r: Reclamos) => bd.conIdentidad(r, async (c) => (await c.query<{ p: unknown }>("SELECT app.perfil_actual() AS p")).rows[0]?.p);

  const parametrosTotp = async () => {
    const c = await config();
    return { periodo: c["totp_periodo_segundos"] ?? 30, digitos: c["totp_digitos"] ?? 6, tolerancia: c["totp_tolerancia_pasos"] ?? 1 };
  };

  const enrutar = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://local");
    const ruta = url.pathname;
    if (req.method === "GET" && ruta === "/salud") { res.statusCode = 200; res.end(JSON.stringify({ estado: "ok", entorno: "desarrollo" })); return; }
    if (req.method !== "POST") throw new ErrorHttp(404, "no_encontrado");
    const cuerpo = await leerCuerpo(req, ruta === "/rpc/sincronizar_lote" ? MAX_CUERPO_LOTE : MAX_CUERPO);

    // ===== 5F · lecturas públicas sin sesión (lista blanca; la visibilidad la decide la base) =====
    if ((RUTAS_PUBLICAS as readonly string[]).includes(ruta)) {
      let rp: Record<string, unknown> | null;
      try { rp = await manejarPublico(ruta, cuerpo, bd); }
      catch (e) { if (e instanceof ErrorRuta5d) throw new ErrorHttp(e.estado, e.message, e.extra); throw e; }
      if (rp) { res.statusCode = 200; res.end(JSON.stringify(rp)); return; }
    }

    if (ruta === "/dev-auth/iniciar-sesion") {
      const correo = texto(cuerpo["correo"], 254);
      const contrasena = texto(cuerpo["contrasena"], 256);
      const r = (await bd.consulta<{ r: { ok: boolean; motivo?: string; usuario_id?: string } }>("SELECT dev.verificar_credenciales($1, $2) AS r", [correo, contrasena])).rows[0]?.r;
      if (!r?.ok) {
        if (r?.motivo === "intentos_excedidos") {
          await evento("autenticacion.bloqueada", null, null, "denegado", { motivo: "intentos_excedidos" });
          throw new ErrorHttp(429, "intentos_excedidos");
        }
        await evento("autenticacion.fallida", r?.usuario_id ?? null, null, "fallo", { motivo: "credenciales_invalidas" });
        throw new ErrorHttp(401, "credenciales_invalidas");  // misma respuesta con usuario inexistente o clave errónea
      }
      const uid = r.usuario_id as string;
      const ses = (await bd.consulta<{ s: { sid: string } }>("SELECT dev.crear_sesion($1, 'aal1') AS s", [uid])).rows[0]?.s;
      const sid = ses?.sid as string;
      const { token, exp } = await emitirToken(uid, sid, "aal1", [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }]);
      await evento("autenticacion.exitosa", uid, sid, "exito");
      const p = (await perfil({ iss: EMISOR, aud: AUDIENCIA, sub: uid, sid, iat: 0, exp: exp, aal: "aal1", amr: [] })) as { mfa: { requerido: boolean; enrolado: boolean } };
      const siguiente = p.mfa.requerido ? (p.mfa.enrolado ? "verificar_mfa" : "enrolar_mfa") : "ninguno";
      res.statusCode = 200; res.end(JSON.stringify({ token, expira_en: exp, siguiente })); return;
    }

    if (ruta === "/dev-auth/mfa/enrolar") {
      const r = await autenticar(req);
      const secreto = generarSecreto();
      const ok = (await bd.consulta<{ ok: boolean }>("SELECT dev.iniciar_enrolamiento_totp($1, $2) AS ok", [r.sub, secreto])).rows[0]?.ok;
      if (!ok) throw new ErrorHttp(409, "mfa_ya_enrolado");
      const b32 = base32(secreto);
      // Valor sintético solo de desarrollo; no se registra ni se devuelve en eventos.
      res.statusCode = 200; res.end(JSON.stringify({ secreto_base32: b32, otpauth: `otpauth://totp/TorneoDev:${r.sub}?secret=${b32}&issuer=TorneoDev` })); return;
    }

    if (ruta === "/dev-auth/mfa/confirmar" || ruta === "/dev-auth/mfa/verificar") {
      const confirmar = ruta.endsWith("/confirmar");
      const r = await autenticar(req);
      const codigo = texto(cuerpo["codigo"], 12);
      const f = (await bd.consulta<{ f: { secreto_hex: string; confirmado: boolean } | null }>("SELECT dev.secreto_totp($1) AS f", [r.sub])).rows[0]?.f;
      if (!f || (!confirmar && !f.confirmado) || (confirmar && f.confirmado)) {
        await evento("mfa.fallido", r.sub, r.sid, "fallo", { motivo: confirmar ? "sin_enrolamiento_pendiente" : "mfa_no_enrolado" });
        throw new ErrorHttp(confirmar ? 409 : 403, confirmar ? "sin_enrolamiento_pendiente" : "mfa_no_enrolado");
      }
      const pasoOk = verificarCodigo(Buffer.from(f.secreto_hex, "hex"), codigo, await parametrosTotp());
      const consumido = pasoOk === null ? false : (await bd.consulta<{ ok: boolean }>("SELECT dev.consumir_paso_totp($1, $2, $3) AS ok", [r.sub, pasoOk, confirmar])).rows[0]?.ok;
      if (!consumido) {
        await evento("mfa.fallido", r.sub, r.sid, "fallo", { motivo: pasoOk === null ? "codigo_invalido" : "codigo_repetido" });
        throw new ErrorHttp(401, "mfa_invalido");
      }
      await bd.consulta("SELECT dev.elevar_sesion($1, $2)", [r.sid, r.sub]);
      const ahora = Math.floor(Date.now() / 1000);
      const { token, exp } = await emitirToken(r.sub, r.sid, "aal2", [...r.amr.filter((a) => a.method === "password"), { method: "totp", timestamp: ahora }]);
      if (confirmar) await evento("mfa.enrolado", r.sub, r.sid, "exito");
      await evento("mfa.verificado", r.sub, r.sid, "exito");
      res.statusCode = 200; res.end(JSON.stringify({ token, expira_en: exp })); return;
    }

    if (ruta === "/dev-auth/cerrar-sesion") {
      const r = await autenticar(req);
      await bd.consulta("SELECT dev.revocar_sesion($1)", [r.sid]);
      await evento("sesion.cerrada", r.sub, r.sid, "exito");
      res.statusCode = 204; res.end(); return;
    }

    if (ruta === "/rpc/perfil_actual") {
      const r = await autenticar(req);
      res.statusCode = 200; res.end(JSON.stringify(await perfil(r))); return;
    }

    if (ruta === "/rpc/acceso_panel") {
      const r = await autenticar(req);
      const a = await bd.conIdentidad(r, async (c) => (await c.query<{ a: { acceso: boolean; motivo: string | null } }>("SELECT app.acceso_panel() AS a")).rows[0]?.a);
      if (!a?.acceso) throw new ErrorHttp(403, "acceso_denegado", { motivo: a?.motivo ?? null });
      res.statusCode = 200; res.end(JSON.stringify(a)); return;
    }

    if (ruta === "/rpc/registrar_cuenta") {
      // Los argumentos NO se leen, validan ni registran: el autorregistro siempre se rechaza.
      const a = await bd.conIdentidad(null, async (c) => (await c.query<{ a: { rechazado: boolean; codigo: string } }>("SELECT app.registrar_cuenta($1, $2) AS a", ["", ""])).rows[0]?.a);
      throw new ErrorHttp(403, a?.codigo ?? "registro_no_permitido");
    }

    // ===== 5C · invitaciones simuladas (sin correo ni proveedor). El token se genera aquí, se devuelve UNA vez y solo su hash llega a la base. =====
    if (ruta === "/rpc/invitar" || ruta === "/rpc/reenviar_invitacion") {
      const r = await autenticar(req);
      let a: unknown[];
      const nueva = ruta === "/rpc/invitar";
      try { a = validar(nueva ? ESQUEMA_INVITAR : ESQUEMA_REENVIAR, cuerpo); } catch (e) { if (e instanceof EntradaInvalida) throw new ErrorHttp(422, "entrada_invalida"); throw e; }
      const token = generarToken();
      const resultado = await bd.conIdentidad(r, async (c) =>
        (await c.query<{ r: Record<string, unknown> }>(nueva ? "SELECT app.invitar($1, $2, $3, $4, $5, $6) AS r" : "SELECT app.reenviar_invitacion(p_hash => $1, p_invitacion => $2) AS r", [hashToken(token), ...a])).rows[0]?.r);
      if (!resultado) throw new ErrorHttp(500, "error_interno");
      if (resultado["ok"] === false) throw new ErrorHttp(estadoDenegacion(resultado), String(resultado["codigo"] ?? "acceso_denegado"), { motivo: resultado["motivo"] ?? null });
      res.statusCode = 201;
      res.end(JSON.stringify({ ...resultado, enlace_simulado: `#/invitacion/${token}`, aviso: "Invitación SIMULADA de desarrollo: el enlace se muestra una sola vez y no demuestra la identidad del destinatario." }));
      return;
    }
    if (ruta === "/rpc/aceptar_invitacion") {
      const r = await autenticar(req);
      const token = cuerpo["token"];
      if (Object.keys(cuerpo).length !== 1 || typeof token !== "string" || !TOKEN_FORMATO.test(token)) throw new ErrorHttp(422, "entrada_invalida");
      const resultado = await bd.conIdentidad(r, async (c) => (await c.query<{ r: Record<string, unknown> }>("SELECT app.aceptar_invitacion($1) AS r", [hashToken(token)])).rows[0]?.r);
      if (!resultado) throw new ErrorHttp(500, "error_interno");
      if (resultado["ok"] === false) throw new ErrorHttp(estadoDenegacion(resultado), String(resultado["codigo"] ?? "acceso_denegado"), { motivo: resultado["motivo"] ?? null });
      res.statusCode = 200; res.end(JSON.stringify(resultado)); return;
    }
    if (ruta === "/dev-auth/invitaciones/canjear") {
      // Cuenta NUEVA: única vía de alta (RF-ACC-01). Canje y credencial en UNA transacción; si la contraseña es inválida, la invitación sigue pendiente.
      const token = cuerpo["token"], contrasena = cuerpo["contrasena"];
      if (Object.keys(cuerpo).length !== 2 || typeof token !== "string" || !TOKEN_FORMATO.test(token)
          || typeof contrasena !== "string" || contrasena.length < 12 || contrasena.length > 128) throw new ErrorHttp(422, "entrada_invalida");
      const c = await bd.pool.connect();
      try {
        await c.query("BEGIN");
        const rr = (await c.query<{ r: Record<string, unknown> }>("SELECT app.canjear_invitacion_nueva($1) AS r", [hashToken(token)])).rows[0]?.r;
        if (!rr) throw new ErrorHttp(500, "error_interno");
        if (rr["ok"] === false) {
          await c.query("COMMIT");   // el evento de rechazo debe persistir
          throw new ErrorHttp(estadoDenegacion(rr), String(rr["codigo"] ?? "invitacion_rechazada"), { motivo: rr["motivo"] ?? null });
        }
        await c.query("SELECT dev.crear_credencial($1, $2)", [rr["usuario_id"], contrasena]);
        await c.query("COMMIT");
        res.statusCode = 201; res.end(JSON.stringify({ ok: true, acceso: rr["acceso"] })); return;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => undefined);   // inofensivo si ya se confirmó
        throw e;
      } finally { c.release(); }
    }
    // ===== 5D · calendario (D4-03 híbrido): esquema cerrado, algoritmo en el servidor, validación y persistencia en la base. =====
    if (ruta.startsWith("/rpc/")) {
      let r5d: Record<string, unknown> | null;
      const sesion5d = ["contexto_calendario", "obtener_calendario", "listar_editores_torneo", "informe_calendario", "previsualizar_calendario", "confirmar_calendario",
        "previsualizar_ajuste", "ajustar_partido", "publicar_jornada", "asignar_editor", "quitar_editor"].includes(ruta.slice(5)) ? await autenticar(req) : null;
      try { r5d = sesion5d ? await manejar5d(ruta, cuerpo, sesion5d, bd) : null; }
      catch (e) { if (e instanceof ErrorRuta5d) throw new ErrorHttp(e.estado, e.message, e.extra); throw e; }
      if (r5d) { res.statusCode = 200; res.end(JSON.stringify(r5d)); return; }
    }
    // ===== 5E-1 · resultados en línea: esquemas cerrados; decisiones, transiciones, versión e idempotencia en la base (P-A para toda operación deportiva). =====
    if (ruta.startsWith("/rpc/") && (RUTAS_5E as readonly string[]).includes(ruta.slice(5))) {
      const sesion5e = await autenticar(req);
      let r5e: Record<string, unknown> | null;
      try { r5e = await manejar5e(ruta, cuerpo, sesion5e, bd); }
      catch (e) { if (e instanceof ErrorRuta5d) throw new ErrorHttp(e.estado, e.message, e.extra); throw e; }
      if (r5e) { res.statusCode = 200; res.end(JSON.stringify(r5e)); return; }
    }
    // ===== 5E-2 · jugadores y plantillas: esquemas cerrados; permisos, duplicados, versión e idempotencia en la base (P-A). =====
    if (ruta.startsWith("/rpc/") && (RUTAS_5E2 as readonly string[]).includes(ruta.slice(5))) {
      const sesion5e2 = await autenticar(req);
      let r5e2: Record<string, unknown> | null;
      try { r5e2 = await manejar5e2(ruta, cuerpo, sesion5e2, bd); }
      catch (e) { if (e instanceof ErrorRuta5d) throw new ErrorHttp(e.estado, e.message, e.extra); throw e; }
      if (r5e2) { res.statusCode = 200; res.end(JSON.stringify(r5e2)); return; }
    }
    // ===== 5E-3 · sincronización sin conexión: lote contiguo por partido; cada operación la autoriza y la confirma la base con la sesión vigente. =====
    if (ruta === "/rpc/sincronizar_lote") {
      const sesion = await autenticar(req);
      try { const out = await sincronizarLote(cuerpo, sesion, bd, aHttp); res.statusCode = 200; res.end(JSON.stringify(out)); return; }
      catch (e) { if (e instanceof ErrorRuta5d) throw new ErrorHttp(e.estado, e.message, e.extra); throw e; }
    }
    const op5c = ruta.startsWith("/rpc/") && Object.hasOwn(OPERACIONES_5C, ruta.slice(5)) ? OPERACIONES_5C[ruta.slice(5)] : undefined;
    if (op5c) {
      const r = await autenticar(req);
      let args: unknown[];
      try { args = validar(op5c.esquema, cuerpo); } catch (e) { if (e instanceof EntradaInvalida) throw new ErrorHttp(422, "entrada_invalida"); throw e; }
      const sql = sqlOperacion(op5c);
      const resultado = await bd.conIdentidad(r, async (c) => (await c.query<{ r: Record<string, unknown> }>(sql, args)).rows[0]?.r);
      if (!resultado) throw new ErrorHttp(500, "error_interno");
      if (resultado["ok"] === false) throw new ErrorHttp(estadoDenegacion(resultado), String(resultado["codigo"] ?? "acceso_denegado"), { motivo: resultado["motivo"] ?? null });
      res.statusCode = 200; res.end(JSON.stringify(resultado)); return;
    }

    // Operaciones de 5B: esquema cerrado, identidad solo de los reclamos, autorización siempre en la base.
    const op5b = ruta.startsWith("/rpc/") && Object.hasOwn(OPERACIONES_5B, ruta.slice(5)) ? OPERACIONES_5B[ruta.slice(5)] : undefined;
    if (op5b) {
      const r = await autenticar(req);
      let args: unknown[];
      try { args = validar(op5b.esquema, cuerpo); } catch (e) { if (e instanceof EntradaInvalida) throw new ErrorHttp(422, "entrada_invalida"); throw e; }
      const sql = sqlOperacion(op5b);
      const resultado = await bd.conIdentidad(r, async (c) => (await c.query<{ r: Record<string, unknown> }>(sql, args)).rows[0]?.r);
      if (!resultado) throw new ErrorHttp(500, "error_interno");
      // Denegación (valor, no excepción: el evento de seguridad ya quedó guardado): motivo genérico, sin detalle del torneo.
      if (resultado["ok"] === false) throw new ErrorHttp(403, String(resultado["codigo"] ?? "acceso_denegado"), { motivo: resultado["motivo"] ?? null });
      res.statusCode = ruta === "/rpc/crear_torneo" && (resultado["meta"] as { reutilizada?: boolean } | undefined)?.reutilizada === false ? 201 : 200;
      res.end(JSON.stringify(resultado)); return;
    }
    throw new ErrorHttp(404, "no_encontrado");
  };

  const servidor = createServer((req, res) => {
    cabeceras(res, req.headers["origin"], cfg.origenesPermitidos);
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    enrutar(req, res).catch((e: unknown) => {
      const { estado, cuerpo } = aHttp(e);
      if (!res.headersSent) { res.statusCode = estado; res.end(JSON.stringify(cuerpo)); }
    }).finally(() => { if (process.env["GATEWAY_LOG"] === "1") console.log(`${req.method} ${(req.url ?? "").split("?")[0]} ${res.statusCode}`); });
  });
  await new Promise<void>((ok2) => servidor.listen(cfg.puerto, cfg.host, ok2));
  const puerto = (servidor.address() as AddressInfo).port;
  return { servidor, puerto, bd, cerrar: async () => { await new Promise<void>((ok3) => servidor.close(() => ok3())); await bd.cerrar(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  iniciarPasarela().then((p) => console.log(`Pasarela de desarrollo en http://127.0.0.1:${p.puerto} (solo local, solo desarrollo)`))
    .catch((e: Error) => { console.error(e.message); process.exit(1); });
}
