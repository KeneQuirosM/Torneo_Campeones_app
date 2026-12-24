/** Explicación de los códigos con que el servidor deja una operación en conflicto o rechazada (cola del editor e incidencias del organizador). */
export const MOTIVOS: Record<string, string> = {
  version_desactualizada: "Otra persona cambió el partido antes de que se enviara.", transicion_no_permitida: "El partido ya no admite esta acción en su estado actual.",
  partido_no_admite_eventos: "El partido ya no admite eventos.", jugador_no_activo: "El jugador ya no está activo.", sin_cambios: "No cambiaba nada respecto del estado actual.",
  acceso_denegado: "Ya no tiene permiso sobre este partido.", sesion_no_vigente: "La sesión ya no está vigente.", clave_idempotencia_reutilizada: "Operación duplicada con datos distintos.",
  secuencia_con_hueco: "Falta una operación anterior en el servidor: no se aplicó nada de esta serie. Descártela o revise con quien administra el torneo.", secuencia_reutilizada: "El servidor ya registró otra operación con esa posición.", operacion_rechazada_previa: "El servidor ya rechazó esta operación y no se vuelve a aceptar. Descártela y capture de nuevo si corresponde.",
  marcador_maximo: "Marcador fuera de rango.", jugador_fuera_del_partido: "El jugador no pertenece a este partido.", confirmacion_requerida: "Falta confirmar la finalización.",
};
