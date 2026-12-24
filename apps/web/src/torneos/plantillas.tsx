import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import {
  ErrorApi, type EquipoRef, type FichaTorneo, type Jugador, type MiPlantilla, type PendienteVerificacion, type PosicionJugador, type VistaPlantillas,
} from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista, InsigniaEquipo } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje } from "../comun.ts";
import type { PropsSeccion } from "./seccion.tsx";

const POSICIONES: { v: PosicionJugador; t: string }[] = [
  { v: "portero", t: "Portero" }, { v: "defensa", t: "Defensa" }, { v: "mediocampista", t: "Mediocampista" }, { v: "delantero", t: "Delantero" },
];
const NOMBRE_POS: Record<PosicionJugador, string> = { portero: "Portero", defensa: "Defensa", mediocampista: "Mediocampista", delantero: "Delantero" };
const MIN_MOTIVO = 10;
const dorsalEntero = (t: string): number | null | "mal" => (t.trim() === "" ? null : /^\d{1,2}$/.test(t.trim()) ? Number(t) : "mal");

interface FormJugador { nombre: string; apellidos: string; dorsal: string; posicion: "" | PosicionJugador; esMenor: boolean }
const vacio: FormJugador = { nombre: "", apellidos: "", dorsal: "", posicion: "", esMenor: false };
const desde = (j: Jugador): FormJugador => ({ nombre: j.nombre, apellidos: j.apellidos, dorsal: j.dorsal === null ? "" : String(j.dorsal), posicion: j.posicion ?? "", esMenor: j.es_menor });

export interface PropsEquipoPlantilla {
  token: string; alPerder: (e: unknown) => boolean; torneoId: string;
  equipo: EquipoRef & { color_principal: string; color_secundario: string }; jugadores: Jugador[]; bajas?: number;
  alHecho: (texto: string) => void;
}

