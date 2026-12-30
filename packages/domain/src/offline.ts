// 5E-3 · Cola local sin conexión (OFF-03…OFF-25). Lógica pura y verificable; el almacenamiento (IndexedDB) se inyecta.
// Una operación local pendiente NUNCA es un resultado oficial: PostgreSQL decide al sincronizar (autorización, versión, idempotencia).
/** OFF-16: versión del formato en que se guarda la cola. Al cambiar `OperacionLocal` de forma incompatible: subirla y migrar, o quitar la anterior de compatibles. */
export const FORMATOS_COLA_COMPATIBLES: readonly number[] = [1];
export const FORMATO_COLA = 1;
export const MAX_LOTE = 50;
export const MAX_OPERACIONES = 500;          // OFF-17: tope local; al alcanzarlo se avisa y no se captura más
export const RETENCION_DIAS = 30;            // OFF-10
export const DIAS_AVISO = [7, 1] as const;
export const GRACIA_CONFIRMADAS_MS = 24 * 3600_000;
export const DESFASE_RELOJ_MS = 5 * 60_000;  // OFF-13
const DIA_MS = 24 * 3600_000;

export type TipoOp = "partido" | "evento";
export type EstadoOp = "pendiente" | "enviando" | "confirmada" | "en_conflicto" | "rechazada";
/** OFF-01: únicas operaciones que se pueden capturar sin conexión. */
export const OPERACIONES_OFFLINE: Record<TipoOp, readonly string[]> = { partido: ["iniciar", "marcador", "suspender", "reanudar", "finalizar"], evento: ["registrar"] };

export interface OperacionLocal {
  formato: number; id: string; usuario: string; torneo_id: string; partido_id: string;
  /** Serie de la cola del partido en este dispositivo (OFF-25): la secuencia es contigua dentro de ella; el servidor la valida también entre lotes. */
  serie: string; serie_cerrada?: boolean; secuencia: number;
  tipo: TipoOp; operacion: string; version_base: number; datos: Record<string, unknown>;
  /** Solo local (proyección y pantalla): nunca se envía al servidor. */
  meta: Record<string, unknown>;
  capturada_en: number; actualizada_en: number; estado: EstadoOp; codigo: string | null; motivo: string | null; intentos: number; version_servidor: number | null;
}
export interface Almacen { leer(): Promise<OperacionLocal[]>; escribir(ops: OperacionLocal[]): Promise<void>; }
export class AlmacenMemoria implements Almacen {
  datos: string;
  constructor(datos: string = "[]") { this.datos = datos; }
  async leer(): Promise<OperacionLocal[]> { return JSON.parse(this.datos) as OperacionLocal[]; }
  async escribir(ops: OperacionLocal[]): Promise<void> { this.datos = JSON.stringify(ops); }
}
export interface NuevaOp { torneo_id: string; partido_id: string; tipo: TipoOp; operacion: string; version_base: number; datos?: Record<string, unknown>; meta?: Record<string, unknown>; }
export class ErrorCola extends Error {
  codigo: "cola_llena" | "operacion_no_permitida" | "version_formato";
  constructor(codigo: "cola_llena" | "operacion_no_permitida" | "version_formato", m?: string) { super(m ?? codigo); this.codigo = codigo; }
}

export interface ResultadoLote {
  clave: string; secuencia: number; estado: "confirmada" | "en_conflicto" | "rechazada" | "bloqueada";
  codigo: string | null; motivo: string | null; repetida: boolean; version_servidor: number | null;
  /** Estado oficial del partido según el servidor: se muestra junto a la captura si hay conflicto (OFF-09). */
  partido?: BasePartido | null;
  /** El evento se aceptó sobre un cambio de otra persona: lo capturado después no se reajusta a esa versión. */
  cambio_ajeno?: boolean;
}

