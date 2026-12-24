import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { VistaIncidencias, VistaResultados } from "@torneo/client";
import { Aviso, Chip } from "@torneo/ui";
import { api } from "../api.ts";
import { MOTIVOS } from "./motivos.ts";

// OFF-20 / RF-ADM-04 (b): el organizador ve QUÉ operaciones recibidas quedaron en conflicto o rechazadas, sin el contenido de la captura. Solo consulta:
// ninguna acción las publica ni las recupera; el resultado se corrige por la vía normal del partido.
const OPERACION: Record<string, string> = { iniciar: "Iniciar", marcador: "Marcador", registrar: "Evento", suspender: "Suspender", reanudar: "Reanudar", finalizar: "Finalizar" };
const cuando = (iso: string): string => new Date(iso).toLocaleString("es-CR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Costa_Rica" });

export function Incidencias({ token, torneoId, vista, alPerder }: { token: string; torneoId: string; vista: VistaResultados; alPerder: (e: unknown) => boolean }): JSX.Element | null {
  const [r, setR] = useState<VistaIncidencias | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    api.listarIncidenciasSinConexion(token, torneoId).then((v) => { if (vivo) { setR(v); setError(false); } }).catch((e: unknown) => { if (vivo && !alPerder(e)) setError(true); });
    return () => { vivo = false; };
  }, [torneoId, vista]);
  if (error) return <Aviso tono="error">No pudimos consultar las incidencias de sincronización.</Aviso>;
  if (!r || r.items.length === 0) return null;
  const partidos = new Map(vista.jornadas.flatMap((j) => j.partidos.map((p) => [p.id, `${p.local.nombre} – ${p.visitante.nombre} (jornada ${j.numero})`] as const)));
  const total = r.resumen.en_conflicto + r.resumen.rechazadas;
  return (
    <section class="tc-tarjeta" aria-labelledby="t-inc" data-testid="incidencias">
      <h2 id="t-inc">Incidencias de sincronización</h2>
      <p class="tc-meta"><Chip tono="aviso">En conflicto: {r.resumen.en_conflicto}</Chip><Chip tono="error">Rechazadas: {r.resumen.rechazadas}</Chip></p>
      <p class="tc-ayuda">Operaciones enviadas por editores que trabajaron sin conexión y que no se aplicaron al recibirse. Si falta un dato, corrija el partido por la vía habitual.</p>
      <details>
        <summary>Ver detalle</summary>
        <ul class="tc-lista" aria-label="Incidencias">
          {r.items.map((i) => (
            <li key={i.id} data-testid="incidencia">
              <strong>{OPERACION[i.operacion] ?? i.operacion}</strong> · {i.estado === "en_conflicto" ? "En conflicto" : "Rechazada"} · {cuando(i.creado_en)}
              <br />{partidos.get(i.partido_id) ?? "Partido de un calendario anterior"}
              <br /><span class="tc-ayuda">Editor: {i.editor ?? "—"} · {MOTIVOS[i.codigo] ?? "El servidor no pudo aplicar esta operación."}</span>
            </li>
          ))}
        </ul>
        {total > r.items.length ? <p class="tc-ayuda">Se muestran las {r.items.length} más recientes de {total}.</p> : null}
      </details>
    </section>
  );
}
