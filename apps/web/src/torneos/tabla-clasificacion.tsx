import type { JSX } from "preact";
import type { EquipoPublico } from "@torneo/client";
import { Chip, InsigniaEquipo } from "@torneo/ui";

export interface FilaTabla { posicion: number; equipo: EquipoPublico; pj: number; g: number; e: number; p: number; gf: number; gc: number; dg: number; pts: number; wo: number; empate_sin_resolver: boolean }

/** Tabla de posiciones compartida por la vista administrativa y la pública (solo recibe campos de la lista blanca pública). */
export function TablaClasificacion({ filas }: { filas: FilaTabla[] }): JSX.Element {
  return (
        <div style={{ overflowX: "auto" }} tabIndex={0} role="region" aria-label="Tabla de clasificación, desplazable">
          <table class="tc-tabla" data-testid="tabla-clasificacion">
            <caption>Posiciones calculadas con los marcadores oficiales</caption>
            <thead>
              <tr>
                <th scope="col"><abbr title="Posición">Pos.</abbr></th><th scope="col">Equipo</th>
                <th scope="col"><abbr title="Partidos jugados">PJ</abbr></th><th scope="col"><abbr title="Ganados">G</abbr></th>
                <th scope="col"><abbr title="Empatados">E</abbr></th><th scope="col"><abbr title="Perdidos">P</abbr></th>
                <th scope="col"><abbr title="Goles a favor">GF</abbr></th><th scope="col"><abbr title="Goles en contra">GC</abbr></th>
                <th scope="col"><abbr title="Diferencia de goles">DG</abbr></th><th scope="col"><abbr title="Puntos">Pts</abbr></th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.equipo.abreviatura} data-testid="fila-clasificacion">
                  <th scope="row">{f.posicion}{f.empate_sin_resolver ? <span title="Empate sin resolver"> =</span> : null}</th>
                  <td>
                    <InsigniaEquipo abreviatura={f.equipo.abreviatura} principal={f.equipo.color_principal} secundario={f.equipo.color_secundario} /> {f.equipo.nombre}
                    {f.wo > 0 ? <> <Chip tono="error">{f.wo} W.O.</Chip></> : null}
                  </td>
                  <td>{f.pj}</td><td>{f.g}</td><td>{f.e}</td><td>{f.p}</td><td>{f.gf}</td><td>{f.gc}</td><td>{f.dg}</td><td><strong>{f.pts}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
  );
}
