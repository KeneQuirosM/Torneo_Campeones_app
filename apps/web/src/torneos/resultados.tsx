import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import {
  ErrorApi, type AccionPartido, type EntradaHistorial, type EstadoPartido, type FichaTorneo, type OperacionPartido, type PartidoResultado, type TipoWo, type VistaResultados,
} from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista, InsigniaEquipo } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje } from "../comun.ts";
import type { PropsSeccion } from "./seccion.tsx";
import { PartidosSinEditor } from "./sin-editor.tsx";
import { Incidencias } from "../offline/incidencias.tsx";
import { CorreccionEventos, PanelEventos, ResumenReconciliacion, type CambiosEventos } from "./eventos.tsx";

const ETIQUETA_ESTADO: Record<EstadoPartido, string> = { programado: "Programado", en_juego: "En juego", suspendido: "Suspendido", finalizado: "Finalizado", wo: "W.O." };
const TONO_ESTADO: Record<EstadoPartido, "ok" | "aviso" | "error" | undefined> = { programado: undefined, en_juego: "ok", suspendido: "aviso", finalizado: "ok", wo: "error" };
const ETIQUETA_OP: Record<OperacionPartido | "evento", string> = {
  evento: "Evento",
  iniciar: "Iniciar", marcador: "Registrar marcador", suspender: "Suspender", reanudar: "Reanudar", finalizar: "Finalizar",
  wo: "Declarar W.O.", revertir_wo: "Revertir W.O.", corregir: "Corregir resultado",
};
const ETIQUETA_WO: Record<TipoWo, string> = { local_ausente: "Local ausente", visitante_ausente: "Visitante ausente", doble: "Doble W.O. (ambos ausentes)" };
const MIN_MOTIVO = 10;
const fechaHora = (iso: string): string => new Date(iso).toLocaleString("es-CR", { dateStyle: "medium", timeStyle: "short" });
const fechaCorta = (f: string | null): string => (f ? new Date(`${f}T12:00:00`).toLocaleDateString("es-CR", { weekday: "short", day: "numeric", month: "short" }) : "Fecha por definir");

type Fallo = { texto: string; conflictoVersion: boolean; rt14: boolean; vigente: PartidoResultado | null };
const fallo = (e: unknown): Fallo => ({
  texto: mensaje(e), conflictoVersion: e instanceof ErrorApi && e.codigo === "version_desactualizada", rt14: e instanceof ErrorApi && e.codigo === "conflicto_interes",
  vigente: e instanceof ErrorApi ? e.vigente : null,
});

const marcador = (l: number | null, v: number | null): string => (l === null || v === null ? "—" : `${l} – ${v}`);
const entero = (t: string): number | null => (/^\d{1,2}$/.test(t.trim()) ? Number(t) : null);

// ===== Tarjeta de partido (compartida con «Mis partidos» del editor) =====
export interface PropsPartido {
  token: string; alPerder: (e: unknown) => boolean; torneoId: string; partido: PartidoResultado; acciones: AccionPartido[];
  esEditor: boolean; editorCorreo?: string | null; bloqueadoRt14?: boolean; alHecho: (texto: string) => void; alRecargar: () => void;
}
type Panel = null | "marcador" | "finalizar" | "wo" | "corregir" | "revertir_wo" | "eventos";

