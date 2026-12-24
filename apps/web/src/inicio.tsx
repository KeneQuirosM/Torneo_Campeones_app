import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { MiPartido, MiPlantilla, MisAccesos, PartidoAdministrado } from "@torneo/client";
import { alertaSinEditor, compararPorFecha } from "@torneo/domain";
import { Aviso, Chip } from "@torneo/ui";
import { api } from "./api.ts";
import { useCarga } from "./comun.ts";
import { EstadoDispositivo } from "./torneos/mis-partidos.tsx";

// RF-ADM-01: inicio adaptado a cada rol. Solo compone consultas que ya filtra PostgreSQL por rol y torneo; no amplía lo que cada quien puede ver.
const MAX = 3, MAX_TORNEOS = 6;
type Props = { token: string; alPerder: (e: unknown) => boolean };
const cuando = (p: { fecha: string | null; hora: string | null }): string => (p.fecha ? `${p.fecha.split("-").reverse().join("/")}${p.hora ? `, ${p.hora.slice(0, 5)}` : ""}` : "Fecha por definir");
const porJugar = (p: { estado: string }): boolean => ["programado", "en_juego", "suspendido"].includes(p.estado);
const FalloSeccion = ({ reintentar }: { reintentar: () => void }): JSX.Element => <p role="alert">No pudimos cargar esta sección. <button type="button" class="tc-btn tc-btn--contorno" onClick={reintentar}>Reintentar</button></p>;

export function InicioPersonal(p: Props): JSX.Element | null {
  const [r, reintentar] = useCarga<MisAccesos>(() => api.misAccesos(p.token), p.alPerder);
  if (r.estado === "cargando") return null;
  if (r.estado !== "ok") return <FalloSeccion reintentar={reintentar} />;
  const tiene = (rol: string): boolean => r.datos.por_torneo.some((t) => t.rol === rol);
  return <>{tiene("editor") ? <InicioEditor {...p} /> : null}{tiene("delegado") ? <InicioDelegado {...p} /> : null}</>;
}

function InicioEditor({ token, alPerder }: Props): JSX.Element {
  const [r, reintentar] = useCarga<{ items: MiPartido[] }>(() => api.misPartidos(token), alPerder);
  const items = r.estado === "ok" ? r.datos.items.filter((i) => porJugar(i.partido)).sort((a, b) => compararPorFecha(a.partido, b.partido)) : [];
  return (
    <section class="tc-tarjeta" aria-labelledby="t-ini-editor" data-testid="inicio-editor">
      <h2 id="t-ini-editor">Próximos partidos por capturar</h2>
      {r.estado === "cargando" ? <p role="status">Cargando…</p> : r.estado !== "ok" ? <FalloSeccion reintentar={reintentar} /> : items.length === 0 ? <p>No tiene partidos asignados pendientes de jugar.</p> : (
        <ul class="tc-lista">
          {items.slice(0, MAX).map((i) => <li key={i.partido.id}><strong>{i.partido.local.nombre} – {i.partido.visitante.nombre}</strong><br />{cuando(i.partido)} · {i.torneo.nombre}<EstadoDispositivo partido={i.partido} /></li>)}
        </ul>
      )}
      {items.length > MAX ? <p class="tc-ayuda">Y {items.length - MAX} más.</p> : null}
      <p><a href="#/mis-partidos">Mis partidos (editor)</a> · <a href="#/captura">Trabajo sin conexión</a></p>
    </section>
  );
}

