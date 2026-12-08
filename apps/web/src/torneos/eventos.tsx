import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import {
  ErrorApi, type EfectoAnulacion, type EventoPartido, type JugadorPartido, type ModoGol, type NuevoEvento, type PartidoResultado, type TipoEvento, type VistaEventos,
} from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje } from "../comun.ts";

export const ETIQUETA_TIPO: Record<TipoEvento, string> = { gol: "Gol", autogol: "Autogol", amarilla: "Tarjeta amarilla", roja: "Tarjeta roja" };
const ADVERTENCIA: Record<string, string> = {
  segunda_amarilla_sugerir_roja: "Es la segunda amarilla de este jugador en el partido: considere registrar también la roja.",
  jugador_expulsado: "Este jugador ya tenía una roja en el partido. El evento se registró de todos modos.",
};
const minutoEntero = (t: string): number | null | "mal" => (t.trim() === "" ? null : /^\d{1,3}$/.test(t.trim()) && Number(t) <= 150 ? Number(t) : "mal");
const nombreJugador = (j: { dorsal: number | null; etiqueta: string; nombre?: string; apellidos?: string }): string =>
  j.nombre ? `${j.dorsal !== null ? `n.º ${j.dorsal} · ` : ""}${j.nombre} ${j.apellidos ?? ""}`.trim() : j.etiqueta;

/** Resumen de la reconciliación: «sin autor» es un valor derivado, nunca un jugador. */
export function ResumenReconciliacion({ m }: { m: PartidoResultado }): JSX.Element | null {
  const r = m.reconciliacion;
  if (!r || m.goles_local === null) return null;
  return (
    <div data-testid="reconciliacion" class="tc-ayuda">
      <p>Goles con autor registrados: {m.local.abreviatura} {r.eventos_local} – {r.eventos_visitante} {m.visitante.abreviatura}.</p>
      {r.consistente ? <p>El marcador coincide con los eventos.</p> : (
        <Aviso tono="aviso" titulo="Marcador distinto de los eventos">
          <span data-testid="sin-autor">Goles sin autor: {m.local.nombre} {r.sin_autor_local} · {m.visitante.nombre} {r.sin_autor_visitante}.</span>{" "}
          El marcador manda; la diferencia no inventa jugadores y no cuenta en goleadores. Puede atribuirlos con un evento o finalizar así.
        </Aviso>
      )}
    </div>
  );
}

function useVista(token: string, torneoId: string, partidoId: string, alPerder: (e: unknown) => boolean): { vista: VistaEventos | null; estado: "cargando" | "ok" | "error" | "sin_conexion"; recargar: () => void } {
  const [vista, setVista] = useState<VistaEventos | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion">("cargando");
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    api.listarEventos(token, torneoId, partidoId).then((v) => { if (vivo) { setVista(v); setEstado("ok"); } })
      .catch((e: unknown) => { if (vivo && !alPerder(e)) setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error"); });
    return () => { vivo = false; };
  }, [token, torneoId, partidoId, n]);
  return { vista, estado, recargar: () => setN((x) => x + 1) };
}

function SelectorJugador({ id, jugadores, m, valor, alCambiar }: { id: string; jugadores: JugadorPartido[]; m: PartidoResultado; valor: string; alCambiar: (v: string) => void }): JSX.Element {
  const grupo = (eq: { id: string; nombre: string }): JSX.Element => (
    <optgroup label={eq.nombre}>
      {jugadores.filter((j) => j.inscripcion_id === eq.id).map((j) => <option key={j.id} value={j.id}>{nombreJugador(j)}</option>)}
    </optgroup>
  );
  return (
    <div class="tc-campo">
      <label class="tc-etiqueta" for={id}>Jugador <span class="tc-requerido" aria-hidden="true">*</span></label>
      <select id={id} class="tc-entrada" value={valor} required onChange={(e) => alCambiar((e.currentTarget as HTMLSelectElement).value)}>
        <option value="">Elija un jugador</option>
        {grupo(m.local)}{grupo(m.visitante)}
      </select>
    </div>
  );
}
function SelectorTipo({ id, valor, alCambiar }: { id: string; valor: TipoEvento; alCambiar: (v: TipoEvento) => void }): JSX.Element {
  return (
    <div class="tc-campo">
      <label class="tc-etiqueta" for={id}>Tipo de evento</label>
      <select id={id} class="tc-entrada" value={valor} onChange={(e) => alCambiar((e.currentTarget as HTMLSelectElement).value as TipoEvento)}>
        {(Object.keys(ETIQUETA_TIPO) as TipoEvento[]).map((t) => <option key={t} value={t}>{ETIQUETA_TIPO[t]}</option>)}
      </select>
    </div>
  );
}