export function TarjetaPartido(p: PropsPartido): JSX.Element {
  const { partido: m } = p;
  const [panel, setPanel] = useState<Panel>(null);
  const [gl, setGl] = useState(m.goles_local === null ? "0" : String(m.goles_local));
  const [gv, setGv] = useState(m.goles_visitante === null ? "0" : String(m.goles_visitante));
  const [tipo, setTipo] = useState<TipoWo>("local_ausente");
  const [motivo, setMotivo] = useState("");
  const [revisando, setRevisando] = useState(false);
  const [err, setErr] = useState<Fallo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [hist, setHist] = useState<EntradaHistorial[] | null>(null);
  const [verHist, setVerHist] = useState(false);
  const [errHist, setErrHist] = useState(false);
  const [corr, setCorr] = useState<CambiosEventos>({ anular: [], nuevos: [] });
  // Una clave por INTENCIÓN: se reutiliza en los reintentos de esa misma intención (idempotencia) y cambia cuando cambian los datos o la versión.
  const intencion = useRef<{ firma: string; clave: string } | null>(null);
  const claveDe = (firma: string): string => {
    if (intencion.current?.firma !== firma) intencion.current = { firma, clave: crypto.randomUUID() };
    return intencion.current.clave;
  };
  // El estado local se reinicia cuando la versión del partido cambia (datos recargados).
  useEffect(() => { setPanel((x) => (x === "eventos" ? x : null)); setRevisando(false); setCorr({ anular: [], nuevos: [] }); setMotivo(""); setGl(m.goles_local === null ? "0" : String(m.goles_local)); setGv(m.goles_visitante === null ? "0" : String(m.goles_visitante)); }, [m.version, m.estado]);
  useEffect(() => {
    if (!verHist) return;
    let vivo = true; setErrHist(false);
    api.historialPartido(p.token, p.torneoId, m.id).then((r) => { if (vivo) setHist(r.items); }).catch((e: unknown) => { if (vivo && !p.alPerder(e)) setErrHist(true); });
    return () => { vivo = false; };
  }, [verHist, m.version]);

  const l = entero(gl), v = entero(gv);
  const rec = m.reconciliacion;
  // Q-30 B: el marcador oficial manda. Las diferencias con los goles atribuidos solo se advierten; nunca impiden guardar ni finalizar.
  const sinL = rec && l !== null ? Math.max(0, l - rec.eventos_local) : null, sinV = rec && v !== null ? Math.max(0, v - rec.eventos_visitante) : null;
  const excL = rec && l !== null ? Math.max(0, rec.eventos_local - l) : null, excV = rec && v !== null ? Math.max(0, rec.eventos_visitante - v) : null;
  const marcadorOk = l !== null && v !== null;
  const motivoOk = motivo.trim().length >= MIN_MOTIVO;

  const ejecutar = async (operacion: OperacionPartido, datos: Record<string, unknown> | undefined, exito: string): Promise<void> => {
    setErr(null); setOcupado(true);
    try {
      const firma = JSON.stringify([operacion, m.version, datos ?? null]);
      await api.operarPartido(p.token, { torneo_id: p.torneoId, partido_id: m.id, operacion, version_base: m.version, clave_idempotencia: claveDe(firma), ...(datos ? { datos } : {}) });
      intencion.current = null;
      p.alHecho(exito);
    } catch (e) { if (!p.alPerder(e)) setErr(fallo(e)); } finally { setOcupado(false); }
  };

  const corregirEventos = async (): Promise<void> => {
    if (!marcadorOk) return;
    setErr(null); setOcupado(true);
    try {
      const datos = { goles_local: l!, goles_visitante: v!, motivo: motivo.trim(), ...(corr.anular.length ? { anular: corr.anular } : {}), ...(corr.nuevos.length ? { nuevos: corr.nuevos } : {}) };
      const firma = JSON.stringify(["evento_corregir", m.version, datos]);
      await api.operarEvento(p.token, { torneo_id: p.torneoId, partido_id: m.id, operacion: "corregir", version_base: m.version, clave_idempotencia: claveDe(firma), datos });
      intencion.current = null; p.alHecho("Resultado y eventos corregidos en una sola operación. Quedó en el historial.");
    } catch (e) { if (!p.alPerder(e)) setErr(fallo(e)); } finally { setOcupado(false); }
  };
  const tiene = (o: AccionPartido): boolean => p.acciones.includes(o);
  const abrir = (x: Panel): void => { setErr(null); setRevisando(false); setPanel(panel === x ? null : x); };
  const nombres = `${m.local.nombre} contra ${m.visitante.nombre}`;
  const sinAcciones = p.acciones.length === 0;

  return (
    <div class="tc-partido tc-resultado" data-testid="partido-resultado" data-estado={m.estado}>
      <div class="tc-marcador" role="group" aria-label={`${nombres}: ${ETIQUETA_ESTADO[m.estado]}, marcador ${marcador(m.goles_local, m.goles_visitante)}`}>
        <div class="tc-equipo"><InsigniaEquipo abreviatura={m.local.abreviatura} principal={m.local.color_principal} secundario={m.local.color_secundario} /><span class="tc-equipo__nombre">{m.local.nombre}</span></div>
        <strong class="tc-marcador__cifra" data-testid="marcador" aria-hidden="true">{marcador(m.goles_local, m.goles_visitante)}</strong>
        <div class="tc-equipo"><InsigniaEquipo abreviatura={m.visitante.abreviatura} principal={m.visitante.color_principal} secundario={m.visitante.color_secundario} /><span class="tc-equipo__nombre">{m.visitante.nombre}</span></div>
      </div>
      <p class="tc-meta">
        <Chip tono={TONO_ESTADO[m.estado]}><span data-testid="estado-partido">{ETIQUETA_ESTADO[m.estado]}</span></Chip>
        {m.wo_tipo ? <Chip tono="error">{ETIQUETA_WO[m.wo_tipo]}</Chip> : null}
        <span>{fechaCorta(m.fecha)}</span>{m.hora ? <span>{m.hora}</span> : null}{m.sede ? <span>{m.sede}</span> : null}
        <span>Versión {m.version}</span>
        {p.editorCorreo ? <Chip>Editor: {p.editorCorreo}</Chip> : null}
      </p>
      <ResumenReconciliacion m={m} />
      {p.bloqueadoRt14 ? <p class="tc-ayuda">Partido de un equipo con el que tiene conflicto de interés (RT-14): solo lectura.</p> : null}
      {err ? (
        <Aviso tono="error" alerta titulo={err.conflictoVersion ? "El partido cambió" : undefined}>
          {err.texto}
          {err.vigente ? (
            <p data-testid="version-vigente">
              Versión vigente: {err.vigente.version} · {ETIQUETA_ESTADO[err.vigente.estado]} · marcador {marcador(err.vigente.goles_local, err.vigente.goles_visitante)}.
              Su cambio no se aplicó; revise el estado actual y repita la operación si todavía corresponde.
            </p>
          ) : null}
          {err.conflictoVersion ? <> <Boton variante="contorno" onClick={p.alRecargar}>Ver el estado vigente</Boton></> : null}
        </Aviso>
      ) : null}

      {!sinAcciones ? (
        <div class="tc-acciones" role="group" aria-label={`Acciones del partido ${nombres}`}>
          {tiene("iniciar") ? <Boton disabled={ocupado} onClick={() => { void ejecutar("iniciar", undefined, "Partido iniciado."); }}>Iniciar partido</Boton> : null}
          {tiene("evento") ? <Boton variante="contorno" onClick={() => abrir("eventos")}>{panel === "eventos" ? "Cerrar eventos" : "Eventos"}</Boton> : null}
          {tiene("marcador") ? <Boton variante="contorno" onClick={() => abrir("marcador")}>{panel === "marcador" ? "Cerrar marcador" : "Registrar marcador"}</Boton> : null}
          {tiene("suspender") ? <Boton variante="contorno" disabled={ocupado} onClick={() => { void ejecutar("suspender", undefined, "Partido suspendido."); }}>Suspender</Boton> : null}
          {tiene("reanudar") ? <Boton disabled={ocupado} onClick={() => { void ejecutar("reanudar", undefined, "Partido reanudado."); }}>Reanudar</Boton> : null}
          {tiene("finalizar") ? <Boton variante="contorno" onClick={() => abrir("finalizar")}>{panel === "finalizar" ? "Cancelar finalización" : "Finalizar"}</Boton> : null}
          {tiene("wo") ? <Boton variante="contorno" onClick={() => abrir("wo")}>{panel === "wo" ? "Cancelar W.O." : "Declarar W.O."}</Boton> : null}
          {tiene("revertir_wo") ? <Boton variante="contorno" onClick={() => abrir("revertir_wo")}>{panel === "revertir_wo" ? "Cancelar reversión" : "Revertir W.O."}</Boton> : null}
          {tiene("corregir") ? <Boton variante="contorno" onClick={() => abrir("corregir")}>{panel === "corregir" ? "Cancelar corrección" : "Corregir resultado"}</Boton> : null}
        </div>
      ) : p.esEditor ? <p class="tc-ayuda">No hay acciones disponibles para usted en este estado.</p> : null}

      {panel === "eventos" ? <PanelEventos token={p.token} alPerder={p.alPerder} torneoId={p.torneoId} partidoId={m.id} alHecho={p.alHecho} /> : null}

      {panel === "marcador" || panel === "finalizar" || panel === "corregir" ? (
        <div class="tc-tarjeta tc-panel-op" role="group" aria-label={panel === "marcador" ? "Registrar marcador" : panel === "finalizar" ? "Finalizar partido" : "Corregir resultado"}>
          <div class="tc-dos">
            <Campo id={`gl-${m.id}`} etiqueta={`Goles de ${m.local.nombre}`} valor={gl} alCambiar={(x) => { setGl(x); setRevisando(false); }} modoEntrada="numeric" maxLength={2} requerido
              error={gl !== "" && l === null ? "Escriba un entero entre 0 y 99." : null} />
            <Campo id={`gv-${m.id}`} etiqueta={`Goles de ${m.visitante.nombre}`} valor={gv} alCambiar={(x) => { setGv(x); setRevisando(false); }} modoEntrada="numeric" maxLength={2} requerido
              error={gv !== "" && v === null ? "Escriba un entero entre 0 y 99." : null} />
          </div>
          {panel === "corregir" ? <Campo id={`mo-${m.id}`} etiqueta="Motivo de la corrección" valor={motivo} alCambiar={setMotivo} maxLength={200} requerido ayuda={`Mínimo ${MIN_MOTIVO} caracteres. Queda en el historial y la auditoría.`} /> : null}
          {panel === "corregir" && ((excL ?? 0) > 0 || (excV ?? 0) > 0) && !corr.anular.length && !corr.nuevos.length ? (
            <Aviso tono="aviso" titulo="Eventos de gol que exceden el marcador">
              <span data-testid="aviso-exceso-correccion">{m.local.nombre}: {excL ?? 0} · {m.visitante.nombre}: {excV ?? 0}.</span> Con este marcador hay más goles con autor que goles. El marcador oficial manda; se puede guardar así.
            </Aviso>
          ) : null}
          {panel === "corregir" && m.estado === "finalizado" ? <CorreccionEventos token={p.token} alPerder={p.alPerder} torneoId={p.torneoId} partidoId={m.id} cambios={corr} alCambiar={setCorr} /> : null}
          {panel === "marcador" ? (
            <Boton disabled={!marcadorOk || ocupado} onClick={() => { void ejecutar("marcador", { goles_local: l!, goles_visitante: v! }, "Marcador registrado."); }}>Guardar marcador</Boton>
          ) : null}
          {panel === "corregir" ? (
            <Boton disabled={!marcadorOk || !motivoOk || ocupado} onClick={() => { if (corr.anular.length || corr.nuevos.length) void corregirEventos(); else void ejecutar("corregir", { goles_local: l!, goles_visitante: v!, motivo: motivo.trim() }, "Resultado corregido. Quedó en el historial."); }}>{corr.anular.length || corr.nuevos.length ? "Guardar corrección con eventos" : "Guardar corrección"}</Boton>
          ) : null}
          {panel === "finalizar" ? (
            revisando && marcadorOk ? (
              <div class="tc-confirmar" role="group" aria-label="Resumen de la finalización" data-testid="resumen-finalizacion">
                <p><strong>Resumen:</strong> {m.local.nombre} {l} – {v} {m.visitante.nombre}.</p>
                {(sinL ?? 0) > 0 || (sinV ?? 0) > 0 ? (
                  <Aviso tono="aviso" titulo="Goles sin autor">
                    <span data-testid="aviso-sin-autor">{m.local.nombre}: {sinL ?? 0} · {m.visitante.nombre}: {sinV ?? 0}.</span> El marcador es mayor que los goles con autor registrados. Se puede finalizar así: esa diferencia queda como «goles sin autor» y no cuenta en goleadores.
                  </Aviso>
                ) : null}
                {(excL ?? 0) > 0 || (excV ?? 0) > 0 ? (
                  <Aviso tono="aviso" titulo="Eventos de gol que exceden el marcador">
                    <span data-testid="aviso-exceso-eventos">{m.local.nombre}: {excL ?? 0} · {m.visitante.nombre}: {excV ?? 0}.</span> Hay más goles con autor registrados que goles en el marcador. El marcador oficial manda; se puede finalizar así, pero conviene revisar o anular esos eventos.
                  </Aviso>
                ) : null}
                <p>Al finalizar, el partido se cierra. Después solo se puede cambiar con una corrección que exige motivo y queda en el historial.</p>
                <div class="tc-acciones">
                  <Boton disabled={ocupado} onClick={() => { void ejecutar("finalizar", { goles_local: l!, goles_visitante: v!, confirma: true }, "Partido finalizado."); }}>Confirmar finalización</Boton>
                  <Boton variante="contorno" onClick={() => setRevisando(false)}>Volver</Boton>
                </div>
              </div>
            ) : <Boton disabled={!marcadorOk} onClick={() => setRevisando(true)}>Revisar y finalizar</Boton>
          ) : null}
        </div>
      ) : null}

      {panel === "wo" ? (
        <div class="tc-tarjeta tc-panel-op" role="group" aria-label="Declarar W.O.">
          <fieldset class="tc-grupo">
            <legend>Equipo ausente</legend>
            {(Object.keys(ETIQUETA_WO) as TipoWo[]).map((t) => (
              <label key={t} class="tc-opcion"><input type="radio" name={`wo-${m.id}`} checked={tipo === t} onChange={() => { setTipo(t); setRevisando(false); }} />
                {t === "local_ausente" ? `${m.local.nombre} ausente` : t === "visitante_ausente" ? `${m.visitante.nombre} ausente` : ETIQUETA_WO[t]}</label>
            ))}
          </fieldset>
          <p class="tc-ayuda">{tipo === "doble" ? "Doble W.O.: marcador administrativo 0–0 y 0 puntos para ambos equipos. No se aplican sanciones automáticas." : "Se aplica el marcador de W.O. del reglamento a favor del equipo presente. No se aplican sanciones automáticas."}</p>
          <Campo id={`mow-${m.id}`} etiqueta="Motivo del W.O." valor={motivo} alCambiar={setMotivo} maxLength={200} requerido ayuda={`Mínimo ${MIN_MOTIVO} caracteres.`} />
          <Boton disabled={!motivoOk || ocupado} onClick={() => { void ejecutar("wo", { tipo, motivo: motivo.trim() }, tipo === "doble" ? "Doble W.O. declarado." : "W.O. declarado."); }}>Confirmar W.O.</Boton>
        </div>
      ) : null}

      {panel === "revertir_wo" ? (
        <div class="tc-tarjeta tc-panel-op" role="group" aria-label="Revertir W.O.">
          <p class="tc-ayuda">El partido vuelve a «Programado». El W.O. declarado queda en el historial.</p>
          <Campo id={`mor-${m.id}`} etiqueta="Motivo de la reversión" valor={motivo} alCambiar={setMotivo} maxLength={200} requerido ayuda={`Mínimo ${MIN_MOTIVO} caracteres.`} />
          <Boton disabled={!motivoOk || ocupado} onClick={() => { void ejecutar("revertir_wo", { motivo: motivo.trim() }, "W.O. revertido. El partido volvió a programado."); }}>Confirmar reversión</Boton>
        </div>
      ) : null}

      <div>
        <Boton variante="contorno" onClick={() => setVerHist((x) => !x)}>{verHist ? "Ocultar historial" : "Ver historial"}</Boton>
      </div>
      {verHist ? <Historial items={hist} error={errHist} /> : null}
    </div>
  );
}

