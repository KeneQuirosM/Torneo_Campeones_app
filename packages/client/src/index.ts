// Contrato de comunicación con la API de 5A. El cliente NUNCA decide identidad, rol, ámbito ni nivel de segundo factor:
// solo presenta el token recibido y muestra lo que la API responde.

export type CodigoError =
  | "credenciales_invalidas" | "intentos_excedidos" | "token_invalido" | "token_vencido" | "sesion_no_vigente"
  | "acceso_denegado" | "registro_no_permitido" | "mfa_invalido" | "mfa_no_enrolado" | "mfa_ya_enrolado"
  | "sin_enrolamiento_pendiente" | "entrada_invalida" | "sin_conexion" | "error_interno" | "desconocido"
  // 5B: conflictos (HTTP 409). Son códigos propios de la API, sin detalle de la base de datos.
  | "torneo_duplicado" | "equipo_nombre_duplicado" | "equipo_abreviatura_duplicada" | "cupo_equipos_agotado" | "version_desactualizada"
  | "version_fuera_de_secuencia" | "asignacion_duplicada" | "clave_idempotencia_reutilizada" | "reglamento_bloqueado_torneo_iniciado"
  | "inscripcion_bloqueada_por_calendario" | "conflicto"
  // 5C: invitaciones y accesos.
  | "invitacion_rechazada" | "invitacion_duplicada" | "invitacion_no_pendiente" | "acceso_existente" | "operacion_rechazada"
  | "delegado_en_otro_equipo" | "equipo_con_delegado" | "ultimo_dueno_activo" | "levantamiento_rechazado" | "delegado_vigente" | "sin_restriccion"
  // 5D: calendario (conflictos y restricciones; códigos propios de la API).
  | "conflicto_interes" | "decision_pendiente" | "calendario_existente" | "sin_calendario" | "calendario_invalido" | "cantidad_equipos_invalida" | "equipos_no_coinciden" | "consecuencias_sin_aceptar" | "regeneracion_bloqueada" | "advertencias_sin_confirmar" | "jornada_inexistente" | "jornada_otra_vuelta" | "partido_no_programado" | "calendario_archivado" | "estado_sin_cambio" | "no_encontrado" | "autoasignacion_no_permitida" | "editor_invalido" | "editor_con_conflicto" | "sin_cambios" | "orden_invalido" | "equipo_repetido_en_jornada" | "intento_invalido" | "intento_ya_resuelto" | "partido_con_editor" | "pareja_repetida"
  // 5E-1: resultados.
  | "transicion_no_permitida" | "confirmacion_requerida" | "wo_no_habilitado" | "motivo_obligatorio" | "marcador_obligatorio"
  // 5E-2: jugadores y plantillas.
  | "dorsal_duplicado" | "jugador_no_editable" | "jugador_pendiente_verificacion" | "sin_cambios"
  // 5E-2: eventos y reconciliación marcador–eventos.
  | "partido_no_admite_eventos" | "jugador_fuera_del_partido" | "jugador_no_activo" | "modo_obligatorio" | "efecto_obligatorio" | "sin_gol_sin_autor"
  | "marcador_maximo" | "marcador_negativo" | "evento_ya_anulado" | "tope_eventos" | "wo_con_eventos";

export class ErrorApi extends Error {
  readonly codigo: CodigoError;
  readonly estado: number;
  readonly motivo: string | null;
  /** RD-RES-04: en `version_desactualizada` de un partido, el estado vigente que la API ya autorizó a consultar. */
  readonly vigente: PartidoResultado | null;
  constructor(codigo: CodigoError, estado: number, motivo: string | null = null, vigente: PartidoResultado | null = null) {
    super(codigo);
    this.codigo = codigo; this.estado = estado; this.motivo = motivo; this.vigente = vigente;
  }
}

export type SiguientePaso = "ninguno" | "enrolar_mfa" | "verificar_mfa";
export interface Sesion { token: string; expira_en: number; siguiente?: SiguientePaso }
export interface EnrolamientoMfa { secreto_base32: string; otpauth: string }
export type MotivoPanel = "sesion_no_vigente" | "sin_rol_administrativo" | "mfa_no_enrolado" | "garantia_insuficiente" | null;

export interface Perfil {
  usuario: { id: string; correo: string };
  roles: { rol: "dueno" | "organizador" | "editor" | "delegado"; ambito: null; concede_permisos_de_ambito: boolean }[];
  nivel_garantia: "aal0" | "aal1" | "aal2";
  mfa: { requerido: boolean; enrolado: boolean };
  panel: { acceso: boolean; motivo: MotivoPanel };
}


