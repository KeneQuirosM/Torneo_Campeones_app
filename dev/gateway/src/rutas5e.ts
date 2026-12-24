// SOLO DESARROLLO (5E-1 · resultados en línea). La pasarela valida identidad, sesión y ESQUEMAS CERRADOS; nunca decide permisos ni transiciones:
// la autorización definitiva, las transiciones, el control de versión, la idempotencia y el marcador los decide y confirma PostgreSQL en una sola
// transacción. Toda operación deportiva pasa por P-A (`ejecutarConIntento`): intento confirmado primero, operación todo-o-nada y rechazo registrado
// en una unidad independiente (también para el editor asignado).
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

export const OPERACIONES_5E = ["iniciar", "marcador", "suspender", "reanudar", "finalizar", "wo", "revertir_wo", "corregir"] as const;
export type OperacionPartido = (typeof OPERACIONES_5E)[number];
const CLAVES_DATOS: Record<OperacionPartido, readonly string[]> = {
  iniciar: [], marcador: ["goles_local", "goles_visitante"], suspender: ["motivo"], reanudar: ["motivo"],
  finalizar: ["goles_local", "goles_visitante", "confirma"], wo: ["tipo", "motivo"], revertir_wo: ["motivo"], corregir: ["goles_local", "goles_visitante", "motivo"],
};
const TIPOS_WO = ["local_ausente", "visitante_ausente", "doble"];

function datos(op: OperacionPartido, v: unknown): Record<string, unknown> {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) return invalida();
  const o = v as Record<string, unknown>;
  cerrado(o, CLAVES_DATOS[op]);
  for (const [k, x] of Object.entries(o)) {
    if (k === "goles_local" || k === "goles_visitante") entero(x, 0, 99);
    else if (k === "confirma") { if (typeof x !== "boolean") invalida(); }
    else if (k === "tipo") { if (typeof x !== "string" || !TIPOS_WO.includes(x)) invalida(); }
    else if (k === "motivo") { if (typeof x !== "string" || x.length > 200) invalida(); }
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

export const RUTAS_5E = ["obtener_resultados", "obtener_clasificacion", "publicar_torneo", "mis_partidos", "historial_partido", "listar_incidencias_sin_conexion", "operar_partido"] as const;

/** Devuelve null si la ruta no es de 5E-1. Lanza ErrorRuta5d para respuestas de error controladas. */
export async function manejar5e(ruta: string, cuerpo: Record<string, unknown>, r: Reclamos, bd: BaseDatos): Promise<Resultado | null> {
  switch (ruta) {
    case "/rpc/obtener_resultados": {
      cerrado(cuerpo, ["torneo_id"]);
      return leer(bd, r, "SELECT app.obtener_resultados($1) AS r", [uuid(cuerpo["torneo_id"])]);
    }
    case "/rpc/obtener_clasificacion": {
      cerrado(cuerpo, ["torneo_id", "hasta_jornada"]);
      const hasta = cuerpo["hasta_jornada"] === undefined || cuerpo["hasta_jornada"] === null ? null : entero(cuerpo["hasta_jornada"], 1, 200);
      return leer(bd, r, "SELECT app.obtener_clasificacion($1, $2) AS r", [uuid(cuerpo["torneo_id"]), hasta]);
    }
    case "/rpc/publicar_torneo": {
      cerrado(cuerpo, ["torneo_id", "publicar", "motivo"]);
      const publicar = cuerpo["publicar"], motivo = cuerpo["motivo"];
      if (typeof publicar !== "boolean") return invalida();
      if (motivo !== undefined && motivo !== null && (typeof motivo !== "string" || motivo.length > 200)) return invalida();
      return leer(bd, r, "SELECT app.publicar_torneo($1, $2, $3) AS r", [uuid(cuerpo["torneo_id"]), publicar, motivo ?? null]);
    }
    case "/rpc/mis_partidos": {
      cerrado(cuerpo, []);
      return leer(bd, r, "SELECT app.mis_partidos() AS r", []);
    }
    case "/rpc/historial_partido": {
      cerrado(cuerpo, ["torneo_id", "partido_id"]);
      return leer(bd, r, "SELECT app.historial_partido($1, $2) AS r", [uuid(cuerpo["torneo_id"]), uuid(cuerpo["partido_id"])]);
    }
    case "/rpc/listar_incidencias_sin_conexion": {
      cerrado(cuerpo, ["torneo_id"]);
      return leer(bd, r, "SELECT app.listar_incidencias_sin_conexion($1) AS r", [uuid(cuerpo["torneo_id"])]);
    }
    case "/rpc/operar_partido": {
      cerrado(cuerpo, ["torneo_id", "partido_id", "operacion", "version_base", "clave_idempotencia", "datos"]);
      const torneo = uuid(cuerpo["torneo_id"]), partido = uuid(cuerpo["partido_id"]), clave = uuid(cuerpo["clave_idempotencia"]);
      const op = cuerpo["operacion"];
      if (typeof op !== "string" || !(OPERACIONES_5E as readonly string[]).includes(op)) return invalida();
      const operacion = op as OperacionPartido;
      const version = entero(cuerpo["version_base"], 1, 1_000_000), d = datos(operacion, cuerpo["datos"]);
      const { resultado } = await ejecutarConIntento(bd, r, `partido.${operacion}`, torneo, { partido, operacion, version, clave, d }, async (c, intento) =>
        (await c.query<{ r: Resultado }>("SELECT app.operar_partido($1, $2, $3, $4, $5, $6, $7::jsonb) AS r",
          [intento, torneo, partido, operacion, version, clave, JSON.stringify(d)])).rows[0]?.r as Resultado);
      return resultado;
    }
    default: return null;
  }
}
