import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { faltaJugador, posibleDuplicado, proyectar, exportarResumen, resumenDeCaptura, sePuedeReaplicar, venceEn, versionServidor, RETENCION_DIAS, type OperacionLocal } from "@torneo/domain";
import { Aviso, Boton, Chip, InsigniaEquipo } from "@torneo/ui";
import { sinConexion, type EstadoServicio } from "./servicio.ts";
import { MOTIVOS } from "./motivos.ts";
import type { PartidoPreparado } from "./almacen.ts";

/** Se suscribe al servicio: el componente se vuelve a pintar con cada cambio de conexión, cola o sincronización. */
export function useSinConexion(): EstadoServicio {
  const [, setN] = useState(0);
  useEffect(() => sinConexion.suscribir(() => setN((x) => x + 1)), []);
  return sinConexion.estado;
}

const dia = (t: number): string => new Date(t).toLocaleDateString("es-CR", { dateStyle: "long" });
const hora = (t: number): string => new Date(t).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" });

/** Indicador global (desktop y móvil): conexión, pendientes, sincronización y «Sincronizar ahora». Texto + icono; no depende del color. */
export function IndicadorConexion(): JSX.Element | null {
  const s = useSinConexion();
  const tieneCola = (sinConexion.cola?.ops.length ?? 0) > 0 || s.preparacion !== null;
  if (!s.listo || (!tieneCola && s.enLinea && !s.sincronizando)) return null;
  const hayPend = s.pendientes > 0;
  return (
    <div class="tc-conexion" data-testid="indicador-conexion" role="status" aria-live="polite">
      <Chip tono={s.enLinea ? "ok" : "aviso"}>{s.enLinea ? "En línea" : "Sin conexión"}</Chip>
      {hayPend ? <Chip tono="aviso"><span data-testid="pendientes">{s.pendientes}</span>&nbsp;{s.pendientes === 1 ? "pendiente" : "pendientes"}</Chip> : null}
      {s.enConflicto > 0 ? <Chip tono="error">{s.enConflicto} en conflicto</Chip> : null}
      {s.rechazadas > 0 ? <Chip tono="error">{s.rechazadas} rechazada{s.rechazadas === 1 ? "" : "s"}</Chip> : null}
      {s.sincronizando ? <span>Sincronizando…</span> : null}
      {hayPend && !s.sincronizando ? <button type="button" class="tc-btn tc-btn--secundario tc-btn--mini" onClick={() => void sinConexion.sincronizar()}>Sincronizar ahora</button> : null}
    </div>
  );
}

const ETQ_OP: Record<string, string> = { iniciar: "Iniciar partido", marcador: "Marcador", suspender: "Suspender", reanudar: "Reanudar", finalizar: "Finalizar", registrar: "Evento" };
const ETQ_EST: Record<OperacionLocal["estado"], string> = { pendiente: "Pendiente de enviar", enviando: "Enviando", confirmada: "Confirmada por el servidor", en_conflicto: "En conflicto: requiere su decisión", rechazada: "Rechazada por el servidor" };
const ICO_EST: Record<OperacionLocal["estado"], string> = { pendiente: "◔", enviando: "↻", confirmada: "✓", en_conflicto: "⚠", rechazada: "✕" };
const TONO_EST: Record<OperacionLocal["estado"], "ok" | "aviso" | "error" | undefined> = { pendiente: "aviso", enviando: "aviso", confirmada: "ok", en_conflicto: "error", rechazada: "error" };
const textoOp = (o: OperacionLocal, p: PartidoPreparado | undefined): string => {
  if (o.tipo === "evento") {
    const j = p?.jugadores.find((x) => x.id === o.datos["jugador_id"]);
    return `${String(o.datos["tipo"])} · ${j ? `#${j.dorsal ?? "s/d"} ${j.etiqueta}` : "jugador"}`;
  }
  if (o.operacion === "marcador" || o.operacion === "finalizar") return `${ETQ_OP[o.operacion]} ${String(o.datos["goles_local"])} - ${String(o.datos["goles_visitante"])}`;
  return ETQ_OP[o.operacion] ?? o.operacion;
};

