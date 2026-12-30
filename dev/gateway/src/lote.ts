// SOLO DESARROLLO (5E-3 · sincronización sin conexión). Aplica un LOTE CONTIGUO Y ORDENADO de operaciones capturadas sin conexión sobre UN partido
// (OFF-05/OFF-07/OFF-25, D4-05). La pasarela no decide nada deportivo: cada operación se envía a las MISMAS funciones de 5E-1/5E-2 (`operar_partido`,
// `operar_evento`), que vuelven a autorizar con la sesión, el rol y la asignación VIGENTES al sincronizar (OFF-22), controlan versión e idempotencia
// y registran intento/auditoría (P-A). La pasarela solo (a) encadena la versión de la operación siguiente con la que confirmó la anterior, (b) aplica
// la fila 1 de §9.4 (un evento con versión vieja se acepta si el partido sigue admitiéndolo: se reintenta UNA vez con la versión vigente) y
// (c) clasifica el resultado de cada operación en confirmada / en conflicto / rechazada / bloqueada. Tras el primer fallo el resto del lote queda
// bloqueado (OFF-07): nunca se omite una operación para aplicar las siguientes.
import type { BaseDatos } from "./db.ts";
import type { Reclamos } from "./jwt.ts";
import { ErrorRuta5d } from "./rutas5d.ts";
import { manejar5e } from "./rutas5e.ts";
import { manejar5e2 } from "./rutas5e2.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalida = (): never => { throw new ErrorRuta5d(422, "entrada_invalida"); };
const uuid = (v: unknown): string => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : (invalida() as never));
const entero = (v: unknown, min: number, max: number): number => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : (invalida() as never));

/** OFF-01: únicas operaciones que pueden venir de la cola sin conexión. W.O., revertir W.O. y corregir son solo en línea. */
export const OPERACIONES_SIN_CONEXION = { partido: ["iniciar", "marcador", "suspender", "reanudar", "finalizar"], evento: ["registrar"] } as const;
export const MAX_LOTE = 50;
export const MAX_CUERPO_LOTE = 64 * 1024;

export type EstadoOperacion = "confirmada" | "en_conflicto" | "rechazada" | "bloqueada";
export interface ResultadoOperacion {
  clave: string; secuencia: number; estado: EstadoOperacion; codigo: string | null; motivo: string | null;
  repetida: boolean; version_servidor: number | null; partido: Record<string, unknown> | null;
  /** El evento se aceptó sobre cambios que este dispositivo no conocía: el marcador o estado capturado después no se encadena (OFF-09 fila 2). */
  cambio_ajeno?: boolean;
}
type Resultado = Record<string, unknown>;
export type Traductor = (e: unknown) => { estado: number; cuerpo: Record<string, unknown> };

// Códigos 409 que significan "el estado del partido cambió" → conflicto para decidir (OFF-09 filas 2, 3, 6, 8); el resto de rechazos son definitivos.
const REINTENTO_UNICO = "version_desactualizada";

