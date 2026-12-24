// RF-ADM-04 (a) / N-12: partidos por jugar SIN editor asignado dentro de las próximas 48 h, o cuya hora de inicio ya pasó. Hora de Costa Rica (UTC-6, sin
// horario de verano). Sin hora definida se toma el inicio del día; sin fecha no hay alerta.
export const VENTANA_SIN_EDITOR_MS = 48 * 3600_000;
export function alertaSinEditor(p: { estado: string; fecha: string | null; hora: string | null; editor: unknown }, ahora: number): "proximo" | "vencido" | null {
  if (p.estado !== "programado" || p.editor || !p.fecha) return null;
  const inicio = Date.parse(`${p.fecha}T${(p.hora ?? "00:00").slice(0, 5)}:00-06:00`);
  if (Number.isNaN(inicio) || inicio - ahora > VENTANA_SIN_EDITOR_MS) return null;
  // Sin hora, el partido no se da por vencido hasta que termina el día.
  return ahora >= inicio + (p.hora ? 0 : 24 * 3600_000) ? "vencido" : "proximo";
}
/** Orden de agenda: por fecha y hora; sin hora, al final de su día; sin fecha, al final. */
export function compararPorFecha(a: { fecha: string | null; hora: string | null }, b: { fecha: string | null; hora: string | null }): number {
  const k = (p: { fecha: string | null; hora: string | null }): string => `${p.fecha ?? "9999-99-99"}T${p.hora ?? "99:99"}`;
  return k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0;
}
