// SOLO DESARROLLO (5F público mínimo). Lecturas públicas SIN sesión: la pasarela valida esquemas cerrados y ejecuta únicamente las tres funciones de lista
// blanca de la base con el rol `anon`. La visibilidad (torneo publicado, jornada publicada, resultado oficial) la decide PostgreSQL; un torneo no
// publicado o inexistente produce el mismo 404. Nunca se aceptan tokens ni se registran datos del visitante.
import type { BaseDatos } from "./db.ts";
import { ErrorRuta5d } from "./rutas5d.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalida = (): never => { throw new ErrorRuta5d(422, "entrada_invalida"); };
const uuid = (v: unknown): string => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : (invalida() as never));
function cerrado(cuerpo: Record<string, unknown>, permitidas: readonly string[]): void {
  for (const k of Object.keys(cuerpo)) if (!permitidas.includes(k)) invalida();
}

export const RUTAS_PUBLICAS = ["/publico/torneos", "/publico/torneo", "/publico/clasificacion"] as const;
type Resultado = Record<string, unknown>;

async function anonimo(bd: BaseDatos, sql: string, args: unknown[]): Promise<Resultado> {
  const r = await bd.conIdentidad(null, async (c) => (await c.query<{ r: Resultado }>(sql, args)).rows[0]?.r);
  if (!r) throw new ErrorRuta5d(500, "error_interno");
  if (r["ok"] === false) throw new ErrorRuta5d(404, "no_encontrado");
  return r;
}

export async function manejarPublico(ruta: string, cuerpo: Record<string, unknown>, bd: BaseDatos): Promise<Resultado | null> {
  switch (ruta) {
    case "/publico/torneos": {
      cerrado(cuerpo, []);
      return anonimo(bd, "SELECT app.publico_listar_torneos() AS r", []);
    }
    case "/publico/torneo": {
      cerrado(cuerpo, ["torneo_id"]);
      return anonimo(bd, "SELECT app.publico_obtener_torneo($1) AS r", [uuid(cuerpo["torneo_id"])]);
    }
    case "/publico/clasificacion": {
      cerrado(cuerpo, ["torneo_id", "hasta_jornada"]);
      const h = cuerpo["hasta_jornada"];
      const hasta = h === undefined || h === null ? null : typeof h === "number" && Number.isInteger(h) && h >= 1 && h <= 200 ? h : (invalida() as never);
      return anonimo(bd, "SELECT app.publico_clasificacion($1, $2) AS r", [uuid(cuerpo["torneo_id"]), hasta]);
    }
    default: return null;
  }
}