export async function sincronizarLote(cuerpo: Record<string, unknown>, r: Reclamos, bd: BaseDatos, traducir: Traductor): Promise<Resultado> {
  for (const k of Object.keys(cuerpo)) if (!["torneo_id", "partido_id", "serie", "operaciones"].includes(k)) invalida();
  const torneo = uuid(cuerpo["torneo_id"]), partido = uuid(cuerpo["partido_id"]), serie = uuid(cuerpo["serie"]);
  const lista = cuerpo["operaciones"];
  if (!Array.isArray(lista) || lista.length < 1 || lista.length > MAX_LOTE) return invalida();
  const ops = lista.map((x) => {
    if (typeof x !== "object" || x === null || Array.isArray(x)) return invalida();
    const o = x as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!["clave_idempotencia", "secuencia", "tipo", "operacion", "version_base", "datos"].includes(k)) invalida();
    const tipo = o["tipo"], operacion = o["operacion"];
    if (tipo !== "partido" && tipo !== "evento") return invalida();
    if (typeof operacion !== "string" || !(OPERACIONES_SIN_CONEXION[tipo] as readonly string[]).includes(operacion)) return invalida();
    return { clave: uuid(o["clave_idempotencia"]), secuencia: entero(o["secuencia"], 1, 1_000_000), tipo, operacion, version: entero(o["version_base"], 1, 1_000_000), datos: o["datos"] ?? {} };
  });
  // La secuencia debe ser estrictamente creciente y SIN huecos dentro del lote (OFF-25); la claves no se repiten dentro del lote.
  for (let i = 1; i < ops.length; i++) if (ops[i]!.secuencia !== ops[i - 1]!.secuencia + 1) return invalida();
  if (new Set(ops.map((o) => o.clave)).size !== ops.length) return invalida();

  // OFF-25: la secuencia se valida en el servidor contra lo ya aplicado de esa serie (también entre lotes). Solo se registra lo que la base resolvió.
  const marca = async (op: { clave: string; secuencia: number }, accion: "verificar" | "aplicada" | "rechazada"): Promise<{ estado: string; version_aplicada?: number | null }> => {
    const res = await bd.conIdentidad(r, async (c) => (await c.query<{ r: { estado: string; version_aplicada?: number | null } }>("SELECT app.serie_sin_conexion($1, $2, $3, $4, $5) AS r", [partido, serie, op.secuencia, op.clave, accion])).rows[0]?.r);
    if (!res) throw new ErrorRuta5d(500, "error_interno");
    return res;
  };
  // OFF-20: metadatos mínimos de lo recibido que quedó en conflicto o rechazado. Quien no tiene ni tuvo relación con el partido no deja rastro en él.
  const incidencia = async (op: (typeof ops)[number], estado: "en_conflicto" | "rechazada", codigo: string): Promise<void> => {
    try {
      await bd.conIdentidad(r, (c) => c.query("SELECT app.registrar_incidencia_sin_conexion($1, $2, $3, $4, $5, $6, $7, $8)",
        [torneo, partido, op.clave, op.secuencia, op.tipo, op.operacion, estado, /^[a-z0-9_]{1,60}$/.test(codigo) ? codigo : "rechazada"]));
    } catch (e) {
      if (!["TC403", "TC422"].includes(String((e as { code?: string }).code))) throw e;
    }
  };
  const resultados: ResultadoOperacion[] = [];
  let base: number | null = null;   // versión confirmada por la operación anterior del lote
  let ajeno = false;                // un evento anterior del lote se aceptó sobre un cambio de otra persona
  let bloqueo: string | null = null;
  for (const op of ops) {
    if (bloqueo) {
      resultados.push({ clave: op.clave, secuencia: op.secuencia, estado: "bloqueada", codigo: "operacion_anterior", motivo: bloqueo, repetida: false, version_servidor: null, partido: null });
      continue;
    }
    const { estado: ver, version_aplicada } = await marca(op, "verificar");
    let aplicada = version_aplicada ?? null;   // versión con que YA se aplicó esta clave (reenvío), si consta
    if (ver !== "siguiente" && ver !== "duplicada") {
      const alto = ver === "hueco" || ver === "secuencia_reutilizada";
      const codigo = ver === "hueco" ? "secuencia_con_hueco" : ver === "secuencia_reutilizada" ? "secuencia_reutilizada" : ver === "rechazada_previa" ? "operacion_rechazada_previa" : "operacion_anterior";
      // Un hueco o una secuencia reutilizada son anomalías: requieren decisión de la persona. Lo rechazado antes sigue rechazado (D-11); lo posterior queda bloqueado.
      resultados.push({ clave: op.clave, secuencia: op.secuencia, estado: ver === "bloqueada_por_rechazo" ? "bloqueada" : alto ? "en_conflicto" : "rechazada", codigo, motivo: null, repetida: false, version_servidor: null, partido: null });
      if (ver !== "bloqueada_por_rechazo") await incidencia(op, alto ? "en_conflicto" : "rechazada", codigo);
      if (ver !== "bloqueada_por_rechazo") bloqueo = `fallo_en_secuencia_${op.secuencia}`;
      continue;
    }
    const enviar = async (version: number): Promise<Resultado> => {
      const c = { torneo_id: torneo, partido_id: partido, operacion: op.operacion, version_base: version, clave_idempotencia: op.clave, datos: op.datos } as Record<string, unknown>;
      try {
        const res = op.tipo === "partido" ? await manejar5e("/rpc/operar_partido", c, r, bd) : await manejar5e2("/rpc/operar_evento", c, r, bd);
        if (!res) throw new ErrorRuta5d(500, "error_interno");
        return res;
      } catch (e) {
        if (e instanceof ErrorRuta5d) throw Object.assign(new Error(e.message), { __ruta: { estado: e.estado, codigo: e.message, extra: e.extra } });
        throw e;
      }
    };
    const intento = async (version: number): Promise<Resultado> => {
      try { return await enviar(version); }
      catch (e) {
        const t = (e as { __ruta?: { estado: number; codigo: string; extra?: Record<string, unknown> } }).__ruta;
        if (t) throw Object.assign(new Error(t.codigo), { __http: { estado: t.estado, cuerpo: { codigo: t.codigo, ...(t.extra ?? {}) } } });
        throw Object.assign(new Error("traducido"), { __http: traducir(e), __origen: e });
      }
    };
    try {
      // Tras un cambio ajeno, marcador y estado van con SU versión: la base responde conflicto y decide la persona; nunca se sobrescribe en silencio.
      const previsto: number = op.tipo === "partido" && ajeno ? op.version : base ?? op.version;
      // OFF-06: la huella incluye la versión. Un reenvío va con la versión con que se aplicó y la base devuelve la respuesta original, sin repetir efectos.
      const primero = aplicada ?? previsto;
      let res: Resultado, rebasado = primero !== previsto;
      // Si otro envío simultáneo la aplicó entre la verificación y este intento, se reconoce igual; con datos distintos la base la sigue rechazando.
      const reconocer = async (e: unknown): Promise<Resultado> => {
        const h = (e as { __http?: { estado: number; cuerpo: Record<string, unknown> } }).__http;
        if (h?.estado !== 409 || h.cuerpo["codigo"] !== "clave_idempotencia_reutilizada" || aplicada !== null) throw e;
        aplicada = (await marca(op, "verificar")).version_aplicada ?? null;
        if (aplicada === null) throw e;
        rebasado = aplicada !== previsto;
        return intento(aplicada);
      };
      try { res = await intento(primero); }
      catch (e) {
        const h = (e as { __http?: { estado: number; cuerpo: Record<string, unknown> } }).__http;
        // Fila 1 de §9.4: un evento con versión vieja se acepta (una sola vez, con la versión vigente) mientras el partido lo admita; si ya no, la base responde otro código.
        if (op.tipo === "evento" && h?.estado === 409 && h.cuerpo["codigo"] === REINTENTO_UNICO && typeof h.cuerpo["version_vigente"] === "number") { rebasado = true; res = await intento(h.cuerpo["version_vigente"]).catch(reconocer); }
        // Se reenvió algo que ya constaba como aplicado, pero la persona perdió después la asignación: el resultado ya es oficial y no se presenta como rechazado.
        else if (aplicada !== null && h?.estado === 403) res = { repetida: true };
        else res = await reconocer(e);
      }
      const p = (res["partido"] ?? null) as Record<string, unknown> | null;
      const v = p && typeof p["version"] === "number" ? (p["version"] as number) : null;
      if (v !== null) base = v;
      ajeno = op.tipo === "evento" && (ajeno || rebasado || v === null || v > primero + 1);
      if (ver === "siguiente") await marca(op, "aplicada");
      resultados.push({ clave: op.clave, secuencia: op.secuencia, estado: "confirmada", codigo: null, motivo: null, repetida: res["repetida"] === true, version_servidor: v, partido: p, ...(ajeno ? { cambio_ajeno: true } : {}) });
    } catch (e) {
      const h = (e as { __http?: { estado: number; cuerpo: Record<string, unknown> } }).__http;
      if (!h) throw e;
      // Sesión caducada/revocada o fallo interno: no se clasifica ninguna operación; el lote entero queda pendiente en el dispositivo (OFF-11/OFF-23).
      if (h.estado === 401 || h.estado >= 500) throw (e as { __origen?: unknown }).__origen ?? e;
      const codigo = String(h.cuerpo["codigo"] ?? "rechazada");
      // 409 = el estado cambió bajo la operación → decide una persona (OFF-09); 403/422 y reutilización de clave = rechazo definitivo (OFF-09 filas 4, 5).
      const conflicto = h.estado === 409 && codigo !== "clave_idempotencia_reutilizada" && codigo !== "decision_pendiente" && codigo !== "confirmacion_requerida";
      const parcial = (h.cuerpo["partido"] ?? null) as Record<string, unknown> | null;
      const vigente = typeof h.cuerpo["version_vigente"] === "number" ? (h.cuerpo["version_vigente"] as number) : null;
      if (!conflicto && ver === "siguiente") await marca(op, "rechazada");   // D-11: una operación rechazada no vuelve a ser válida reenviándola
      await incidencia(op, conflicto ? "en_conflicto" : "rechazada", codigo);
      resultados.push({ clave: op.clave, secuencia: op.secuencia, estado: conflicto ? "en_conflicto" : "rechazada", codigo, motivo: typeof h.cuerpo["motivo"] === "string" ? (h.cuerpo["motivo"] as string) : null, repetida: false, version_servidor: vigente, partido: parcial });
      bloqueo = `fallo_en_secuencia_${op.secuencia}`;
    }
  }
  return { ok: true, resultados, hora_servidor: new Date().toISOString() };
}
