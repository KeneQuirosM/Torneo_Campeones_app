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
};
export const textoAccion = (a: string): string => ACCIONES[a] ?? a;
