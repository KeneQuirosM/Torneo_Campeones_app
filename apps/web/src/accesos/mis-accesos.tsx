import type { JSX } from "preact";
import type { MisAccesos as Datos } from "@torneo/client";
import { Aviso, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { useCarga } from "../comun.ts";
import { NOMBRE_ROL, fecha } from "./comun.tsx";

/** Lo que la propia cuenta puede hacer: roles de la plataforma y accesos por torneo (editor, delegado, organizador). */
export function MisAccesos({ token, alPerder }: { token: string; alPerder: (e: unknown) => boolean }): JSX.Element {
  const [r, reintentar] = useCarga<Datos>(() => api.misAccesos(token), alPerder);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando sus accesos…" />;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado} alReintentar={reintentar} />;
  const d = r.datos;
  return (
    <section class="tc-tarjeta" aria-labelledby="t-mis-accesos">
      <h2 id="t-mis-accesos">Mis accesos</h2>
      {d.globales.length === 0 && d.por_torneo.length === 0 ? <Aviso tono="info">Su cuenta no tiene accesos vigentes (equivale al público).</Aviso> : null}
      <ul class="tc-lista" aria-label="Accesos vigentes">
        {d.globales.map((g) => <li key={g.rol} data-testid="mi-acceso"><Chip tono="ok">{NOMBRE_ROL[g.rol]}</Chip> en toda la plataforma · desde {fecha(g.desde)}</li>)}
        {d.por_torneo.map((t) => <li key={`${t.rol}-${t.torneo_id}`} data-testid="mi-acceso"><Chip tono="ok">{NOMBRE_ROL[t.rol]}</Chip> en «{t.torneo}» ({t.temporada}){t.equipo ? ` · equipo ${t.equipo}` : ""}</li>)}
      </ul>
      {d.por_torneo.some((t) => t.rol === "editor" || t.rol === "delegado") ? <p class="tc-ayuda">Como editor o delegado todavía no tiene operaciones disponibles: las acciones deportivas llegan en módulos posteriores y están denegadas por defecto.</p> : null}
    </section>
  );
}