// ===== 5B: torneos, reglamento, equipos y organizadores =====
export type Criterio = "puntos" | "diferencia_goles" | "goles_favor" | "enfrentamiento_directo" | "resolucion_manual";
export interface Torneo { id: string; nombre: string; temporada: string; descripcion: string | null; tipo: "liga"; estado: "borrador" | "publicado"; vueltas: 1 | 2; creado_en: string }
export interface Reglamento {
  version: number; vigente: boolean; puntos: { victoria: number; empate: number; derrota: number }; criterios: Criterio[];
  wo: { activo: boolean; marcador_ganador: number; marcador_perdedor: number }; motivo: string; creado_en: string;
}
export interface Equipo {
  id: string; torneo_id: string; nombre: string; abreviatura: string; color_principal: string; color_secundario: string;
  estado: "inscrito"; version: number; creado_en: string; actualizado_en: string | null;
}
export interface Acciones { crear_torneo: boolean; ver_torneo: boolean; editar_reglamento: boolean; inscribir_equipos: boolean; corregir_equipos: boolean; gestionar_organizadores: boolean }
export interface Asignacion {
  id: string; usuario_id: string; correo: string; estado: "activa" | "revocada"; origen: "creacion" | "dueno"; desde: string; hasta: string | null;
  motivo_alta: string; motivo_revocacion: string | null;
}
// ===== 5C: roles, permisos e invitaciones (invitaciones SIMULADAS de desarrollo) =====
export type RolInvitable = "dueno" | "organizador" | "editor" | "delegado";
export type EstadoInvitacion = "pendiente" | "aceptada" | "revocada" | "vencida";
export interface Invitacion {
  id: string; correo: string; rol: RolInvitable; torneo_id: string | null; inscripcion_id: string | null; estado: EstadoInvitacion;
  creada_en: string; vence_en: string; torneo: string | null; equipo: string | null;
}
export interface InvitacionCreada { ok: true; invitacion: Invitacion; enlace_simulado: string; aviso: string }
export interface Acceso {
  id: string; ambito: "global" | "torneo"; usuario_id: string; correo: string; rol: RolInvitable; estado: "activa" | "revocada"; desde: string;
  hasta?: string | null; torneo_id: string | null; equipo: string | null; origen?: string; motivo_alta?: string | null; motivo_revocacion?: string | null;
}
/** RF-ACC-17 · Restricción de RT-14 de quien administra el torneo y es o fue delegado de un equipo. */
export interface ConflictoInteres {
  usuario_id: string; correo: string; equipo_id: string; equipo: string; estado: "vigente" | "historico" | "levantado";
  levantado_por: string | null; motivo: string | null; levantado_en: string | null; puede_levantar: boolean;
}
export interface MisAccesos {
  ok: true; globales: { rol: "dueno" | "organizador"; desde: string }[];
  por_torneo: { rol: RolInvitable; torneo_id: string; torneo: string; temporada: string; equipo: string | null; desde: string }[];
}
export interface EventoAuditoria {
  id: number; ocurrido_en: string; accion: string; actor: string; rol_actor: string; entidad: string | null; torneo_id: string | null; torneo: string | null;
  motivo: string | null; origen: string; antes: Record<string, unknown> | null; despues: Record<string, unknown> | null;
}
export interface FiltrosAuditoria { torneo_id?: string; entidad?: string; autor_id?: string; desde?: string; hasta?: string }
export interface OpcionesAuditoria { entidades: string[]; actores: { id: string; correo: string }[]; torneos: { id: string; nombre: string; temporada: string }[] }
export interface Pagina<T> { ok: true; items: T[]; siguiente: string | null }
export interface FichaTorneo { ok: true; torneo: Torneo; reglamento: Reglamento; equipos: number; cupo: number; rol_efectivo: "dueno" | "organizador"; acciones: Acciones }
export interface DatosEquipo { nombre: string; abreviatura: string; color_principal: string; color_secundario: string }
export interface DatosReglamento { criterios: Criterio[]; wo_activo: boolean; wo_marcador_ganador: number; wo_marcador_perdedor: number; motivo: string }

// ===== 5D: calendario de liga (método del círculo; el servidor calcula, la base valida y confirma) =====
export type ModoOrden = "manual" | "sorteo";
export interface EquipoCalendario { id: string; nombre: string; abreviatura: string; color_principal: string; color_secundario: string }
export interface PartidoGenerado { jornada: number; vuelta: 1 | 2; local: string; visitante: string }
export interface CalendarioCalculado { algoritmo: string; modo: ModoOrden; semilla: number | null; orden: string[]; vueltas: 1 | 2; jornadas: number; partidos: PartidoGenerado[] }
export interface InformeEquipo { equipo: string; nombre: string; abreviatura: string; locales: number; visitantes: number; rachaMaxLocal: number; rachaMaxVisitante: number; descansos: number[] }
export interface Consecuencias { jornadas_publicadas: number; partidos_ajustados: number; editores_asignados: number; partidos: number; todos_programados: boolean }
export interface ConflictoRt14 { equipos: string[]; puede_ejecutar: boolean }
export interface CalendarioVigente {
  id: string; version: number; estado: "vigente" | "archivado"; algoritmo: string; modo_orden: ModoOrden; semilla: number | null; orden: string[];
  vueltas: 1 | 2; jornadas: number; partidos: number; modificado_manualmente: boolean; creado_en: string;
}
export interface ContextoCalendario {
  ok: true; torneo: { id: string; nombre: string; vueltas: 1 | 2; estado: string }; equipos: EquipoCalendario[]; minimo_equipos: number; maximo_equipos: number;
  calendario: CalendarioVigente | null; consecuencias: Consecuencias | null; conflicto: ConflictoRt14; rol_efectivo: string;
}
export interface PartidoCalendario {
  id: string; jornada_id: string; jornada: number; vuelta: 1 | 2; local: EquipoCalendario; visitante: EquipoCalendario; estado: EstadoPartido;
  fecha: string | null; hora: string | null; sede: string | null; version: number; editor: { usuario_id: string; correo: string } | null;
}
export interface JornadaCalendario { id: string; numero: number; vuelta: 1 | 2; estado: "borrador" | "publicada"; publicada_en: string | null; partidos: PartidoCalendario[] }
export interface VistaCalendario {
  ok: true; calendario: CalendarioVigente | null; jornadas: JornadaCalendario[]; partidos: number; sin_editor: number;
  consecuencias?: Consecuencias; conflicto?: ConflictoRt14; rol_efectivo: string;
}
export interface PrevisualizacionCalendario {
  ok: true; calendario: CalendarioCalculado; equipos: EquipoCalendario[]; informe: InformeEquipo[]; conflicto: ConflictoRt14; calendario_vigente: CalendarioVigente | null;
}
export interface CambiosPartido { jornada?: number; fecha?: string | null; hora?: string | null; sede?: string | null; intercambiar_localia?: boolean }
export interface Advertencia { tipo: string; [k: string]: unknown }
export interface ParametrosCalendario { torneo_id: string; modo: ModoOrden; orden?: string[]; semilla?: number }

