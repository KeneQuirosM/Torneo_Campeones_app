import { useState } from "preact/hooks";
import type { ComponentChildren, JSX } from "preact";
import type { FichaTorneo } from "@torneo/client";
import { Aviso, AreaTexto, Boton, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { ir, mensaje, useCarga } from "../comun.ts";
import { CodigoQr } from "../publico/codigo-qr.tsx";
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
      <div class="tc-meta" style={{ marginBottom: "12px" }}><span>Temporada {t.temporada}</span><span>{textoVueltas(t.vueltas)}</span><Chip tono={t.estado === "publicado" ? "ok" : undefined}>{t.estado === "publicado" ? "Publicado" : "Borrador"}</Chip><Chip tono="ok">{f.rol_efectivo === "dueno" ? "Su rol: dueño" : "Su rol: organizador"}</Chip></div>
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

export function Resumen({ ficha, token, alPerder, recargar }: PropsSeccion & { ficha: FichaTorneo; recargar: () => void }): JSX.Element {
  const t = ficha.torneo, r = ficha.reglamento, publicado = t.estado === "publicado";
  const [motivo, setMotivo] = useState("");
  const [despub, setDespub] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const cambiar = async (publicar: boolean): Promise<void> => {
    setErr(null); setOcupado(true);
    try { await api.publicarTorneo(token, t.id, publicar, publicar ? undefined : motivo.trim()); setDespub(false); setMotivo(""); recargar(); }
    catch (e) { if (!alPerder(e)) setErr(mensaje(e)); } finally { setOcupado(false); }
  };
  return (
    <>
      <section class="tc-tarjeta" aria-labelledby="t-ficha">
        <h2 id="t-ficha">Ficha del torneo</h2>
        {t.descripcion ? <p>{t.descripcion}</p> : <p class="tc-ayuda">Sin descripción.</p>}
        <div class="tc-fila"><span>Tipo</span><strong>Liga</strong></div>
        <div class="tc-fila"><span>Estado</span><Chip tono={publicado ? "ok" : undefined}>{publicado ? "Publicado" : "Borrador"}</Chip></div>
        <div class="tc-fila"><span>Equipos inscritos</span><strong data-testid="conteo-equipos">{ficha.equipos} de {ficha.cupo}</strong></div>
        <div class="tc-fila"><span>Reglamento vigente</span><strong>Versión {r.version}</strong></div>
      </section>
      <section class="tc-tarjeta" aria-labelledby="t-pub">
        <h2 id="t-pub">Publicación</h2>
        {err ? <Aviso tono="error" alerta>{err}</Aviso> : null}
        {publicado ? (
          <>
            <p>El torneo es visible sin iniciar sesión. Solo se muestran las jornadas publicadas, sus resultados oficiales y la clasificación; nunca jugadores, eventos ni datos de contacto.</p>
            <p><a href={`#/publico/${t.id}`} data-testid="enlace-publico">Ver la página pública</a></p>
            <p>Comparta este código para abrir la página pública. No cambia aunque se renombre el torneo.</p>
            <CodigoQr id={t.id} nombre={t.nombre} />
            {despub ? (
              <>
                <AreaTexto id="motivo-despub" etiqueta="Motivo de la despublicación" valor={motivo} alCambiar={setMotivo} maxLength={200} />
                <Boton disabled={ocupado || motivo.trim().length === 0} onClick={() => { void cambiar(false); }}>Confirmar despublicación</Boton>
                {" "}<Boton variante="contorno" onClick={() => { setDespub(false); setMotivo(""); }}>Cancelar</Boton>
              </>
            ) : <Boton variante="contorno" onClick={() => setDespub(true)}>Despublicar torneo</Boton>}
          </>
        ) : (
          <>
            <p>Al publicar el torneo, cualquier persona podrá ver su nombre, los equipos, las jornadas que usted publique, los resultados oficiales y la clasificación. No se publican jugadores, eventos, correos ni invitaciones. Las jornadas siguen en borrador hasta que las publique en «Calendario».</p>
            <Boton disabled={ocupado} onClick={() => { void cambiar(true); }}>Publicar torneo</Boton>
          </>
        )}
      </section>
      <Aviso tono="info" titulo="Alcance de esta etapa">Cierre de jornada o torneo, resolución manual de empates y estadísticas de jugadores no están habilitados todavía: no tienen contrato aprobado.</Aviso>
    </>
  );
}
