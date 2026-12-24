import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type CodigoError, type EnrolamientoMfa, type Perfil, type SiguientePaso } from "@torneo/client";
import { pantallaAfectada, type AccesoPerdido } from "@torneo/domain";
import { Aviso, Boton, Campo, Chip, EstadoVista, Marca } from "@torneo/ui";
import { AUTENTICACION_CONFIGURADA, MODO_DESARROLLO, api } from "./api.ts";
import { esSesionPerdida, ir, mensaje, useCarga } from "./comun.ts";
import { SeccionTorneos } from "./torneos/seccion.tsx";
import { SeccionAccesos } from "./accesos/seccion.tsx";
import { AceptarInvitacion } from "./accesos/aceptar.tsx";
import { MisPartidos } from "./torneos/mis-partidos.tsx";
import { Captura, IndicadorConexion } from "./offline/captura.tsx";
import { sinConexion } from "./offline/servicio.ts";
import { MiEquipo } from "./torneos/plantillas.tsx";
import { SeccionPublica } from "./publico/publico.tsx";
import { AvisoActualizacion } from "./pwa/actualizacion.tsx";
import { Instalar } from "./pwa/instalar.tsx";
import { InicioAdministracion, InicioPersonal } from "./inicio.tsx";
import { MisAccesos } from "./accesos/mis-accesos.tsx";
import { useVigilarAccesos } from "./accesos/vigilancia.ts";
import { NOMBRE_ROL } from "./accesos/comun.tsx";

type Ruta = "ingresar" | "mfa" | "perfil" | "panel" | "torneos" | "accesos" | "invitacion" | "mis-partidos" | "mi-equipo" | "publico" | "captura" | "instalar";
const TITULOS: Record<Ruta, string> = { captura: "Trabajo sin conexión", instalar: "Instalar la aplicación", ingresar: "Acceso", mfa: "Segundo factor", perfil: "Mi perfil", panel: "Panel", torneos: "Torneos", accesos: "Accesos e invitaciones", invitacion: "Invitación", "mis-partidos": "Mis partidos", "mi-equipo": "Mi equipo", publico: "Torneos publicados" };
const TOKEN_INVITACION = /^invitacion\/([A-Za-z0-9_-]{43})$/;

// El token vive solo en memoria (no se persiste). Es una credencial sintética de desarrollo.
interface Credencial { token: string; siguiente: SiguientePaso }

