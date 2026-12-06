// SOLO DESARROLLO (5D · calendario). D4-03 híbrido acotado: el algoritmo (paquete de dominio) se ejecuta AQUÍ, en el servidor controlado,
// solo a partir de PARÁMETROS (modo, orden o semilla); el navegador nunca envía emparejamientos. PostgreSQL REVALIDA la estructura completa,
// los permisos, RT-14 y la integridad, y confirma todo o nada en una sola transacción. Las operaciones sujetas a RT-14 pasan por P-A
// (`ejecutarConIntento`): intento confirmado primero, operación todo-o-nada, rechazo registrado en una unidad independiente.
import { randomInt } from "node:crypto";
import type { BaseDatos } from "./db.ts";
import type { Reclamos } from "./jwt.ts";
import { ejecutarConIntento } from "./intentos.ts";
import {
  ALGORITMO_CALENDARIO, ErrorCalendario, generarCalendario, informeLocalias, semillaValida,
  type CalendarioGenerado, type InformeEquipo,
} from "../../../packages/domain/src/index.ts";

export class ErrorRuta5d extends Error {
  readonly estado: number;
  readonly extra: Record<string, unknown>;
  constructor(estado: number, codigo: string, extra: Record<string, unknown> = {}) { super(codigo); this.estado = estado; this.extra = extra; }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalida = (): never => { throw new ErrorRuta5d(422, "entrada_invalida"); };

/** Esquema cerrado: solo las claves declaradas; cualquier otra se rechaza. */
function cerrado(cuerpo: Record<string, unknown>, permitidas: readonly string[]): void {
  for (const k of Object.keys(cuerpo)) if (!permitidas.includes(k)) invalida();
}
const uuid = (v: unknown): string => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : invalida() as never);
const uuidOpc = (v: unknown): string | null => (v === undefined || v === null ? null : uuid(v));
const textoOpc = (v: unknown, max: number): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || v.length > max) invalida();
  return v as string;
};
const boolOpc = (v: unknown): boolean | null => (v === undefined || v === null ? null : typeof v === "boolean" ? v : (invalida() as never));
const entero = (v: unknown, min: number, max: number): number => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : (invalida() as never));

const CAMBIOS = ["jornada", "fecha", "hora", "sede", "intercambiar_localia"] as const;
function cambios(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return invalida();
  const o = v as Record<string, unknown>;
  for (const [k, x] of Object.entries(o)) {
    if (!(CAMBIOS as readonly string[]).includes(k)) invalida();
    if (x !== null && typeof x !== "string" && typeof x !== "number" && typeof x !== "boolean") invalida();
    if (typeof x === "string" && x.length > 100) invalida();
  }
  return o;
}

type Resultado = Record<string, unknown>;
interface Contexto {
  ok?: boolean; codigo?: string; motivo?: string;
  torneo: { id: string; nombre: string; vueltas: 1 | 2; estado: string };
  equipos: { id: string; nombre: string; abreviatura: string }[];
  calendario: { id: string; version: number; vueltas: 1 | 2; jornadas: number; orden: string[] } | null;
  conflicto: { equipos: string[]; puede_ejecutar: boolean };
}

/** Denegación-valor de la base (ok:false) → 403 genérico, igual que 5B/5C. */
function exigir(r: Resultado | undefined): Resultado {
  if (!r) throw new ErrorRuta5d(500, "error_interno");
  if (r["ok"] === false) throw new ErrorRuta5d(403, String(r["codigo"] ?? "acceso_denegado"), { motivo: r["motivo"] ?? null });
  return r;
}

async function leer(bd: BaseDatos, r: Reclamos, sql: string, args: unknown[]): Promise<Resultado> {
  return exigir(await bd.conIdentidad(r, async (c) => (await c.query<{ r: Resultado }>(sql, args)).rows[0]?.r));
}

/** Calcula el calendario (sin persistir) a partir de los parámetros y del contexto autorizado de la base. */
function calcular(ctx: Contexto, modo: "manual" | "sorteo", orden: string[] | null, semilla: number | null): CalendarioGenerado {
  const equipos = ctx.equipos.map((e) => e.id);
  try {
    return generarCalendario({
      equipos, vueltas: ctx.torneo.vueltas, modo,
      ...(modo === "manual" ? { orden: orden ?? [...equipos].sort() } : { semilla: semilla as number }),
    });
  } catch (e) {
    if (e instanceof ErrorCalendario) throw new ErrorRuta5d(e.codigo === "semilla_invalida" ? 422 : 409, e.codigo === "semilla_invalida" ? "entrada_invalida" : e.codigo);
    throw e;
  }
}