/** Panel de eventos de un partido EN JUEGO: registrar (goles con modo explícito) y anular (goles con efecto explícito). */
export function PanelEventos({ token, alPerder, torneoId, partidoId, alHecho }: {
  token: string; alPerder: (e: unknown) => boolean; torneoId: string; partidoId: string; alHecho: (texto: string) => void;
}): JSX.Element {
  const { vista, estado, recargar } = useVista(token, torneoId, partidoId, alPerder);
  const [tipo, setTipo] = useState<TipoEvento>("gol");
  const [jugador, setJugador] = useState("");
  const [min, setMin] = useState("");
  const [modo, setModo] = useState<"" | ModoGol>("");
  const [err, setErr] = useState<{ texto: string; vigente: PartidoResultado | null } | null>(null);
  const [adv, setAdv] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [anulando, setAnulando] = useState<EventoPartido | null>(null);
  const [efecto, setEfecto] = useState<"" | EfectoAnulacion>("");
  const [motivo, setMotivo] = useState("");
  const intencion = useRef<{ firma: string; clave: string } | null>(null);
  const claveDe = (firma: string): string => {
    if (intencion.current?.firma !== firma) intencion.current = { firma, clave: crypto.randomUUID() };
    return intencion.current.clave;
  };
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando los eventos…" />;
  if (estado !== "ok" || !vista) return <EstadoVista estado={estado === "ok" ? "error" : estado} alReintentar={recargar} />;
  const m = vista.partido, r = m.reconciliacion;
  const min2 = minutoEntero(min);
  const jug = vista.jugadores.find((j) => j.id === jugador);
  const esGol = tipo === "gol" || tipo === "autogol";
  const delLocal = jug ? jug.inscripcion_id === m.local.id : null;
  const acreditado = jug === undefined ? null : (tipo === "gol") === delLocal ? m.local : m.visitante;
  const sinAutor = acreditado === null || !r ? 0 : acreditado.id === m.local.id ? r.sin_autor_local : r.sin_autor_visitante;
  const formOk = jug !== undefined && min2 !== "mal" && (!esGol || modo !== "");
  const activos = vista.eventos.filter((e) => e.estado === "activo");

  const correr = async (operacion: "registrar" | "anular", datos: Record<string, unknown>, exito: string): Promise<void> => {
    setErr(null); setAdv([]); setOcupado(true);
    try {
      const firma = JSON.stringify([operacion, m.version, datos]);
      const res = await api.operarEvento(token, { torneo_id: torneoId, partido_id: partidoId, operacion, version_base: m.version, clave_idempotencia: claveDe(firma), datos });
      intencion.current = null; setAnulando(null); setMotivo(""); setEfecto(""); setJugador(""); setMin(""); setModo("");
      setAdv(res.advertencias); recargar(); alHecho(exito);
    } catch (e) {
      if (alPerder(e)) return;
      setErr({ texto: mensaje(e), vigente: e instanceof ErrorApi ? e.vigente : null });
      if (e instanceof ErrorApi && e.codigo === "version_desactualizada") recargar();
    } finally { setOcupado(false); }
  };

  return (
    <div class="tc-tarjeta tc-panel-op" role="group" aria-label="Eventos del partido" data-testid="panel-eventos">
      <p class="tc-meta"><Chip>{activos.length} {activos.length === 1 ? "evento activo" : "eventos activos"}</Chip><span>Versión {m.version}</span></p>
      <ResumenReconciliacion m={m} />
      {err ? (
        <Aviso tono="error" alerta>{err.texto}
          {err.vigente ? <p data-testid="version-vigente">Versión vigente: {err.vigente.version} · marcador {err.vigente.goles_local}–{err.vigente.goles_visitante}. Su cambio no se aplicó; revise y repita si corresponde.</p> : null}
        </Aviso>
      ) : null}
      {adv.length > 0 ? <div role="status" aria-live="polite">{adv.map((a) => <Aviso key={a} tono="aviso" titulo="Advertencia">{ADVERTENCIA[a] ?? a}</Aviso>)}</div> : null}

      <form aria-label="Registrar evento" onSubmit={(ev) => {
        ev.preventDefault();
        if (!formOk || !jug) return;
        void correr("registrar", { tipo, jugador_id: jug.id, ...(typeof min2 === "number" ? { minuto: min2 } : {}), ...(esGol && modo ? { modo } : {}) },
          `${ETIQUETA_TIPO[tipo]} registrado.`);
      }}>
        <SelectorTipo id={`et-${partidoId}`} valor={tipo} alCambiar={(t) => { setTipo(t); setModo(""); }} />
        <SelectorJugador id={`ej-${partidoId}`} jugadores={vista.jugadores} m={m} valor={jugador} alCambiar={(v) => { setJugador(v); setModo(""); }} />
        <Campo id={`em-${partidoId}`} etiqueta="Minuto (opcional, 0 a 150)" valor={min} alCambiar={setMin} modoEntrada="numeric" maxLength={3}
          error={min2 === "mal" ? "Escriba un entero entre 0 y 150, o déjelo vacío." : null} />
        {esGol && jug ? (
          <fieldset class="tc-grupo">
            <legend>Efecto en el marcador de {acreditado?.nombre}</legend>
            <label class="tc-opcion"><input type="radio" name={`modo-${partidoId}`} checked={modo === "nuevo"} onChange={() => setModo("nuevo")} />
              Es un gol nuevo: suma 1 al marcador de {acreditado?.nombre}</label>
            <label class="tc-opcion"><input type="radio" name={`modo-${partidoId}`} checked={modo === "atribuir"} disabled={sinAutor < 1} onChange={() => setModo("atribuir")} />
              Ya estaba en el marcador (gol sin autor): no cambia el marcador</label>
            {sinAutor < 1 ? <p class="tc-ayuda">{acreditado?.nombre} no tiene goles sin autor que atribuir.</p> : <p class="tc-ayuda">{acreditado?.nombre} tiene {sinAutor} {sinAutor === 1 ? "gol sin autor" : "goles sin autor"}.</p>}
          </fieldset>
        ) : null}
        <Boton type="submit" disabled={!formOk || ocupado}>Registrar evento</Boton>
      </form>

      {vista.eventos.length === 0 ? <p class="tc-ayuda">Todavía no hay eventos.</p> : (
        <ol class="tc-historial" aria-label="Eventos registrados" data-testid="lista-eventos">
          {vista.eventos.map((e) => (
            <li key={e.id} data-testid="evento" data-estado={e.estado} data-tipo={e.tipo}>
              <strong>{e.minuto !== null ? `${e.minuto}′` : "s/min"}</strong> · {ETIQUETA_TIPO[e.tipo]} · {nombreJugador(e.jugador)}
              {e.estado === "anulado" ? <> <Chip tono="error">Anulado</Chip>{e.efecto_marcador === "conservar" ? <span class="tc-ayuda"> (el gol se conserva como gol sin autor)</span> : e.efecto_marcador === "restar" ? <span class="tc-ayuda"> (restó del marcador)</span> : null}</> : (
                <> <Boton variante="contorno" disabled={ocupado} onClick={() => { setErr(null); setAnulando(e); setEfecto(""); setMotivo(""); }}>Anular<span class="tc-solo-lectores"> {ETIQUETA_TIPO[e.tipo]} de {nombreJugador(e.jugador)}</span></Boton></>
              )}
            </li>
          ))}
        </ol>
      )}

      {anulando ? (
        <div class="tc-tarjeta tc-panel-op" role="group" aria-label={`Anular ${ETIQUETA_TIPO[anulando.tipo]}`}>
          <p>Se anulará: {ETIQUETA_TIPO[anulando.tipo]} de {nombreJugador(anulando.jugador)}. El evento no se borra: queda marcado como anulado.</p>
          {anulando.tipo === "gol" || anulando.tipo === "autogol" ? (
            <fieldset class="tc-grupo">
              <legend>Efecto en el marcador</legend>
              <label class="tc-opcion"><input type="radio" name={`ef-${partidoId}`} checked={efecto === "restar"} onChange={() => setEfecto("restar")} />El gol no existió: restar 1 del marcador</label>
              <label class="tc-opcion"><input type="radio" name={`ef-${partidoId}`} checked={efecto === "conservar"} onChange={() => setEfecto("conservar")} />El gol sí ocurrió, el autor estaba mal: conservarlo en el marcador como gol sin autor</label>
            </fieldset>
          ) : null}
          <Campo id={`ea-${partidoId}`} etiqueta="Motivo de la anulación" valor={motivo} alCambiar={setMotivo} maxLength={200} requerido ayuda="Mínimo 10 caracteres. Queda en el historial y la auditoría." />
          <div class="tc-acciones">
            <Boton disabled={ocupado || motivo.trim().length < 10 || ((anulando.tipo === "gol" || anulando.tipo === "autogol") && efecto === "")}
              onClick={() => { void correr("anular", { evento_id: anulando.id, ...(efecto ? { efecto } : {}), motivo: motivo.trim() }, "Evento anulado."); }}>Confirmar anulación</Boton>
            <Boton variante="contorno" onClick={() => setAnulando(null)}>Cancelar</Boton>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface CambiosEventos { anular: string[]; nuevos: NuevoEvento[]; /** Goles con autor que quedarían tras aplicar los cambios (piso del marcador final). */ piso?: { local: number; visitante: number } }
/** Eventos dentro de la corrección atómica de un partido FINALIZADO: marcar eventos a anular y agregar eventos nuevos. El marcador final lo escribe la persona. */
export function CorreccionEventos({ token, alPerder, torneoId, partidoId, cambios, alCambiar }: {
  token: string; alPerder: (e: unknown) => boolean; torneoId: string; partidoId: string; cambios: CambiosEventos; alCambiar: (c: CambiosEventos) => void;
}): JSX.Element {
  const { vista, estado, recargar } = useVista(token, torneoId, partidoId, alPerder);
  const [tipo, setTipo] = useState<TipoEvento>("gol");
  const [jugador, setJugador] = useState("");
  const [min, setMin] = useState("");
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando los eventos…" />;
  if (estado !== "ok" || !vista) return <EstadoVista estado={estado === "ok" ? "error" : estado} alReintentar={recargar} />;
  const m = vista.partido, min2 = minutoEntero(min), activos = vista.eventos.filter((e) => e.estado === "activo");
  const jug = (id: string): JugadorPartido | undefined => vista.jugadores.find((j) => j.id === id);
  // Goles con autor tras aplicar los cambios marcados: gol suma al equipo del jugador, autogol al rival (misma regla que la base).
  const acredita = (tipo: TipoEvento, insc: string): "local" | "visitante" | null => {
    if (tipo !== "gol" && tipo !== "autogol") return null;
    const esLocal = insc === m.local.id;
    return (tipo === "gol") === esLocal ? "local" : "visitante";
  };
  const cambiar = (c: CambiosEventos): void => {
    const piso = { local: m.reconciliacion?.eventos_local ?? 0, visitante: m.reconciliacion?.eventos_visitante ?? 0 };
    for (const e of activos) if (c.anular.includes(e.id)) { const a = acredita(e.tipo, e.inscripcion_id); if (a) piso[a] -= 1; }
    for (const n of c.nuevos) { const j = jug(n.jugador_id); const a = j ? acredita(n.tipo, j.inscripcion_id) : null; if (a) piso[a] += 1; }
    alCambiar({ ...c, piso });
  };
  return (
    <fieldset class="tc-grupo" data-testid="correccion-eventos">
      <legend>Eventos del partido</legend>
      <ResumenReconciliacion m={m} />
      {activos.length === 0 ? <p class="tc-ayuda">No hay eventos activos.</p> : activos.map((e) => (
        <label key={e.id} class="tc-opcion">
          <input type="checkbox" checked={cambios.anular.includes(e.id)} onChange={(ev) => cambiar({ ...cambios, anular: (ev.currentTarget as HTMLInputElement).checked ? [...cambios.anular, e.id] : cambios.anular.filter((x) => x !== e.id) })} />
          Anular: {e.minuto !== null ? `${e.minuto}′ · ` : ""}{ETIQUETA_TIPO[e.tipo]} · {nombreJugador(e.jugador)}
        </label>
      ))}
      <p class="tc-ayuda">Anular un gol no cambia el marcador por sí solo: escriba abajo el marcador final correcto. El marcador nunca puede quedar por debajo de los goles con autor.</p>
      {cambios.nuevos.map((n, i) => (
        <p key={`${n.jugador_id}-${i}`} data-testid="evento-nuevo">Nuevo: {ETIQUETA_TIPO[n.tipo]} · {jug(n.jugador_id) ? nombreJugador(jug(n.jugador_id)!) : n.jugador_id}{n.minuto !== undefined ? ` · ${n.minuto}′` : ""}{" "}
          <Boton variante="contorno" onClick={() => cambiar({ ...cambios, nuevos: cambios.nuevos.filter((_, k) => k !== i) })}>Quitar</Boton></p>
      ))}
      <SelectorTipo id={`ct-${partidoId}`} valor={tipo} alCambiar={setTipo} />
      <SelectorJugador id={`cj-${partidoId}`} jugadores={vista.jugadores} m={m} valor={jugador} alCambiar={setJugador} />
      <Campo id={`cm-${partidoId}`} etiqueta="Minuto (opcional)" valor={min} alCambiar={setMin} modoEntrada="numeric" maxLength={3} error={min2 === "mal" ? "Escriba un entero entre 0 y 150, o déjelo vacío." : null} />
      <Boton variante="contorno" disabled={jugador === "" || min2 === "mal"} onClick={() => { cambiar({ ...cambios, nuevos: [...cambios.nuevos, { tipo, jugador_id: jugador, ...(min2 !== null && min2 !== "mal" ? { minuto: min2 } : {}) }] }); setJugador(""); setMin(""); }}>Agregar evento a la corrección</Boton>
    </fieldset>
  );
}