const ETQ_PARTIDO: Record<string, string> = { programado: "Programado", en_juego: "En juego", suspendido: "Suspendido", finalizado: "Finalizado", wo: "W.O." };
const ESTADO_CAPTURADO: Record<string, string> = { iniciar: "en_juego", marcador: "en_juego", suspender: "suspendido", reanudar: "en_juego", finalizar: "finalizado" };
/** OFF-09 · Su captura y lo oficial, lado a lado, antes de decidir. */
function Comparacion({ o }: { o: OperacionLocal }): JSX.Element | null {
  const v = versionServidor(o);
  if (!v) return null;
  const oficial = v.goles_local === null ? "Sin marcador" : `${v.goles_local} - ${v.goles_visitante}`, estado = ETQ_PARTIDO[v.estado] ?? v.estado;
  const conMarcador = o.operacion === "marcador" || o.operacion === "finalizar";
  return (
    <>
      {o.tipo === "partido" ? (
        <table class="tc-tabla" data-testid="comparacion">
          <caption>Compare antes de decidir</caption>
          <thead><tr><td /><th scope="col">Su captura</th><th scope="col">Servidor</th></tr></thead>
          <tbody>
            <tr><th scope="row">Marcador</th><td>{conMarcador ? `${String(o.datos["goles_local"])} - ${String(o.datos["goles_visitante"])}` : "Sin cambio"}</td><td>{oficial}</td></tr>
            <tr><th scope="row">Estado</th><td>{ETQ_PARTIDO[ESTADO_CAPTURADO[o.operacion] ?? ""]}</td><td>{estado}</td></tr>
          </tbody>
        </table>
      ) : <p data-testid="comparacion">En el servidor: {estado}, {oficial}.</p>}
      {v.estado === "finalizado" || v.estado === "wo" ? <p>El partido ya está cerrado en el servidor y esta captura no se puede aplicar. Si el resultado oficial no es correcto, pida la corrección a quien organiza.</p>
        : sePuedeReaplicar(o) && conMarcador ? <p>Si la aplica, su marcador reemplaza el del servidor.</p> : null}
    </>
  );
}

