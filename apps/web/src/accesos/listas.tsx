import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type Acceso, type Invitacion, type InvitacionCreada } from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje, requiereMfaReciente } from "../comun.ts";
import { EnlaceInvitacion, NOMBRE_ROL, fecha } from "./comun.tsx";
import type { PropsAcceso } from "./invitar.tsx";

type Estado = "cargando" | "ok" | "error" | "sin_conexion" | "denegado";
const estadoDe = (e: unknown): Estado => (e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error");
const TONO_ESTADO: Record<string, "ok" | "aviso" | undefined> = { pendiente: "aviso", aceptada: "ok", activa: "ok" };
const TEXTO_ESTADO: Record<string, string> = { pendiente: "Pendiente", aceptada: "Aceptada", revocada: "Revocada", vencida: "Vencida", activa: "Activa" };

/** Confirmación con motivo obligatorio (mismo patrón que la revocación de organizadores). */
export function Revocacion({ etiqueta, descripcion, accion = "revocación", ocupado, alConfirmar, alCancelar }: { etiqueta: string; descripcion: string; accion?: string; ocupado: boolean; alConfirmar: (motivo: string) => void; alCancelar: () => void }): JSX.Element {
  const [motivo, setMotivo] = useState(""), [error, setError] = useState<string | undefined>(undefined);
  useEffect(() => { document.getElementById("motivo-revocacion-5c")?.focus(); }, []);
  return (
    <div class="tc-confirmar" role="group" aria-label={etiqueta}>
      <p><strong>{etiqueta}</strong> {descripcion}</p>
      <Campo id="motivo-revocacion-5c" etiqueta={`Motivo ${accion === "revocación" ? "de la" : "del"} ${accion}`} valor={motivo} alCambiar={setMotivo} requerido maxLength={200} error={error} />
      <div class="tc-acciones">
        <Boton disabled={ocupado} onClick={() => { if (!motivo.trim()) { setError(`Indique el motivo ${accion === "revocación" ? "de la" : "del"} ${accion}.`); return; } setError(undefined); alConfirmar(motivo.trim()); }}>Confirmar {accion}</Boton>
        <Boton variante="contorno" onClick={alCancelar}>Cancelar</Boton>
      </div>
    </div>
  );
}

export function ListaInvitaciones({ token, alPerder, alReverificar, torneoId, version, alCambiar }: PropsAcceso & { torneoId?: string; version: number; alCambiar: () => void }): JSX.Element {
  const [items, setItems] = useState<Invitacion[]>([]), [siguiente, setSiguiente] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>("cargando"), [n, setN] = useState(0);
  const [revocando, setRevocando] = useState<string | null>(null), [ocupado, setOcupado] = useState(false);
  const [reenviando, setReenviando] = useState<string | null>(null), [reenviada, setReenviada] = useState<InvitacionCreada | null>(null);
  const [anuncio, setAnuncio] = useState<string | null>(null), [error, setError] = useState<{ texto: string; mfa: boolean } | null>(null);
  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    api.listarInvitaciones(token, torneoId ? { torneo_id: torneoId } : {}).then((r) => { if (!vivo) return; setItems(r.items); setSiguiente(r.siguiente); setEstado("ok"); })
      .catch((e: unknown) => { if (vivo && !alPerder(e)) setEstado(estadoDe(e)); });
    return () => { vivo = false; };
  }, [torneoId, n, version]);
  const mas = async (): Promise<void> => {
    if (!siguiente) return;
    try { const r = await api.listarInvitaciones(token, { ...(torneoId ? { torneo_id: torneoId } : {}), cursor: siguiente }); setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { if (!alPerder(e)) setError({ texto: mensaje(e), mfa: false }); }
  };
  const reenviar = async (i: Invitacion): Promise<void> => {
    setOcupado(true); setError(null); setAnuncio(null); setReenviada(null);
    try { setReenviada(await api.reenviarInvitacion(token, i.id)); setReenviando(null); alCambiar(); setN((x) => x + 1); }
    catch (e) { if (!alPerder(e)) setError({ texto: mensaje(e), mfa: requiereMfaReciente(e) }); } finally { setOcupado(false); }
  };
  // Una vencida que ya tiene otra pendiente igual no se reenvía: el servidor también lo impide.
  const reenviable = (i: Invitacion): boolean => i.estado === "pendiente" || (i.estado === "vencida" && !items.some((x) => x.estado === "pendiente" && x.correo === i.correo && x.rol === i.rol && x.torneo_id === i.torneo_id));
  const revocar = async (i: Invitacion, motivo: string): Promise<void> => {
    setOcupado(true); setError(null); setAnuncio(null);
    try { await api.revocarInvitacion(token, i.id, motivo); setAnuncio(`Se revocó la invitación para ${i.correo}.`); setRevocando(null); setReenviada(null); alCambiar(); setN((x) => x + 1); }
    catch (e) { if (!alPerder(e)) setError({ texto: mensaje(e), mfa: requiereMfaReciente(e) }); } finally { setOcupado(false); }
  };
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando invitaciones…" />;
  if (estado !== "ok") return <EstadoVista estado={estado} alReintentar={estado === "denegado" ? undefined : () => setN((x) => x + 1)} />;
  return (
    <section aria-labelledby="t-invitaciones">
      <div class="tc-fila"><h2 id="t-invitaciones">Invitaciones</h2><Boton variante="contorno" onClick={() => setN((x) => x + 1)}>Actualizar<span class="tc-solo-lectores"> la lista de invitaciones</span></Boton></div>
      {anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}
      {error ? <Aviso tono="error" titulo="No se completó la acción" alerta>{error.texto}{error.mfa ? <> <Boton variante="contorno" onClick={alReverificar}>Verificar segundo factor</Boton></> : null}</Aviso> : null}
      {reenviada ? <EnlaceInvitacion key={reenviada.invitacion.id} titulo="Invitación reenviada" creada={reenviada} alOcultar={() => setReenviada(null)} /> : null}
      {items.length === 0 ? <Aviso tono="info">Todavía no hay invitaciones.</Aviso> : (
        <ul class="tc-tarjetas" aria-label="Invitaciones">
          {items.map((i) => (
            <li key={i.id} data-testid="invitacion">
              <div class="tc-fila"><strong>{i.correo}</strong><Chip tono={TONO_ESTADO[i.estado]}>{TEXTO_ESTADO[i.estado]}</Chip></div>
              <p class="tc-meta">{NOMBRE_ROL[i.rol]}{i.torneo ? ` · ${i.torneo}` : ""}{i.equipo ? ` · ${i.equipo}` : ""} · creada {fecha(i.creada_en)} · vence {fecha(i.vence_en)}</p>
              {reenviable(i) && revocando !== i.id && reenviando !== i.id ? (
                <div class="tc-acciones">
                  <Boton variante="contorno" onClick={() => { setReenviando(i.id); setRevocando(null); setError(null); }}>Reenviar<span class="tc-solo-lectores"> la invitación para {i.correo}</span></Boton>
                  {i.estado === "pendiente" ? <Boton variante="contorno" onClick={() => { setRevocando(i.id); setReenviando(null); setError(null); }}>Revocar<span class="tc-solo-lectores"> la invitación para {i.correo}</span></Boton> : null}
                </div>
              ) : null}
              {reenviando === i.id ? (
                <div class="tc-confirmar" role="group" aria-label={`¿Reenviar la invitación para ${i.correo}?`}>
                  <p><strong>¿Reenviar la invitación para {i.correo}?</strong> Se creará un enlace nuevo con el mismo rol{i.estado === "pendiente" ? " y el anterior dejará de funcionar" : ""}.</p>
                  <div class="tc-acciones"><Boton disabled={ocupado} onClick={() => void reenviar(i)}>{ocupado ? "Reenviando…" : "Confirmar reenvío"}</Boton> <Boton variante="contorno" disabled={ocupado} onClick={() => setReenviando(null)}>Cancelar</Boton></div>
                </div>
              ) : null}
              {revocando === i.id ? <Revocacion etiqueta={`¿Revocar la invitación para ${i.correo}?`} descripcion="El enlace dejará de funcionar de inmediato." ocupado={ocupado} alConfirmar={(m) => void revocar(i, m)} alCancelar={() => setRevocando(null)} /> : null}
            </li>
          ))}
        </ul>
      )}
      {siguiente ? <p><Boton variante="contorno" onClick={mas}>Cargar más invitaciones</Boton></p> : null}
    </section>
  );
}