/** Cola persistente aislada por usuario (OFF-12): jamás lee ni muestra operaciones de otro usuario. */
export class Cola {
  private almacen: Almacen; readonly usuario: string; private todas: OperacionLocal[]; private reloj: () => number;
  private constructor(almacen: Almacen, usuario: string, todas: OperacionLocal[], reloj: () => number) { this.almacen = almacen; this.usuario = usuario; this.todas = todas; this.reloj = reloj; }
  static async abrir(almacen: Almacen, usuario: string, reloj: () => number = Date.now): Promise<Cola> {
    const crudas = await almacen.leer();
    // OFF-16: un registro de formato desconocido se conserva (no se destruye) pero no se opera.
    return new Cola(almacen, usuario, crudas, reloj);
  }
  /** Aislamiento (OFF-12): al guardar solo se reescriben las operaciones de ESTE usuario; las de otros usuarios (o de otro formato) se releen del almacén y se conservan tal cual. */
  private async guardar(): Promise<void> {
    const propias = this.todas.filter((o) => o.usuario === this.usuario);
    const ajenas = (await this.almacen.leer()).filter((o) => o.usuario !== this.usuario);
    await this.almacen.escribir([...ajenas, ...propias]);
    this.todas = [...ajenas, ...propias];
  }
  /** Operaciones del usuario actual, ordenadas por partido y secuencia. */
  get ops(): OperacionLocal[] {
    return this.todas.filter((o) => o.usuario === this.usuario && o.formato === FORMATO_COLA).sort((a, b) => a.partido_id.localeCompare(b.partido_id) || a.secuencia - b.secuencia);
  }
  deUsuario(partido: string): OperacionLocal[] { return this.ops.filter((o) => o.partido_id === partido); }
  pendientes(): OperacionLocal[] { return this.ops.filter((o) => o.estado === "pendiente" || o.estado === "enviando"); }
  porEstado(e: EstadoOp): OperacionLocal[] { return this.ops.filter((o) => o.estado === e); }
  resumen(): Record<EstadoOp, number> {
    const r: Record<EstadoOp, number> = { pendiente: 0, enviando: 0, confirmada: 0, en_conflicto: 0, rechazada: 0 };
    for (const o of this.ops) r[o.estado]++;
    return r;
  }
  /** OFF-07: una operación posterior a una en conflicto/rechazada queda bloqueada (derivado, no se guarda). */
  bloqueada(o: OperacionLocal): boolean {
    return (o.estado === "pendiente") && this.deUsuario(o.partido_id).some((x) => x.secuencia < o.secuencia && (x.estado === "en_conflicto" || x.estado === "rechazada"));
  }
  async agregar(n: NuevaOp, id: string): Promise<OperacionLocal> {
    if (!(OPERACIONES_OFFLINE[n.tipo] ?? []).includes(n.operacion)) throw new ErrorCola("operacion_no_permitida");
    if (this.ops.length >= MAX_OPERACIONES) throw new ErrorCola("cola_llena");
    const previas = this.deUsuario(n.partido_id);
    const ahora = this.reloj();
    const ult = previas.at(-1);
    // La serie se identifica con el id de su primera operación.
    const nueva = !ult || ult.serie_cerrada === true;          // tras descartar, o sin operaciones previas, empieza una serie nueva desde 1
    const op: OperacionLocal = { formato: FORMATO_COLA, id, usuario: this.usuario, torneo_id: n.torneo_id, partido_id: n.partido_id,
      serie: nueva ? id : ult.serie, secuencia: nueva ? 1 : ult.secuencia + 1, tipo: n.tipo, operacion: n.operacion, version_base: n.version_base, datos: n.datos ?? {}, meta: n.meta ?? {},
      capturada_en: ahora, actualizada_en: ahora, estado: "pendiente", codigo: null, motivo: null, intentos: 0, version_servidor: null };
    this.todas.push(op);
    try { await this.guardar(); }
    catch (e) { this.todas = this.todas.filter((x) => x !== op); throw e; }   // sin almacenamiento no hay captura: nada queda a medias en memoria
    return op;
  }
  /** OFF-14: «Deshacer» solo de la última operación aún pendiente, dentro de 10 s y nunca enviada: si se perdió la respuesta, puede estar ya aplicada. */
  async deshacer(id: string, ventanaMs = 10_000): Promise<boolean> {
    const o = this.ops.find((x) => x.id === id);
    if (!o || o.estado !== "pendiente" || o.intentos > 0 || this.reloj() - o.capturada_en > ventanaMs) return false;
    if (this.deUsuario(o.partido_id).some((x) => x.secuencia > o.secuencia)) return false;
    this.todas = this.todas.filter((x) => x !== o);
    await this.guardar();
    return true;
  }
  /** Lote contiguo: desde la primera pendiente hasta MAX_LOTE; vacío si una operación anterior está en conflicto/rechazada (OFF-07). */
  lote(partido: string): OperacionLocal[] {
    const ops = this.deUsuario(partido);
    const i = ops.findIndex((o) => o.estado === "pendiente" || o.estado === "enviando");
    if (i < 0) return [];
    if (ops.slice(0, i).some((o) => o.estado === "en_conflicto" || o.estado === "rechazada")) return [];
    const lote: OperacionLocal[] = [];
    // Una captura anterior a un cambio ajeno abre su propio lote: va con su versión y no se encadena con la anterior (OFF-09).
    for (const o of ops.slice(i)) { if ((o.estado !== "pendiente" && o.estado !== "enviando") || (lote.length > 0 && o.meta["cambio_ajeno"])) break; lote.push(o); if (lote.length >= MAX_LOTE) break; }
    return lote;
  }
  partidosConPendientes(): string[] { return [...new Set(this.pendientes().map((o) => o.partido_id))]; }
  async marcarEnviando(ids: string[]): Promise<void> {
    for (const o of this.ops) if (ids.includes(o.id)) { o.estado = "enviando"; o.intentos++; o.actualizada_en = this.reloj(); }
    await this.guardar();
  }
  /** Tras un cierre inesperado una operación «enviando» vuelve a pendiente; el servidor es idempotente, no se duplica (OFF-06). */
  async recuperarEnviando(): Promise<void> {
    let cambio = false;
    for (const o of this.ops) if (o.estado === "enviando") { o.estado = "pendiente"; cambio = true; }
    if (cambio) await this.guardar();
  }
  async revertirEnviando(ids: string[]): Promise<void> {
    for (const o of this.ops) if (ids.includes(o.id) && o.estado === "enviando") { o.estado = "pendiente"; o.actualizada_en = this.reloj(); }
    await this.guardar();
  }
  /** Aplica la respuesta del servidor. Las operaciones «bloqueada» quedan pendientes (se reintentan al resolverse la anterior). */
  async aplicar(resultados: ResultadoLote[]): Promise<void> {
    const ahora = this.reloj();
    for (const r of resultados) {
      const o = this.ops.find((x) => x.id === r.clave);
      if (!o) continue;
      if (r.estado === "bloqueada") { o.estado = "pendiente"; o.actualizada_en = ahora; continue; }
      o.estado = r.estado === "confirmada" ? "confirmada" : r.estado; o.codigo = r.codigo; o.motivo = r.motivo; o.version_servidor = r.version_servidor; o.actualizada_en = ahora;
      if (r.estado === "en_conflicto" && r.partido) o.meta = { ...o.meta, servidor: { estado: r.partido.estado, goles_local: r.partido.goles_local, goles_visitante: r.partido.goles_visitante, version: r.partido.version } };
      if (r.cambio_ajeno) for (const x of this.deUsuario(o.partido_id)) if (x.secuencia > o.secuencia && x.tipo === "partido" && (x.estado === "pendiente" || x.estado === "enviando")) x.meta = { ...x.meta, cambio_ajeno: true };
    }
    // Reajusta la versión base de las pendientes de cada partido con la última versión confirmada (el servidor encadena igualmente).
    for (const p of new Set(resultados.map((r) => this.ops.find((x) => x.id === r.clave)?.partido_id).filter((x): x is string => !!x))) {
      let v: number | null = null;
      for (const o of this.deUsuario(p)) { if (o.estado === "confirmada" && o.version_servidor !== null) v = o.version_servidor; else if (o.estado === "pendiente" && v !== null && !o.meta["cambio_ajeno"]) o.version_base = v; }
    }
    await this.guardar();
  }
  /** Resolución manual de un conflicto «versión desactualizada»: la persona decide reaplicar sobre la versión vigente (OFF-09 fila 2). */
  async reaplicar(id: string): Promise<boolean> {
    const o = this.ops.find((x) => x.id === id);
    if (!o || o.estado !== "en_conflicto" || o.version_servidor === null) return false;
    for (const x of this.deUsuario(o.partido_id)) if (x.secuencia >= o.secuencia) { const { cambio_ajeno: _, ...meta } = x.meta; x.meta = meta; }   // la persona ya vio el cambio ajeno
    o.version_base = o.version_servidor; o.estado = "pendiente"; o.codigo = null; o.motivo = null; o.actualizada_en = this.reloj();
    await this.guardar();
    return true;
  }
  /** OFF-09 fila 6: el jugador ya no está disponible; la persona elige otro y se reenvía la MISMA operación (no llegó a aplicarse), sin descartar lo posterior. */
  async cambiarJugador(id: string, jugador: string): Promise<boolean> {
    const o = this.ops.find((x) => x.id === id);
    if (!o || !faltaJugador(o) || !jugador || o.datos["jugador_id"] === jugador) return false;
    const previa = this.deUsuario(o.partido_id).filter((x) => x.secuencia < o.secuencia && x.estado === "confirmada" && x.version_servidor !== null).at(-1);
    if (previa) o.version_base = previa.version_servidor!;   // si no, el avance propio parecería un cambio ajeno
    o.datos = { ...o.datos, jugador_id: jugador }; o.estado = "pendiente"; o.codigo = null; o.motivo = null; o.actualizada_en = this.reloj();
    await this.guardar();
    return true;
  }
  /** Descarte explícito (nunca silencioso, OFF-10): quita la operación y las posteriores del partido (OFF-25) y renumera nada: no quedan huecos. */
  async descartar(id: string): Promise<number> {
    const o = this.ops.find((x) => x.id === id);
    if (!o || (o.estado !== "en_conflicto" && o.estado !== "rechazada")) return 0;
    const fuera = this.todas.filter((x) => x.usuario === this.usuario && x.partido_id === o.partido_id && x.secuencia >= o.secuencia && x.estado !== "confirmada");
    this.todas = this.todas.filter((x) => !fuera.includes(x));
    // Lo rechazado queda registrado en el servidor para esa serie: lo que se capture después empieza una serie nueva (nunca reutiliza una secuencia rechazada).
    for (const x of this.todas) if (x.usuario === this.usuario && x.partido_id === o.partido_id) x.serie_cerrada = true;
    await this.guardar();
    return fuera.length;
  }
  /** OFF-10: elimina en conflicto/rechazadas con más de 30 días y confirmadas pasada la gracia; devuelve constancia mínima.
   *  `eliminadas` incluye las confirmadas (limpieza normal); lo que hay que informar a la persona es `constancia`. */
  async depurar(): Promise<{ eliminadas: number; constancia: { id: string; partido_id: string; operacion: string; estado: EstadoOp }[] }> {
    const ahora = this.reloj();
    const fuera = this.todas.filter((o) => o.usuario === this.usuario && (
      (o.estado === "confirmada" && ahora - o.actualizada_en > GRACIA_CONFIRMADAS_MS) ||
      (o.estado !== "confirmada" && ahora - o.capturada_en > RETENCION_DIAS * DIA_MS)));
    if (fuera.length) { this.todas = this.todas.filter((x) => !fuera.includes(x)); await this.guardar(); }
    return { eliminadas: fuera.length, constancia: fuera.filter((o) => o.estado !== "confirmada").map((o) => ({ id: o.id, partido_id: o.partido_id, operacion: o.operacion, estado: o.estado })) };
  }
  /** Avisos de retención: operaciones sin enviar que vencen en ≤7 o ≤1 día. */
  avisos(): { id: string; diasRestantes: number; nivel: 7 | 1 }[] {
    const ahora = this.reloj();
    return this.ops.filter((o) => o.estado !== "confirmada").map((o) => ({ id: o.id, diasRestantes: Math.ceil((o.capturada_en + RETENCION_DIAS * DIA_MS - ahora) / DIA_MS) }))
      .filter((a) => a.diasRestantes <= DIAS_AVISO[0]).map((a) => ({ ...a, nivel: (a.diasRestantes <= DIAS_AVISO[1] ? 1 : 7) as 7 | 1 }));
  }
  /** OFF-12: cierre de sesión con pendientes exige confirmación; esto borra TODO lo local del usuario. */
  async eliminarTodo(): Promise<void> { this.todas = this.todas.filter((o) => o.usuario !== this.usuario); await this.guardar(); }
}