const leerHash = (): string => window.location.hash.replace(/^#\/?/, "");
const baseRuta = (h: string): Ruta => (["ingresar", "mfa", "perfil", "panel", "torneos", "accesos", "invitacion", "mis-partidos", "mi-equipo", "publico", "captura", "instalar"] as const).find((r) => r === h.split("/")[0]) ?? "ingresar";

export function App(): JSX.Element {
  const [hash, setHash] = useState<string>(leerHash());
  const ruta = baseRuta(hash);
  const [retorno, setRetorno] = useState<string | null>(null);   // ruta a la que volver tras volver a verificar el segundo factor
  const [cred, setCred] = useState<Credencial | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  // 5C: el token de una invitación SIMULADA se toma de la dirección una sola vez, vive solo en memoria y se retira de la barra de direcciones.
  const [tokenInv, setTokenInv] = useState<string | null>(null);
  useEffect(() => {
    const m = TOKEN_INVITACION.exec(hash);
    if (!m) return;
    setTokenInv(m[1]!);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/invitacion`);
    setHash("invitacion");
  }, [hash]);

  useEffect(() => {
    const alCambiar = (): void => setHash(leerHash());
    window.addEventListener("hashchange", alCambiar);
    return () => window.removeEventListener("hashchange", alCambiar);
  }, []);
  const primeraCarga = useRef(true);
  useEffect(() => {
    // Cada cambio de pantalla actualiza el título y mueve el foco al encabezado (accesibilidad de la navegación).
    // En la carga inicial NO se mueve el foco, para que el primer Tab llegue al enlace «Saltar al contenido».
    document.title = `${TITULOS[ruta]} · Torneo de Campeones`;
    if (primeraCarga.current) { primeraCarga.current = false; return; }
    titulo.current?.focus();
  }, [hash]);
  useEffect(() => { if (!cred && ruta !== "ingresar" && ruta !== "invitacion" && ruta !== "publico" && ruta !== "instalar") ir("ingresar"); }, [cred, ruta]);

  const salirPorSesionPerdida = (e: unknown): boolean => {
    if (!esSesionPerdida(e)) return false;
    setCred(null); setAviso(mensaje(e)); ir("ingresar");
    return true;
  };
  const [perdidos, setPerdidos] = useState<AccesoPerdido[]>([]), [recarga, setRecarga] = useState(0);
  useVigilarAccesos(cred && cred.siguiente === "ninguno" ? cred.token : null, (p) => {
    setPerdidos((x) => [...x, ...p]);
    if (!pantallaAfectada(leerHash(), p)) return;
    setRecarga((x) => x + 1);        // la pantalla se vuelve a consultar con los permisos vigentes
    titulo.current?.focus();
  }, (e) => {
    // Quien está capturando no pierde la pantalla: sigue guardando en el dispositivo y verá que debe volver a iniciar sesión.
    if (baseRuta(leerHash()) === "captura") sinConexion.perderSesion(); else salirPorSesionPerdida(e);
  });
  useEffect(() => { if (!cred) setPerdidos([]); }, [cred]);
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  useEffect(() => {
    if (cred && cred.siguiente === "ninguno") void sinConexion.iniciar(cred.token);
    else if (!cred) sinConexion.perderSesion();
  }, [cred?.token, cred?.siguiente]);
  const cerrarSesion = async (forzar = false): Promise<void> => {
    // OFF-12: con operaciones locales sin resolver, cerrar sesión exige confirmación explícita (se borran los datos locales de este usuario).
    const e = sinConexion.estado;
    if (!forzar && e.usuario && e.pendientes + e.enConflicto + e.rechazadas > 0) { setConfirmarSalida(true); return; }
    if (forzar) await sinConexion.eliminarTodoLocal();
    setConfirmarSalida(false); sinConexion.cerrar();
    const t = cred?.token;
    setCred(null); setAviso(null); ir("ingresar");
    if (t) await api.cerrarSesion(t).catch(() => undefined);
  };

  return (
    <>
      <a class="tc-saltar" href="#contenido" onClick={(e) => { e.preventDefault(); titulo.current?.focus(); }}>Saltar al contenido</a>
      <header class="tc-cabecera"><Marca /><strong>Torneo de Campeones</strong></header>
      {cred ? <IndicadorConexion /> : null}
      <main id="contenido" class={ruta === "torneos" || ruta === "accesos" ? "tc-pagina tc-pagina--ancha" : "tc-pagina"}>
        {MODO_DESARROLLO ? (
          <Aviso tono="aviso" titulo="Entorno de desarrollo">Identidades, sesión y segundo factor simulados con datos ficticios. No es autenticación real.</Aviso>
        ) : null}
        <AvisoActualizacion />
        <h1 ref={titulo} tabIndex={-1}>{TITULOS[ruta]}</h1>
        {perdidos.length > 0 ? (
          <Aviso tono="aviso" titulo="Sus accesos cambiaron" alerta>
            Ya no tiene acceso como: {perdidos.map((p) => `${NOMBRE_ROL[p.rol as keyof typeof NOMBRE_ROL] ?? p.rol}${p.equipo ? ` (${p.equipo})` : ""}${p.torneo ? ` en «${p.torneo}»` : ""}`).join("; ")}.
            <p><Boton variante="contorno" onClick={() => { setPerdidos([]); titulo.current?.focus(); }}>Entendido</Boton></p>
          </Aviso>
        ) : null}
        {confirmarSalida ? (
          <Aviso tono="aviso" titulo="Hay operaciones sin sincronizar" alerta>
            Si cierra sesión ahora se borrarán de este dispositivo las operaciones sin sincronizar, en conflicto o rechazadas. Puede sincronizar primero.
            <p><button type="button" class="tc-btn tc-btn--secundario" onClick={() => setConfirmarSalida(false)}>Volver</button>{" "}
              <button type="button" class="tc-btn tc-btn--secundario" onClick={() => { void cerrarSesion(true); }}>Cerrar sesión y borrar datos locales</button></p>
          </Aviso>
        ) : null}
        {ruta === "ingresar" && !AUTENTICACION_CONFIGURADA ? <Aviso tono="error" titulo="Autenticación no configurada" alerta>Este entorno no tiene un proveedor de autenticación configurado. No es posible iniciar sesión.</Aviso> : null}
        {ruta === "ingresar" && AUTENTICACION_CONFIGURADA ? <Ingresar aviso={aviso} alIniciar={(c) => { setAviso(null); setCred(c); if (tokenInv) setRetorno("invitacion"); ir(c.siguiente === "ninguno" ? (tokenInv ? "invitacion" : "perfil") : "mfa"); }} /> : null}
        {ruta === "instalar" ? <Instalar /> : null}
        {ruta === "publico" ? <SeccionPublica ruta={hash} /> : null}
        {ruta === "mfa" && cred ? <Mfa cred={cred} alElevar={(t) => { setCred({ token: t, siguiente: "ninguno" }); const r = retorno; setRetorno(null); ir(r ?? "perfil"); }} alPerder={salirPorSesionPerdida} alSalir={() => { void cerrarSesion(false); }} /> : null}
        {ruta === "perfil" && cred ? <PerfilVista key={recarga} token={cred.token} alPerder={salirPorSesionPerdida} alSalir={() => { void cerrarSesion(false); }} /> : null}
        {ruta === "perfil" && cred ? <p><a href="#/instalar">Instalar la aplicación</a></p> : null}
        {ruta === "mi-equipo" && cred ? <MiEquipo key={recarga} token={cred.token} alPerder={salirPorSesionPerdida} /> : null}
        {ruta === "captura" && cred ? <Captura token={cred.token} alPerder={salirPorSesionPerdida} /> : null}
        {ruta === "mis-partidos" && cred ? <MisPartidos key={recarga} token={cred.token} alPerder={salirPorSesionPerdida} /> : null}
        {ruta === "panel" && cred ? <Panel key={recarga} token={cred.token} alPerder={salirPorSesionPerdida} /> : null}
        {ruta === "invitacion" ? <AceptarInvitacion tokenInvitacion={tokenInv} cred={cred} alPerder={salirPorSesionPerdida} alSalir={() => { void cerrarSesion(false); }} alIniciarSesion={() => ir("ingresar")} alUsar={() => setTokenInv(null)} /> : null}
        {ruta === "accesos" && cred ? <SeccionAccesos key={recarga} token={cred.token} ruta={hash} alPerder={salirPorSesionPerdida} alReverificar={() => { setRetorno(hash); setCred({ token: cred.token, siguiente: "verificar_mfa" }); ir("mfa"); }} /> : null}
        {ruta === "torneos" && cred ? <SeccionTorneos key={recarga} token={cred.token} ruta={hash} alPerder={salirPorSesionPerdida} alReverificar={() => { setRetorno(hash); setCred({ token: cred.token, siguiente: "verificar_mfa" }); ir("mfa"); }} /> : null}
      </main>
    </>
  );
}

function Ingresar({ alIniciar, aviso }: { alIniciar: (c: Credencial) => void; aviso: string | null }): JSX.Element {
  const [correo, setCorreo] = useState(""), [contrasena, setContrasena] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<{ codigo: CodigoError | null; texto: string } | null>(null);
  const enviar = async (ev: Event): Promise<void> => {
    ev.preventDefault();
    setCargando(true); setError(null);
    try {
      const s = await api.iniciarSesion(correo.trim(), contrasena);
      setContrasena("");
      alIniciar({ token: s.token, siguiente: s.siguiente ?? "ninguno" });
    } catch (e) {
      setError({ codigo: e instanceof ErrorApi ? e.codigo : null, texto: mensaje(e) });
    } finally { setCargando(false); }
  };
  const [enLinea, setEnLinea] = useState(navigator.onLine);
  useEffect(() => {
    const f = (): void => setEnLinea(navigator.onLine);
    window.addEventListener("online", f); window.addEventListener("offline", f);
    return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); };
  }, []);
  if (cargando) return <EstadoVista estado="cargando" mensaje="Iniciando sesión…" />;
  return (
    <form onSubmit={enviar} noValidate>
      <p>Para usuarios con invitación.</p>
      {!enLinea ? <Aviso tono="aviso" titulo="Sin conexión">Para iniciar sesión necesita conexión. Lo que haya capturado en este dispositivo sigue guardado y se sincroniza cuando vuelva a entrar.</Aviso> : null}
      {aviso ? <Aviso tono="info" alerta>{aviso}</Aviso> : null}
      {error?.codigo === "sin_conexion" ? <EstadoVista estado="sin_conexion" /> : error ? <Aviso tono="error" titulo="No pudimos iniciar sesión" alerta>{error.texto}</Aviso> : null}
      <Campo id="correo" etiqueta="Correo electrónico" tipo="email" valor={correo} alCambiar={setCorreo} requerido autocompletar="username" />
      <Campo id="contrasena" etiqueta="Contraseña" tipo="password" valor={contrasena} alCambiar={setContrasena} requerido autocompletar="current-password" />
      <Boton type="submit" bloque disabled={!correo || !contrasena}>Iniciar sesión</Boton>
      <p class="tc-ayuda" style={{ marginTop: "16px" }}>No hay registro abierto: solo se accede con una invitación.</p>
      <p><a href="#/publico">Ver torneos publicados (sin iniciar sesión)</a></p>
    </form>
  );
}

function Mfa({ cred, alElevar, alPerder, alSalir }: { cred: Credencial; alElevar: (t: string) => void; alPerder: (e: unknown) => boolean; alSalir: () => void }): JSX.Element {
  const enrolar = cred.siguiente === "enrolar_mfa";
  const [enrolamiento, setEnrolamiento] = useState<EnrolamientoMfa | null>(null);
  const [codigo, setCodigo] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<{ codigo: CodigoError | null; texto: string } | null>(null);
  const manejar = (e: unknown): void => { if (!alPerder(e)) setError({ codigo: e instanceof ErrorApi ? e.codigo : null, texto: mensaje(e) }); };
  const generar = async (): Promise<void> => {
    setCargando(true); setError(null);
    try { setEnrolamiento(await api.enrolarMfa(cred.token)); } catch (e) { manejar(e); } finally { setCargando(false); }
  };
  const enviar = async (ev: Event): Promise<void> => {
    ev.preventDefault(); setCargando(true); setError(null);
    try {
      const s = enrolar ? await api.confirmarMfa(cred.token, codigo.trim()) : await api.verificarMfa(cred.token, codigo.trim());
      alElevar(s.token);
    } catch (e) { manejar(e); } finally { setCargando(false); }
  };
  if (cargando) return <EstadoVista estado="cargando" />;
  return (
    <form onSubmit={enviar} noValidate>
      <Aviso tono="info">{enrolar ? "Su rol exige segundo factor. Genere el factor de desarrollo y confirme con un código." : "Ingrese el código de su segundo factor de desarrollo."}</Aviso>
      {error?.codigo === "sin_conexion" ? <EstadoVista estado="sin_conexion" /> : error ? <Aviso tono="error" titulo="No pudimos verificar el código" alerta>{error.texto}</Aviso> : null}
      {enrolar && !enrolamiento ? (
        <Boton type="button" bloque onClick={generar}>Generar factor de desarrollo</Boton>
      ) : (
        <>
          {enrolamiento ? (
            <div class="tc-campo">
              <p class="tc-etiqueta">Secreto de desarrollo (sintético)</p>
              <p class="tc-secreto" data-testid="secreto-dev">{enrolamiento.secreto_base32}</p>
              <p class="tc-ayuda">Solo existe en este entorno de desarrollo; no es un secreto real.</p>
            </div>
          ) : null}
          <Campo id="codigo" etiqueta="Código de 6 dígitos" valor={codigo} alCambiar={setCodigo} requerido modoEntrada="numeric" autocompletar="one-time-code" maxLength={6} />
          <Boton type="submit" bloque disabled={codigo.length !== 6}>{enrolar ? "Confirmar factor" : "Verificar"}</Boton>
        </>
      )}
      <p style={{ marginTop: "16px" }}><Boton type="button" variante="contorno" onClick={alSalir}>Cerrar sesión</Boton></p>
    </form>
  );
}

function PerfilVista({ token, alPerder, alSalir }: { token: string; alPerder: (e: unknown) => boolean; alSalir: () => void }): JSX.Element {
  const [r, reintentar] = useCarga<Perfil>(() => api.perfilActual(token), alPerder);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando su perfil…" />;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado} alReintentar={reintentar} />;
  const p = r.datos;
  return (
    <>
      <InicioPersonal token={token} alPerder={alPerder} />
      <section class="tc-tarjeta" aria-labelledby="t-cuenta">
        <h2 id="t-cuenta">Cuenta</h2>
        <p data-testid="correo">{p.usuario.correo}</p>
        <ul class="tc-lista" aria-label="Roles">
          {p.roles.length === 0 ? <li>Sin roles (equivale al público)</li> : p.roles.map((x) => <li key={x.rol}><Chip>{x.rol}</Chip> sin ámbito: no concede permisos sobre torneos</li>)}
        </ul>
        <div class="tc-fila"><span>Nivel de garantía</span><Chip tono={p.nivel_garantia === "aal2" ? "ok" : undefined}><span data-testid="nivel">{p.nivel_garantia}</span></Chip></div>
        <div class="tc-fila"><span>Segundo factor</span><Chip tono={p.mfa.enrolado ? "ok" : p.mfa.requerido ? "aviso" : undefined}>{p.mfa.enrolado ? "Enrolado" : p.mfa.requerido ? "Requerido, sin enrolar" : "Opcional"}</Chip></div>
        <div class="tc-fila"><span>Acceso al panel</span><Chip tono={p.panel.acceso ? "ok" : "aviso"}>{p.panel.acceso ? "Permitido" : "Denegado"}</Chip></div>
      </section>
      <MisAccesos token={token} alPerder={alPerder} />
      <p><Boton type="button" onClick={() => ir("panel")}>Ir al panel</Boton> <Boton type="button" variante="contorno" onClick={alSalir}>Cerrar sesión</Boton></p>
    </>
  );
}

const MOTIVOS: Record<string, string> = {
  sin_rol_administrativo: "Su cuenta no tiene un rol administrativo.",
  mfa_no_enrolado: "Su rol exige segundo factor y aún no está enrolado.",
  garantia_insuficiente: "Debe verificar su segundo factor en esta sesión.",
  sesion_no_vigente: "Su sesión ya no está vigente.",
};

function Panel({ token, alPerder }: { token: string; alPerder: (e: unknown) => boolean }): JSX.Element {
  const [r, setR] = useState<{ estado: "cargando" } | { estado: "ok" } | { estado: "denegado"; motivo: string | null } | { estado: "error" | "sin_conexion" }>({ estado: "cargando" });
  const [n, setN] = useState(0);
  const [esDueno, setEsDueno] = useState(false);
  useEffect(() => { api.perfilActual(token).then((p) => setEsDueno(p.roles.some((x) => x.rol === "dueno"))).catch(() => undefined); }, [token]);
  useEffect(() => {
    let vivo = true;
    setR({ estado: "cargando" });
    api.accesoPanel(token).then(() => { if (vivo) setR({ estado: "ok" }); }).catch((e: unknown) => {
      if (!vivo || alPerder(e)) return;
      if (e instanceof ErrorApi && e.codigo === "acceso_denegado") setR({ estado: "denegado", motivo: e.motivo });
      else setR({ estado: e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error" });
    });
    return () => { vivo = false; };
  }, [n]);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Verificando acceso…" />;
  if (r.estado === "denegado") return <><EstadoVista estado="denegado" mensaje={MOTIVOS[r.motivo ?? ""] ?? "Su cuenta no tiene acceso a esta sección."} /><Boton variante="contorno" onClick={() => ir("perfil")}>Volver al perfil</Boton></>;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado} alReintentar={() => setN((x) => x + 1)} />;
  return (
    <>
      <Aviso tono="ok" titulo="Acceso permitido">Su cuenta puede acceder al panel administrativo.</Aviso>
      <p>Desde aquí administra torneos, reglamentos, equipos inscritos, organizadores, invitaciones y accesos.</p>
      <p><Boton onClick={() => ir("torneos")}>Ir a torneos</Boton> {esDueno ? <Boton variante="contorno" onClick={() => ir("accesos")}>Accesos e invitaciones</Boton> : null} <Boton variante="contorno" onClick={() => ir("perfil")}>Volver al perfil</Boton></p>
      <InicioAdministracion token={token} alPerder={alPerder} />
    </>
  );
}