/** OFF-09 fila 6 · Elegir otro jugador del mismo equipo (así no cambia a quién se acredita) sin perder la captura ni las posteriores. */
function OtroJugador({ o, p }: { o: OperacionLocal; p: PartidoPreparado }): JSX.Element {
  const actual = p.jugadores.find((x) => x.id === o.datos["jugador_id"]);
  const otros = actual ? p.jugadores.filter((x) => x.inscripcion_id === actual.inscripcion_id && x.id !== actual.id) : [];
  const [jug, setJug] = useState("");
  if (otros.length === 0) return <p>No hay otro jugador de ese equipo preparado en este dispositivo.</p>;
  return (
    <p>
      <label>Jugador correcto <select value={jug} onChange={(e) => setJug((e.target as HTMLSelectElement).value)}><option value="">Elija…</option>{otros.map((x) => <option key={x.id} value={x.id}>#{x.dorsal ?? "s/d"} {x.etiqueta}</option>)}</select></label>{" "}
      <Boton variante="contorno" disabled={jug === ""} onClick={() => void sinConexion.cambiarJugador(o.id, jug)}>Cambiar jugador y enviar</Boton>
    </p>
  );
}

export function Captura({ token, alPerder }: { token: string; alPerder: (e: unknown) => boolean }): JSX.Element {
  const s = useSinConexion();
  const [error, setError] = useState<string | null>(null);
  const [preparando, setPreparando] = useState(false);
  useEffect(() => { void sinConexion.iniciar(token); }, [token]);
  const preparar = async (): Promise<void> => {
    setPreparando(true); setError(null);
    try { await sinConexion.preparar(); } catch (e) { if (!alPerder(e)) setError("No se pudo preparar el dispositivo. Verifique la conexión e intente de nuevo."); } finally { setPreparando(false); }
  };
  if (!s.listo) return <p>Preparando el almacenamiento local…</p>;
  const prep = s.preparacion;
  const viejo = prep ? Date.now() - prep.preparado_en > 24 * 3600_000 : false;
  return (
    <>
      <Aviso tono="info" titulo="Trabajo sin conexión">Lo que capture aquí se guarda en este dispositivo y se envía al reconectar. Un dato local <strong>no es oficial</strong> hasta que el servidor lo confirma.</Aviso>
      {!s.persistente ? <Aviso tono="aviso" titulo="Almacenamiento no garantizado">Este navegador no permite guardar datos locales de forma duradera: si cierra la aplicación sin conexión podría perder lo capturado.</Aviso> : null}
      {s.almacenamientoPersistente === false ? <Aviso tono="aviso" titulo="Almacenamiento no garantizado">El navegador puede borrar los datos locales si necesita espacio. Sincronice cuanto antes.</Aviso> : null}
      {!s.sesion ? <Aviso tono="aviso" titulo="Sesión no vigente" alerta>Puede seguir capturando, pero para sincronizar debe volver a iniciar sesión con conexión.</Aviso> : null}
      {s.desfaseReloj ? <Aviso tono="aviso" titulo="Reloj del dispositivo">La hora de este dispositivo difiere más de 5 minutos de la del servidor. El orden de las operaciones no se ve afectado, pero revise la hora.</Aviso> : null}
      {s.ultimoError ? <Aviso tono="error" alerta>{s.ultimoError}</Aviso> : null}
      <p data-testid="estado-preparacion">
        {prep ? <>Listo para trabajar sin conexión — preparado {hora(prep.preparado_en)}</> : "Sin preparar"}
        {viejo ? <> · <strong>Preparado hace más de 24 h: vuelva a preparar con conexión.</strong></> : null}
      </p>
      <p class="tc-ayuda" data-testid="advertencia-local">Lo guardado en este dispositivo no se conserva indefinidamente y el navegador puede eliminarlo. Sincronice cuanto antes.</p>
      <p><Boton variante="contorno" onClick={() => void preparar()} disabled={preparando || !navigator.onLine}>{preparando ? "Preparando…" : prep ? "Volver a preparar" : "Preparar este dispositivo"}</Boton></p>
      {prep && prep.partidos.length === 0 ? <Aviso tono="info">No tiene partidos asignados pendientes de jugar.</Aviso> : null}
      <ul class="tc-tarjetas" aria-label="Partidos preparados">
        {prep?.partidos.map((p) => <li key={p.partido_id}><TarjetaCaptura p={p} /></li>)}
      </ul>
      <Cola />
    </>
  );
}

function TarjetaCaptura({ p }: { p: PartidoPreparado }): JSX.Element {
  const s = useSinConexion();
  const ops = sinConexion.cola?.deUsuario(p.partido_id) ?? [];
  const proy = proyectar(p.base, ops);
  const [local, setLocal] = useState<number>(proy.goles_local), [visit, setVisit] = useState<number>(proy.goles_visitante);
  const [jug, setJug] = useState<string>(p.jugadores[0]?.id ?? "");
  const [tipo, setTipo] = useState<"gol" | "autogol" | "amarilla" | "roja">("gol");
  const [modo, setModo] = useState<"nuevo" | "atribuir">("nuevo");
  const [motivo, setMotivo] = useState("");
  const [confirma, setConfirma] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [deshacerId, setDeshacerId] = useState<string | null>(null);
  const ultimo = useRef<{ k: string; t: number }>({ k: "", t: 0 });
  useEffect(() => { setLocal(proy.goles_local); setVisit(proy.goles_visitante); }, [proy.goles_local, proy.goles_visitante]);
  useEffect(() => { if (!deshacerId) return; const t = setTimeout(() => setDeshacerId(null), 10_000); return () => clearTimeout(t); }, [deshacerId]);
  const version = Math.max(p.base.version, ...ops.map((o) => o.version_servidor ?? 0));
  const guardar = async (operacion: string, tipoOp: "partido" | "evento", datos: Record<string, unknown>, meta: Record<string, unknown> = {}, texto: string): Promise<void> => {
    // OFF-14: el mismo toque repetido en ≤500 ms no duplica la operación.
    const t = Date.now(), k = `${operacion}:${JSON.stringify(datos)}`; if (k === ultimo.current.k && t - ultimo.current.t < 500) return; ultimo.current = { k, t };
    const repetido = tipoOp === "evento" && posibleDuplicado(ops, datos, t);
    try {
      const o = await sinConexion.capturar({ torneo_id: p.torneo_id, partido_id: p.partido_id, tipo: tipoOp, operacion, version_base: version, datos, meta });
      setDeshacerId(o.id); setMsg(`${repetido ? "Posible duplicado: ya registró el mismo evento de ese jugador hace menos de un minuto. Si fue un error, deshágalo. " : ""}${texto} Guardado en este dispositivo${s.enLinea ? "; enviando al servidor." : "; se enviará al reconectar."}`);
    } catch (e) { setMsg((e as { codigo?: string }).codigo === "cola_llena" ? "El almacenamiento local está lleno. Sincronice antes de seguir capturando." : "No se pudo guardar en este dispositivo."); }
  };
  const lado = (inscripcion: string): "local" | "visitante" => (inscripcion === p.local.id ? "local" : "visitante");
  const j = p.jugadores.find((x) => x.id === jug);
  const estado = proy.estado;
  const sinOps = ops.filter((o) => o.estado !== "confirmada").length;
  const bloqueado = ops.some((o) => o.estado === "en_conflicto" || o.estado === "rechazada");
  return (
    <section class="tc-tarjeta" data-testid="captura-partido" aria-label={`${p.local.abreviatura} contra ${p.visitante.abreviatura}`}>
      <h2 class="tc-subtitulo">{p.torneo} · Jornada {p.jornada}</h2>
      <p class="tc-partido">
        <InsigniaEquipo abreviatura={p.local.abreviatura} principal="#0A2358" secundario="#FFFFFF" /> <span>{p.local.nombre}</span>
        <strong data-testid="marcador-confirmado" aria-label="Marcador confirmado por el servidor"> {p.base.goles_local ?? "–"} - {p.base.goles_visitante ?? "–"} </strong>
        <span>{p.visitante.nombre}</span> <InsigniaEquipo abreviatura={p.visitante.abreviatura} principal="#0A2358" secundario="#FFFFFF" />
      </p>
      <p>Último estado confirmado: <Chip>{p.base.estado.replace("_", " ")}</Chip></p>
      {proy.hayLocal ? (
        <p data-testid="marcador-local"><Chip tono="aviso">Local, sin confirmar</Chip> {proy.estado.replace("_", " ")} · <strong>{proy.goles_local} - {proy.goles_visitante}</strong>{proy.finalizacionPendiente ? " · finalización pendiente" : ""}</p>
      ) : null}
      {bloqueado ? <Aviso tono="aviso" titulo="Hay operaciones que requieren su decisión">Mientras no resuelva el conflicto o el rechazo, las operaciones siguientes de este partido quedan bloqueadas.</Aviso> : null}
      <div class="tc-acciones" role="group" aria-label="Acciones sin conexión">
        {estado === "programado" ? <Boton onClick={() => void guardar("iniciar", "partido", {}, {}, "Inicio del partido.")}>Iniciar partido</Boton> : null}
        {estado === "suspendido" ? <Boton onClick={() => void guardar("reanudar", "partido", {}, {}, "Reanudación.")}>Reanudar</Boton> : null}
      </div>
      {estado === "en_juego" ? (
        <>
          <fieldset class="tc-fieldset"><legend>Marcador</legend>
            <label>{p.local.abreviatura} <input type="number" min={0} max={99} value={local} onInput={(e) => setLocal(Number((e.target as HTMLInputElement).value))} aria-label={`Goles de ${p.local.nombre}`} /></label>{" "}
            <label>{p.visitante.abreviatura} <input type="number" min={0} max={99} value={visit} onInput={(e) => setVisit(Number((e.target as HTMLInputElement).value))} aria-label={`Goles de ${p.visitante.nombre}`} /></label>{" "}
            <Boton onClick={() => void guardar("marcador", "partido", { goles_local: local, goles_visitante: visit }, {}, `Marcador ${local}-${visit}.`)}>Guardar marcador</Boton>
          </fieldset>
          <fieldset class="tc-fieldset"><legend>Evento</legend>
            <label>Jugador <select value={jug} onChange={(e) => setJug((e.target as HTMLSelectElement).value)}>{p.jugadores.map((x) => <option key={x.id} value={x.id}>#{x.dorsal ?? "s/d"} {x.etiqueta} ({x.inscripcion_id === p.local.id ? p.local.abreviatura : p.visitante.abreviatura})</option>)}</select></label>{" "}
            <label>Tipo <select value={tipo} onChange={(e) => setTipo((e.target as HTMLSelectElement).value as typeof tipo)}><option value="gol">Gol</option><option value="autogol">Autogol</option><option value="amarilla">Amarilla</option><option value="roja">Roja</option></select></label>{" "}
            {tipo === "gol" || tipo === "autogol" ? <label>Marcador <select value={modo} onChange={(e) => setModo((e.target as HTMLSelectElement).value as typeof modo)}><option value="nuevo">Suma al marcador</option><option value="atribuir">Solo atribuir a un gol ya contado</option></select></label> : null}{" "}
            <Boton disabled={!j} onClick={() => { if (!j) return; const credito = lado(j.inscripcion_id); const lad = tipo === "autogol" ? (credito === "local" ? "visitante" : "local") : credito;
              const datos: Record<string, unknown> = tipo === "gol" || tipo === "autogol" ? { tipo, jugador_id: j.id, modo } : { tipo, jugador_id: j.id };
              void guardar("registrar", "evento", datos, { lado: lad }, `${tipo} de #${j.dorsal ?? "s/d"}.`); }}>Registrar evento</Boton>
          </fieldset>
          <fieldset class="tc-fieldset"><legend>Suspender o finalizar</legend>
            <label>Motivo de la suspensión <input value={motivo} maxLength={200} onInput={(e) => setMotivo((e.target as HTMLInputElement).value)} /></label>{" "}
            <Boton variante="contorno" disabled={motivo.trim().length < 3} onClick={() => void guardar("suspender", "partido", { motivo: motivo.trim() }, {}, "Suspensión.")}>Suspender</Boton>
            <p><label><input type="checkbox" checked={confirma} onChange={(e) => setConfirma((e.target as HTMLInputElement).checked)} /> Confirmo que el marcador {proy.goles_local} - {proy.goles_visitante} es el final</label></p>
            <Boton disabled={!confirma} onClick={() => { void guardar("finalizar", "partido", { goles_local: proy.goles_local, goles_visitante: proy.goles_visitante, confirma: true }, {}, "Finalización pendiente."); setConfirma(false); }}>Finalizar (se confirma al sincronizar)</Boton>
          </fieldset>
        </>
      ) : null}
      <div role="status" aria-live="polite">
        {msg ? <p data-testid="confirmacion-local">{msg}{deshacerId ? <> <button type="button" class="tc-btn tc-btn--secundario tc-btn--mini" onClick={() => { void sinConexion.deshacer(deshacerId).then((ok) => { setMsg(ok ? "Operación deshecha." : "Ya no se puede deshacer."); setDeshacerId(null); }); }}>Deshacer</button></> : null}</p> : null}
      </div>
      {sinOps === 0 && ops.length > 0 ? <p>Todo lo capturado en este partido está confirmado por el servidor.</p> : null}
    </section>
  );
}

/** Panel de la cola: estado de cada operación, conflictos y retención (OFF-04, OFF-09, OFF-10). */
function Cola(): JSX.Element | null {
  const s = useSinConexion();
  const [exportado, setExportado] = useState<{ partido: string; texto: string; copiado: boolean } | null>(null);
  const exportar = async (partido: string, texto: string): Promise<void> => {
    let copiado = false;
    try { await navigator.clipboard.writeText(texto); copiado = true; } catch { /* sin permiso o sin soporte: queda visible para copiarlo a mano */ }
    setExportado({ partido, texto, copiado });
  };
  const cola = sinConexion.cola;
  if (!cola) return null;
  const ops = cola.ops;
  const avisos = cola.avisos();
  const porPartido = new Map<string, PartidoPreparado>(s.preparacion?.partidos.map((p) => [p.partido_id, p]) ?? []);
  const partidos = [...new Set(ops.map((o) => o.partido_id))];
  return (
    <section aria-label="Operaciones locales" data-testid="panel-cola">
      <h2 class="tc-subtitulo">Operaciones en este dispositivo</h2>
      <p>{s.pendientes} pendientes · {s.confirmadas} confirmadas · {s.enConflicto} en conflicto · {s.rechazadas} rechazadas. Las operaciones sin resolver se conservan {RETENCION_DIAS} días.</p>
      {s.vencidas ? <Aviso tono="aviso" titulo="Operaciones eliminadas por vencimiento">{s.vencidas.cantidad === 1 ? "Se eliminó 1 operación sin resolver" : `Se eliminaron ${s.vencidas.cantidad} operaciones sin resolver`} de este dispositivo el {dia(s.vencidas.fecha)}, tras {RETENCION_DIAS} días. <Boton variante="contorno" onClick={() => void sinConexion.constanciaLeida()}>Entendido</Boton></Aviso> : null}
      {avisos.length > 0 ? <Aviso tono="aviso" titulo="Operaciones por vencer">{avisos.length} operación(es) sin resolver vencen en {avisos.some((a) => a.nivel === 1) ? "1 día o menos" : "7 días o menos"}; si vencen se eliminan de este dispositivo.</Aviso> : null}
      {s.ultimo && s.ultimo.enviadas > 0 ? <p data-testid="resumen-sync">Última sincronización: {s.ultimo.confirmadas} confirmadas, {s.ultimo.conflictos} en conflicto, {s.ultimo.rechazadas} rechazadas.</p> : null}
      {ops.length === 0 ? <p>No hay operaciones locales.</p> : null}
      {partidos.map((pid) => {
        const p = porPartido.get(pid), suyas = ops.filter((o) => o.partido_id === pid);
        // El resumen sale de lo capturado: sigue disponible si se retiró la asignación y el partido ya no está preparado (OFF-11).
        const resumen = resumenDeCaptura(suyas) ?? (p ? { local: p.local.abreviatura, visitante: p.visitante.abreviatura, ...proyectar(p.base, suyas) } : null);
        const sinResolver = suyas.some((o) => o.estado === "en_conflicto" || o.estado === "rechazada");
        return (
          <div key={pid}>
            <h3>{resumen ? `${resumen.local} - ${resumen.visitante}` : "Partido"}</h3>
            <ol class="tc-cola">
              {suyas.map((o) => {
                const bloq = cola.bloqueada(o);
                return (
                  <li key={o.id} data-testid="op-local" data-estado={o.estado}>
                    <Chip tono={TONO_EST[o.estado]}><span aria-hidden="true">{ICO_EST[o.estado]}</span>&nbsp;{bloq ? "Bloqueada por operación anterior" : ETQ_EST[o.estado]}</Chip>{" "}
                    <span>{textoOp(o, p)}</span>
                    {o.codigo ? <p>{MOTIVOS[o.codigo] ?? "El servidor no pudo aplicar esta operación."}</p> : null}
                    <Comparacion o={o} />
                    {faltaJugador(o) && p ? <OtroJugador o={o} p={p} /> : null}
                    {o.estado === "en_conflicto" || o.estado === "rechazada" ? <p class="tc-ayuda">Se conserva en este dispositivo hasta el {dia(venceEn(o))}; después se elimina.</p> : null}
                    {o.estado === "en_conflicto" || o.estado === "rechazada" ? (
                      <p>
                        {sePuedeReaplicar(o) ? <><Boton variante="contorno" onClick={() => void sinConexion.reaplicar(o.id)}>Aplicar sobre la versión actual</Boton>{" "}</> : null}
                        <Boton variante="contorno" onClick={() => { if (window.confirm("¿Descartar esta operación y las posteriores de este partido que aún no se enviaron? No se puede deshacer.")) void sinConexion.descartar(o.id); }}>Descartar…</Boton>
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            {sinResolver && resumen ? <p><Boton variante="contorno" onClick={() => void exportar(pid, exportarResumen({ partido_id: pid, local: resumen.local, visitante: resumen.visitante }, resumen))}>Copiar resumen<span class="tc-solo-lectores"> de {resumen.local} - {resumen.visitante}</span></Boton></p> : null}
            {exportado?.partido === pid ? (
              <Aviso tono="info" titulo={exportado.copiado ? "Resumen copiado (no oficial)" : "Resumen local (no oficial)"}>
                {exportado.copiado ? null : "No se pudo copiar automáticamente: selecciónelo y cópielo. "}Contiene solo el partido, los equipos y el marcador; no se puede volver a importar.
                <pre data-testid="resumen-exportado" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{exportado.texto}</pre>
              </Aviso>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
