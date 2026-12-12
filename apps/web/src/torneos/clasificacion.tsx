import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type FichaTorneo, type VistaClasificacion } from "@torneo/client";
import { Aviso, Chip, EstadoVista, InsigniaEquipo } from "@torneo/ui";
import { api } from "../api.ts";
import type { PropsSeccion } from "./seccion.tsx";

const NOMBRE_CRITERIO: Record<string, string> = {
  puntos: "Puntos", diferencia_goles: "Diferencia de goles", goles_favor: "Goles a favor", enfrentamiento_directo: "Enfrentamiento directo", resolucion_manual: "Resolución manual",
};

/** Clasificación calculada en BD desde los marcadores oficiales (3/1/0; W.O. 3-0; doble W.O. 0 pts). */
export function Clasificacion({ token, alPerder, ficha }: PropsSeccion & { ficha: FichaTorneo }): JSX.Element {
  const torneoId = ficha.torneo.id;
  const [vista, setVista] = useState<VistaClasificacion | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando");
  const [hasta, setHasta] = useState<number | null>(null);
  const [n, setN] = useState(0);
  const recargar = (): void => setN((x) => x + 1);

  useEffect(() => {
    let vivo = true;
    api.obtenerClasificacion(token, torneoId, hasta ?? undefined)
      .then((v) => { if (!vivo) return; setVista(v); setEstado("ok"); })
      .catch((e: unknown) => {
        if (!vivo || alPerder(e)) return;
        setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : "error");
      });
    return () => { vivo = false; };
  }, [torneoId, hasta, n]);

  if (estado === "cargando" && !vista) return <EstadoVista estado="cargando" mensaje="Calculando la clasificación…" />;
  if (estado !== "ok" || !vista) return <EstadoVista estado={estado === "ok" || estado === "cargando" ? "error" : estado} alReintentar={recargar} />;
  if (!vista.calendario) return <Aviso tono="info" titulo="Sin calendario">Este torneo todavía no tiene calendario. La clasificación aparece cuando haya partidos finalizados.</Aviso>;
  const pr = vista.progreso;
  const sinResolver = vista.filas.some((f) => f.empate_sin_resolver);

  return (
    <>
      {pr ? (
        <section class="tc-tarjeta" aria-labelledby="t-prog">
          <h2 id="t-prog">Avance del torneo</h2>
          <p class="tc-meta" data-testid="progreso-clasificacion">
            <Chip tono="ok">{pr.partidos_jugados} de {pr.partidos_total} partidos jugados</Chip>
            <Chip>{pr.partidos_pendientes} pendientes</Chip>
            <Chip tono={pr.suspendidos > 0 ? "aviso" : undefined}>{pr.suspendidos} suspendidos</Chip>
            <Chip tono={pr.liga_completa ? "ok" : undefined}>{pr.jornadas_completas} de {pr.jornadas_total} jornadas completas</Chip>
          </p>
          <ul class="tc-meta" aria-label="Estado por jornada" data-testid="progreso-jornadas" style={{ listStyle: "none", padding: 0 }}>
            {pr.jornadas.map((j) => (
              <li key={j.numero}><Chip tono={j.completa ? "ok" : undefined}>Jornada {j.numero}: {j.jugados}/{j.total}{j.completa ? " · completa" : ""}</Chip></li>
            ))}
          </ul>
          {pr.suspendidos > 0 ? <Aviso tono="info">Los partidos suspendidos no suman a la tabla mientras no se reanuden y finalicen.</Aviso> : null}
        </section>
      ) : null}
      <section class="tc-tarjeta" aria-labelledby="t-clas">
        <h2 id="t-clas">Clasificación{vista.hasta_jornada ? ` hasta la jornada ${vista.hasta_jornada}` : ""}</h2>
        {pr && pr.jornadas_total > 1 ? (
          <div class="tc-campo">
            <label for="sel-hasta">Ver hasta la jornada</label>
            <select id="sel-hasta" class="tc-entrada" value={hasta === null ? "" : String(hasta)} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; setHasta(v === "" ? null : Number(v)); }}>
              <option value="">Todas</option>
              {pr.jornadas.map((j) => <option key={j.numero} value={String(j.numero)}>Jornada {j.numero}</option>)}
            </select>
          </div>
        ) : null}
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
              {vista.filas.map((f) => (
                <tr key={f.equipo.id} data-testid="fila-clasificacion">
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
        {sinResolver ? (
          <Aviso tono="aviso" titulo="Empate sin resolver">Los equipos marcados con «=» comparten posición: los criterios del reglamento no los separan. Se muestran en orden alfabético, que no es una ventaja. La resolución manual aún no está habilitada.</Aviso>
        ) : null}
        {vista.criterios ? <p class="tc-ayuda">Desempates: {vista.criterios.map((c) => NOMBRE_CRITERIO[c] ?? c).join(" → ")}.</p> : null}
      </section>
    </>
  );
}
