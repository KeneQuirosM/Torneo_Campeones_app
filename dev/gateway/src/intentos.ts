// SOLO DESARROLLO (5D · P-A). Ejecuta una operación deportiva sujeta a RT-14 en TRES unidades independientes:
//   1) registrar el INTENTO y confirmar;  2) ejecutar la operación consumiéndolo (todo o nada);
//   3) si la operación fue rechazada y revertida, confirmar en una transacción NUEVA el resultado, el evento y la auditoría.
// Ni el rechazo ni su rastro dependen de la transacción de la operación: un rollback no puede eliminarlos. No hay permisos temporales
// ni controles omitidos: la autorización la decide siempre la base (funciones SECURITY DEFINER) dentro de la unidad 2.
import { createHash } from "node:crypto";
import type pg from "pg";
import type { BaseDatos } from "./db.ts";
import type { Reclamos } from "./jwt.ts";

/** Resultado de una unidad 2 que la base devolvió como denegación-valor (ok:false) o que lanzó una excepción conocida. */
export class OperacionRechazada extends Error {
  readonly sqlstate: string;
  readonly detalle: string | null;
  constructor(sqlstate: string, mensaje: string, detalle: string | null) { super(mensaje); this.sqlstate = sqlstate; this.detalle = detalle; }
}

const CODIGO = /^[a-z0-9_]{1,64}$/;

/** Serialización canónica (claves ordenadas) para la huella de la solicitud; no incluye secretos ni datos personales. */
export function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonico((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
export const huellaSolicitud = (operacion: string, torneo: string | null, solicitud: unknown): Buffer =>
  createHash("sha256").update(canonico({ operacion, torneo, solicitud }), "utf8").digest();

export async function ejecutarConIntento<T>(
  bd: BaseDatos, reclamos: Reclamos, operacion: string, torneo: string | null, solicitud: unknown,
  unidad2: (c: pg.PoolClient, intento: string) => Promise<T>,
): Promise<{ resultado: T; intento: string }> {
  // Unidad 1: el intento queda CONFIRMADO antes de evaluar nada.
  const intento = await bd.conIdentidad(reclamos, async (c) =>
    (await c.query<{ i: string }>("SELECT app.iniciar_intento($1, $2, $3) AS i", [operacion, torneo, huellaSolicitud(operacion, torneo, solicitud)])).rows[0]?.i);
  if (!intento) throw new Error("sin_intento");
  try {
    // Unidad 2: todo o nada. Si lanza, la base revierte TODO (sin cambios parciales).
    const resultado = await bd.conIdentidad(reclamos, async (c) => {
      const r = await unidad2(c, intento);
      if (r && typeof r === "object" && (r as { ok?: unknown }).ok === false) {
        const d = r as { codigo?: unknown; motivo?: unknown };
        throw new OperacionRechazada("TC403", typeof d.codigo === "string" ? d.codigo : "acceso_denegado", typeof d.motivo === "string" ? d.motivo : null);
      }
      return r;
    });
    return { resultado, intento };
  } catch (e) {
    // Unidad 3: registro independiente del rechazo (transacción nueva). Si esta unidad falla, el intento queda sin resultado y es detectable.
    const err = e as { code?: string; message?: string; detail?: string; sqlstate?: string };
    const estado = err.code ?? err.sqlstate ?? "";
    const msg = CODIGO.test(err.message ?? "") ? (err.message as string) : "error_interno";
    const det = err.detail && CODIGO.test(err.detail) ? err.detail : null;
    const denegada = estado === "TC403";
    await bd.conPasarela(reclamos, async (c) => {
      await c.query("SELECT app.cerrar_intento($1, $2, $3, $4)", [intento, denegada ? "denegada" : "fallida", msg, denegada ? det : null]);
    }).catch(() => undefined);   // el intento queda huérfano y visible en intentos_sin_resultado; no se oculta el error original
    throw e;
  }
}
