// SOLO DESARROLLO (5E-2 · jugadores y plantillas). La pasarela valida identidad, sesión y ESQUEMAS CERRADOS; nunca decide permisos, duplicados ni transiciones:
// la autorización definitiva (incluida la del delegado sobre su propio equipo y la exclusión RT-14 al verificar), la unicidad de dorsal, la detección de
// homónimos, la versión y la idempotencia las decide y confirma PostgreSQL. Toda operación pasa por P-A (`ejecutarConIntento`).
import type { BaseDatos } from "./db.ts";
import type { Reclamos } from "./jwt.ts";
import { ejecutarConIntento } from "./intentos.ts";
import { ErrorRuta5d } from "./rutas5d.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalida = (): never => { throw new ErrorRuta5d(422, "entrada_invalida"); };
const uuid = (v: unknown): string => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : invalida() as never);
const entero = (v: unknown, min: number, max: number): number => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : (invalida() as never));
function cerrado(cuerpo: Record<string, unknown>, permitidas: readonly string[]): void {
  for (const k of Object.keys(cuerpo)) if (!permitidas.includes(k)) invalida();
}

export const OPERACIONES_JUGADOR = ["alta", "editar", "baja", "verificar"] as const;
export type OperacionJugador = (typeof OPERACIONES_JUGADOR)[number];
const CLAVES: Record<OperacionJugador, readonly string[]> = {
  alta: ["nombre", "apellidos", "es_menor", "dorsal", "posicion"], editar: ["nombre", "apellidos", "es_menor", "dorsal", "posicion"],
  baja: ["motivo"], verificar: ["decision"],
};
const POSICIONES = ["portero", "defensa", "mediocampista", "delantero"];
const DECISIONES = ["homonimo", "misma_persona"];
const SIN_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const texto = (v: unknown, max: number): string => (typeof v === "string" && v.trim().length >= 1 && v.length <= max && !SIN_CONTROL.test(v) ? v : (invalida() as never));

function datos(op: OperacionJugador, v: unknown): Record<string, unknown> {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) return invalida();
  const o = v as Record<string, unknown>;
  cerrado(o, CLAVES[op]);
  for (const [k, x] of Object.entries(o)) {
    if (k === "nombre") texto(x, 60);
    else if (k === "apellidos") texto(x, 80);
    else if (k === "es_menor") { if (typeof x !== "boolean") invalida(); }
    else if (k === "dorsal") { if (x !== null) entero(x, 0, 99); }
    else if (k === "posicion") { if (x !== null && (typeof x !== "string" || !POSICIONES.includes(x))) invalida(); }
    else if (k === "decision") { if (typeof x !== "string" || !DECISIONES.includes(x)) invalida(); }
    else if (k === "motivo") texto(x, 200);
  }
  return o;
}

type Resultado = Record<string, unknown>;
function exigir(r: Resultado | undefined): Resultado {
  if (!r) throw new ErrorRuta5d(500, "error_interno");
  if (r["ok"] === false) throw new ErrorRuta5d(403, String(r["codigo"] ?? "acceso_denegado"), { motivo: r["motivo"] ?? null });
  return r;
}
async function leer(bd: BaseDatos, r: Reclamos, sql: string, args: unknown[]): Promise<Resultado> {
  return exigir(await bd.conIdentidad(r, async (c) => (await c.query<{ r: Resultado }>(sql, args)).rows[0]?.r));
}

export const OPERACIONES_EVENTO = ["registrar", "anular", "corregir"] as const;
type OperacionEvento = (typeof OPERACIONES_EVENTO)[number];
const TIPOS_EVENTO = ["gol", "autogol", "amarilla", "roja"];
const minuto = (v: unknown): void => { if (v !== null) entero(v, 0, 150); };
function datosEvento(op: OperacionEvento, v: unknown): Record<string, unknown> {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) return invalida();
  const o = v as Record<string, unknown>;
  cerrado(o, op === "registrar" ? ["tipo", "jugador_id", "minuto", "modo"] : op === "anular" ? ["evento_id", "efecto", "motivo"] : ["goles_local", "goles_visitante", "motivo", "anular", "nuevos"]);
  for (const [k, x] of Object.entries(o)) {
    if (k === "tipo") { if (typeof x !== "string" || !TIPOS_EVENTO.includes(x)) invalida(); }
    else if (k === "jugador_id" || k === "evento_id") uuid(x);
    else if (k === "minuto") minuto(x);
    else if (k === "modo") { if (x !== "nuevo" && x !== "atribuir") invalida(); }
    else if (k === "efecto") { if (x !== "restar" && x !== "conservar") invalida(); }
    else if (k === "motivo") { if (typeof x !== "string" || x.length > 200) invalida(); }
    else if (k === "goles_local" || k === "goles_visitante") entero(x, 0, 99);
    else if (k === "anular") { if (!Array.isArray(x) || x.length > 20) invalida(); (x as unknown[]).forEach((i) => uuid(i)); }
    else if (k === "nuevos") {
      if (!Array.isArray(x) || x.length > 20) invalida();
      for (const n of x as unknown[]) {
        if (typeof n !== "object" || n === null || Array.isArray(n)) invalida();
        const no = n as Record<string, unknown>;
        cerrado(no, ["tipo", "jugador_id", "minuto"]);
        if (typeof no["tipo"] !== "string" || !TIPOS_EVENTO.includes(no["tipo"])) invalida();
        uuid(no["jugador_id"]);
        if (no["minuto"] !== undefined) minuto(no["minuto"]);
      }
    }
  }
  return o;
}