// ----- 5E-1: resultados en línea -----
export type EstadoPartido = "programado" | "en_juego" | "suspendido" | "finalizado" | "wo";
export type OperacionPartido = "iniciar" | "marcador" | "suspender" | "reanudar" | "finalizar" | "wo" | "revertir_wo" | "corregir";
export type TipoWo = "local_ausente" | "visitante_ausente" | "doble";
/** Acciones que ofrece la API: las ocho operaciones de 5E-1 y «evento» (registrar o anular eventos con el partido en juego). */
export type AccionPartido = OperacionPartido | "evento";
/** B2/B3: «sin autor» es un valor DERIVADO (marcador − goles con autor), nunca un jugador ficticio. Nulo en W.O. y sin marcador. */
export interface Reconciliacion { eventos_local: number; eventos_visitante: number; sin_autor_local: number; sin_autor_visitante: number; exceso_eventos_local: number; exceso_eventos_visitante: number; consistente: boolean }
export interface PartidoResultado {
  id: string; jornada_id: string; jornada: number; vuelta: 1 | 2; local: EquipoCalendario; visitante: EquipoCalendario;
  estado: EstadoPartido; goles_local: number | null; goles_visitante: number | null; wo_tipo: TipoWo | null;
  fecha: string | null; hora: string | null; sede: string | null; version: number; reconciliacion: Reconciliacion | null;
}
export interface PartidoAdministrado extends PartidoResultado { editor: { usuario_id: string; correo: string } | null; acciones: AccionPartido[] }
export interface FilaClasificacion { posicion: number; equipo: EquipoCalendario; pj: number; g: number; e: number; p: number; gf: number; gc: number; dg: number; pts: number; wo: number; empate_sin_resolver: boolean }
export interface ProgresoJornada { numero: number; vuelta: 1 | 2; total: number; jugados: number; pendientes: number; completa: boolean }
export interface VistaClasificacion {
  ok: true; torneo_iniciado: boolean; rol_efectivo: string; calendario: boolean; filas: FilaClasificacion[]; criterios?: string[]; hasta_jornada?: number | null; resolucion_manual?: "no_habilitada";
  progreso?: { partidos_total: number; partidos_jugados: number; partidos_pendientes: number; suspendidos: number; jornadas_total: number; jornadas_completas: number; liga_completa: boolean; jornadas: ProgresoJornada[] };
}
// ----- 5F público: contratos de lectura sin sesión (lista blanca; sin identificadores internos ni datos personales) -----
export interface EquipoPublico { nombre: string; abreviatura: string; color_principal: string; color_secundario: string }
export interface TorneoPublicoItem { id: string; nombre: string; temporada: string; descripcion: string | null; vueltas: 1 | 2; equipos: number; jornadas_publicadas: number }
export interface PartidoPublico {
  local: EquipoPublico; visitante: EquipoPublico; estado: EstadoPartido; goles_local: number | null; goles_visitante: number | null; wo_tipo: TipoWo | null;
  fecha: string | null; hora: string | null; sede: string | null;
}
export interface VistaTorneoPublico {
  ok: true; generado_en: string;
  torneo: { id: string; nombre: string; temporada: string; descripcion: string | null; vueltas: 1 | 2; publicado_en: string };
  jornadas: { numero: number; vuelta: 1 | 2; partidos: PartidoPublico[] }[];
}
export interface FilaClasificacionPublica extends Omit<FilaClasificacion, "equipo"> { equipo: EquipoPublico }
export interface VistaClasificacionPublica {
  ok: true; generado_en: string; calendario: boolean; filas: FilaClasificacionPublica[]; criterios?: string[]; hasta_jornada?: number | null;
  progreso?: VistaClasificacion["progreso"]; reglas_provisionales: string[];
}
export interface VistaResultados {
  ok: true; calendario: { id: string; version: number; vueltas: 1 | 2 } | null;
  jornadas: { id: string; numero: number; vuelta: 1 | 2; estado: "borrador" | "publicada"; partidos: PartidoAdministrado[] }[];
  resumen: { total: number; programados: number; en_juego: number; suspendidos: number; finalizados: number; wo: number } | null;
  torneo_iniciado: boolean; inicio: { partido_id: string; iniciado_en: string } | null;
  conflicto: { equipos: string[]; puede_ejecutar: boolean }; rol_efectivo: string;
}
export interface MiPartido { torneo: { id: string; nombre: string }; partido: PartidoResultado; acciones: AccionPartido[] }
export interface EntradaHistorial {
  id: number | string; creado_en: string; operacion: OperacionPartido | "evento"; version: number; estado_anterior: EstadoPartido; estado_nuevo: EstadoPartido;
  goles_local_antes: number | null; goles_visitante_antes: number | null; goles_local_despues: number | null; goles_visitante_despues: number | null;
  wo_tipo: TipoWo | null; motivo: string | null; rol_actor: "dueno" | "organizador" | "editor"; origen: string; actor?: string | null;
}
export interface DatosOperacion { goles_local?: number; goles_visitante?: number; confirma?: boolean; tipo?: TipoWo; motivo?: string }
export interface SolicitudOperacion {
  torneo_id: string; partido_id: string; operacion: OperacionPartido; version_base: number; clave_idempotencia: string; datos?: DatosOperacion;
}
/** Cuerpo 409 de `operarPartido` ante versión desactualizada (RD-RES-04). */
export interface ConflictoVersion { codigo: "version_desactualizada"; version_vigente: number; partido: PartidoResultado }
export interface RespuestaOperacion { ok: true; repetida: boolean; torneo_iniciado: boolean; inicio_registrado: boolean; partido: PartidoResultado }

