import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { EstadoPartido, PartidoPublico, VistaClasificacionPublica, VistaTorneoPublico } from "@torneo/client";
import { ErrorApi } from "@torneo/client";
import { Aviso, Boton, Chip, EstadoVista, InsigniaEquipo } from "@torneo/ui";
import { api } from "../api.ts";
import { useCarga } from "../comun.ts";
import { CodigoQr, enlaceTorneo } from "./codigo-qr.tsx";
import { conCopia, conservarSolo, olvidarTorneo } from "./copias.ts";
import { TablaClasificacion } from "../torneos/tabla-clasificacion.tsx";

// 5F público mínimo: consulta SIN sesión de torneos publicados. Solo se muestra lo que la base entrega por sus contratos públicos de lista blanca
// (torneo y jornadas publicados, resultados oficiales). Esta vista no conoce jugadores, eventos, editores ni correos.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sinPerder = (): boolean => false;
const hora = (iso: string): string => new Date(iso).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Costa_Rica" });
const fechaCorta = (f: string | null): string => (f ? new Date(`${f}T12:00:00`).toLocaleDateString("es-CR", { weekday: "short", day: "numeric", month: "short" }) : "Fecha por definir");
const ETIQUETA: Record<EstadoPartido, string> = { programado: "Programado", en_juego: "En juego", suspendido: "Suspendido", finalizado: "Finalizado", wo: "W.O." };
const TONO: Record<EstadoPartido, "ok" | "aviso" | "error" | undefined> = { programado: undefined, en_juego: "ok", suspendido: "aviso", finalizado: "ok", wo: "error" };

/** RF-PUB-06: copia guardada, con su hora y aviso de que puede estar desactualizada. */
function AvisoCopia({ generado, alReintentar }: { generado: string; alReintentar: () => void }): JSX.Element {
  // Con red débil el evento «online» puede llegar antes de que el servidor responda: se sondea y solo se recarga la vista cuando contesta (sin parpadeos).
  useEffect(() => {
    let vivo = true, t: ReturnType<typeof setTimeout>;
    const sondear = async (): Promise<void> => {
      clearTimeout(t);
      const hay = navigator.onLine && await api.publicoTorneos().then(() => true, () => false);
      if (!vivo) return;
      if (hay) alReintentar(); else { clearTimeout(t); t = setTimeout(() => { void sondear(); }, 10_000); }
    };
    const alVolver = (): void => { void sondear(); };
    t = setTimeout(alVolver, 1500);
    window.addEventListener("online", alVolver);
    return () => { vivo = false; clearTimeout(t); window.removeEventListener("online", alVolver); };
  }, []);
  return (
    <div data-testid="aviso-copia">
      <Aviso tono="aviso" titulo="Sin conexión">
        Se muestra la última versión guardada en este dispositivo ({new Date(generado).toLocaleDateString("es-CR", { day: "numeric", month: "short", timeZone: "America/Costa_Rica" })}, {hora(generado)}). Puede estar desactualizada.
        <p><Boton variante="contorno" onClick={alReintentar}>Reintentar</Boton></p>
      </Aviso>
    </div>
  );
}

/** Enrutador público: #/publico (lista), #/publico/<id> (clasificación), #/publico/<id>/calendario (jornadas y resultados). */
export function SeccionPublica({ ruta }: { ruta: string }): JSX.Element {
  const [, id, sub] = ruta.split("/");
  const vista = id === undefined || id === "" ? <Lista /> : id === "privacidad" && sub === undefined ? <Privacidad />
    : !UUID.test(id) || (sub !== undefined && sub !== "calendario") ? <NoEncontrado /> : <Torneo id={id} seccion={sub === "calendario" ? "calendario" : "clasificacion"} />;
  return <>{vista}<footer><p class="tc-ayuda"><a href="#/publico/privacidad">Aviso de privacidad</a></p></footer></>;
}

/** RF-PUB-08: solo describe lo que la aplicación hace hoy. El texto legal lo aporta el responsable (PEND-JUR) y no se inventa aquí. */
function Privacidad(): JSX.Element {
  return (
    <>
      <p><a href="#/publico">← Torneos publicados</a></p>
      <h2>Aviso de privacidad</h2>
      <Aviso tono="aviso" titulo="Texto provisional">El aviso definitivo está pendiente de redacción y validación por la persona responsable de la organización.</Aviso>
      <ul>
        <li>Estas páginas se consultan sin crear una cuenta.</li>
        <li>Muestran torneos, equipos, jornadas publicadas, resultados oficiales y clasificación. No muestran nombres de jugadores ni correos.</li>
        <li>Este dispositivo guarda hasta 7 días la última versión que usted visitó, para consultarla sin conexión. Puede borrarla desde los ajustes del navegador.</li>
      </ul>
    </>
  );
}

function NoEncontrado(): JSX.Element {
  return (
    <>
      <Aviso tono="aviso" titulo="Torneo no encontrado" encabezado>El torneo no existe o todavía no está publicado.</Aviso>
      <p><a href="#/publico">Ver torneos publicados</a></p>
    </>
  );
}