/** Plantilla de UN equipo: altas, edición y bajas. La autorización real (delegado solo de su equipo; dueño/organizador de todos) la decide PostgreSQL. */
export function PanelEquipo(p: PropsEquipoPlantilla): JSX.Element {
  const { equipo: e } = p;
  const [modo, setModo] = useState<null | { id: string | null; version: number }>(null);
  const [f, setF] = useState<FormJugador>(vacio);
  const [baja, setBaja] = useState<Jugador | null>(null);
  const [motivo, setMotivo] = useState("");
  const [err, setErr] = useState<{ texto: string; version: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const intencion = useRef<{ firma: string; clave: string } | null>(null);
  const claveDe = (firma: string): string => {
    if (intencion.current?.firma !== firma) intencion.current = { firma, clave: crypto.randomUUID() };
    return intencion.current.clave;
  };
  const dor = dorsalEntero(f.dorsal);
  const formOk = f.nombre.trim().length > 0 && f.apellidos.trim().length > 0 && dor !== "mal";

  const enviar = async (cuerpo: { operacion: "alta" | "editar" | "baja"; jugador?: Jugador; datos: Record<string, unknown> }, exito: string): Promise<void> => {
    setErr(null); setOcupado(true);
    try {
      const firma = JSON.stringify([cuerpo.operacion, cuerpo.jugador?.id ?? null, cuerpo.jugador?.version ?? null, cuerpo.datos]);
      const r = await api.operarJugador(p.token, {
        torneo_id: p.torneoId, inscripcion_id: e.id, operacion: cuerpo.operacion, clave_idempotencia: claveDe(firma),
        ...(cuerpo.jugador ? { jugador_id: cuerpo.jugador.id, version_base: cuerpo.jugador.version } : {}), datos: cuerpo.datos,
      });
      intencion.current = null; setModo(null); setBaja(null); setMotivo(""); setF(vacio);
      p.alHecho(r.requiere_verificacion ? `${exito} Quedó pendiente de verificación porque existe otro jugador con el mismo nombre.` : exito);
    } catch (x) { if (!p.alPerder(x)) setErr({ texto: mensaje(x), version: x instanceof ErrorApi && x.codigo === "version_desactualizada" }); } finally { setOcupado(false); }
  };
  const guardar = (): void => {
    if (!formOk) return;
    const datos: Record<string, unknown> = { nombre: f.nombre.trim(), apellidos: f.apellidos.trim(), es_menor: f.esMenor, dorsal: dor, posicion: f.posicion === "" ? null : f.posicion };
    if (modo?.id) {
      const j = p.jugadores.find((x) => x.id === modo.id);
      if (j) void enviar({ operacion: "editar", jugador: j, datos }, "Jugador actualizado.");
    } else {
      if (dor === null) delete datos["dorsal"];
      if (f.posicion === "") delete datos["posicion"];
      void enviar({ operacion: "alta", datos }, "Jugador agregado.");
    }
  };
  const idf = `pj-${e.id}`;

  return (
    <section class="tc-tarjeta" aria-labelledby={`${idf}-t`} data-testid="plantilla-equipo">
      <div class="tc-equipo"><InsigniaEquipo abreviatura={e.abreviatura} principal={e.color_principal} secundario={e.color_secundario} /><h3 id={`${idf}-t`} class="tc-subtitulo">{e.nombre}</h3></div>
      <p class="tc-meta"><Chip>{p.jugadores.length} {p.jugadores.length === 1 ? "jugador" : "jugadores"}</Chip>{p.bajas ? <Chip>{p.bajas} {p.bajas === 1 ? "baja conservada" : "bajas conservadas"}</Chip> : null}</p>
      {err ? <Aviso tono="error" alerta>{err.texto}</Aviso> : null}
      {p.jugadores.length === 0 ? <p class="tc-ayuda">Este equipo todavía no tiene jugadores.</p> : (
        <ul class="tc-lista" aria-label={`Jugadores de ${e.nombre}`}>
          {p.jugadores.map((j) => (
            <li key={j.id} data-testid="jugador" data-estado={j.estado} class="tc-fila">
              <span class="tc-dorsal"><span class="tc-solo-lectores">{j.dorsal === null ? "Sin dorsal" : "Dorsal "}</span>{j.dorsal ?? "—"}</span>{" "}
              <strong>{j.nombre} {j.apellidos}</strong>
              {j.posicion ? <span class="tc-ayuda"> · {NOMBRE_POS[j.posicion]}</span> : null}
              {j.es_menor ? <> <Chip>Menor (interno)</Chip></> : null}
              {j.estado === "pendiente_verificacion" ? <> <Chip tono="aviso">Requiere verificación</Chip></> : null}
              <span class="tc-acciones" role="group" aria-label={`Acciones de ${j.nombre} ${j.apellidos}`}>
                <Boton variante="contorno" disabled={ocupado} onClick={() => { setErr(null); setBaja(null); setModo({ id: j.id, version: j.version }); setF(desde(j)); }}>Editar<span class="tc-solo-lectores"> a {j.nombre} {j.apellidos}</span></Boton>
                <Boton variante="contorno" disabled={ocupado} onClick={() => { setErr(null); setModo(null); setBaja(j); setMotivo(""); }}>Dar de baja<span class="tc-solo-lectores"> a {j.nombre} {j.apellidos}</span></Boton>
              </span>
            </li>
          ))}
        </ul>
      )}

      {baja ? (
        <div class="tc-tarjeta tc-panel-op" role="group" aria-label={`Dar de baja a ${baja.nombre} ${baja.apellidos}`}>
          <p>La baja es lógica: el jugador sale de la plantilla pero su historial se conserva. Su dorsal queda libre.</p>
          <Campo id={`${idf}-mb`} etiqueta="Motivo (opcional)" valor={motivo} alCambiar={setMotivo} maxLength={200} />
          <div class="tc-acciones">
            <Boton disabled={ocupado} onClick={() => { void enviar({ operacion: "baja", jugador: baja, datos: motivo.trim() ? { motivo: motivo.trim() } : {} }, "Jugador dado de baja."); }}>Confirmar baja</Boton>
            <Boton variante="contorno" onClick={() => setBaja(null)}>Cancelar</Boton>
          </div>
        </div>
      ) : null}

      {modo ? (
        <form class="tc-tarjeta tc-panel-op" aria-label={modo.id ? "Editar jugador" : `Agregar jugador a ${e.nombre}`} onSubmit={(ev) => { ev.preventDefault(); guardar(); }}>
          <h4 class="tc-subtitulo">{modo.id ? "Editar jugador" : "Agregar jugador"}</h4>
          <Campo id={`${idf}-n`} etiqueta="Nombre" valor={f.nombre} alCambiar={(x) => setF({ ...f, nombre: x })} maxLength={60} requerido />
          <Campo id={`${idf}-a`} etiqueta="Apellidos" valor={f.apellidos} alCambiar={(x) => setF({ ...f, apellidos: x })} maxLength={80} requerido />
          <div class="tc-dos">
            <Campo id={`${idf}-d`} etiqueta="Dorsal (0 a 99)" valor={f.dorsal} alCambiar={(x) => setF({ ...f, dorsal: x })} modoEntrada="numeric" maxLength={2}
              error={dor === "mal" ? "Escriba un entero entre 0 y 99, o déjelo vacío." : null} />
            <div class="tc-campo">
              <label class="tc-etiqueta" for={`${idf}-p`}>Posición</label>
              <select id={`${idf}-p`} class="tc-entrada" value={f.posicion} onChange={(ev) => setF({ ...f, posicion: (ev.currentTarget as HTMLSelectElement).value as FormJugador["posicion"] })}>
                <option value="">Sin definir</option>
                {POSICIONES.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
              </select>
            </div>
          </div>
          <div class="tc-campo">
            <label class="tc-etiqueta"><input type="checkbox" checked={f.esMenor} onChange={(ev) => setF({ ...f, esMenor: (ev.currentTarget as HTMLInputElement).checked })} /> Es menor de edad</label>
            <p class="tc-ayuda">Marca interna del torneo. No autoriza ni implica ninguna publicación del jugador.</p>
          </div>
          <div class="tc-acciones">
            <Boton type="submit" disabled={!formOk || ocupado}>{modo.id ? "Guardar cambios" : "Agregar jugador"}</Boton>
            <Boton variante="contorno" onClick={() => { setModo(null); setF(vacio); }}>Cancelar</Boton>
          </div>
        </form>
      ) : <div class="tc-acciones"><Boton variante="contorno" disabled={ocupado} onClick={() => { setErr(null); setBaja(null); setModo({ id: null, version: 0 }); setF(vacio); }}>Agregar jugador<span class="tc-solo-lectores"> a {e.nombre}</span></Boton></div>}
    </section>
  );
}

const fichaJ = (j: Jugador, eq: EquipoRef): JSX.Element => (
  <>
    <strong>{j.nombre} {j.apellidos}</strong> · {eq.nombre}{j.dorsal !== null ? ` · dorsal ${j.dorsal}` : ""}{j.posicion ? ` · ${NOMBRE_POS[j.posicion]}` : ""}
  </>
);

/** Verificación de posibles duplicados (RD-JUG-02). Solo dueño u organizador sin conflicto RT-14 sobre los equipos del par. */
function Verificacion({ token, alPerder, torneoId, pendiente, alHecho }: { token: string; alPerder: (e: unknown) => boolean; torneoId: string; pendiente: PendienteVerificacion; alHecho: (t: string) => void }): JSX.Element {
  const [err, setErr] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const clave = useRef(crypto.randomUUID());
  const j = pendiente.jugador;
  const decidir = async (decision: "homonimo" | "misma_persona"): Promise<void> => {
    setErr(null); setOcupado(true);
    try {
      await api.operarJugador(token, { torneo_id: torneoId, inscripcion_id: j.inscripcion_id, operacion: "verificar", jugador_id: j.id, version_base: j.version, clave_idempotencia: clave.current, datos: { decision } });
      alHecho(decision === "homonimo" ? "Se aceptaron como personas distintas (homónimos). Quedó en la auditoría." : "Se rechazó el registro duplicado. Quedó en la auditoría.");
    } catch (x) { if (!alPerder(x)) { setErr(mensaje(x)); clave.current = crypto.randomUUID(); } } finally { setOcupado(false); }
  };
  return (
    <li class="tc-tarjeta" data-testid="pendiente" aria-label={`Verificación: ${j.nombre} ${j.apellidos}`}>
      <p><Chip tono="aviso">Posible duplicado</Chip></p>
      <p>Nuevo registro: {fichaJ(j, pendiente.equipo)}</p>
      <p>Coincide con:</p>
      <ul>{pendiente.coincidencias.map((c) => <li key={c.jugador.id}>{fichaJ(c.jugador, c.equipo)}{c.jugador.estado === "baja" ? " (en baja)" : ""}</li>)}</ul>
      {err ? <Aviso tono="error" alerta>{err}</Aviso> : null}
      {!pendiente.puede_resolver ? <p class="tc-ayuda">Usted es o fue delegado de uno de estos equipos (RT-14): no puede resolver esta verificación.</p> : (
        <div class="tc-acciones" role="group" aria-label={`Resolver a ${j.nombre} ${j.apellidos}`}>
          <Boton disabled={ocupado} onClick={() => { void decidir("homonimo"); }}>Son personas distintas (homónimos)</Boton>
          {!confirmar ? <Boton variante="contorno" disabled={ocupado} onClick={() => setConfirmar(true)}>Es la misma persona</Boton>
            : <Boton variante="contorno" disabled={ocupado} onClick={() => { void decidir("misma_persona"); }}>Confirmar: rechazar el registro duplicado</Boton>}
        </div>
      )}
    </li>
  );
}

function useCarga<T>(cargar: () => Promise<T>, alPerder: (e: unknown) => boolean, dep: unknown[]): { dato: T | null; estado: "cargando" | "ok" | "error" | "sin_conexion" | "denegado"; recargar: () => void } {
  const [dato, setDato] = useState<T | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando");
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    cargar().then((d) => { if (!vivo) return; setDato(d); setEstado("ok"); }).catch((e: unknown) => {
      if (!vivo || alPerder(e)) return;
      setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : "error");
    });
    return () => { vivo = false; };
  }, [...dep, n]);
  return { dato, estado, recargar: () => setN((x) => x + 1) };
}

