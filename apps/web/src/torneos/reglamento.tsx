import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type Criterio, type FichaTorneo, type Reglamento as Reg } from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { esConflicto, mensaje } from "../comun.ts";
import { nombreCriterio } from "./detalle.tsx";
import type { PropsSeccion } from "./seccion.tsx";

const CATALOGO: Criterio[] = ["puntos", "diferencia_goles", "goles_favor", "enfrentamiento_directo"];
const fecha = (iso: string): string => new Date(iso).toLocaleString("es-CR", { dateStyle: "medium", timeStyle: "short" });

export function Reglamento({ token, alPerder, ficha, recargar }: PropsSeccion & { ficha: FichaTorneo; recargar: () => void }): JSX.Element {
  const [vigente, setVigente] = useState<Reg>(ficha.reglamento);
  const [version, setVersion] = useState(0);   // fuerza recarga del historial tras guardar
  const [anuncio, setAnuncio] = useState<string | null>(null);
  const puedeEditar = ficha.acciones.editar_reglamento;
  return (
    <>
      <section class="tc-tarjeta" aria-labelledby="t-vigente">
        <h2 id="t-vigente">Reglamento vigente · versión {vigente.version}</h2>
        <div class="tc-fila"><span>Puntos</span><strong>Victoria {vigente.puntos.victoria} · Empate {vigente.puntos.empate} · Derrota {vigente.puntos.derrota}</strong></div>
        <p class="tc-ayuda">Los puntos son fijos en esta etapa.</p>
        <h3>Criterios de desempate, en orden</h3>
        <ol class="tc-orden" aria-label="Criterios de desempate">{vigente.criterios.map((c) => <li key={c}>{nombreCriterio(c)}</li>)}</ol>
        <div class="tc-fila"><span>Walkover (W.O.)</span><strong>{vigente.wo.activo ? `Activo · ${vigente.wo.marcador_ganador}-${vigente.wo.marcador_perdedor}` : "Desactivado"}</strong></div>
      </section>
      {anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}
      {puedeEditar ? (
        <FormReglamento key={vigente.version} base={vigente} torneoId={ficha.torneo.id} token={token} alPerder={alPerder} recargar={recargar} alGuardar={(r) => { setVigente(r); setVersion((x) => x + 1); setAnuncio(`Se guardó la versión ${r.version}.`); }} />
      ) : <Aviso tono="info">Su rol solo permite consultar el reglamento.</Aviso>}
      <Historial token={token} alPerder={alPerder} torneoId={ficha.torneo.id} refrescar={version} />
    </>
  );
}