// ----- 5E-2: jugadores y plantillas (solo nombre, apellidos, dorsal, posición y marca interna de menor; sin datos de contacto ni de identidad) -----
export type EstadoJugador = "activo" | "pendiente_verificacion" | "baja" | "rechazado";
export type PosicionJugador = "portero" | "defensa" | "mediocampista" | "delantero";
export interface Jugador {
  id: string; inscripcion_id: string; nombre: string; apellidos: string; dorsal: number | null; posicion: PosicionJugador | null;
  es_menor: boolean; estado: EstadoJugador; version: number;
}
export interface EquipoRef { id: string; nombre: string; abreviatura: string }
export interface EquipoPlantilla extends EquipoRef { color_principal: string; color_secundario: string; jugadores: Jugador[]; bajas: number }
export interface PendienteVerificacion { jugador: Jugador; equipo: EquipoRef; coincidencias: { jugador: Jugador; equipo: EquipoRef }[]; puede_resolver: boolean }
export interface VistaPlantillas {
  ok: true; rol_efectivo: string; equipos: EquipoPlantilla[]; pendientes: PendienteVerificacion[]; conflicto: { equipos: string[]; puede_ejecutar: boolean };
}
export interface MiPlantilla { torneo: { id: string; nombre: string }; equipo: Omit<EquipoPlantilla, "jugadores" | "bajas">; jugadores: Jugador[]; bajas: number }
export type OperacionJugador = "alta" | "editar" | "baja" | "verificar";
export interface DatosJugador { nombre?: string; apellidos?: string; es_menor?: boolean; dorsal?: number | null; posicion?: PosicionJugador | null; motivo?: string; decision?: "homonimo" | "misma_persona" }
export interface SolicitudJugador {
  torneo_id: string; inscripcion_id: string; operacion: OperacionJugador; jugador_id?: string; version_base?: number; clave_idempotencia: string; datos?: DatosJugador;
}
export interface RespuestaJugador { ok: true; repetida: boolean; jugador_id: string; estado: EstadoJugador; version: number; requiere_verificacion: boolean }

// ----- 5E-2: eventos (editor: etiqueta y dorsal, sin nombres; administración: nombres) -----
export type TipoEvento = "gol" | "autogol" | "amarilla" | "roja";
export type ModoGol = "nuevo" | "atribuir";
export type EfectoAnulacion = "restar" | "conservar";
export interface JugadorPartido { id: string; inscripcion_id: string; dorsal: number | null; etiqueta: string; nombre?: string; apellidos?: string }
export interface EventoPartido {
  id: string; orden: number; tipo: TipoEvento; minuto: number | null; estado: "activo" | "anulado"; efecto_marcador: EfectoAnulacion | null;
  creado_en: string; anulado_en: string | null; inscripcion_id: string; jugador: { id: string; dorsal: number | null; etiqueta: string; nombre?: string; apellidos?: string };
}
export interface VistaEventos { ok: true; partido: PartidoResultado; eventos: EventoPartido[]; jugadores: JugadorPartido[] }
export type OperacionEvento = "registrar" | "anular" | "corregir";
export interface NuevoEvento { tipo: TipoEvento; jugador_id: string; minuto?: number }
export interface DatosEvento {
  tipo?: TipoEvento; jugador_id?: string; minuto?: number | null; modo?: ModoGol; evento_id?: string; efecto?: EfectoAnulacion; motivo?: string;
  goles_local?: number; goles_visitante?: number; anular?: string[]; nuevos?: NuevoEvento[];
}
export interface SolicitudEvento { torneo_id: string; partido_id: string; operacion: OperacionEvento; version_base: number; clave_idempotencia: string; datos: DatosEvento }
export interface RespuestaEvento { ok: true; repetida: boolean; partido: PartidoResultado; evento_id: string | null; eventos_nuevos: string[]; eventos_anulados: number; advertencias: ("segunda_amarilla_sugerir_roja" | "jugador_expulsado")[] }