/** OFF-04: marcador local junto al confirmado. Solo informativo; nunca se publica ni se considera oficial (OFF-15). */
export interface BasePartido { estado: string; goles_local: number | null; goles_visitante: number | null; version: number; }
export interface Proyeccion { estado: string; goles_local: number; goles_visitante: number; finalizacionPendiente: boolean; hayLocal: boolean; }
export function proyectar(base: BasePartido, ops: readonly OperacionLocal[]): Proyeccion {
  const p: Proyeccion = { estado: base.estado, goles_local: base.goles_local ?? 0, goles_visitante: base.goles_visitante ?? 0, finalizacionPendiente: false, hayLocal: false };
  for (const o of ops) {
    if (o.estado === "confirmada" || o.estado === "rechazada") continue;
    p.hayLocal = true;
    if (o.tipo === "partido") {
      if (o.operacion === "iniciar") p.estado = "en_juego";
      else if (o.operacion === "suspender") p.estado = "suspendido";
      else if (o.operacion === "reanudar") p.estado = "en_juego";
      else if (o.operacion === "marcador") { p.goles_local = Number(o.datos["goles_local"]); p.goles_visitante = Number(o.datos["goles_visitante"]); }
      else if (o.operacion === "finalizar") { p.goles_local = Number(o.datos["goles_local"]); p.goles_visitante = Number(o.datos["goles_visitante"]); p.finalizacionPendiente = true; }
    } else if (o.operacion === "registrar") {
      const lado = o.meta["lado"]; const tipo = o.datos["tipo"];
      if ((tipo === "gol" || tipo === "autogol") && o.datos["modo"] === "nuevo" && (lado === "local" || lado === "visitante")) { if (lado === "local") p.goles_local++; else p.goles_visitante++; }
    }
  }
  return p;
}

