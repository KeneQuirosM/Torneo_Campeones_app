import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { type RolInvitable, type Equipo, type InvitacionCreada } from "@torneo/client";
import { Aviso, Boton, Campo } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje, requiereMfaReciente } from "../comun.ts";
import { NOMBRE_ROL, Seleccion } from "./comun.tsx";

export interface PropsAcceso { token: string; alPerder: (e: unknown) => boolean; alReverificar: () => void }

/** Formulario de invitación SIMULADA: no se envía ningún correo; el enlace se muestra una sola vez a quien invita. */
export function Invitar({ token, alPerder, alReverificar, roles, torneoId, alCrear }: PropsAcceso & { roles: RolInvitable[]; torneoId?: string; alCrear: () => void }): JSX.Element {
  const [rol, setRol] = useState<RolInvitable>(roles[0]!);
  const [correo, setCorreo] = useState(""), [motivo, setMotivo] = useState(""), [equipo, setEquipo] = useState("");
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [errores, setErrores] = useState<{ correo?: string; motivo?: string; equipo?: string }>({});
  const [error, setError] = useState<{ texto: string; mfa: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [creada, setCreada] = useState<InvitacionCreada | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (rol !== "delegado" || !torneoId) return;
    let vivo = true;
    api.listarEquipos(token, torneoId, { limite: 100 }).then((r) => { if (vivo) setEquipos(r.items); }).catch((e: unknown) => { if (vivo) alPerder(e); });
    return () => { vivo = false; };
  }, [rol, torneoId]);

  const enviar = async (ev: Event): Promise<void> => {
    ev.preventDefault();
    const e: typeof errores = {};
    if (!/^[^@\s]+@[^@\s]+$/.test(correo.trim())) e.correo = "Escriba un correo válido.";
    if (rol === "dueno" && !motivo.trim()) e.motivo = "Indique el motivo de la designación.";
    if (rol === "delegado" && !equipo) e.equipo = "Elija el equipo que representará.";
    setErrores(e);
    if (e.correo || e.motivo || e.equipo) return;
    setOcupado(true); setError(null); setCreada(null); setCopiado(false);
    try {
      const r = await api.invitar(token, { correo: correo.trim(), rol, torneo_id: rol === "dueno" || rol === "organizador" ? null : torneoId, inscripcion_id: rol === "delegado" ? equipo : null, motivo: motivo.trim() || null });
      setCreada(r); setCorreo(""); setMotivo(""); setEquipo(""); alCrear();
    } catch (x) { if (!alPerder(x)) setError({ texto: mensaje(x), mfa: requiereMfaReciente(x) }); } finally { setOcupado(false); }
  };
  const copiar = async (): Promise<void> => {
    if (!creada) return;
    try { await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${creada.enlace_simulado}`); setCopiado(true); } catch { setCopiado(false); }
  };
  const enlaceCompleto = creada ? `${window.location.origin}${window.location.pathname}${creada.enlace_simulado}` : "";

  return (
    <section class="tc-tarjeta" aria-labelledby="t-invitar">
      <h2 id="t-invitar">Invitar a una persona</h2>
      <Aviso tono="aviso" titulo="Invitaciones simuladas (solo desarrollo)">No se envía ningún correo. El enlace se muestra una sola vez; quien lo reciba debe entrar con la cuenta del correo invitado. Tener el enlace no demuestra quién es la persona.</Aviso>
      {error ? <Aviso tono="error" titulo="No se creó la invitación" alerta>{error.texto}{error.mfa ? <> <Boton variante="contorno" onClick={alReverificar}>Verificar segundo factor</Boton></> : null}</Aviso> : null}
      {creada ? (
        <Aviso tono="ok" titulo="Invitación creada">
          <p>Para {creada.invitacion.correo} como {NOMBRE_ROL[creada.invitacion.rol].toLowerCase()}. Vence {new Date(creada.invitacion.vence_en).toLocaleDateString("es-CR", { dateStyle: "long" })}.</p>
          <p class="tc-etiqueta">Enlace de invitación (simulado, se muestra una sola vez)</p>
          <p class="tc-secreto" data-testid="enlace-invitacion">{enlaceCompleto}</p>
          <p class="tc-acciones"><Boton variante="contorno" onClick={copiar}>{copiado ? "Copiado" : "Copiar enlace"}</Boton> <Boton variante="contorno" onClick={() => setCreada(null)}>Ocultar enlace</Boton></p>
        </Aviso>
      ) : null}
      <form onSubmit={enviar} noValidate>
        {roles.length > 1 ? <Seleccion id="rol-invitado" etiqueta="Rol" valor={rol} alCambiar={(v) => { setRol(v as RolInvitable); setErrores({}); }} opciones={roles.map((r) => ({ valor: r, texto: NOMBRE_ROL[r] }))} requerido /> : <p><strong>Rol:</strong> {NOMBRE_ROL[roles[0]!]}</p>}
        <Campo id="correo-invitado" etiqueta="Correo de la persona invitada" tipo="email" valor={correo} alCambiar={setCorreo} requerido maxLength={254} error={errores.correo} autocompletar="off" />
        {rol === "delegado" ? <Seleccion id="equipo-invitado" etiqueta="Equipo que representará" valor={equipo} alCambiar={setEquipo} vacio="Elija un equipo…" opciones={equipos.map((q) => ({ valor: q.id, texto: `${q.nombre} (${q.abreviatura})` }))} error={errores.equipo} requerido /> : null}
        <Campo id="motivo-invitacion" etiqueta={rol === "dueno" ? "Motivo de la designación" : "Motivo (opcional)"} valor={motivo} alCambiar={setMotivo} requerido={rol === "dueno"} maxLength={200} error={errores.motivo} />
        <Boton type="submit" disabled={ocupado}>{ocupado ? "Creando…" : "Crear invitación"}</Boton>
      </form>
    </section>
  );
}
