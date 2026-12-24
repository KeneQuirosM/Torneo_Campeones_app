import { useEffect, useState } from "preact/hooks";
import { ErrorApi, type CodigoError } from "@torneo/client";

export const MENSAJES: Partial<Record<CodigoError, string>> = {
  credenciales_invalidas: "Correo o contraseña incorrectos. Revise los datos e intente de nuevo.",
  intentos_excedidos: "Demasiados intentos. Espere unos minutos antes de intentarlo de nuevo.",
  mfa_invalido: "El código no es válido o ya se usó. Intente con el código actual.",
  mfa_no_enrolado: "Esta cuenta todavía no tiene segundo factor.",
  mfa_ya_enrolado: "Esta cuenta ya tiene segundo factor.",
  sin_enrolamiento_pendiente: "No hay un enrolamiento pendiente. Genere el factor primero.",
  entrada_invalida: "Revise los datos ingresados.",
  token_vencido: "Su sesión venció. Inicie sesión de nuevo.",
  token_invalido: "Su sesión no es válida. Inicie sesión de nuevo.",
  sesion_no_vigente: "Su sesión ya no está vigente. Inicie sesión de nuevo.",
  torneo_duplicado: "Ya existe un torneo con ese nombre en esa temporada.",
  equipo_nombre_duplicado: "Ya hay un equipo con ese nombre en este torneo.",
  equipo_abreviatura_duplicada: "Ya hay un equipo con esa abreviatura en este torneo.",
  cupo_equipos_agotado: "El torneo alcanzó el máximo de equipos permitido.",
  version_desactualizada: "Otra persona modificó este registro mientras lo editaba. Recargue para ver la versión actual.",
  version_fuera_de_secuencia: "Otra persona guardó un cambio al mismo tiempo. Recargue e intente de nuevo.",
  asignacion_duplicada: "Esa persona ya es organizadora de este torneo.",
  clave_idempotencia_reutilizada: "Esta solicitud ya se había enviado con datos distintos. Recargue el formulario.",
  reglamento_bloqueado_torneo_iniciado: "El reglamento ya no se puede cambiar de esta forma porque el torneo inició.",
  inscripcion_bloqueada_por_calendario: "Los equipos ya no se pueden corregir de esta forma porque el calendario fue generado.",
  conflicto: "La operación entra en conflicto con datos existentes.",
  invitacion_duplicada: "Ya hay una invitación pendiente para ese correo y ese rol.",
  invitacion_no_pendiente: "Esa invitación ya no está pendiente.",
  acceso_existente: "Esa persona ya tiene ese acceso.",
  delegado_en_otro_equipo: "Esa persona ya es delegada de otro equipo de este torneo.",
  equipo_con_delegado: "Ese equipo ya tiene un delegado activo.",
  ultimo_dueno_activo: "No se puede revocar al último dueño activo de la plataforma.",
  operacion_rechazada: "No se puede revocar al último dueño activo de la plataforma.",
  levantamiento_rechazado: "Usted no puede levantar esta restricción. Debe hacerlo otro dueño que no haya sido delegado de ese equipo.",
  delegado_vigente: "Esa persona todavía es delegada del equipo. Primero revoque ese acceso.",
  sin_restriccion: "Esa restricción ya no está vigente. Actualice la lista.",
  invitacion_rechazada: "La invitación no es válida.",
  // 5D: calendario.
  conflicto_interes: "No puede ejecutar esta operación: usted es delegado de un equipo afectado (conflicto de interés). Pida a otra persona que la realice.",
  decision_pendiente: "Esta operación depende de una definición contractual aún pendiente y no está disponible.",
  calendario_existente: "Este torneo ya tiene un calendario vigente. Para rehacerlo use «Regenerar».",
  sin_calendario: "Este torneo todavía no tiene calendario.",
  calendario_invalido: "El calendario calculado no superó la validación. No se guardó nada.",
  cantidad_equipos_invalida: "Para generar el calendario se necesitan entre 2 y 16 equipos inscritos.",
  equipos_no_coinciden: "Los equipos cambiaron mientras tanto. Recargue e intente de nuevo.",
  consecuencias_sin_aceptar: "Debe aceptar las consecuencias de regenerar el calendario.",
  regeneracion_bloqueada: "El calendario ya no se puede regenerar porque hay partidos que dejaron de estar programados.",
  advertencias_sin_confirmar: "Hay advertencias. Revíselas y confirme para continuar.",
  jornada_inexistente: "Esa jornada no existe.",
  jornada_otra_vuelta: "Solo se puede mover un partido a otra jornada de la misma vuelta.",
  partido_no_programado: "Solo se pueden ajustar partidos programados.",
  calendario_archivado: "Ese calendario ya fue reemplazado. Recargue para ver el vigente.",
  estado_sin_cambio: "La jornada ya estaba en ese estado.",
  autoasignacion_no_permitida: "No puede asignarse a sí mismo como editor.",
  editor_invalido: "Esa persona no es editora vigente de este torneo.",
  editor_con_conflicto: "Esa persona es delegada de uno de los equipos del partido y no puede ser su editora.",
  sin_cambios: "No hay cambios que aplicar.",
  orden_invalido: "El orden indicado no corresponde a los equipos inscritos.",
  equipo_repetido_en_jornada: "Un equipo no puede jugar dos partidos en la misma jornada.",
  intento_invalido: "La solicitud expiró o ya se usó. Intente de nuevo.",
  intento_ya_resuelto: "La solicitud ya se había procesado. Recargue.",
  partido_con_editor: "Ese partido ya tiene un editor asignado.",
  pareja_repetida: "Ese enfrentamiento ya existe en esa vuelta.",
  // 5E-1: resultados.
  transicion_no_permitida: "Esa operación no está permitida en el estado actual del partido. Recargue para ver el estado vigente.",
  confirmacion_requerida: "Debe confirmar la finalización del partido.",
  wo_no_habilitado: "El reglamento vigente no habilita el W.O.",
  motivo_obligatorio: "Escriba un motivo de al menos 10 caracteres.",
  marcador_obligatorio: "Escriba el marcador de ambos equipos (enteros de 0 a 99).",
  // 5E-2: jugadores y plantillas.
  dorsal_duplicado: "Ese dorsal ya lo usa otro jugador activo del equipo.",
  jugador_no_editable: "Ese jugador está dado de baja o fue rechazado y ya no se edita.",
  jugador_pendiente_verificacion: "El nombre de un jugador en verificación no se cambia: lo resuelve el organizador.",
  // 5E-2: eventos.
  partido_no_admite_eventos: "Solo se registran o anulan eventos con el partido en juego. Para un partido finalizado use la corrección con motivo.",
  jugador_fuera_del_partido: "Ese jugador no pertenece a ninguno de los dos equipos del partido.",
  jugador_no_activo: "Ese jugador no está activo en la plantilla (baja o verificación pendiente).",
  modo_obligatorio: "Indique si el gol es nuevo o si ya estaba en el marcador sin autor.",
  efecto_obligatorio: "Indique si al anular el gol se resta del marcador o se conserva como gol sin autor.",
  sin_gol_sin_autor: "No hay goles sin autor para ese equipo: registre un gol nuevo o corrija el marcador.",
  marcador_maximo: "El marcador de un equipo no puede pasar de 99.",
  marcador_negativo: "Restar ese gol dejaría el marcador en negativo. Elija «conservarlo en el marcador» o corrija el marcador primero.",
  evento_ya_anulado: "Ese evento ya estaba anulado. Recargue para ver el estado vigente.",
  tope_eventos: "El partido alcanzó el máximo de 200 eventos.",
  wo_con_eventos: "Un partido con eventos activos no puede declararse W.O.",
  sin_conexion: "No hay conexión con el servidor. Revise su red e intente de nuevo.",
};
const MOTIVOS_DENEGADO: Record<string, string> = {
  sin_permiso: "No tiene permiso para esto, o el torneo no existe.",
  mfa_no_reciente: "Esta acción exige verificar su segundo factor de nuevo.",
  sin_rol_administrativo: "Su cuenta no tiene un rol administrativo.",
  mfa_no_enrolado: "Su rol exige segundo factor y aún no está enrolado.",
  garantia_insuficiente: "Debe verificar su segundo factor en esta sesión.",
};
export const mensaje = (e: unknown): string => {
  if (!(e instanceof ErrorApi)) return "No pudimos completar la operación.";
  if (e.codigo === "invitacion_rechazada" && e.motivo === "autoinvitacion") return "No puede invitarse a sí mismo.";
  if (e.codigo === "acceso_denegado") return MOTIVOS_DENEGADO[e.motivo ?? ""] ?? "Su cuenta no tiene acceso a esta sección.";
  return MENSAJES[e.codigo] ?? "No pudimos completar la operación.";
};
export const esSesionPerdida = (e: unknown): boolean => e instanceof ErrorApi && ["token_vencido", "token_invalido", "sesion_no_vigente"].includes(e.codigo);
export const requiereMfaReciente = (e: unknown): boolean => e instanceof ErrorApi && e.codigo === "acceso_denegado" && e.motivo === "mfa_no_reciente";
export const esConflicto = (e: unknown, ...codigos: CodigoError[]): boolean => e instanceof ErrorApi && e.estado === 409 && (codigos.length === 0 || codigos.includes(e.codigo));

export type Carga<T> = { estado: "cargando" } | { estado: "ok"; datos: T } | { estado: "denegado"; motivo: string | null } | { estado: "error" | "sin_conexion" };

export function useCarga<T>(cargar: () => Promise<T>, alPerder: (e: unknown) => boolean, dependencias: unknown[] = []): [Carga<T>, () => void] {
  const [r, setR] = useState<Carga<T>>({ estado: "cargando" });
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    setR({ estado: "cargando" });
    cargar().then((datos) => { if (vivo) setR({ estado: "ok", datos }); }).catch((e: unknown) => {
      if (!vivo || alPerder(e)) return;
      if (e instanceof ErrorApi && e.codigo === "acceso_denegado") setR({ estado: "denegado", motivo: e.motivo });
      else setR({ estado: e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error" });
    });
    return () => { vivo = false; };
  }, [n, ...dependencias]);
  return [r, () => setN((x) => x + 1)];
}

export const ir = (ruta: string): void => { window.location.hash = `#/${ruta}`; };