function Lista(): JSX.Element {
  const [r, recargar] = useCarga(() => conCopia("lista", () => api.publicoTorneos()).then((x) => { if (!x.copia) void conservarSolo(x.datos.items.map((t) => t.id)); return x; }), sinPerder);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando los torneos…" />;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado === "denegado" ? "error" : r.estado} alReintentar={recargar} />;
  const items = r.datos.datos.items;
  return (
    <>
      {r.datos.copia ? <AvisoCopia generado={r.datos.datos.generado_en} alReintentar={recargar} /> : null}
      <p>Consulte resultados y clasificación sin iniciar sesión.</p>
      <p class="tc-ayuda" data-testid="actualizado">Actualizado a las {hora(r.datos.datos.generado_en)}</p>
      {items.length === 0 ? (
        <Aviso tono="info" titulo="Aún no hay torneos publicados">Cuando una organización publique un torneo, aparecerá aquí.</Aviso>
      ) : (
        <ul class="tc-lista" aria-label="Torneos publicados" data-testid="lista-publica">
          {items.map((t) => (
            <li key={t.id} class="tc-tarjeta">
              <h2><a href={`#/publico/${t.id}`}>{t.nombre}</a></h2>
              <p class="tc-meta"><span>Temporada {t.temporada}</span><span>{t.vueltas === 2 ? "Ida y vuelta" : "Una vuelta"}</span><span>{t.equipos} equipos</span><span>{t.jornadas_publicadas} jornadas publicadas</span></p>
              {t.descripcion ? <p>{t.descripcion}</p> : null}
            </li>
          ))}
        </ul>
      )}
      <p class="tc-ayuda"><a href="#/ingresar">Acceso para organizadores</a> · <a href="#/instalar">Instalar la aplicación</a></p>
    </>
  );
}

function Torneo({ id, seccion }: { id: string; seccion: "clasificacion" | "calendario" }): JSX.Element {
  const [r, setR] = useState<{ estado: "cargando" | "error" | "sin_conexion" | "no_encontrado" } | { estado: "ok"; datos: VistaTorneoPublico; copia: boolean }>({ estado: "cargando" });
  const [n, setN] = useState(0);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    let vivo = true;
    setR({ estado: "cargando" });
    conCopia(`torneo:${id}`, () => api.publicoTorneo(id))
      .then((x) => { if (vivo) setR({ estado: "ok", ...x }); })
      .catch((e: unknown) => { if (e instanceof ErrorApi && e.codigo === "no_encontrado") void olvidarTorneo(id); if (vivo) setR({ estado: e instanceof ErrorApi && e.codigo === "no_encontrado" ? "no_encontrado" : e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error" }); });
    return () => { vivo = false; };
  }, [id, n]);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando el torneo…" />;
  if (r.estado === "no_encontrado") return <NoEncontrado />;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado} alReintentar={() => setN((x) => x + 1)} />;
  const t = r.datos.torneo, base = `#/publico/${id}`;
  const compartir = async (): Promise<void> => {
    const url = enlaceTorneo(id);
    try {
      if (typeof navigator.share === "function") { await navigator.share({ title: t.nombre, url }); return; }
      await navigator.clipboard.writeText(url); setCopiado(true);
    } catch { /* el usuario canceló o el navegador no lo permite */ }
  };
  return (
    <>
      <p><a href="#/publico">← Torneos publicados</a></p>
      <h2>{t.nombre}</h2>
      {r.copia ? <AvisoCopia generado={r.datos.generado_en} alReintentar={() => setN((x) => x + 1)} /> : null}
      <p class="tc-meta"><span>Temporada {t.temporada}</span><span>{t.vueltas === 2 ? "Ida y vuelta" : "Una vuelta"}</span></p>
      {t.descripcion ? <p>{t.descripcion}</p> : null}
      <p class="tc-meta">
        <Boton variante="contorno" onClick={() => { void compartir(); }}>Compartir enlace</Boton>
        <span role="status" aria-live="polite">{copiado ? "Enlace copiado." : ""}</span>
      </p>
      <details><summary>Código QR</summary><CodigoQr id={id} nombre={t.nombre} /></details>
      <p class="tc-ayuda" data-testid="actualizado">Actualizado a las {hora(r.datos.generado_en)}</p>
      <nav aria-label="Secciones del torneo">
        <ul class="tc-nav">
          <li><a href={base} aria-current={seccion === "clasificacion" ? "page" : undefined}>Clasificación</a></li>
          <li><a href={`${base}/calendario`} aria-current={seccion === "calendario" ? "page" : undefined}>Calendario y resultados</a></li>
        </ul>
      </nav>
      {seccion === "clasificacion" ? <ClasificacionPublica id={id} /> : <Calendario vista={r.datos} />}
    </>
  );
}

function ClasificacionPublica({ id }: { id: string }): JSX.Element {
  const [hasta, setHasta] = useState<number | null>(null);
  const [vista, setVista] = useState<VistaClasificacionPublica | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion">("cargando");
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    conCopia(`clas:${id}:${hasta ?? "todas"}`, () => api.publicoClasificacion(id, hasta ?? undefined))
      .then(({ datos: v }) => { if (vivo) { setVista(v); setEstado("ok"); } })
      .catch((e: unknown) => { if (vivo) setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error"); });
    return () => { vivo = false; };
  }, [id, hasta, n]);
  if (estado === "cargando" && !vista) return <EstadoVista estado="cargando" mensaje="Calculando la clasificación…" />;
  if (estado !== "ok" || !vista) return <EstadoVista estado={estado === "ok" || estado === "cargando" ? "error" : estado} alReintentar={() => setN((x) => x + 1)} />;
  const pr = vista.progreso;
  const sinJornadas = !vista.calendario || !pr || pr.jornadas_total === 0;
  return (
    <section class="tc-tarjeta" aria-labelledby="t-clas-pub">
      <h2 id="t-clas-pub">Clasificación{vista.hasta_jornada ? ` hasta la jornada ${vista.hasta_jornada}` : ""}</h2>
      {sinJornadas ? (
        <Aviso tono="info" titulo="Sin jornadas publicadas">La clasificación aparecerá cuando se publique la primera jornada con resultados.</Aviso>
      ) : (
        <>
          <p class="tc-meta" data-testid="avance-publico">
            <Chip tono="ok">{pr.partidos_jugados} de {pr.partidos_total} partidos jugados</Chip>
            <Chip>{pr.partidos_pendientes} pendientes</Chip>
            <Chip tono={pr.suspendidos > 0 ? "aviso" : undefined}>{pr.suspendidos} suspendidos</Chip>
            <Chip tono={pr.liga_completa ? "ok" : undefined}>{pr.jornadas_completas} de {pr.jornadas_total} jornadas completas</Chip>
          </p>
          {pr.jornadas_total > 1 ? (
            <div class="tc-campo">
              <label for="sel-hasta-pub">Ver hasta la jornada</label>
              <select id="sel-hasta-pub" class="tc-entrada" value={hasta === null ? "" : String(hasta)} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; setHasta(v === "" ? null : Number(v)); }}>
                <option value="">Todas</option>
                {pr.jornadas.map((j) => <option key={j.numero} value={String(j.numero)}>Jornada {j.numero}</option>)}
              </select>
            </div>
          ) : null}
          <TablaClasificacion filas={vista.filas} />
          {vista.filas.some((f) => f.empate_sin_resolver) ? (
            <Aviso tono="aviso" titulo="Empate sin resolver">Los equipos marcados con «=» comparten posición: los criterios del reglamento no los separan. Se muestran en orden alfabético, que no es una ventaja.</Aviso>
          ) : null}
          <p class="tc-ayuda" data-testid="reglas-provisionales">Reglas provisionales: el desempate por enfrentamiento directo y que los partidos suspendidos no sumen a la tabla están pendientes de confirmación por la organización.</p>
        </>
      )}
    </section>
  );
}

