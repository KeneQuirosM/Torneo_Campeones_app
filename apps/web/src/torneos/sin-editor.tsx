import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { VistaResultados } from "@torneo/client";
import { alertaSinEditor } from "@torneo/domain";
import { Aviso } from "@torneo/ui";

/** RF-ADM-04 (a): indicador dentro del panel; se vuelve a evaluar cada 30 s, así un partido aparece ≤ 1 min después de entrar en la ventana. */
export function PartidosSinEditor({ vista, torneoId }: { vista: VistaResultados; torneoId: string }): JSX.Element | null {
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => { setAhora(Date.now()); const t = setInterval(() => setAhora(Date.now()), 30_000); return () => clearInterval(t); }, [vista]);
  const lista = vista.jornadas.flatMap((j) => j.partidos).flatMap((p) => { const a = alertaSinEditor(p, ahora); return a ? [{ p, a }] : []; });
  if (lista.length === 0) return null;
  return (
    <div data-testid="sin-editor">
      <Aviso tono="aviso" titulo="Partidos sin editor asignado">
        <ul>
          {lista.map(({ p, a }) => (
            <li key={p.id}>{p.local.nombre} – {p.visitante.nombre} (jornada {p.jornada}): {a === "vencido" ? "la fecha de inicio ya pasó" : "se juega en las próximas 48 horas"} ({p.fecha!.split("-").reverse().join("/")}{p.hora ? `, ${p.hora.slice(0, 5)}` : ""}).</li>
          ))}
        </ul>
        <a href={`#/torneos/${torneoId}/calendario`}>Asignar editor en el calendario</a>
      </Aviso>
    </div>
  );
}