function InicioDelegado({ token, alPerder }: Props): JSX.Element {
  const [r, reintentar] = useCarga<{ items: MiPlantilla[] }>(() => api.misPlantillas(token), alPerder);
  return (
    <section class="tc-tarjeta" aria-labelledby="t-ini-del" data-testid="inicio-delegado">
      <h2 id="t-ini-del">Su equipo</h2>
      {r.estado === "cargando" ? <p role="status">Cargando…</p> : r.estado !== "ok" ? <FalloSeccion reintentar={reintentar} /> : (
        <ul class="tc-lista">
          {r.datos.items.map((i) => <li key={i.equipo.id}><strong>{i.equipo.nombre}</strong> · {i.torneo.nombre} · {i.jugadores.length} en plantilla<br /><a href={`#/publico/${i.torneo.id}/calendario`}>Calendario y resultados publicados</a></li>)}
        </ul>
      )}
      <p><a href="#/mi-equipo">Mi equipo (delegado)</a></p>
    </section>
  );
}

interface ResumenTorneo { id: string; nombre: string; partidos: PartidoAdministrado[]; incidencias: number }
/** Dueño y organizador: alertas y próximos partidos de SUS torneos (los que entrega `listar_torneos`). */
export function InicioAdministracion({ token, alPerder }: Props): JSX.Element {
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const [r, reintentar] = useCarga<{ torneos: ResumenTorneo[]; hayMas: boolean }>(async () => {
    const l = await api.listarTorneos(token, { limite: MAX_TORNEOS });
    const torneos = await Promise.all(l.items.map(async (t) => {
      const [v, i] = await Promise.all([api.obtenerResultados(token, t.id), api.listarIncidenciasSinConexion(token, t.id)]);
      return { id: t.id, nombre: t.nombre, partidos: v.jornadas.flatMap((j) => j.partidos), incidencias: i.resumen.en_conflicto + i.resumen.rechazadas };
    }));
    return { torneos, hayMas: l.siguiente !== null };
  }, alPerder);
  if (r.estado === "cargando") return <p role="status">Cargando alertas y próximos partidos…</p>;
  if (r.estado !== "ok") return <FalloSeccion reintentar={reintentar} />;
  const { torneos, hayMas } = r.datos;
  const alertas = torneos.map((t) => ({ t, sinEditor: t.partidos.filter((p) => alertaSinEditor(p, ahora)).length })).filter((x) => x.sinEditor + x.t.incidencias > 0);
  const hoy = new Date(ahora - 6 * 3600_000).toISOString().slice(0, 10);   // fecha en Costa Rica (UTC-6)
  const proximos = torneos.flatMap((t) => t.partidos.filter((p) => porJugar(p) && p.fecha !== null && p.fecha >= hoy).map((p) => ({ t, p }))).sort((a, b) => compararPorFecha(a.p, b.p));
  return (
    <>
      <section class="tc-tarjeta" aria-labelledby="t-alertas" data-testid="inicio-alertas">
        <h2 id="t-alertas">Alertas</h2>
        {alertas.length === 0 ? <p>Sin alertas.</p> : (
          <ul class="tc-lista">
            {alertas.map(({ t, sinEditor }) => (
              <li key={t.id}><a href={`#/torneos/${t.id}/resultados`}>{t.nombre}</a>{" "}
                {sinEditor > 0 ? <Chip tono="aviso">Sin editor: {sinEditor}</Chip> : null} {t.incidencias > 0 ? <Chip tono="error">Incidencias de sincronización: {t.incidencias}</Chip> : null}</li>
            ))}
          </ul>
        )}
      </section>
      <section class="tc-tarjeta" aria-labelledby="t-proximos" data-testid="inicio-proximos">
        <h2 id="t-proximos">Próximos partidos</h2>
        {proximos.length === 0 ? <p>No hay partidos con fecha próxima.</p> : (
          <ul class="tc-lista">{proximos.slice(0, 5).map(({ t, p }) => <li key={p.id}><strong>{p.local.nombre} – {p.visitante.nombre}</strong><br />{cuando(p)} · {t.nombre} · {p.editor ? "Con editor" : "Sin editor"}</li>)}</ul>
        )}
      </section>
      {hayMas ? <Aviso tono="info">Este resumen cubre {MAX_TORNEOS} torneos. Consulte los demás en «Ir a torneos».</Aviso> : null}
    </>
  );
}
