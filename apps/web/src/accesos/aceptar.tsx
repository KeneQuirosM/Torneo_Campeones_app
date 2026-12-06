import { useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type Perfil } from "@torneo/client";
import { Aviso, Boton, Campo, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { ir, mensaje, useCarga } from "../comun.ts";
import { NOMBRE_ROL } from "./comun.tsx";

/**
 * Pantalla de aceptación de una invitación SIMULADA (#/invitacion). El token se toma de la dirección UNA vez, se guarda solo en memoria
 * y se retira de la barra de direcciones. Poseer el enlace no demuestra la identidad: la base compara el correo de la cuenta con el invitado.
 */
export function AceptarInvitacion({ tokenInvitacion, cred, alPerder, alSalir, alIniciarSesion, alUsar }: {
  tokenInvitacion: string | null; cred: { token: string } | null; alPerder: (e: unknown) => boolean; alSalir: () => void; alIniciarSesion: () => void; alUsar: () => void;
}): JSX.Element {
  const [clave, setClave] = useState(""), [repite, setRepite] = useState(""), [errores, setErrores] = useState<{ clave?: string; repite?: string }>({});
  const [ocupado, setOcupado] = useState(false), [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<{ rol: string; mfa: boolean; nueva: boolean } | null>(null);
  const [modo, setModo] = useState<"elegir" | "nueva">("elegir");

  if (!tokenInvitacion && !hecho) return <><Aviso tono="aviso" titulo="Falta el enlace de invitación" alerta>Abra el enlace completo que le entregó quien lo invitó.</Aviso><Boton variante="contorno" onClick={() => ir("ingresar")}>Ir a iniciar sesión</Boton></>;
  const NO_VALIDA = "Este enlace de invitación no es válido, venció, ya se usó o no corresponde a su cuenta. Pida una nueva invitación.";
  const falla = (e: unknown): void => {
    if (e instanceof ErrorApi && e.codigo === "invitacion_rechazada") setError(NO_VALIDA);
    else if (!alPerder(e)) setError(mensaje(e));
  };

  const aceptar = async (): Promise<void> => {
    if (!cred || !tokenInvitacion) return;
    setOcupado(true); setError(null);
    try { const r = await api.aceptarInvitacion(cred.token, tokenInvitacion); setHecho({ rol: r.acceso.rol, mfa: r.acceso.mfa_requerido, nueva: false }); alUsar(); }
    catch (e) { falla(e); } finally { setOcupado(false); }
  };
  const crearCuenta = async (ev: Event): Promise<void> => {
    ev.preventDefault();
    const e: typeof errores = {};
    if (clave.length < 12) e.clave = "Use al menos 12 caracteres.";
    if (repite !== clave) e.repite = "Las contraseñas no coinciden.";
    setErrores(e);
    if (e.clave || e.repite || !tokenInvitacion) return;
    setOcupado(true); setError(null);
    try { const r = await api.canjearInvitacion(tokenInvitacion, clave); setClave(""); setRepite(""); setHecho({ rol: r.acceso.rol, mfa: r.acceso.mfa_requerido, nueva: true }); alUsar(); }
    catch (x) { falla(x); } finally { setOcupado(false); }
  };

  if (hecho) {
    const rol = NOMBRE_ROL[hecho.rol as keyof typeof NOMBRE_ROL] ?? hecho.rol;
    return (
      <>
        <Aviso tono="ok" titulo="Invitación aceptada">{hecho.nueva ? `Su cuenta fue creada y ya tiene el rol de ${rol.toLowerCase()}.` : `Ahora tiene el rol de ${rol.toLowerCase()}.`}{hecho.mfa ? " Este rol exige segundo factor: al iniciar sesión se le pedirá configurarlo." : ""}</Aviso>
        {hecho.nueva || hecho.mfa ? <Boton onClick={() => { if (cred) alSalir(); else alIniciarSesion(); }}>{cred ? "Cerrar sesión e ingresar de nuevo" : "Iniciar sesión"}</Boton> : <Boton onClick={() => ir("perfil")}>Ver mis accesos</Boton>}
      </>
    );
  }
  return (
    <>
      <Aviso tono="aviso" titulo="Invitación simulada (solo desarrollo)">Esta es una invitación de prueba. Tener el enlace no demuestra quién es usted: solo puede aceptarla la cuenta del correo invitado.</Aviso>
      {error ? <Aviso tono="error" titulo="No se pudo aceptar la invitación" alerta>{error}</Aviso> : null}
      {cred ? (
        <section class="tc-tarjeta" aria-labelledby="t-aceptar">
          <h2 id="t-aceptar">Aceptar con su cuenta</h2>
          <CuentaActual token={cred.token} alPerder={alPerder} />
          <p><Boton disabled={ocupado} onClick={() => void aceptar()}>{ocupado ? "Aceptando…" : "Aceptar invitación"}</Boton> <Boton variante="contorno" onClick={alSalir}>Usar otra cuenta</Boton></p>
        </section>
      ) : modo === "elegir" ? (
        <section class="tc-tarjeta" aria-labelledby="t-opciones">
          <h2 id="t-opciones">¿Ya tiene una cuenta?</h2>
          <p><Boton bloque onClick={alIniciarSesion}>Ya tengo cuenta: iniciar sesión</Boton></p>
          <p><Boton bloque variante="contorno" onClick={() => setModo("nueva")}>Soy nuevo: crear mi cuenta</Boton></p>
        </section>
      ) : (
        <form onSubmit={crearCuenta} noValidate>
          <h2>Cree su contraseña de desarrollo</h2>
          <p class="tc-ayuda">La cuenta se crea con el correo al que se dirigió la invitación. La contraseña es ficticia y solo existe en este entorno.</p>
          <Campo id="clave-nueva" etiqueta="Contraseña (mínimo 12 caracteres)" tipo="password" valor={clave} alCambiar={setClave} requerido autocompletar="new-password" maxLength={128} error={errores.clave} />
          <Campo id="clave-repite" etiqueta="Repita la contraseña" tipo="password" valor={repite} alCambiar={setRepite} requerido autocompletar="new-password" maxLength={128} error={errores.repite} />
          <Boton type="submit" bloque disabled={ocupado}>{ocupado ? "Creando cuenta…" : "Crear cuenta y aceptar"}</Boton>
          <p><Boton variante="contorno" onClick={() => setModo("elegir")}>Volver</Boton></p>
        </form>
      )}
    </>
  );
}

function CuentaActual({ token, alPerder }: { token: string; alPerder: (e: unknown) => boolean }): JSX.Element {
  const [r] = useCarga<Perfil>(() => api.perfilActual(token), alPerder);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Verificando su cuenta…" />;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado} />;
  return <p>Cuenta con sesión iniciada: <strong data-testid="cuenta-aceptar">{r.datos.usuario.correo}</strong></p>;
}