function parametrosGeneracion(cuerpo: Record<string, unknown>, extra: readonly string[]): { torneo: string; modo: "manual" | "sorteo"; orden: string[] | null; semilla: number | null } {
  cerrado(cuerpo, ["torneo_id", "modo", "orden", "semilla", ...extra]);
  const modo = cuerpo["modo"];
  if (modo !== "manual" && modo !== "sorteo") invalida();
  let orden: string[] | null = null;
  if (cuerpo["orden"] !== undefined && cuerpo["orden"] !== null) {
    if (modo !== "manual" || !Array.isArray(cuerpo["orden"]) || cuerpo["orden"].length > 16) invalida();
    orden = (cuerpo["orden"] as unknown[]).map(uuid);
  }
  let semilla: number | null = null;
  if (cuerpo["semilla"] !== undefined && cuerpo["semilla"] !== null) {
    if (modo !== "sorteo" || !semillaValida(cuerpo["semilla"])) invalida();
    semilla = cuerpo["semilla"] as number;
  }
  return { torneo: uuid(cuerpo["torneo_id"]), modo: modo as "manual" | "sorteo", orden, semilla };
}

const informe = (ctx: Contexto, cal: CalendarioGenerado): (InformeEquipo & { nombre: string; abreviatura: string })[] =>
  informeLocalias(cal.partidos, cal.orden, cal.jornadas).map((i) => {
    const e = ctx.equipos.find((x) => x.id === i.equipo);
    return { ...i, nombre: e?.nombre ?? "", abreviatura: e?.abreviatura ?? "" };
  });

