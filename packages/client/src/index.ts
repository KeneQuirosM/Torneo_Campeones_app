// Contrato de comunicación con la API de 5A. El cliente NUNCA decide identidad, rol, ámbito ni nivel de segundo factor:
// solo presenta el token recibido y muestra lo que la API responde.

export type CodigoError =
  | "credenciales_invalidas" | "intentos_excedidos" | "token_invalido" | "token_vencido" | "sesion_no_vigente"
  | "acceso_denegado" | "registro_no_permitido" | "mfa_invalido" | "mfa_no_enrolado" | "mfa_ya_enrolado"
  | "sin_enrolamiento_pendiente" | "entrada_invalida" | "sin_conexion" | "error_interno" | "desconocido";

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
  "error_interno",
]);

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
    /** El autorregistro se rechaza siempre: esta llamada solo existe para pruebas y para documentar el contrato. */
    registrarCuenta: () => llamar<never>(`${cfg.rpcBase}/registrar_cuenta`, undefined, {}),
  };
}
export type ClienteApi = ReturnType<typeof crearCliente>;