export class SinConexion extends Error { constructor() { super("sin_conexion"); } }
export class SesionInvalida extends Error { constructor() { super("sesion_invalida"); } }
export interface OpcionesSync { enviar(partido: { torneo_id: string; partido_id: string }, lote: OperacionLocal[]): Promise<ResultadoLote[]>; }
export interface InformeSync { enviadas: number; confirmadas: number; conflictos: number; rechazadas: number; interrumpida: "sin_conexion" | "sesion" | null; }
/** OFF-05/OFF-07: un lote por partido en orden; un partido bloqueado no frena a los demás; sin conexión se detiene y conserva todo como pendiente. */
export async function sincronizar(cola: Cola, o: OpcionesSync): Promise<InformeSync> {
  const inf: InformeSync = { enviadas: 0, confirmadas: 0, conflictos: 0, rechazadas: 0, interrumpida: null };
  await cola.recuperarEnviando();
  for (const partido of cola.partidosConPendientes()) {
    for (let vuelta = 0; vuelta < 20; vuelta++) {   // varios lotes si hay más de MAX_LOTE
      const lote = cola.lote(partido);
      if (!lote.length) break;
      const ids = lote.map((x) => x.id);
      await cola.marcarEnviando(ids);
      let res: ResultadoLote[];
      try { res = await o.enviar({ torneo_id: lote[0]!.torneo_id, partido_id: partido }, lote); }
      catch (e) {
        await cola.revertirEnviando(ids);
        if (e instanceof SinConexion) { inf.interrumpida = "sin_conexion"; return inf; }
        if (e instanceof SesionInvalida) { inf.interrumpida = "sesion"; return inf; }
        throw e;   // cualquier otro fallo: ya se revirtió a pendiente (nada se pierde ni se da por confirmado)
      }
      await cola.aplicar(res);
      inf.enviadas += lote.length;
      for (const r of res) { if (r.estado === "confirmada") inf.confirmadas++; else if (r.estado === "en_conflicto") inf.conflictos++; else if (r.estado === "rechazada") inf.rechazadas++; }
      if (res.some((r) => r.estado !== "confirmada")) break;
    }
  }
  return inf;
}