/** Devuelve null si la ruta no es de 5D. Lanza ErrorRuta5d para respuestas de error controladas. */
export async function manejar5d(ruta: string, cuerpo: Record<string, unknown>, r: Reclamos, bd: BaseDatos): Promise<Resultado | null> {
  switch (ruta) {
    case "/rpc/contexto_calendario": {
      cerrado(cuerpo, ["torneo_id"]);
      return leer(bd, r, "SELECT app.contexto_calendario($1) AS r", [uuid(cuerpo["torneo_id"])]);
    }
    case "/rpc/obtener_calendario": {
      cerrado(cuerpo, ["torneo_id"]);
      return leer(bd, r, "SELECT app.obtener_calendario($1) AS r", [uuid(cuerpo["torneo_id"])]);
    }
    case "/rpc/listar_editores_torneo": {
      cerrado(cuerpo, ["torneo_id"]);
      return leer(bd, r, "SELECT app.listar_editores_torneo($1) AS r", [uuid(cuerpo["torneo_id"])]);
    }
    case "/rpc/informe_calendario": {
      // Informe de localías y descansos del calendario VIGENTE (RD-CAL-09), calculado a partir de lo persistido.
      cerrado(cuerpo, ["torneo_id"]);
      const torneo = uuid(cuerpo["torneo_id"]);
      const ctx = (await leer(bd, r, "SELECT app.contexto_calendario($1) AS r", [torneo])) as unknown as Contexto;
      const cal = (await leer(bd, r, "SELECT app.obtener_calendario($1) AS r", [torneo])) as { calendario: { orden: string[]; jornadas: number; vueltas: 1 | 2 } | null; jornadas: { numero: number; vuelta: 1 | 2; partidos: { local: { id: string }; visitante: { id: string } }[] }[] };
      if (!cal.calendario) throw new ErrorRuta5d(409, "sin_calendario");
      const partidos = cal.jornadas.flatMap((j) => j.partidos.map((p) => ({ jornada: j.numero, vuelta: j.vuelta, local: p.local.id, visitante: p.visitante.id })));
      return { ok: true, equipos: informe(ctx, { algoritmo: ALGORITMO_CALENDARIO, modo: "manual", semilla: null, orden: cal.calendario.orden, vueltas: cal.calendario.vueltas, jornadas: cal.calendario.jornadas, partidos }) };
    }
    case "/rpc/previsualizar_calendario": {
      // Sin persistencia y sin restricción RT-14 (consultar y previsualizar están permitidos). Sin semilla → el servidor la genera y la devuelve.
      const p = parametrosGeneracion(cuerpo, []);
      const ctx = (await leer(bd, r, "SELECT app.contexto_calendario($1) AS r", [p.torneo])) as unknown as Contexto;
      const semilla = p.modo === "sorteo" ? (p.semilla ?? randomInt(0, 2 ** 32)) : null;
      const cal = calcular(ctx, p.modo, p.orden, semilla);
      return { ok: true, calendario: cal, equipos: ctx.equipos, informe: informe(ctx, cal), conflicto: ctx.conflicto, consecuencias: (ctx as unknown as Resultado)["consecuencias"] ?? null, calendario_vigente: ctx.calendario };
    }
    case "/rpc/confirmar_calendario": {
      const p = parametrosGeneracion(cuerpo, ["regenerar", "acepta", "motivo"]);
      const regenerar = boolOpc(cuerpo["regenerar"]) ?? false;
      const acepta = boolOpc(cuerpo["acepta"]) ?? false;
      const motivo = textoOpc(cuerpo["motivo"], 200);
      const ctx = (await leer(bd, r, "SELECT app.contexto_calendario($1) AS r", [p.torneo])) as unknown as Contexto;
      const semilla = p.modo === "sorteo" ? (p.semilla ?? randomInt(0, 2 ** 32)) : null;
      const cal = calcular(ctx, p.modo, p.orden, semilla);
      const operacion = regenerar ? "calendario.regenerar" : "calendario.confirmar";
      const { resultado } = await ejecutarConIntento(bd, r, operacion, p.torneo, { modo: p.modo, orden: cal.orden, semilla, regenerar, acepta, motivo }, async (c, intento) =>
        (await c.query<{ r: Resultado }>("SELECT app.confirmar_calendario($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11) AS r",
          [intento, p.torneo, regenerar, p.modo, semilla, cal.orden, cal.algoritmo, cal.vueltas, JSON.stringify(cal.partidos), regenerar ? acepta : false, regenerar ? motivo : null])).rows[0]?.r as Resultado);
      return { ...resultado, informe: informe(ctx, cal) };
    }
    case "/rpc/previsualizar_ajuste": {
      cerrado(cuerpo, ["torneo_id", "partido_id", "cambios"]);
      return leer(bd, r, "SELECT app.previsualizar_ajuste($1, $2, $3::jsonb) AS r", [uuid(cuerpo["torneo_id"]), uuid(cuerpo["partido_id"]), JSON.stringify(cambios(cuerpo["cambios"]))]);
    }
    case "/rpc/ajustar_partido": {
      cerrado(cuerpo, ["torneo_id", "partido_id", "version_base", "cambios", "confirma"]);
      const torneo = uuid(cuerpo["torneo_id"]), partido = uuid(cuerpo["partido_id"]);
      const version = entero(cuerpo["version_base"], 1, 1_000_000), cam = cambios(cuerpo["cambios"]), confirma = boolOpc(cuerpo["confirma"]) ?? false;
      const { resultado } = await ejecutarConIntento(bd, r, "partido.ajustar", torneo, { partido, version, cam, confirma }, async (c, intento) =>
        (await c.query<{ r: Resultado }>("SELECT app.ajustar_partido($1, $2, $3, $4, $5::jsonb, $6) AS r", [intento, torneo, partido, version, JSON.stringify(cam), confirma])).rows[0]?.r as Resultado);
      return resultado;
    }
    case "/rpc/publicar_jornada": {
      cerrado(cuerpo, ["jornada_id", "publicar", "motivo"]);
      const publicar = boolOpc(cuerpo["publicar"]);
      if (publicar === null) invalida();
      return leer(bd, r, "SELECT app.publicar_jornada($1, $2, $3) AS r", [uuid(cuerpo["jornada_id"]), publicar, textoOpc(cuerpo["motivo"], 200)]);
    }
    case "/rpc/asignar_editor": {
      cerrado(cuerpo, ["torneo_id", "partido_id", "editor_id"]);
      const torneo = uuid(cuerpo["torneo_id"]), partido = uuid(cuerpo["partido_id"]), editor = uuid(cuerpo["editor_id"]);
      const { resultado } = await ejecutarConIntento(bd, r, "editor.asignar", torneo, { partido, editor }, async (c, intento) =>
        (await c.query<{ r: Resultado }>("SELECT app.asignar_editor($1, $2, $3, $4) AS r", [intento, torneo, partido, editor])).rows[0]?.r as Resultado);
      return resultado;
    }
    case "/rpc/quitar_editor": {
      cerrado(cuerpo, ["torneo_id", "partido_id", "motivo"]);
      const torneo = uuid(cuerpo["torneo_id"]), partido = uuid(cuerpo["partido_id"]), motivo = textoOpc(cuerpo["motivo"], 200);
      const { resultado } = await ejecutarConIntento(bd, r, "editor.quitar", torneo, { partido, motivo }, async (c, intento) =>
        (await c.query<{ r: Resultado }>("SELECT app.quitar_editor($1, $2, $3, $4) AS r", [intento, torneo, partido, motivo])).rows[0]?.r as Resultado);
      return resultado;
    }
    default: return null;
  }
}