function FilaPartido({ p }: { p: PartidoPublico }): JSX.Element {
  const marcador = p.goles_local === null || p.goles_visitante === null ? "—" : `${p.goles_local} – ${p.goles_visitante}`;
  return (
    <li class="tc-tarjeta" data-testid="partido-publico">
      <div class="tc-equipo"><InsigniaEquipo abreviatura={p.local.abreviatura} principal={p.local.color_principal} secundario={p.local.color_secundario} /><span class="tc-equipo__nombre">{p.local.nombre}</span></div>
      <div class="tc-equipo"><InsigniaEquipo abreviatura={p.visitante.abreviatura} principal={p.visitante.color_principal} secundario={p.visitante.color_secundario} /><span class="tc-equipo__nombre">{p.visitante.nombre}</span></div>
      <p class="tc-meta">
        <strong data-testid="marcador-publico" aria-label={marcador === "—" ? "Sin marcador oficial" : `Marcador ${marcador}`}>{marcador}</strong>
        <Chip tono={TONO[p.estado]}>{ETIQUETA[p.estado]}{p.wo_tipo === "doble" ? " (doble)" : ""}</Chip>
        <span>{fechaCorta(p.fecha)}{p.hora ? ` · ${p.hora}` : ""}</span>{p.sede ? <span>{p.sede}</span> : null}
      </p>
    </li>
  );
}

function Calendario({ vista }: { vista: VistaTorneoPublico }): JSX.Element {
  if (vista.jornadas.length === 0) return <Aviso tono="info" titulo="Sin jornadas publicadas">El calendario aparecerá cuando la organización publique la primera jornada.</Aviso>;
  return (
    <>
      {vista.jornadas.map((j) => (
        <section key={j.numero} class="tc-jornada" aria-labelledby={`jp-${j.numero}`}>
          <h2 id={`jp-${j.numero}`}>Jornada {j.numero}{vista.jornadas.some((x) => x.vuelta === 2) ? ` · Vuelta ${j.vuelta}` : ""}</h2>
          <ul class="tc-lista" aria-label={`Partidos de la jornada ${j.numero}`}>{j.partidos.map((p, i) => <FilaPartido key={i} p={p} />)}</ul>
        </section>
      ))}
    </>
  );
}