export function ListaAccesos({ token, alPerder, alReverificar, torneoId, puedeRevocarOrganizador, version }: PropsAcceso & { torneoId?: string; puedeRevocarOrganizador: boolean; version: number }): JSX.Element {
  const [items, setItems] = useState<Acceso[]>([]), [siguiente, setSiguiente] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>("cargando"), [n, setN] = useState(0);
  const [revocando, setRevocando] = useState<string | null>(null), [ocupado, setOcupado] = useState(false);
  const [anuncio, setAnuncio] = useState<string | null>(null), [error, setError] = useState<{ texto: string; mfa: boolean } | null>(null);
  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    api.listarAccesos(token, torneoId ? { torneo_id: torneoId } : {}).then((r) => { if (!vivo) return; setItems(r.items); setSiguiente(r.siguiente); setEstado("ok"); })
      .catch((e: unknown) => { if (vivo && !alPerder(e)) setEstado(estadoDe(e)); });
    return () => { vivo = false; };
  }, [torneoId, n, version]);
  const mas = async (): Promise<void> => {
    if (!siguiente) return;
    try { const r = await api.listarAccesos(token, { ...(torneoId ? { torneo_id: torneoId } : {}), cursor: siguiente }); setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { if (!alPerder(e)) setError({ texto: mensaje(e), mfa: false }); }
  };
  const revocar = async (a: Acceso, motivo: string): Promise<void> => {
    setOcupado(true); setError(null); setAnuncio(null);
    try { await api.revocarAcceso(token, { usuario_id: a.usuario_id, rol: a.rol, torneo_id: a.torneo_id, motivo }); setAnuncio(`Se revocó el acceso de ${a.correo} como ${NOMBRE_ROL[a.rol].toLowerCase()}.`); setRevocando(null); setN((x) => x + 1); }
    catch (e) { if (!alPerder(e)) setError({ texto: mensaje(e), mfa: requiereMfaReciente(e) }); } finally { setOcupado(false); }
  };
  const revocable = (a: Acceso): boolean => a.estado === "activa" && (a.rol === "editor" || a.rol === "delegado" || puedeRevocarOrganizador);
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando accesos…" />;
  if (estado !== "ok") return <EstadoVista estado={estado} alReintentar={estado === "denegado" ? undefined : () => setN((x) => x + 1)} />;
  return (
    <section aria-labelledby="t-accesos">
      <div class="tc-fila"><h2 id="t-accesos">Accesos</h2><Boton variante="contorno" onClick={() => setN((x) => x + 1)}>Actualizar<span class="tc-solo-lectores"> la lista de accesos</span></Boton></div>
      {anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}
      {error ? <Aviso tono="error" titulo="No se completó la acción" alerta>{error.texto}{error.mfa ? <> <Boton variante="contorno" onClick={alReverificar}>Verificar segundo factor</Boton></> : null}</Aviso> : null}
      {items.length === 0 ? <Aviso tono="info">Todavía no hay accesos concedidos.</Aviso> : (
        <ul class="tc-tarjetas" aria-label="Accesos concedidos">
          {items.map((a) => (
            <li key={a.id} data-testid="acceso">
              <div class="tc-fila"><strong>{a.correo}</strong><Chip tono={TONO_ESTADO[a.estado]}>{TEXTO_ESTADO[a.estado]}</Chip></div>
              <p class="tc-meta">{NOMBRE_ROL[a.rol]}{a.equipo ? ` · ${a.equipo}` : ""} · desde {fecha(a.desde)}{a.hasta ? ` hasta ${fecha(a.hasta)}` : ""}</p>
              {a.motivo_revocacion ? <p class="tc-meta">Revocación: {a.motivo_revocacion}</p> : null}
              {revocable(a) && revocando !== a.id ? <div class="tc-acciones"><Boton variante="contorno" onClick={() => { setRevocando(a.id); setError(null); }}>Revocar<span class="tc-solo-lectores"> el acceso de {a.correo} como {NOMBRE_ROL[a.rol].toLowerCase()}</span></Boton></div> : null}
              {revocando === a.id ? <Revocacion etiqueta={`¿Revocar el acceso de ${a.correo}?`} descripcion="Perderá el acceso de inmediato. El historial se conserva." ocupado={ocupado} alConfirmar={(m) => void revocar(a, m)} alCancelar={() => setRevocando(null)} /> : null}
            </li>
          ))}
        </ul>
      )}
      {siguiente ? <p><Boton variante="contorno" onClick={mas}>Cargar más accesos</Boton></p> : null}
    </section>
  );
}