/** Pestaña «Plantillas» del torneo (dueño y organizador). */
export function Plantillas({ token, alPerder, ficha }: PropsSeccion & { ficha: FichaTorneo }): JSX.Element {
  const torneoId = ficha.torneo.id;
  const { dato: v, estado, recargar } = useCarga<VistaPlantillas>(() => api.obtenerPlantillas(token, torneoId), alPerder, [torneoId]);
  const [anuncio, setAnuncio] = useState<string | null>(null);
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando las plantillas…" />;
  if (estado !== "ok" || !v) return <EstadoVista estado={estado === "ok" ? "error" : estado} alReintentar={recargar} />;
  const hecho = (t: string): void => { setAnuncio(t); recargar(); };
  return (
    <>
      <div role="status" aria-live="polite">{anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}</div>
      <Aviso tono="info" titulo="Uso interno">Las plantillas son internas del torneo: no se publican jugadores. Se guardan solo nombre, apellidos, dorsal, posición y la marca de menor de edad.</Aviso>
      <details><summary>Cómo se detectan los posibles duplicados</summary>
        <p>El sistema compara solo nombres y apellidos; no pide documentos de identidad. Por eso puede equivocarse de dos maneras:</p>
        <ul>
          <li><strong>No avisar</strong> cuando la misma persona se inscribe con otra escritura, un apodo o un error de digitación.</li>
          <li><strong>Avisar de más</strong> cuando dos personas distintas se llaman igual (homónimos).</li>
        </ul>
        <p>La revisión de quien organiza es la garantía final: revise las plantillas aunque no haya avisos.</p>
      </details>
      {v.pendientes.length > 0 ? (
        <section class="tc-tarjeta" aria-labelledby="t-ver">
          <h2 id="t-ver">Verificación de posibles duplicados ({v.pendientes.length})</h2>
          <p class="tc-ayuda">Un jugador con el mismo nombre que otro queda pendiente hasta que el organizador decida si son personas distintas o la misma.</p>
          <ul class="tc-tarjetas" aria-label="Pendientes de verificación">
            {v.pendientes.map((x) => <Verificacion key={x.jugador.id} token={token} alPerder={alPerder} torneoId={torneoId} pendiente={x} alHecho={hecho} />)}
          </ul>
        </section>
      ) : null}
      {v.equipos.length === 0 ? <Aviso tono="info" titulo="Sin equipos">Inscriba equipos para poder registrar jugadores.</Aviso> : (
        <div class="tc-tarjetas">
          {v.equipos.map((e) => <PanelEquipo key={e.id} token={token} alPerder={alPerder} torneoId={torneoId} equipo={e} jugadores={e.jugadores} bajas={e.bajas} alHecho={hecho} />)}
        </div>
      )}
    </>
  );
}