/** Reintento periódico con espera creciente (OFF-05): 2, 4, 8… hasta 60 s. */
export const esperaReintento = (intentos: number): number => Math.min(2 ** Math.max(1, intentos) * 1000, 60_000);
/** OFF-13: avisa si el reloj del dispositivo difiere más de 5 min del servidor. El orden lo da la secuencia, no la hora. */
export const relojDesfasado = (horaServidor: string, ahora: number): boolean => Math.abs(Date.parse(horaServidor) - ahora) > DESFASE_RELOJ_MS;
/** OFF-14: mismo tipo y jugador en ≤ 60 s. Solo advierte: podría ser legítimo y nunca se rechaza por contenido. */
export function posibleDuplicado(ops: OperacionLocal[], datos: Record<string, unknown>, ahora: number): boolean {
  return ops.some((o) => o.tipo === "evento" && o.operacion === "registrar" && o.estado !== "rechazada" && o.datos["tipo"] === datos["tipo"] && o.datos["jugador_id"] === datos["jugador_id"]
    && ahora - o.capturada_en >= 0 && ahora - o.capturada_en <= 60_000);
}
/** OFF-09 fila 6: evento en conflicto porque su jugador fue dado de baja o quedó pendiente de verificación. */
export const faltaJugador = (o: OperacionLocal): boolean => o.tipo === "evento" && o.estado === "en_conflicto" && o.codigo === "jugador_no_activo";
const ESTADOS_ADMITIDOS: Record<string, readonly string[]> = { iniciar: ["programado"], marcador: ["en_juego"], suspender: ["en_juego"], reanudar: ["suspendido"], finalizar: ["programado", "en_juego"], registrar: ["en_juego"] };
/** OFF-09: estado oficial con el que chocó la operación (si se conoce). */
export const versionServidor = (o: OperacionLocal): BasePartido | null => (o.estado === "en_conflicto" ? ((o.meta["servidor"] as BasePartido | undefined) ?? null) : null);
/** Solo se ofrece reaplicar si el estado oficial lo admite; el servidor vuelve a validarlo siempre. */
export function sePuedeReaplicar(o: OperacionLocal): boolean {
  const s = versionServidor(o);
  return o.estado === "en_conflicto" && o.codigo === "version_desactualizada" && (!s || (ESTADOS_ADMITIDOS[o.operacion] ?? []).includes(s.estado));
}
/** OFF-10: momento en que una operación sin resolver deja de conservarse en el dispositivo. */
export const venceEn = (o: OperacionLocal): number => o.capturada_en + RETENCION_DIAS * DIA_MS;

