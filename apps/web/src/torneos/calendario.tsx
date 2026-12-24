import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import {
  ErrorApi, type Advertencia, type CalendarioCalculado, type ContextoCalendario, type EquipoCalendario, type FichaTorneo, type InformeEquipo,
  type JornadaCalendario, type ModoOrden, type PartidoCalendario, type VistaCalendario,
} from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista, InsigniaEquipo } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje } from "../comun.ts";
import type { PropsSeccion } from "./seccion.tsx";

const fechaCorta = (f: string | null): string => (f ? new Date(`${f}T12:00:00`).toLocaleDateString("es-CR", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "Fecha por definir");
const textoAdvertencia = (a: Advertencia): string =>
  a.tipo === "equipo_misma_fecha_hora" ? "Un equipo del partido ya juega en esa fecha y hora." : a.tipo === "sede_misma_hora" ? "Esa sede ya está ocupada a esa hora." : "Advertencia del calendario.";

type Props = PropsSeccion & { ficha: FichaTorneo };
type Fallo = { texto: string; rt14: boolean };
const fallo = (e: unknown): Fallo => ({ texto: mensaje(e), rt14: e instanceof ErrorApi && e.codigo === "conflicto_interes" });

export function Calendario({ token, alPerder, ficha }: Props): JSX.Element {
  const torneoId = ficha.torneo.id;
  const [ctx, setCtx] = useState<ContextoCalendario | null>(null);
  const [vista, setVista] = useState<VistaCalendario | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando");
  const [n, setN] = useState(0);
  const [anuncio, setAnuncio] = useState<string | null>(null);
  const [regenerando, setRegenerando] = useState(false);
  const [editores, setEditores] = useState<{ usuario_id: string; correo: string }[]>([]);
  const recargar = (): void => setN((x) => x + 1);
  const pendiente = useRef<string | null>(null);   // el aviso de éxito se muestra cuando ya llegaron los datos nuevos (sin parpadeo ni carreras)

  useEffect(() => {
    let vivo = true;
    if (!ctx) setEstado("cargando");   // al refrescar se conserva la vista actual hasta recibir los datos nuevos
    Promise.all([api.contextoCalendario(token, torneoId), api.obtenerCalendario(token, torneoId), api.listarEditoresTorneo(token, torneoId)])
      .then(([c, v, e]) => { if (!vivo) return; setCtx(c); setVista(v); setEditores(e.items); setEstado("ok"); if (pendiente.current) { setAnuncio(pendiente.current); pendiente.current = null; } })
      .catch((e: unknown) => {
        if (!vivo || alPerder(e)) return;
        setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : "error");
      });
    return () => { vivo = false; };
  }, [torneoId, n]);

  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando el calendario…" />;
  if (estado !== "ok" || !ctx || !vista) return <EstadoVista estado={estado === "ok" ? "error" : estado} alReintentar={recargar} />;
  const hecho = (texto: string): void => { pendiente.current = texto; setAnuncio(null); setRegenerando(false); recargar(); };
  const conflicto = !ctx.conflicto.puede_ejecutar;

  return (
    <>
      {anuncio ? <div role="status"><Aviso tono="ok">{anuncio}</Aviso></div> : null}
      {conflicto ? (
        <Aviso tono="aviso" titulo="Conflicto de interés (RT-14)">
          Usted es o fue delegado de un equipo de este torneo. No puede generar ni regenerar el calendario, ni ajustar o asignar editor en partidos de ese equipo.
          Sí puede consultar, previsualizar y publicar jornadas. Pida a otra persona organizadora o al dueño que ejecute las operaciones restringidas.
          Si ya no es delegado, otro dueño puede levantar la restricción en la sección Accesos.
        </Aviso>
      ) : null}
      {!ctx.calendario ? (
        <Generar token={token} alPerder={alPerder} ctx={ctx} bloqueado={conflicto} regenerar={false} alHecho={hecho} />
      ) : (
        <>
          <section class="tc-tarjeta" aria-labelledby="t-cal">
            <h2 id="t-cal">Calendario vigente · versión {ctx.calendario.version}</h2>
            <div class="tc-meta">
              <span>{ctx.calendario.jornadas} jornadas · {ctx.calendario.partidos} partidos</span>
              <span>{ctx.calendario.vueltas === 2 ? "Ida y vuelta" : "Una vuelta"}</span>
              <Chip>{ctx.calendario.modo_orden === "sorteo" ? `Sorteo · semilla ${ctx.calendario.semilla}` : "Orden manual"}</Chip>
              {ctx.calendario.modificado_manualmente ? <Chip tono="aviso">Modificado manualmente</Chip> : null}
            </div>
            <p data-testid="sin-editor" class="tc-meta">
              {vista.sin_editor > 0 ? <Chip tono="aviso">{vista.sin_editor} partidos sin editor</Chip> : <Chip tono="ok">Todos los partidos tienen editor</Chip>}
            </p>
            <Boton variante="contorno" disabled={conflicto} onClick={() => setRegenerando((x) => !x)}>{regenerando ? "Cancelar regeneración" : "Regenerar calendario"}</Boton>
          </section>
          {regenerando ? <Generar token={token} alPerder={alPerder} ctx={ctx} bloqueado={conflicto} regenerar alHecho={hecho} /> : null}
          <ul class="tc-tarjetas" aria-label="Jornadas">
            {vista.jornadas.map((j) => (
              <li key={j.id}><Jornada token={token} alPerder={alPerder} torneoId={torneoId} jornada={j} jornadas={vista.jornadas} editores={editores} conflicto={ctx.conflicto.equipos} alHecho={hecho} /></li>
            ))}
          </ul>
          <Informe token={token} alPerder={alPerder} torneoId={torneoId} version={ctx.calendario.id + String(vista.partidos)} />
        </>
      )}
    </>
  );
}