/** Página del delegado: solo la plantilla de SU equipo. Un pendiente se muestra solo como «Requiere verificación». */
export function MiEquipo({ token, alPerder }: { token: string; alPerder: (e: unknown) => boolean }): JSX.Element {
  const { dato, estado, recargar } = useCarga<{ items: MiPlantilla[] }>(() => api.misPlantillas(token), alPerder, []);
  const [anuncio, setAnuncio] = useState<string | null>(null);
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando su plantilla…" />;
  if (estado !== "ok" || !dato) return <EstadoVista estado={estado === "ok" ? "error" : estado} alReintentar={recargar} />;
  const hecho = (t: string): void => { setAnuncio(t); recargar(); };
  return (
    <>
      <div role="status" aria-live="polite">{anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}</div>
      {dato.items.length === 0 ? <Aviso tono="info" titulo="Sin equipo asignado">Todavía no es delegado de ningún equipo.</Aviso> : dato.items.map((i) => (
        <div key={i.equipo.id}>
          <h2 class="tc-subtitulo">{i.torneo.nombre}</h2>
          <PanelEquipo token={token} alPerder={alPerder} torneoId={i.torneo.id} equipo={i.equipo} jugadores={i.jugadores} bajas={i.bajas} alHecho={hecho} />
        </div>
      ))}
    </>
  );
}
