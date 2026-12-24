// SOLO DESARROLLO (5C). Invitaciones SIMULADAS: no se envía ningún correo ni se usa proveedor alguno; el enlace se muestra una sola vez
// a quien invita. El token (256 bits aleatorios) lo genera la pasarela, la base de datos guarda únicamente su hash SHA-256 y el token
// en claro nunca se registra (ni en logs, ni en auditoría, ni en el repositorio). Poseer el enlace NO demuestra la identidad del
// destinatario: la base compara además el correo de la cuenta con el de la invitación.
import { createHash, randomBytes } from "node:crypto";
import type { Operacion } from "./rutas5b.ts";

export const TOKEN_FORMATO = /^[A-Za-z0-9_-]{43}$/;

export const generarToken = (): string => randomBytes(32).toString("base64url");
export const hashToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

const id = { t: "uuid" } as const;
const paginacion = {
  limite: { t: "entero", min: 1, max: 100, opcional: true },
  cursor: { t: "texto", max: 100, opcional: true },
} as const;

/** Operaciones de 5C con esquema cerrado (la base decide la autorización; la pasarela solo valida forma e identidad). */
export const OPERACIONES_5C: Record<string, Operacion> = {
  listar_invitaciones: { funcion: "listar_invitaciones", esquema: { torneo_id: { t: "uuid", opcional: true }, ...paginacion } },
  revocar_invitacion: { funcion: "revocar_invitacion", esquema: { invitacion_id: id, motivo: { t: "texto", max: 200 } } },
  revocar_acceso: { funcion: "revocar_acceso", esquema: {
    usuario_id: id, rol: { t: "texto", max: 20 }, torneo_id: { t: "uuid", opcional: true }, motivo: { t: "texto", max: 200 } } },
  listar_accesos: { funcion: "listar_accesos", esquema: { torneo_id: { t: "uuid", opcional: true }, ...paginacion } },
  // RF-ACC-17: restricción histórica de RT-14. La autoridad (otro dueño sin conflicto) la decide la base.
  listar_conflictos: { funcion: "listar_conflictos", esquema: { torneo_id: id } },
  levantar_conflicto: { funcion: "levantar_conflicto", esquema: { torneo_id: id, usuario_id: id, equipo_id: id, motivo: { t: "texto", max: 200 } } },
  mis_accesos: { funcion: "mis_accesos", esquema: {} },
  listar_auditoria: { funcion: "listar_auditoria", esquema: { torneo_id: { t: "uuid", opcional: true }, ...paginacion,
    entidad: { t: "texto", max: 64, opcional: true }, autor_id: { t: "uuid", opcional: true }, desde: { t: "fecha", opcional: true }, hasta: { t: "fecha", opcional: true } } },
};

/** Esquemas de las operaciones con tratamiento propio (token). */
export const ESQUEMA_INVITAR: Operacion["esquema"] = {
  correo: { t: "texto", max: 254 }, rol: { t: "texto", max: 20 }, torneo_id: { t: "uuid", opcional: true },
  inscripcion_id: { t: "uuid", opcional: true }, motivo: { t: "texto", max: 200, opcional: true },
};
/** Reenviar genera un token nuevo; destinatario, rol y ámbito salen de la invitación guardada, nunca del cliente. */
export const ESQUEMA_REENVIAR: Operacion["esquema"] = { invitacion_id: id };