// ===== Generar / regenerar: parámetros → vista previa (sin guardar) → confirmación atómica =====
function Generar({ token, alPerder, ctx, bloqueado, regenerar, alHecho }: { token: string; alPerder: (e: unknown) => boolean; ctx: ContextoCalendario; bloqueado: boolean; regenerar: boolean; alHecho: (t: string) => void }): JSX.Element {
  const [modo, setModo] = useState<ModoOrden>("sorteo");
  const [orden, setOrden] = useState<string[]>(ctx.equipos.map((e) => e.id));
  const [prev, setPrev] = useState<{ calendario: CalendarioCalculado; informe: InformeEquipo[] } | null>(null);
  const [acepta, setAcepta] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [err, setErr] = useState<Fallo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const eq = (id: string): EquipoCalendario | undefined => ctx.equipos.find((e) => e.id === id);
  const consec = ctx.consecuencias;
  const hayConsecuencias = !!consec && consec.jornadas_publicadas + consec.partidos_ajustados + consec.editores_asignados > 0;
  const cantidadOk = ctx.equipos.length >= ctx.minimo_equipos && ctx.equipos.length <= ctx.maximo_equipos;
  const parametros = (): { torneo_id: string; modo: ModoOrden; orden?: string[]; semilla?: number } =>
    modo === "manual" ? { torneo_id: ctx.torneo.id, modo, orden } : { torneo_id: ctx.torneo.id, modo, ...(prev?.calendario.semilla != null ? { semilla: prev.calendario.semilla } : {}) };
  const mover = (i: number, d: -1 | 1): void => { const o = [...orden], j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j]!, o[i]!]; setOrden(o); setPrev(null); };
  const previsualizar = async (nuevoSorteo: boolean): Promise<void> => {
    setErr(null); setOcupado(true);
    try {
      const p = modo === "manual" ? { torneo_id: ctx.torneo.id, modo, orden } : { torneo_id: ctx.torneo.id, modo, ...(!nuevoSorteo && prev?.calendario.semilla != null ? { semilla: prev.calendario.semilla } : {}) };
      const r = await api.previsualizarCalendario(token, p);
      setPrev({ calendario: r.calendario, informe: r.informe });
    } catch (e) { if (!alPerder(e)) setErr(fallo(e)); } finally { setOcupado(false); }
  };
  const confirmar = async (): Promise<void> => {
    if (!prev) return;
    setErr(null); setOcupado(true);
    try {
      await api.confirmarCalendario(token, { ...parametros(), ...(regenerar ? { regenerar: true, acepta, motivo } : {}) });
      alHecho(regenerar ? "Calendario regenerado. El anterior quedó archivado." : "Calendario confirmado.");
    } catch (e) { if (!alPerder(e)) setErr(fallo(e)); } finally { setOcupado(false); }
  };
  const porJornada = prev ? Array.from({ length: prev.calendario.jornadas }, (_, i) => prev.calendario.partidos.filter((p) => p.jornada === i + 1)) : [];
  const puedeConfirmar = !!prev && !bloqueado && !ocupado && (!regenerar || ((!hayConsecuencias || acepta) && motivo.trim().length > 0));

  return (
    <section class="tc-tarjeta" aria-labelledby="t-gen">
      <h2 id="t-gen">{regenerar ? "Regenerar calendario" : "Generar calendario"}</h2>
      {!cantidadOk ? <Aviso tono="aviso" titulo="Equipos insuficientes">Se necesitan entre {ctx.minimo_equipos} y {ctx.maximo_equipos} equipos inscritos; hay {ctx.equipos.length}. Inscriba equipos en la sección «Equipos».</Aviso> : null}
      {regenerar && consec ? (
        <Aviso tono="aviso" titulo="Consecuencias de regenerar">
          {hayConsecuencias ? (
            <ul>
              <li>{consec.jornadas_publicadas} jornadas publicadas dejarán de ser visibles.</li>
              <li>{consec.partidos_ajustados} partidos con ajustes manuales se perderán.</li>
              <li>{consec.editores_asignados} asignaciones de editor se retirarán.</li>
            </ul>
          ) : <p>No hay publicaciones, ajustes ni editores que se pierdan.</p>}
          <p>El calendario actual se archiva con su historial.</p>
        </Aviso>
      ) : null}
      <fieldset class="tc-grupo">
        <legend>Orden de los equipos</legend>
        <label class="tc-opcion"><input type="radio" name="modo-orden" checked={modo === "sorteo"} onChange={() => { setModo("sorteo"); setPrev(null); }} /> Sorteo reproducible (con semilla)</label>
        <label class="tc-opcion"><input type="radio" name="modo-orden" checked={modo === "manual"} onChange={() => { setModo("manual"); setPrev(null); }} /> Orden manual</label>
      </fieldset>
      {modo === "manual" ? (
        <ol class="tc-orden" aria-label="Orden manual de los equipos">
          {orden.map((id, i) => (
            <li key={id}>
              <span class="tc-orden__nombre">{eq(id)?.nombre}</span>
              <span class="tc-orden__acciones">
                <Boton variante="contorno" disabled={i === 0} onClick={() => mover(i, -1)}>Subir {eq(id)?.nombre}</Boton>
                <Boton variante="contorno" disabled={i === orden.length - 1} onClick={() => mover(i, 1)}>Bajar {eq(id)?.nombre}</Boton>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      <div class="tc-acciones">
        <Boton disabled={!cantidadOk || ocupado} onClick={() => { void previsualizar(false); }}>{prev ? "Actualizar vista previa" : "Previsualizar"}</Boton>
        {modo === "sorteo" && prev ? <Boton variante="contorno" disabled={ocupado} onClick={() => { void previsualizar(true); }}>Sortear de nuevo</Boton> : null}
      </div>
      {err ? <Aviso tono="error" alerta>{err.texto}</Aviso> : null}
      {prev ? (
        <div data-testid="previsualizacion">
          <h3>Vista previa (no guardada)</h3>
          <p class="tc-meta">
            <span>{prev.calendario.jornadas} jornadas · {prev.calendario.partidos.length} partidos</span>
            {prev.calendario.semilla != null ? <Chip>Semilla {prev.calendario.semilla}</Chip> : null}
          </p>
          {modo === "sorteo" ? <p class="tc-ayuda">Con la misma semilla se obtiene siempre el mismo calendario.</p> : null}
          <ol class="tc-lista">
            {porJornada.map((ps, i) => (
              <li key={i}>
                <strong>Jornada {i + 1}</strong>
                <ul>{ps.map((p) => <li key={`${p.local}-${p.visitante}`}>{eq(p.local)?.abreviatura} vs {eq(p.visitante)?.abreviatura}</li>)}</ul>
              </li>
            ))}
          </ol>
          <TablaInforme informe={prev.informe} />
          {regenerar ? (
            <>
              {hayConsecuencias ? <label class="tc-opcion"><input type="checkbox" checked={acepta} onChange={(e) => setAcepta((e.currentTarget as HTMLInputElement).checked)} /> Acepto las consecuencias de regenerar</label> : null}
              <Campo id="motivo-regen" etiqueta="Motivo de la regeneración" valor={motivo} alCambiar={setMotivo} maxLength={200} requerido />
            </>
          ) : null}
          <Boton disabled={!puedeConfirmar} onClick={() => { void confirmar(); }}>{regenerar ? "Confirmar regeneración" : "Confirmar calendario"}</Boton>
          {bloqueado ? <p class="tc-ayuda">La confirmación no está disponible por el conflicto de interés indicado arriba.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

// ===== Jornada y partidos =====
function Jornada({ token, alPerder, torneoId, jornada, jornadas, editores, conflicto, alHecho }: {
  token: string; alPerder: (e: unknown) => boolean; torneoId: string; jornada: JornadaCalendario; jornadas: JornadaCalendario[];
  editores: { usuario_id: string; correo: string }[]; conflicto: string[]; alHecho: (t: string) => void;
}): JSX.Element {
  const [err, setErr] = useState<Fallo | null>(null);
  const [motivo, setMotivo] = useState("");
  const [despub, setDespub] = useState(false);
  const publicada = jornada.estado === "publicada";
  const publicar = async (pub: boolean): Promise<void> => {
    setErr(null);
    try { await api.publicarJornada(token, jornada.id, pub, pub ? undefined : motivo); alHecho(pub ? `Jornada ${jornada.numero} publicada.` : `Jornada ${jornada.numero} despublicada.`); }
    catch (e) { if (!alPerder(e)) setErr(fallo(e)); }
  };
  return (
    <section class="tc-tarjeta tc-jornada" aria-labelledby={`j-${jornada.numero}`}>
      <h3 id={`j-${jornada.numero}`}>Jornada {jornada.numero}{jornadas.some((j) => j.vuelta === 2) ? ` · Vuelta ${jornada.vuelta}` : ""}</h3>
      <div class="tc-meta"><Chip tono={publicada ? "ok" : undefined}>{publicada ? "Publicada" : "Borrador"}</Chip></div>
      {err ? <Aviso tono="error" alerta>{err.texto}</Aviso> : null}
      <ul class="tc-lista" aria-label={`Partidos de la jornada ${jornada.numero}`}>
        {jornada.partidos.map((p) => (
          <li key={p.id}><Partido token={token} alPerder={alPerder} torneoId={torneoId} p={p} jornadas={jornadas} editores={editores} propio={conflicto.includes(p.local.id) || conflicto.includes(p.visitante.id)} alHecho={alHecho} /></li>
        ))}
      </ul>
      {publicada ? (
        despub ? (
          <>
            <Campo id={`motivo-${jornada.numero}`} etiqueta="Motivo de la despublicación" valor={motivo} alCambiar={setMotivo} maxLength={200} requerido />
            <Boton disabled={motivo.trim() === ""} onClick={() => { void publicar(false); }}>Confirmar despublicación</Boton> <Boton variante="contorno" onClick={() => setDespub(false)}>Cancelar</Boton>
          </>
        ) : <Boton variante="contorno" onClick={() => setDespub(true)}>Despublicar jornada {jornada.numero}</Boton>
      ) : <Boton onClick={() => { void publicar(true); }}>Publicar jornada {jornada.numero}</Boton>}
    </section>
  );
}

function Partido({ token, alPerder, torneoId, p, jornadas, editores, propio, alHecho }: {
  token: string; alPerder: (e: unknown) => boolean; torneoId: string; p: PartidoCalendario; jornadas: JornadaCalendario[];
  editores: { usuario_id: string; correo: string }[]; propio: boolean; alHecho: (t: string) => void;
}): JSX.Element {
  const [abierto, setAbierto] = useState(false);
  const [fecha, setFecha] = useState(p.fecha ?? ""), [hora, setHora] = useState(p.hora ?? ""), [sede, setSede] = useState(p.sede ?? "");
  const [jor, setJor] = useState(String(p.jornada)), [inv, setInv] = useState(false);
  const [adv, setAdv] = useState<Advertencia[]>([]);
  const [err, setErr] = useState<Fallo | null>(null);
  const [editor, setEditor] = useState(p.editor?.usuario_id ?? "");
  const cambios = () => ({ ...(Number(jor) !== p.jornada ? { jornada: Number(jor) } : {}), fecha: fecha || null, hora: hora || null, sede: sede.trim() || null, ...(inv ? { intercambiar_localia: true } : {}) });
  const aplicar = async (confirma: boolean): Promise<void> => {
    setErr(null);
    try {
      if (!confirma) {
        const v = await api.previsualizarAjuste(token, torneoId, p.id, cambios());
        if (v.advertencias.length > 0) { setAdv(v.advertencias); return; }
      }
      await api.ajustarPartido(token, { torneo_id: torneoId, partido_id: p.id, version_base: p.version, cambios: cambios(), confirma });
      alHecho("Ajuste guardado y auditado.");
    } catch (e) { if (!alPerder(e)) setErr(fallo(e)); }
  };
  const asignar = async (): Promise<void> => {
    setErr(null);
    try { await api.asignarEditor(token, torneoId, p.id, editor); alHecho("Editor asignado."); } catch (e) { if (!alPerder(e)) setErr(fallo(e)); }
  };
  const quitar = async (): Promise<void> => {
    setErr(null);
    try { await api.quitarEditor(token, torneoId, p.id, "Retirado por la organización"); alHecho("Editor retirado."); } catch (e) { if (!alPerder(e)) setErr(fallo(e)); }
  };
  return (
    <div class="tc-partido" data-testid="partido">
      <div class="tc-equipo"><InsigniaEquipo abreviatura={p.local.abreviatura} principal={p.local.color_principal} secundario={p.local.color_secundario} /><span class="tc-equipo__nombre">{p.local.nombre}</span></div>
      <span aria-hidden="true">vs</span><span class="tc-solo-lectores"> contra </span>
      <div class="tc-equipo"><InsigniaEquipo abreviatura={p.visitante.abreviatura} principal={p.visitante.color_principal} secundario={p.visitante.color_secundario} /><span class="tc-equipo__nombre">{p.visitante.nombre}</span></div>
      <p class="tc-meta">
        <span>{fechaCorta(p.fecha)}</span><span>{p.hora ?? "Hora por definir"}</span><span>{p.sede ?? "Sede por definir"}</span>
        {p.editor ? <Chip tono="ok">Editor: {p.editor.correo}</Chip> : <Chip tono="aviso">Sin editor</Chip>}
      </p>
      {propio ? <p class="tc-ayuda">Partido de un equipo con el que tiene conflicto de interés: solo lectura.</p> : null}
      {err ? <Aviso tono="error" alerta>{err.texto}</Aviso> : null}
      {!propio ? (
        <>
          <Boton variante="contorno" onClick={() => setAbierto((x) => !x)}>{abierto ? "Cerrar ajuste" : "Ajustar partido"}</Boton>
          {abierto ? (
            <div class="tc-tarjeta" role="group" aria-label="Ajustar partido">
              <div class="tc-campo"><label class="tc-etiqueta" for={`jor-${p.id}`}>Jornada</label>
                <select id={`jor-${p.id}`} class="tc-select" value={jor} onChange={(e) => setJor((e.currentTarget as HTMLSelectElement).value)}>
                  {jornadas.filter((j) => j.vuelta === p.vuelta).map((j) => <option key={j.id} value={String(j.numero)}>Jornada {j.numero}</option>)}
                </select></div>
              <div class="tc-campo"><label class="tc-etiqueta" for={`fe-${p.id}`}>Fecha</label>
                <input id={`fe-${p.id}`} class="tc-entrada" type="date" value={fecha} onInput={(e) => { setFecha((e.currentTarget as HTMLInputElement).value); setAdv([]); }} /></div>
              <div class="tc-campo"><label class="tc-etiqueta" for={`ho-${p.id}`}>Hora</label>
                <input id={`ho-${p.id}`} class="tc-entrada" type="time" value={hora} onInput={(e) => { setHora((e.currentTarget as HTMLInputElement).value); setAdv([]); }} /></div>
              <Campo id={`se-${p.id}`} etiqueta="Sede" valor={sede} alCambiar={(v) => { setSede(v); setAdv([]); }} maxLength={100} />
              <label class="tc-opcion"><input type="checkbox" checked={inv} onChange={(e) => setInv((e.currentTarget as HTMLInputElement).checked)} /> Intercambiar localía</label>
              {adv.length > 0 ? <Aviso tono="aviso" titulo="Advertencias" alerta><ul>{adv.map((a, i) => <li key={i}>{textoAdvertencia(a)}</li>)}</ul></Aviso> : null}
              <Boton onClick={() => { void aplicar(adv.length > 0); }}>{adv.length > 0 ? "Confirmar a pesar de las advertencias" : "Guardar ajuste"}</Boton>
            </div>
          ) : null}
          {editores.length > 0 ? (
            <div class="tc-campo"><label class="tc-etiqueta" for={`ed-${p.id}`}>Editor del partido</label>
              <select id={`ed-${p.id}`} class="tc-select" value={editor} onChange={(e) => setEditor((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">Elija una persona editora</option>
                {editores.map((x) => <option key={x.usuario_id} value={x.usuario_id}>{x.correo}</option>)}
              </select>
              <div class="tc-acciones"><Boton variante="contorno" disabled={editor === "" || editor === p.editor?.usuario_id} onClick={() => { void asignar(); }}>{p.editor ? "Reasignar editor" : "Asignar editor"}</Boton>
                {p.editor ? <Boton variante="contorno" onClick={() => { void quitar(); }}>Quitar editor</Boton> : null}</div>
            </div>
          ) : <p class="tc-ayuda">No hay editores del torneo para asignar. Invítelos desde «Accesos».</p>}
        </>
      ) : null}
    </div>
  );
}

// ===== Informe de localías y descansos (RD-CAL-09) =====
function TablaInforme({ informe }: { informe: InformeEquipo[] }): JSX.Element {
  return (
    <div style={{ overflowX: "auto" }} role="region" aria-label="Tabla de localías y descansos" tabIndex={0}>
      <table class="tc-tabla" data-testid="informe">
        <caption>Localías y descansos por equipo</caption>
        <thead><tr><th scope="col">Equipo</th><th scope="col">Local</th><th scope="col">Visitante</th><th scope="col">Racha local</th><th scope="col">Racha visitante</th><th scope="col">Descansa en</th></tr></thead>
        <tbody>
          {informe.map((i) => (
            <tr key={i.equipo}><th scope="row">{i.nombre || i.abreviatura}</th><td>{i.locales}</td><td>{i.visitantes}</td><td>{i.rachaMaxLocal}</td><td>{i.rachaMaxVisitante}</td><td>{i.descansos.length === 0 ? "—" : `Jornada ${i.descansos.join(", ")}`}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Informe({ token, alPerder, torneoId, version }: { token: string; alPerder: (e: unknown) => boolean; torneoId: string; version: string }): JSX.Element {
  const [inf, setInf] = useState<InformeEquipo[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    api.informeCalendario(token, torneoId).then((r) => { if (vivo) setInf(r.equipos); }).catch((e: unknown) => { if (vivo && !alPerder(e)) setError(true); });
    return () => { vivo = false; };
  }, [torneoId, version]);
  return (
    <section class="tc-tarjeta" aria-labelledby="t-inf">
      <h2 id="t-inf">Informe de localías y descansos</h2>
      <p class="tc-ayuda">El método del círculo no garantiza un equilibrio perfecto de localías; este informe muestra el resultado real.</p>
      {error ? <Aviso tono="error">No se pudo cargar el informe.</Aviso> : inf ? <TablaInforme informe={inf} /> : <EstadoVista estado="cargando" mensaje="Cargando informe…" />}
    </section>
  );
}