function descripcion(h: EntradaHistorial): string {
  const antes = marcador(h.goles_local_antes, h.goles_visitante_antes), despues = marcador(h.goles_local_despues, h.goles_visitante_despues);
  const base = `${ETIQUETA_ESTADO[h.estado_anterior]} → ${ETIQUETA_ESTADO[h.estado_nuevo]}`;
  return antes !== despues ? `${base}; marcador ${antes} → ${despues}` : base;
}
function Historial({ items, error }: { items: EntradaHistorial[] | null; error: boolean }): JSX.Element {
  if (error) return <Aviso tono="error" alerta>No pudimos cargar el historial.</Aviso>;
  if (!items) return <p class="tc-ayuda" role="status">Cargando historial…</p>;
  if (items.length === 0) return <p class="tc-ayuda" data-testid="historial-vacio">Este partido todavía no tiene cambios registrados.</p>;
  return (
    <ol class="tc-historial" aria-label="Historial de cambios del partido" data-testid="historial">
      {items.map((h) => (
        <li key={String(h.id)}>
          <strong>{ETIQUETA_OP[h.operacion]}</strong> · versión {h.version} · {fechaHora(h.creado_en)}
          <br />{descripcion(h)}{h.wo_tipo ? ` (${ETIQUETA_WO[h.wo_tipo]})` : ""}
          <br /><span class="tc-ayuda">Por {h.actor ?? "—"} ({h.rol_actor === "dueno" ? "dueño" : h.rol_actor === "organizador" ? "organizador" : "editor"}){h.motivo ? ` · Motivo: ${h.motivo}` : ""}</span>
        </li>
      ))}
    </ol>
  );
}

