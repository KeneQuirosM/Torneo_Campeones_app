import type { ComponentChildren, JSX } from "preact";
import type { FichaTorneo } from "@torneo/client";
import { Aviso, Boton, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { ir, useCarga } from "../comun.ts";
import { textoVueltas } from "./listado.tsx";
import type { PropsSeccion } from "./seccion.tsx";

/** Marco común de un torneo: carga la ficha, muestra el encabezado y la navegación por secciones. */
export function Marco(p: PropsSeccion & { id: string; seccion: string; children: (ficha: FichaTorneo, recargar: () => void) => ComponentChildren }): JSX.Element {
  const [r, recargar] = useCarga<FichaTorneo>(() => api.obtenerTorneo(p.token, p.id), p.alPerder, [p.id]);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando el torneo…" />;
  if (r.estado === "denegado") return <><EstadoVista estado="denegado" mensaje="No tiene permiso para ver este torneo, o no existe." /><Boton variante="contorno" onClick={() => ir("torneos")}>Volver a torneos</Boton></>;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado} alReintentar={recargar} />;
  const f = r.datos, t = f.torneo, base = `#/torneos/${t.id}`;
  const enlace = (clave: string, ruta: string, texto: string): JSX.Element => <li><a href={ruta} aria-current={p.seccion === clave ? "page" : undefined}>{texto}</a></li>;
  return (
    <>
      <p><a href="#/torneos">← Todos los torneos</a></p>
      <h2>{t.nombre}</h2>
      <div class="tc-meta" style={{ marginBottom: "12px" }}><span>Temporada {t.temporada}</span><span>{textoVueltas(t.vueltas)}</span><Chip>Borrador</Chip><Chip tono="ok">{f.rol_efectivo === "dueno" ? "Su rol: dueño" : "Su rol: organizador"}</Chip></div>
      <nav aria-label="Secciones del torneo">
        <ul class="tc-nav">
          {enlace("resumen", base, "Resumen")}
          {enlace("reglamento", `${base}/reglamento`, "Reglamento")}
          {enlace("equipos", `${base}/equipos`, "Equipos")}
          {enlace("calendario", `${base}/calendario`, "Calendario")}
          {enlace("resultados", `${base}/resultados`, "Resultados")}
          {enlace("clasificacion", `${base}/clasificacion`, "Clasificación")}
          {enlace("plantillas", `${base}/plantillas`, "Plantillas")}
          {f.acciones.gestionar_organizadores ? enlace("organizadores", `${base}/organizadores`, "Organizadores") : null}
          {enlace("accesos", `${base}/accesos`, "Accesos")}
        </ul>
      </nav>
      {p.children(f, recargar)}
    </>
  );
}

const NOMBRE_CRITERIO: Record<string, string> = {
  puntos: "Puntos", diferencia_goles: "Diferencia de goles", goles_favor: "Goles a favor", enfrentamiento_directo: "Enfrentamiento directo", resolucion_manual: "Resolución manual",
};
export const nombreCriterio = (c: string): string => NOMBRE_CRITERIO[c] ?? c;

export function Resumen({ ficha }: { ficha: FichaTorneo }): JSX.Element {
  const t = ficha.torneo, r = ficha.reglamento;
  return (
    <>
      <section class="tc-tarjeta" aria-labelledby="t-ficha">
        <h2 id="t-ficha">Ficha del torneo</h2>
        {t.descripcion ? <p>{t.descripcion}</p> : <p class="tc-ayuda">Sin descripción.</p>}
        <div class="tc-fila"><span>Tipo</span><strong>Liga</strong></div>
        <div class="tc-fila"><span>Estado</span><Chip>Borrador</Chip></div>
        <div class="tc-fila"><span>Equipos inscritos</span><strong data-testid="conteo-equipos">{ficha.equipos} de {ficha.cupo}</strong></div>
        <div class="tc-fila"><span>Reglamento vigente</span><strong>Versión {r.version}</strong></div>
      </section>
      <Aviso tono="info" titulo="Alcance de esta etapa">El torneo está en borrador. Puede generar y publicar el calendario por jornada; los resultados, las estadísticas y la publicación pública llegarán en módulos posteriores.</Aviso>
    </>
  );
}