// ----- 5E-3: sincronización de operaciones capturadas sin conexión (lote contiguo por partido; la base decide cada operación) -----
export interface OperacionLote { clave_idempotencia: string; secuencia: number; tipo: "partido" | "evento"; operacion: string; version_base: number; datos: Record<string, unknown> }
export interface ResultadoOperacionLote {
  clave: string; secuencia: number; estado: "confirmada" | "en_conflicto" | "rechazada" | "bloqueada"; codigo: string | null; motivo: string | null;
  repetida: boolean; version_servidor: number | null; partido: PartidoResultado | null; cambio_ajeno?: boolean;
}
export interface IncidenciaSinConexion {
  id: number; creado_en: string; partido_id: string; tipo: "partido" | "evento"; operacion: string; secuencia: number;
  estado: "en_conflicto" | "rechazada"; codigo: string; editor: string | null;
}
export interface VistaIncidencias { ok: true; resumen: { en_conflicto: number; rechazadas: number }; items: IncidenciaSinConexion[] }
export interface RespuestaLote { ok: true; resultados: ResultadoOperacionLote[]; hora_servidor: string }

export interface ConfigCliente {
  /** Base de las operaciones de autenticación (en desarrollo: la pasarela local). */
  authBase: string;
  /** Base de las operaciones de la aplicación (contrato permanente `app`). */
  rpcBase: string;
  /** Base de las lecturas públicas sin sesión (p. ej. `/publico`). */
  publicoBase: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const CODIGOS: ReadonlySet<string> = new Set<CodigoError>([
  "transicion_no_permitida", "confirmacion_requerida", "wo_no_habilitado", "motivo_obligatorio", "marcador_obligatorio",
  "dorsal_duplicado", "jugador_no_editable", "jugador_pendiente_verificacion", "sin_cambios",
  "partido_no_admite_eventos", "jugador_fuera_del_partido", "jugador_no_activo", "modo_obligatorio", "efecto_obligatorio", "sin_gol_sin_autor",
  "marcador_maximo", "marcador_negativo", "evento_ya_anulado", "tope_eventos", "wo_con_eventos",
  "credenciales_invalidas", "intentos_excedidos", "token_invalido", "token_vencido", "sesion_no_vigente", "acceso_denegado",
  "registro_no_permitido", "mfa_invalido", "mfa_no_enrolado", "mfa_ya_enrolado", "sin_enrolamiento_pendiente", "entrada_invalida",
  "error_interno", "torneo_duplicado", "equipo_nombre_duplicado", "equipo_abreviatura_duplicada", "cupo_equipos_agotado", "version_desactualizada",
  "version_fuera_de_secuencia", "asignacion_duplicada", "clave_idempotencia_reutilizada", "reglamento_bloqueado_torneo_iniciado",
  "inscripcion_bloqueada_por_calendario", "conflicto",
  "invitacion_rechazada", "invitacion_duplicada", "invitacion_no_pendiente", "acceso_existente", "operacion_rechazada",
  "delegado_en_otro_equipo", "equipo_con_delegado", "ultimo_dueno_activo", "levantamiento_rechazado", "delegado_vigente", "sin_restriccion",
  "conflicto_interes", "decision_pendiente", "calendario_existente", "sin_calendario", "calendario_invalido", "cantidad_equipos_invalida", "equipos_no_coinciden", "consecuencias_sin_aceptar", "regeneracion_bloqueada", "advertencias_sin_confirmar", "jornada_inexistente", "jornada_otra_vuelta", "partido_no_programado", "calendario_archivado", "estado_sin_cambio", "no_encontrado", "autoasignacion_no_permitida", "editor_invalido", "editor_con_conflicto", "sin_cambios", "orden_invalido", "equipo_repetido_en_jornada", "intento_invalido", "intento_ya_resuelto", "partido_con_editor", "pareja_repetida",
]);

const limpiar = (p: FiltrosAuditoria & { limite?: number; cursor?: string | null }): Record<string, unknown> =>
  Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== null));