export const RUTAS_5E2 = ["obtener_plantillas", "mis_plantillas", "operar_jugador", "listar_eventos", "operar_evento"] as const;

/** Devuelve null si la ruta no es de 5E-2. Lanza ErrorRuta5d para respuestas de error controladas. */
export async function manejar5e2(ruta: string, cuerpo: Record<string, unknown>, r: Reclamos, bd: BaseDatos): Promise<Resultado | null> {
  switch (ruta) {
    case "/rpc/obtener_plantillas": {
      cerrado(cuerpo, ["torneo_id"]);
      return leer(bd, r, "SELECT app.obtener_plantillas($1) AS r", [uuid(cuerpo["torneo_id"])]);
    }
    case "/rpc/mis_plantillas": {
      cerrado(cuerpo, []);
      return leer(bd, r, "SELECT app.mis_plantillas() AS r", []);
    }
    case "/rpc/operar_jugador": {
      cerrado(cuerpo, ["torneo_id", "inscripcion_id", "operacion", "jugador_id", "version_base", "clave_idempotencia", "datos"]);
      const torneo = uuid(cuerpo["torneo_id"]), inscripcion = uuid(cuerpo["inscripcion_id"]), clave = uuid(cuerpo["clave_idempotencia"]);
      const op = cuerpo["operacion"];
      if (typeof op !== "string" || !(OPERACIONES_JUGADOR as readonly string[]).includes(op)) return invalida();
      const operacion = op as OperacionJugador;
      let jugador: string | null = null, version: number | null = null;
      if (operacion === "alta") {
        if (cuerpo["jugador_id"] !== undefined && cuerpo["jugador_id"] !== null) invalida();
        if (cuerpo["version_base"] !== undefined && cuerpo["version_base"] !== null) invalida();
      } else { jugador = uuid(cuerpo["jugador_id"]); version = entero(cuerpo["version_base"], 1, 1_000_000); }
      const d = datos(operacion, cuerpo["datos"]);
      const { resultado } = await ejecutarConIntento(bd, r, `jugador.${operacion}`, torneo, { inscripcion, operacion, jugador, version, clave, d }, async (c, intento) =>
        (await c.query<{ r: Resultado }>("SELECT app.operar_jugador($1, $2, $3, $4, $5, $6, $7, $8::jsonb) AS r",
          [intento, torneo, inscripcion, operacion, jugador, version, clave, JSON.stringify(d)])).rows[0]?.r as Resultado);
      return resultado;
    }
    case "/rpc/listar_eventos": {
      cerrado(cuerpo, ["torneo_id", "partido_id"]);
      return leer(bd, r, "SELECT app.listar_eventos($1, $2) AS r", [uuid(cuerpo["torneo_id"]), uuid(cuerpo["partido_id"])]);
    }
    case "/rpc/operar_evento": {
      cerrado(cuerpo, ["torneo_id", "partido_id", "operacion", "version_base", "clave_idempotencia", "datos"]);
      const torneo = uuid(cuerpo["torneo_id"]), partido = uuid(cuerpo["partido_id"]), clave = uuid(cuerpo["clave_idempotencia"]);
      const op = cuerpo["operacion"];
      if (typeof op !== "string" || !(OPERACIONES_EVENTO as readonly string[]).includes(op)) return invalida();
      const operacion = op as OperacionEvento;
      const version = entero(cuerpo["version_base"], 1, 1_000_000), d = datosEvento(operacion, cuerpo["datos"]);
      const { resultado } = await ejecutarConIntento(bd, r, `partido.evento_${operacion}`, torneo, { partido, operacion, version, clave, d }, async (c, intento) =>
        (await c.query<{ r: Resultado }>("SELECT app.operar_evento($1, $2, $3, $4, $5, $6, $7::jsonb) AS r",
          [intento, torneo, partido, operacion, version, clave, JSON.stringify(d)])).rows[0]?.r as Resultado);
      return resultado;
    }
    default: return null;
  }
}
