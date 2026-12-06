// Contrato de comunicación con la API de 5A. El cliente NUNCA decide identidad, rol, ámbito ni nivel de segundo factor:
// solo presenta el token recibido y muestra lo que la API responde.

export type CodigoError =
  | "credenciales_invalidas" | "intentos_excedidos" | "token_invalido" | "token_vencido" | "sesion_no_vigente"
  | "acceso_denegado" | "registro_no_permitido" | "mfa_invalido" | "mfa_no_enrolado" | "mfa_ya_enrolado"
  | "sin_enrolamiento_pendiente" | "entrada_invalida" | "sin_conexion" | "error_interno" | "desconocido"
  // 5B: conflictos (HTTP 409). Son códigos propios de la API, sin detalle de la base de datos.
  | "torneo_duplicado" | "equipo_nombre_duplicado" | "equipo_abreviatura_duplicada" | "cupo_equipos_agotado" | "version_desactualizada"
  | "version_fuera_de_secuencia" | "asignacion_duplicada" | "clave_idempotencia_reutilizada" | "reglamento_bloqueado_torneo_iniciado"
  | "inscripcion_bloqueada_por_calendario" | "conflicto";

export class ErrorApi extends Error {
  readonly codigo: CodigoError;
  readonly estado: number;
  readonly motivo: string | null;
  constructor(codigo: CodigoError, estado: number, motivo: string | null = null) {
    super(codigo);
    this.codigo = codigo; this.estado = estado; this.motivo = motivo;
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
export interface Torneo { id: string; nombre: string; temporada: string; descripcion: string | null; tipo: "liga"; estado: "borrador"; vueltas: 1 | 2; creado_en: string }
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
export interface Pagina<T> { ok: true; items: T[]; siguiente: string | null }
export interface FichaTorneo { ok: true; torneo: Torneo; reglamento: Reglamento; equipos: number; cupo: number; rol_efectivo: "dueno" | "organizador"; acciones: Acciones }
export interface DatosEquipo { nombre: string; abreviatura: string; color_principal: string; color_secundario: string }
export interface DatosReglamento { criterios: Criterio[]; wo_activo: boolean; wo_marcador_ganador: number; wo_marcador_perdedor: number; motivo: string }

export interface ConfigCliente {
  /** Base de las operaciones de autenticación (en desarrollo: la pasarela local). */
  authBase: string;
  /** Base de las operaciones de la aplicación (contrato permanente `app`). */
  rpcBase: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const CODIGOS: ReadonlySet<string> = new Set<CodigoError>([
  "credenciales_invalidas", "intentos_excedidos", "token_invalido", "token_vencido", "sesion_no_vigente", "acceso_denegado",
  "registro_no_permitido", "mfa_invalido", "mfa_no_enrolado", "mfa_ya_enrolado", "sin_enrolamiento_pendiente", "entrada_invalida",
  "error_interno", "torneo_duplicado", "equipo_nombre_duplicado", "equipo_abreviatura_duplicada", "cupo_equipos_agotado", "version_desactualizada",
  "version_fuera_de_secuencia", "asignacion_duplicada", "clave_idempotencia_reutilizada", "reglamento_bloqueado_torneo_iniciado",
  "inscripcion_bloqueada_por_calendario", "conflicto",
]);

const limpiar = (p: { limite?: number; cursor?: string | null }): Record<string, unknown> =>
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
      throw new ErrorApi(c, r.status, typeof json["motivo"] === "string" ? json["motivo"] : null);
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
    /** El autorregistro se rechaza siempre: esta llamada solo existe para pruebas y para documentar el contrato. */
    registrarCuenta: () => llamar<never>(`${cfg.rpcBase}/registrar_cuenta`, undefined, {}),
  };
}
export type ClienteApi = ReturnType<typeof crearCliente>;
