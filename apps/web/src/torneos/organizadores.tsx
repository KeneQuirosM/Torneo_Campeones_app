import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type Asignacion, type FichaTorneo } from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje, requiereMfaReciente } from "../comun.ts";
import type { PropsSeccion } from "./seccion.tsx";

const fecha = (iso: string): string => new Date(iso).toLocaleString("es-CR", { dateStyle: "medium", timeStyle: "short" });

export function Organizadores({ token, alPerder, alReverificar, ficha }: PropsSeccion & { ficha: FichaTorneo }): JSX.Element {
  const torneoId = ficha.torneo.id;
  const [items, setItems] = useState<Asignacion[]>([]);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [candidatos, setCandidatos] = useState<{ usuario_id: string; correo: string }[]>([]);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando");
  const [n, setN] = useState(0);
  const [mas, setMas] = useState(false);
  const [anuncio, setAnuncio] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<{ texto: string; mfa: boolean } | null>(null);
  const [elegido, setElegido] = useState(""), [motivo, setMotivo] = useState(""), [errCampos, setErrCampos] = useState<{ elegido?: string; motivo?: string }>({});
  const [ocupado, setOcupado] = useState(false);
  const [revocando, setRevocando] = useState<string | null>(null), [motivoRev, setMotivoRev] = useState(""), [errRev, setErrRev] = useState<string | undefined>(undefined);

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    Promise.all([api.listarAsignaciones(token, torneoId), api.listarCandidatos(token, torneoId)]).then(([a, c]) => {
      if (!vivo) return; setItems(a.items); setSiguiente(a.siguiente); setCandidatos(c.items); setEstado("ok");
    }).catch((e: unknown) => {
      if (!vivo || alPerder(e)) return;
      setEstado(e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error");
    });
    return () => { vivo = false; };
  }, [torneoId, n]);
  useEffect(() => { if (revocando) document.getElementById("motivo-revocacion")?.focus(); }, [revocando]);

  const fallo = (e: unknown): void => { if (!alPerder(e)) setErrorAccion({ texto: mensaje(e), mfa: requiereMfaReciente(e) }); };
  const asignar = async (ev: Event): Promise<void> => {
    ev.preventDefault();
    const e: typeof errCampos = {};
    if (!elegido) e.elegido = "Elija a la persona que será organizadora.";
    if (!motivo.trim()) e.motivo = "Indique el motivo de la designación.";
    if (e.elegido || e.motivo) { setErrCampos(e); return; }
    setOcupado(true); setErrCampos({}); setErrorAccion(null); setAnuncio(null);
    try {
      await api.asignarOrganizador(token, torneoId, elegido, motivo.trim());
      const quien = candidatos.find((c) => c.usuario_id === elegido)?.correo ?? "la persona elegida";
      setAnuncio(`${quien} ahora es organizadora de este torneo.`); setElegido(""); setMotivo(""); setN((x) => x + 1);
    } catch (x) { fallo(x); } finally { setOcupado(false); }
  };
  const revocar = async (a: Asignacion): Promise<void> => {
    if (!motivoRev.trim()) { setErrRev("Indique el motivo de la revocación."); return; }
    setOcupado(true); setErrRev(undefined); setErrorAccion(null); setAnuncio(null);
    try {
      await api.revocarOrganizador(token, torneoId, a.usuario_id, motivoRev.trim());
      setAnuncio(`Se revocó la asignación de ${a.correo}.`); setRevocando(null); setMotivoRev(""); setN((x) => x + 1);
    } catch (x) { fallo(x); } finally { setOcupado(false); }
  };
  const cargarMas = async (): Promise<void> => {
    if (!siguiente) return;
    setMas(true);
    try { const r = await api.listarAsignaciones(token, torneoId, { cursor: siguiente }); setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { fallo(e); } finally { setMas(false); }
  };

  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando organizadores…" />;
  if (estado !== "ok") return <EstadoVista estado={estado} alReintentar={estado === "denegado" ? undefined : () => setN((x) => x + 1)} />;
  return (
    <>
      <Aviso tono="info" titulo="Quién puede administrar este torneo">Solo el dueño designa y revoca organizadores, y debe haber verificado su segundo factor hace poco. Un organizador solo ve y administra los torneos que se le asignan.</Aviso>
      {anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}
      {errorAccion ? (
        <Aviso tono="error" titulo="No se completó la acción" alerta>{errorAccion.texto}{errorAccion.mfa ? <> <Boton variante="contorno" onClick={alReverificar}>Verificar segundo factor</Boton></> : null}</Aviso>
      ) : null}
      <h2>Organizadores asignados</h2>
      {items.length === 0 ? <Aviso tono="info">Este torneo no tiene organizadores asignados. El dueño siempre tiene acceso.</Aviso> : (
        <ul class="tc-tarjetas" aria-label="Asignaciones de organizadores">
          {items.map((a) => (
            <li key={a.id}>
              <div class="tc-fila"><strong>{a.correo}</strong>{a.estado === "activa" ? <Chip tono="ok">Activa</Chip> : <Chip>Revocada</Chip>}</div>
              <p class="tc-meta">Desde {fecha(a.desde)}{a.hasta ? ` hasta ${fecha(a.hasta)}` : ""} · {a.origen === "creacion" ? "Autoasignado al crear el torneo" : "Designado por el dueño"}</p>
              <p class="tc-meta">Motivo: {a.motivo_alta}{a.motivo_revocacion ? ` · Revocación: ${a.motivo_revocacion}` : ""}</p>
              {a.estado === "activa" && revocando !== a.id ? (
                <div class="tc-acciones"><Boton variante="contorno" onClick={() => { setRevocando(a.id); setMotivoRev(""); setErrRev(undefined); setErrorAccion(null); }}>Revocar<span class="tc-solo-lectores"> a {a.correo}</span></Boton></div>
              ) : null}
              {revocando === a.id ? (
                <div class="tc-confirmar" role="group" aria-label={`Confirmar la revocación de ${a.correo}`}>
                  <p><strong>¿Revocar a {a.correo}?</strong> Perderá el acceso a este torneo de inmediato. El historial se conserva.</p>
                  <Campo id="motivo-revocacion" etiqueta="Motivo de la revocación" valor={motivoRev} alCambiar={setMotivoRev} requerido maxLength={200} error={errRev} />
                  <div class="tc-acciones"><Boton disabled={ocupado} onClick={() => void revocar(a)}>Confirmar revocación</Boton><Boton variante="contorno" onClick={() => setRevocando(null)}>Cancelar</Boton></div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {siguiente ? <p><Boton variante="contorno" disabled={mas} onClick={cargarMas}>{mas ? "Cargando…" : "Cargar más"}</Boton></p> : null}
      <section class="tc-tarjeta" aria-labelledby="t-asignar">
        <h2 id="t-asignar">Designar organizador</h2>
        {candidatos.length === 0 ? <p class="tc-ayuda">No hay personas con rol de organizador disponibles para designar. Los roles los concede el dueño de la plataforma.</p> : (
          <form onSubmit={asignar} noValidate>
            <div class="tc-campo">
              <label class="tc-etiqueta" for="candidato">Persona <span class="tc-requerido" aria-hidden="true">*</span></label>
              <select id="candidato" class="tc-select" value={elegido} aria-invalid={errCampos.elegido ? "true" : "false"} aria-describedby={errCampos.elegido ? "candidato-error" : undefined} onChange={(e) => setElegido((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">Elija una persona…</option>
                {candidatos.map((c) => <option key={c.usuario_id} value={c.usuario_id}>{c.correo}</option>)}
              </select>
              {errCampos.elegido ? <p id="candidato-error" class="tc-error-campo">{errCampos.elegido}</p> : null}
            </div>
            <Campo id="motivo-alta" etiqueta="Motivo de la designación" valor={motivo} alCambiar={setMotivo} requerido maxLength={200} error={errCampos.motivo} />
            <Boton type="submit" disabled={ocupado}>Designar organizador</Boton>
          </form>
        )}
      </section>
    </>
  );
}