export function crearCliente(cfg: ConfigCliente) {
  const f = cfg.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const llamar = async <T>(url: string, token?: string, cuerpo?: unknown): Promise<T> => {
    const control = new AbortController();
    const temporizador = setTimeout(() => control.abort(), cfg.timeoutMs ?? 8000);
    let r: Response;
    try {
      r = await f(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(cuerpo ?? {}),
        signal: control.signal,
        cache: "no-store",
      });
    } catch {
      throw new ErrorApi("sin_conexion", 0);
    } finally { clearTimeout(temporizador); }
    const texto = await r.text();
    let json: Record<string, unknown> = {};
    try { json = texto ? (JSON.parse(texto) as Record<string, unknown>) : {}; } catch { /* cuerpo no JSON */ }
    if (!r.ok) {
      const c = typeof json["codigo"] === "string" && CODIGOS.has(json["codigo"]) ? (json["codigo"] as CodigoError) : "desconocido";
      const p = json["partido"], v = typeof p === "object" && p !== null && Number.isInteger((p as { version?: unknown }).version) && c === "version_desactualizada" ? (p as PartidoResultado) : null;
      throw new ErrorApi(c, r.status, typeof json["motivo"] === "string" ? json["motivo"] : null, v);
    }
    return json as T;
  };
  return {
    iniciarSesion: (correo: string, contrasena: string) => llamar<Sesion>(`${cfg.authBase}/iniciar-sesion`, undefined, { correo, contrasena }),
    enrolarMfa: (token: string) => llamar<EnrolamientoMfa>(`${cfg.authBase}/mfa/enrolar`, token),
    confirmarMfa: (token: string, codigo: string) => llamar<Sesion>(`${cfg.authBase}/mfa/confirmar`, token, { codigo }),
    verificarMfa: (token: string, codigo: string) => llamar<Sesion>(`${cfg.authBase}/mfa/verificar`, token, { codigo }),
    cerrarSesion: (token: string) => llamar<Record<string, never>>(`${cfg.authBase}/cerrar-sesion`, token),
    perfilActual: (token: string) => llamar<Perfil>(`${cfg.rpcBase}/perfil_actual`, token),
    accesoPanel: (token: string) => llamar<{ acceso: true }>(`${cfg.rpcBase}/acceso_panel`, token),
    // ----- 5B -----
    crearTorneo: (token: string, d: { clave_idempotencia: string; nombre: string; temporada: string; descripcion?: string | null; vueltas: 1 | 2 }) =>
      llamar<{ ok: true; resultado: { torneo: Torneo; reglamento: Reglamento; asignacion: { id: string; rol: string; origen: string } | null }; meta: { reutilizada: boolean } }>(`${cfg.rpcBase}/crear_torneo`, token, d),
    listarTorneos: (token: string, p: { limite?: number; cursor?: string | null } = {}) =>
      llamar<Pagina<Torneo> & { acciones: Acciones }>(`${cfg.rpcBase}/listar_torneos`, token, limpiar(p)),
    obtenerTorneo: (token: string, torneo_id: string) => llamar<FichaTorneo>(`${cfg.rpcBase}/obtener_torneo`, token, { torneo_id }),
    listarReglamentos: (token: string, torneo_id: string, p: { limite?: number; cursor?: string | null } = {}) =>
      llamar<Pagina<Reglamento>>(`${cfg.rpcBase}/listar_reglamentos`, token, { torneo_id, ...limpiar(p) }),
    crearVersionReglamento: (token: string, torneo_id: string, version_base: number, d: DatosReglamento) =>
      llamar<{ ok: true; reglamento: Reglamento }>(`${cfg.rpcBase}/crear_version_reglamento`, token, { torneo_id, version_base, ...d }),
    inscribirEquipo: (token: string, torneo_id: string, d: DatosEquipo) => llamar<{ ok: true; equipo: Equipo }>(`${cfg.rpcBase}/inscribir_equipo`, token, { torneo_id, ...d }),
    listarEquipos: (token: string, torneo_id: string, p: { limite?: number; cursor?: string | null } = {}) =>
      llamar<Pagina<Equipo>>(`${cfg.rpcBase}/listar_equipos`, token, { torneo_id, ...limpiar(p) }),
    corregirEquipo: (token: string, inscripcion_id: string, version_base: number, d: DatosEquipo) =>
      llamar<{ ok: true; equipo: Equipo }>(`${cfg.rpcBase}/corregir_equipo`, token, { inscripcion_id, version_base, ...d }),
    listarAsignaciones: (token: string, torneo_id: string, p: { limite?: number; cursor?: string | null } = {}) =>
      llamar<Pagina<Asignacion>>(`${cfg.rpcBase}/listar_asignaciones`, token, { torneo_id, ...limpiar(p) }),
    listarCandidatos: (token: string, torneo_id: string) =>
      llamar<{ ok: true; items: { usuario_id: string; correo: string }[] }>(`${cfg.rpcBase}/listar_candidatos_organizador`, token, { torneo_id }),
    asignarOrganizador: (token: string, torneo_id: string, usuario_id: string, motivo: string) =>
      llamar<{ ok: true }>(`${cfg.rpcBase}/asignar_organizador`, token, { torneo_id, usuario_id, motivo }),
    revocarOrganizador: (token: string, torneo_id: string, usuario_id: string, motivo: string) =>
      llamar<{ ok: true }>(`${cfg.rpcBase}/revocar_organizador`, token, { torneo_id, usuario_id, motivo }),
    // ----- 5C -----
    invitar: (token: string, d: { correo: string; rol: RolInvitable; torneo_id?: string | null; inscripcion_id?: string | null; motivo?: string | null }) =>
      llamar<InvitacionCreada>(`${cfg.rpcBase}/invitar`, token, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined && v !== null && v !== ""))),
    listarInvitaciones: (token: string, p: { torneo_id?: string; limite?: number; cursor?: string | null } = {}) =>
      llamar<Pagina<Invitacion>>(`${cfg.rpcBase}/listar_invitaciones`, token, limpiar(p)),
    reenviarInvitacion: (token: string, invitacion_id: string) => llamar<InvitacionCreada>(`${cfg.rpcBase}/reenviar_invitacion`, token, { invitacion_id }),
    revocarInvitacion: (token: string, invitacion_id: string, motivo: string) =>
      llamar<{ ok: true; invitacion: Invitacion }>(`${cfg.rpcBase}/revocar_invitacion`, token, { invitacion_id, motivo }),
    /** Cuenta existente con sesión: el token del enlace viaja en el cuerpo, nunca en la dirección. */
    aceptarInvitacion: (token: string, tokenInvitacion: string) =>
      llamar<{ ok: true; acceso: { rol: RolInvitable; torneo_id: string | null; mfa_requerido: boolean } }>(`${cfg.rpcBase}/aceptar_invitacion`, token, { token: tokenInvitacion }),
    /** Cuenta nueva (sin sesión): canje y contraseña de desarrollo en una sola operación. */
    canjearInvitacion: (tokenInvitacion: string, contrasena: string) =>
      llamar<{ ok: true; acceso: { rol: RolInvitable; mfa_requerido: boolean } }>(`${cfg.authBase}/invitaciones/canjear`, undefined, { token: tokenInvitacion, contrasena }),
    revocarAcceso: (token: string, d: { usuario_id: string; rol: RolInvitable; torneo_id?: string | null; motivo: string }) =>
      llamar<{ ok: true }>(`${cfg.rpcBase}/revocar_acceso`, token, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined && v !== null))),
    listarAccesos: (token: string, p: { torneo_id?: string; limite?: number; cursor?: string | null } = {}) =>
      llamar<Pagina<Acceso> & { rol_efectivo: string }>(`${cfg.rpcBase}/listar_accesos`, token, limpiar(p)),
    listarConflictos: (token: string, torneo_id: string) => llamar<{ ok: true; items: ConflictoInteres[] }>(`${cfg.rpcBase}/listar_conflictos`, token, { torneo_id }),
    levantarConflicto: (token: string, d: { torneo_id: string; usuario_id: string; equipo_id: string; motivo: string }) => llamar<{ ok: true }>(`${cfg.rpcBase}/levantar_conflicto`, token, d),
    misAccesos: (token: string) => llamar<MisAccesos>(`${cfg.rpcBase}/mis_accesos`, token),
    listarAuditoria: (token: string, p: FiltrosAuditoria & { limite?: number; cursor?: string | null } = {}) =>
      llamar<Pagina<EventoAuditoria> & { rol_efectivo: string; opciones: OpcionesAuditoria | null }>(`${cfg.rpcBase}/listar_auditoria`, token, limpiar(p)),
    // ----- 5D -----
    contextoCalendario: (token: string, torneo_id: string) => llamar<ContextoCalendario>(`${cfg.rpcBase}/contexto_calendario`, token, { torneo_id }),
    obtenerCalendario: (token: string, torneo_id: string) => llamar<VistaCalendario>(`${cfg.rpcBase}/obtener_calendario`, token, { torneo_id }),
    informeCalendario: (token: string, torneo_id: string) => llamar<{ ok: true; equipos: InformeEquipo[] }>(`${cfg.rpcBase}/informe_calendario`, token, { torneo_id }),
    previsualizarCalendario: (token: string, p: ParametrosCalendario) => llamar<PrevisualizacionCalendario>(`${cfg.rpcBase}/previsualizar_calendario`, token, p),
    /** Solo envía PARÁMETROS (modo, orden o semilla): el navegador nunca envía emparejamientos. */
    confirmarCalendario: (token: string, p: ParametrosCalendario & { regenerar?: boolean; acepta?: boolean; motivo?: string }) =>
      llamar<{ ok: true; calendario: CalendarioVigente; huella: string; informe: InformeEquipo[] }>(`${cfg.rpcBase}/confirmar_calendario`, token, p),
    previsualizarAjuste: (token: string, torneo_id: string, partido_id: string, cambios: CambiosPartido) =>
      llamar<{ ok: true; advertencias: Advertencia[]; puede_ejecutar: boolean }>(`${cfg.rpcBase}/previsualizar_ajuste`, token, { torneo_id, partido_id, cambios }),
    ajustarPartido: (token: string, d: { torneo_id: string; partido_id: string; version_base: number; cambios: CambiosPartido; confirma?: boolean }) =>
      llamar<{ ok: true; partido: PartidoCalendario; advertencias: Advertencia[] }>(`${cfg.rpcBase}/ajustar_partido`, token, d),
    publicarJornada: (token: string, jornada_id: string, publicar: boolean, motivo?: string) =>
      llamar<{ ok: true; jornada: { id: string; numero: number; estado: "borrador" | "publicada" } }>(`${cfg.rpcBase}/publicar_jornada`, token, { jornada_id, publicar, ...(motivo ? { motivo } : {}) }),
    listarEditoresTorneo: (token: string, torneo_id: string) => llamar<{ ok: true; items: { usuario_id: string; correo: string }[] }>(`${cfg.rpcBase}/listar_editores_torneo`, token, { torneo_id }),
    asignarEditor: (token: string, torneo_id: string, partido_id: string, editor_id: string) => llamar<{ ok: true }>(`${cfg.rpcBase}/asignar_editor`, token, { torneo_id, partido_id, editor_id }),
    quitarEditor: (token: string, torneo_id: string, partido_id: string, motivo: string) => llamar<{ ok: true }>(`${cfg.rpcBase}/quitar_editor`, token, { torneo_id, partido_id, motivo }),
    // ----- 5E-1 -----
    publicarTorneo: (token: string, torneo_id: string, publicar: boolean, motivo?: string) =>
      llamar<{ ok: true; torneo: { id: string; estado: "borrador" | "publicado"; publicado_en: string | null } }>(`${cfg.rpcBase}/publicar_torneo`, token, { torneo_id, publicar, ...(motivo ? { motivo } : {}) }),
    publicoTorneos: () => llamar<{ ok: true; generado_en: string; items: TorneoPublicoItem[] }>(`${cfg.publicoBase}/torneos`),
    publicoTorneo: (torneo_id: string) => llamar<VistaTorneoPublico>(`${cfg.publicoBase}/torneo`, undefined, { torneo_id }),
    publicoClasificacion: (torneo_id: string, hasta_jornada?: number) =>
      llamar<VistaClasificacionPublica>(`${cfg.publicoBase}/clasificacion`, undefined, { torneo_id, ...(hasta_jornada !== undefined ? { hasta_jornada } : {}) }),
    obtenerClasificacion: (token: string, torneo_id: string, hasta_jornada?: number) => llamar<VistaClasificacion>(`${cfg.rpcBase}/obtener_clasificacion`, token, { torneo_id, ...(hasta_jornada !== undefined ? { hasta_jornada } : {}) }),
    obtenerResultados: (token: string, torneo_id: string) => llamar<VistaResultados>(`${cfg.rpcBase}/obtener_resultados`, token, { torneo_id }),
    misPartidos: (token: string) => llamar<{ ok: true; items: MiPartido[] }>(`${cfg.rpcBase}/mis_partidos`, token, {}),
    historialPartido: (token: string, torneo_id: string, partido_id: string) =>
      llamar<{ ok: true; items: EntradaHistorial[] }>(`${cfg.rpcBase}/historial_partido`, token, { torneo_id, partido_id }),
    listarIncidenciasSinConexion: (token: string, torneo_id: string) => llamar<VistaIncidencias>(`${cfg.rpcBase}/listar_incidencias_sin_conexion`, token, { torneo_id }),
    /** La clave de idempotencia la genera la interfaz por intención y se reutiliza en los reintentos de esa misma intención. */
    operarPartido: (token: string, d: SolicitudOperacion) => llamar<RespuestaOperacion>(`${cfg.rpcBase}/operar_partido`, token, d as unknown as Record<string, unknown>),
    // ----- 5E-2 -----
    obtenerPlantillas: (token: string, torneo_id: string) => llamar<VistaPlantillas>(`${cfg.rpcBase}/obtener_plantillas`, token, { torneo_id }),
    misPlantillas: (token: string) => llamar<{ ok: true; items: MiPlantilla[] }>(`${cfg.rpcBase}/mis_plantillas`, token, {}),
    operarJugador: (token: string, d: SolicitudJugador) => llamar<RespuestaJugador>(`${cfg.rpcBase}/operar_jugador`, token, d as unknown as Record<string, unknown>),
    listarEventos: (token: string, torneo_id: string, partido_id: string) => llamar<VistaEventos>(`${cfg.rpcBase}/listar_eventos`, token, { torneo_id, partido_id }),
    sincronizarLote: (token: string, torneo_id: string, partido_id: string, serie: string, operaciones: OperacionLote[]) =>
      llamar<RespuestaLote>(`${cfg.rpcBase}/sincronizar_lote`, token, { torneo_id, partido_id, serie, operaciones }),
    operarEvento: (token: string, d: SolicitudEvento) => llamar<RespuestaEvento>(`${cfg.rpcBase}/operar_evento`, token, d as unknown as Record<string, unknown>),
    /** El autorregistro se rechaza siempre: esta llamada solo existe para pruebas y para documentar el contrato. */
    registrarCuenta: () => llamar<never>(`${cfg.rpcBase}/registrar_cuenta`, undefined, {}),
  };
}
export type ClienteApi = ReturnType<typeof crearCliente>;
