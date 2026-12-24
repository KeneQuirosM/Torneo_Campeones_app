import type { JSX } from "preact";
import type { RolInvitable } from "@torneo/client";

export const NOMBRE_ROL: Record<RolInvitable, string> = { dueno: "Dueño", organizador: "Organizador", editor: "Editor", delegado: "Delegado de equipo" };
export const fecha = (iso: string): string => new Date(iso).toLocaleString("es-CR", { dateStyle: "medium", timeStyle: "short" });

export function Seleccion({ id, etiqueta, valor, alCambiar, opciones, vacio, error, requerido }: {
  id: string; etiqueta: string; valor: string; alCambiar: (v: string) => void; opciones: { valor: string; texto: string }[]; vacio?: string; error?: string; requerido?: boolean;
}): JSX.Element {
  return (
    <div class="tc-campo">
      <label class="tc-etiqueta" for={id}>{etiqueta}{requerido ? <> <span class="tc-requerido" aria-hidden="true">*</span></> : null}</label>
      <select id={id} class="tc-select" value={valor} aria-invalid={error ? "true" : "false"} aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => alCambiar((e.currentTarget as HTMLSelectElement).value)}>
        {vacio ? <option value="">{vacio}</option> : null}
        {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
      </select>
      {error ? <p id={`${id}-error`} class="tc-error-campo">{error}</p> : null}
    </div>
  );
}

const ACCIONES: Record<string, string> = {
  "invitacion.creada": "Invitación creada", "invitacion.aceptada": "Invitación aceptada", "invitacion.revocada": "Invitación revocada",
  "rol.concedido": "Rol concedido", "rol.revocado": "Rol revocado", "dueno.designado": "Dueño designado", "dueno.revocado": "Dueño revocado",
  "torneo.creado": "Torneo creado", "torneo.organizador_asignado": "Organizador asignado", "torneo.organizador_revocado": "Organizador revocado",
  "reglamento.version_creada": "Versión de reglamento creada", "inscripcion.creada": "Equipo inscrito", "inscripcion.modificada": "Equipo corregido",
  "torneo.publicado": "Torneo publicado", "torneo.despublicado": "Torneo despublicado", "torneo.iniciado": "Torneo iniciado",
  "calendario.generado": "Calendario generado", "calendario.regenerado": "Calendario regenerado", "jornada.publicada": "Jornada publicada", "jornada.despublicada": "Jornada despublicada",
  "partido.ajustado": "Partido ajustado", "editor.asignado": "Editor asignado", "editor.desasignado": "Editor desasignado", "conflicto.rechazado": "Operación rechazada por conflicto de interés",
  "partido.iniciado": "Partido iniciado", "partido.marcador_registrado": "Marcador registrado", "partido.suspendido": "Partido suspendido", "partido.reanudado": "Partido reanudado",
  "partido.finalizado": "Partido finalizado", "partido.wo_declarado": "W.O. declarado", "partido.wo_revertido": "W.O. revertido", "resultado.corregido": "Resultado corregido",
  "jugador.alta": "Jugador dado de alta", "jugador.editado": "Jugador editado", "jugador.baja": "Jugador dado de baja", "jugador.duplicado_resuelto": "Posible duplicado resuelto",
  "evento.registrado": "Evento registrado", "evento.anulado": "Evento anulado", "evento.corregido": "Resultado y eventos corregidos",
};
const ENTIDADES: Record<string, string> = {
  torneo: "Torneo", reglamento_version: "Reglamento", inscripcion: "Equipos", rol_torneo: "Roles en torneos", rol_usuario: "Roles de la plataforma", asignacion_organizador: "Organizadores",
  invitacion: "Invitaciones", calendario: "Calendario", jornada: "Jornadas", partido: "Partidos y resultados",
  intento_operacion: "Operaciones rechazadas", jugador: "Jugadores",
};
export const textoEntidad = (e: string): string => ENTIDADES[e] ?? e.replaceAll("_", " ");
export const textoAccion = (a: string): string => ACCIONES[a] ?? a;