/** Lo mínimo para exportar un partido (OFF-24), tal como se veía al capturar cada operación. Se guarda en `meta`: solo local, nunca se envía. */
export interface ResumenCaptura { local: string; visitante: string; goles_local: number; goles_visitante: number }
export function resumenAlCapturar(partido: { local: string; visitante: string; base: BasePartido }, previas: readonly OperacionLocal[], nueva: NuevaOp): ResumenCaptura {
  const p = proyectar(partido.base, [...previas, { ...nueva, datos: nueva.datos ?? {}, meta: nueva.meta ?? {}, estado: "pendiente" } as OperacionLocal]);
  return { local: partido.local, visitante: partido.visitante, goles_local: p.goles_local, goles_visitante: p.goles_visitante };
}
/** Marcador de la última captura sin confirmar del partido, también si fue rechazada o si el partido ya no está preparado en el dispositivo. */
export function resumenDeCaptura(ops: readonly OperacionLocal[]): ResumenCaptura | null {
  const o = [...ops].reverse().find((x) => x.estado !== "confirmada" && x.meta["resumen"]);
  return o ? (o.meta["resumen"] as ResumenCaptura) : null;
}
/** OFF-24: único contenido exportable mientras Q-43 siga pendiente (sin eventos, minutos ni dorsales). */
export function exportarResumen(partido: { partido_id: string; local: string; visitante: string }, p: { goles_local: number; goles_visitante: number }): string {
  return `partido ${partido.partido_id}\n${partido.local} ${p.goles_local} - ${p.goles_visitante} ${partido.visitante}\n(marcador local, no oficial)`;
}