// ===== Vista administrativa: resultados por jornada =====
export function Resultados({ token, alPerder, ficha }: PropsSeccion & { ficha: FichaTorneo }): JSX.Element {
  const torneoId = ficha.torneo.id;
  const [vista, setVista] = useState<VistaResultados | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando");
  const [n, setN] = useState(0);
  const [anuncio, setAnuncio] = useState<string | null>(null);
  const pendiente = useRef<string | null>(null);
  const recargar = (): void => setN((x) => x + 1);

  useEffect(() => {
    let vivo = true;
    api.obtenerResultados(token, torneoId)
      .then((v) => { if (!vivo) return; setVista(v); setEstado("ok"); if (pendiente.current) { setAnuncio(pendiente.current); pendiente.current = null; } })
      .catch((e: unknown) => {
        if (!vivo || alPerder(e)) return;
        setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : "error");
      });
    return () => { vivo = false; };
  }, [torneoId, n]);

  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando los resultados…" />;
  if (estado !== "ok" || !vista) return <EstadoVista estado={estado === "ok" ? "error" : estado} alReintentar={recargar} />;
  const hecho = (t: string): void => { pendiente.current = t; setAnuncio(null); recargar(); };
  const r = vista.resumen;

  return (
    <>
      <div role="status" aria-live="polite">{anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}</div>
      {vista.torneo_iniciado ? (
        <Aviso tono="info" titulo="Torneo iniciado">El torneo inició cuando el primer partido salió de «Programado». Ese hecho es irreversible: ninguna corrección ni reversión lo borra.</Aviso>
      ) : null}
      {!vista.conflicto.puede_ejecutar ? (
        <Aviso tono="aviso" titulo="Conflicto de interés (RT-14)">Usted es o fue delegado de un equipo de este torneo: no puede operar los partidos de ese equipo. Sí puede consultarlos.</Aviso>
      ) : null}
      {!vista.calendario ? (
        <Aviso tono="info" titulo="Sin calendario">Este torneo todavía no tiene calendario. Genérelo en la sección «Calendario» para registrar resultados.</Aviso>
      ) : (
        <>
          {r ? (
            <section class="tc-tarjeta" aria-labelledby="t-res">
              <h2 id="t-res">Resumen de partidos</h2>
              <p class="tc-meta" data-testid="resumen-resultados">
                <Chip>{r.total} en total</Chip><Chip>{r.programados} programados</Chip><Chip tono="ok">{r.en_juego} en juego</Chip>
                <Chip tono="aviso">{r.suspendidos} suspendidos</Chip><Chip tono="ok">{r.finalizados} finalizados</Chip><Chip tono="error">{r.wo} W.O.</Chip>
              </p>
            </section>
          ) : null}
          <PartidosSinEditor vista={vista} torneoId={torneoId} />
          <Incidencias token={token} torneoId={torneoId} vista={vista} alPerder={alPerder} />
          <ul class="tc-tarjetas" aria-label="Jornadas">
            {vista.jornadas.map((j) => (
              <li key={j.id}>
                <section class="tc-jornada" aria-labelledby={`rj-${j.numero}`}>
                  <h3 id={`rj-${j.numero}`}>Jornada {j.numero}{vista.calendario?.vueltas === 2 ? ` · Vuelta ${j.vuelta}` : ""}</h3>
                  <ul class="tc-lista" aria-label={`Partidos de la jornada ${j.numero}`}>
                    {j.partidos.map((p) => (
                      <li key={p.id}>
                        <TarjetaPartido token={token} alPerder={alPerder} torneoId={torneoId} partido={p} acciones={p.acciones} esEditor={false} editorCorreo={p.editor?.correo ?? null}
                          bloqueadoRt14={vista.conflicto.equipos.includes(p.local.id) || vista.conflicto.equipos.includes(p.visitante.id)} alHecho={hecho} alRecargar={recargar} />
                      </li>
                    ))}
                  </ul>
                </section>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