function FormReglamento({ base, torneoId, token, alPerder, recargar, alGuardar }: { base: Reg; torneoId: string; token: string; alPerder: (e: unknown) => boolean; recargar: () => void; alGuardar: (r: Reg) => void }): JSX.Element {
  const [activos, setActivos] = useState<Criterio[]>(base.criterios.filter((c) => c !== "resolucion_manual"));
  const [woActivo, setWoActivo] = useState(base.wo.activo);
  const [ganador, setGanador] = useState(String(base.wo.marcador_ganador)), [perdedor, setPerdedor] = useState(String(base.wo.marcador_perdedor));
  const [motivo, setMotivo] = useState("");
  const [cargando, setCargando] = useState(false);
  const [err, setErr] = useState<{ motivo?: string; wo?: string; general?: string; conflicto?: boolean; conexion?: boolean }>({});
  const disponibles = CATALOGO.filter((c) => !activos.includes(c));
  const mover = (i: number, d: -1 | 1): void => setActivos((a) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return a; [b[i], b[j]] = [b[j]!, b[i]!]; return b; });

  const enviar = async (ev: Event): Promise<void> => {
    ev.preventDefault();
    const g = Number(ganador), pe = Number(perdedor), e: typeof err = {};
    if (!motivo.trim()) e.motivo = "Indique el motivo del cambio (obligatorio).";
    if (!Number.isInteger(g) || !Number.isInteger(pe) || g < 0 || pe < 0 || g > 99 || pe > 99 || g <= pe) e.wo = "El marcador del ganador debe ser mayor que el del perdedor (0 a 99).";
    if (e.motivo || e.wo) { setErr(e); return; }
    setCargando(true); setErr({});
    try {
      const r = await api.crearVersionReglamento(token, torneoId, base.version, { criterios: [...activos, "resolucion_manual"], wo_activo: woActivo, wo_marcador_ganador: g, wo_marcador_perdedor: pe, motivo: motivo.trim() });
      alGuardar(r.reglamento);
    } catch (x) {
      if (alPerder(x)) return;
      if (x instanceof ErrorApi && x.codigo === "sin_conexion") setErr({ conexion: true });
      else setErr({ general: mensaje(x), conflicto: esConflicto(x, "version_desactualizada", "version_fuera_de_secuencia") });
    } finally { setCargando(false); }
  };

  if (cargando) return <EstadoVista estado="cargando" mensaje="Guardando el reglamento…" />;
  return (
    <form onSubmit={enviar} noValidate class="tc-tarjeta" aria-labelledby="t-nueva">
      <h2 id="t-nueva">Nueva versión del reglamento</h2>
      <p class="tc-ayuda">Cada cambio crea una versión nueva y conserva las anteriores. Parte de la versión {base.version}.</p>
      {err.conexion ? <EstadoVista estado="sin_conexion" /> : null}
      {err.general ? <Aviso tono="error" titulo="No pudimos guardar el reglamento" alerta>{err.general}{err.conflicto ? <> <Boton variante="contorno" onClick={recargar}>Recargar</Boton></> : null}</Aviso> : null}
      <fieldset class="tc-grupo">
        <legend>Criterios de desempate</legend>
        <ol class="tc-orden" aria-label="Criterios activos, en orden de aplicación">
          {activos.map((c, i) => (
            <li key={c}>
              <span class="tc-orden__nombre">{nombreCriterio(c)}</span>
              <span class="tc-orden__acciones">
                <Boton variante="contorno" disabled={i === 0} onClick={() => mover(i, -1)}>Subir<span class="tc-solo-lectores"> {nombreCriterio(c)}</span></Boton>
                <Boton variante="contorno" disabled={i === activos.length - 1} onClick={() => mover(i, 1)}>Bajar<span class="tc-solo-lectores"> {nombreCriterio(c)}</span></Boton>
                <Boton variante="contorno" onClick={() => setActivos((a) => a.filter((x) => x !== c))}>Quitar<span class="tc-solo-lectores"> {nombreCriterio(c)}</span></Boton>
              </span>
            </li>
          ))}
          <li>{nombreCriterio("resolucion_manual")} <Chip>Siempre al final</Chip></li>
        </ol>
        {disponibles.length > 0 ? (
          <p>{disponibles.map((c) => <><Boton key={c} variante="contorno" onClick={() => setActivos((a) => [...a, c])}>Agregar {nombreCriterio(c)}</Boton>{" "}</>)}</p>
        ) : null}
      </fieldset>
      <fieldset class="tc-grupo">
        <legend>Walkover (W.O.)</legend>
        <label class="tc-opcion"><input type="checkbox" checked={woActivo} onChange={(e) => setWoActivo((e.currentTarget as HTMLInputElement).checked)} /> W.O. activo</label>
        <div class="tc-dos">
          <Campo id="wo-ganador" etiqueta="Marcador del ganador" valor={ganador} alCambiar={setGanador} modoEntrada="numeric" maxLength={2} />
          <Campo id="wo-perdedor" etiqueta="Marcador del perdedor" valor={perdedor} alCambiar={setPerdedor} modoEntrada="numeric" maxLength={2} error={err.wo} />
        </div>
      </fieldset>
      <Campo id="motivo" etiqueta="Motivo del cambio" valor={motivo} alCambiar={setMotivo} requerido maxLength={200} error={err.motivo} ayuda="Queda registrado en el historial y en la auditoría." />
      <Boton type="submit">Guardar nueva versión</Boton>
    </form>
  );
}

function Historial({ token, alPerder, torneoId, refrescar }: { token: string; alPerder: (e: unknown) => boolean; torneoId: string; refrescar: number }): JSX.Element {
  const [items, setItems] = useState<Reg[]>([]);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion">("cargando");
  const [n, setN] = useState(0);
  const [mas, setMas] = useState(false);
  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    api.listarReglamentos(token, torneoId).then((r) => { if (!vivo) return; setItems(r.items); setSiguiente(r.siguiente); setEstado("ok"); })
      .catch((e: unknown) => { if (vivo && !alPerder(e)) setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error"); });
    return () => { vivo = false; };
  }, [torneoId, refrescar, n]);
  const cargarMas = async (): Promise<void> => {
    if (!siguiente) return;
    setMas(true);
    try { const r = await api.listarReglamentos(token, torneoId, { cursor: siguiente }); setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { if (!alPerder(e)) setEstado("error"); } finally { setMas(false); }
  };
  return (
    <section aria-labelledby="t-historial">
      <h2 id="t-historial">Historial de versiones</h2>
      {estado === "cargando" ? <EstadoVista estado="cargando" mensaje="Cargando el historial…" /> : null}
      {estado === "error" || estado === "sin_conexion" ? <EstadoVista estado={estado} alReintentar={() => setN((x) => x + 1)} /> : null}
      {estado === "ok" ? (
        <>
          <ul class="tc-tarjetas" aria-label="Versiones del reglamento">
            {items.map((r) => (
              <li key={r.version}>
                <div class="tc-fila"><strong>Versión {r.version}</strong>{r.vigente ? <Chip tono="ok">Vigente</Chip> : <Chip>Anterior</Chip>}</div>
                <p class="tc-meta">{fecha(r.creado_en)} · Motivo: {r.motivo}</p>
                <p class="tc-meta">Desempate: {r.criterios.map(nombreCriterio).join(" → ")} · W.O. {r.wo.activo ? `${r.wo.marcador_ganador}-${r.wo.marcador_perdedor}` : "desactivado"}</p>
              </li>
            ))}
          </ul>
          {siguiente ? <Boton variante="contorno" disabled={mas} onClick={cargarMas}>{mas ? "Cargando…" : "Cargar versiones anteriores"}</Boton> : null}
        </>
      ) : null}
    </section>
  );
}
