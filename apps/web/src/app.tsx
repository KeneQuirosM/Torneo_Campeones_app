import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type CodigoError, type EnrolamientoMfa, type Perfil, type SiguientePaso } from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista, Marca } from "@torneo/ui";
import { AUTENTICACION_CONFIGURADA, MODO_DESARROLLO, api } from "./api.ts";

type Ruta = "ingresar" | "mfa" | "perfil" | "panel";
const TITULOS: Record<Ruta, string> = { ingresar: "Acceso", mfa: "Segundo factor", perfil: "Mi perfil", panel: "Panel" };

// El token vive solo en memoria (no se persiste). Es una credencial sintética de desarrollo.
interface Credencial { token: string; siguiente: SiguientePaso }

const MENSAJES: Partial<Record<CodigoError, string>> = {
  credenciales_invalidas: "Correo o contraseña incorrectos. Revise los datos e intente de nuevo.",
  intentos_excedidos: "Demasiados intentos. Espere unos minutos antes de intentarlo de nuevo.",
  mfa_invalido: "El código no es válido o ya se usó. Intente con el código actual.",
  mfa_no_enrolado: "Esta cuenta todavía no tiene segundo factor.",
  mfa_ya_enrolado: "Esta cuenta ya tiene segundo factor.",
  sin_enrolamiento_pendiente: "No hay un enrolamiento pendiente. Genere el factor primero.",
  entrada_invalida: "Revise los datos ingresados.",
  token_vencido: "Su sesión venció. Inicie sesión de nuevo.",
  token_invalido: "Su sesión no es válida. Inicie sesión de nuevo.",
  sesion_no_vigente: "Su sesión ya no está vigente. Inicie sesión de nuevo.",
};
const mensaje = (e: unknown): string => (e instanceof ErrorApi ? MENSAJES[e.codigo] ?? "No pudimos completar la operación." : "No pudimos completar la operación.");
const esSesionPerdida = (e: unknown): boolean => e instanceof ErrorApi && ["token_vencido", "token_invalido", "sesion_no_vigente"].includes(e.codigo);

function rutaActual(): Ruta {
  const h = window.location.hash.replace(/^#\/?/, "");
  return (["ingresar", "mfa", "perfil", "panel"] as const).find((r) => r === h) ?? "ingresar";
}
const ir = (r: Ruta): void => { window.location.hash = `#/${r}`; };

export function App(): JSX.Element {
  const [ruta, setRuta] = useState<Ruta>(rutaActual());
  const [cred, setCred] = useState<Credencial | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const alCambiar = (): void => setRuta(rutaActual());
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
  }, [ruta]);
  useEffect(() => { if (!cred && ruta !== "ingresar") ir("ingresar"); }, [cred, ruta]);

  const salirPorSesionPerdida = (e: unknown): boolean => {
    if (!esSesionPerdida(e)) return false;
    setCred(null); setAviso(mensaje(e)); ir("ingresar");
    return true;
  };
  const cerrarSesion = async (): Promise<void> => {
    const t = cred?.token;
    setCred(null); setAviso(null); ir("ingresar");
    if (t) await api.cerrarSesion(t).catch(() => undefined);
  };

  return (
    <>
      <a class="tc-saltar" href="#contenido" onClick={(e) => { e.preventDefault(); titulo.current?.focus(); }}>Saltar al contenido</a>
      <header class="tc-cabecera"><Marca /><strong>Torneo de Campeones</strong></header>
      <main id="contenido" class="tc-pagina">
        {MODO_DESARROLLO ? (
          <Aviso tono="aviso" titulo="Entorno de desarrollo">Identidades, sesión y segundo factor simulados con datos ficticios. No es autenticación real.</Aviso>
        ) : null}
        <h1 ref={titulo} tabIndex={-1}>{TITULOS[ruta]}</h1>
        {ruta === "ingresar" && !AUTENTICACION_CONFIGURADA ? <Aviso tono="error" titulo="Autenticación no configurada" alerta>Este entorno no tiene un proveedor de autenticación configurado. No es posible iniciar sesión.</Aviso> : null}
        {ruta === "ingresar" && AUTENTICACION_CONFIGURADA ? <Ingresar aviso={aviso} alIniciar={(c) => { setAviso(null); setCred(c); ir(c.siguiente === "ninguno" ? "perfil" : "mfa"); }} /> : null}
        {ruta === "mfa" && cred ? <Mfa cred={cred} alElevar={(t) => { setCred({ token: t, siguiente: "ninguno" }); ir("perfil"); }} alPerder={salirPorSesionPerdida} alSalir={cerrarSesion} /> : null}
        {ruta === "perfil" && cred ? <PerfilVista token={cred.token} alPerder={salirPorSesionPerdida} alSalir={cerrarSesion} /> : null}
        {ruta === "panel" && cred ? <Panel token={cred.token} alPerder={salirPorSesionPerdida} /> : null}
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
  if (cargando) return <EstadoVista estado="cargando" mensaje="Iniciando sesión…" />;
  return (
    <form onSubmit={enviar} noValidate>
      <p>Para usuarios con invitación.</p>
      {aviso ? <Aviso tono="info" alerta>{aviso}</Aviso> : null}
      {error?.codigo === "sin_conexion" ? <EstadoVista estado="sin_conexion" /> : error ? <Aviso tono="error" titulo="No pudimos iniciar sesión" alerta>{error.texto}</Aviso> : null}
      <Campo id="correo" etiqueta="Correo electrónico" tipo="email" valor={correo} alCambiar={setCorreo} requerido autocompletar="username" />
      <Campo id="contrasena" etiqueta="Contraseña" tipo="password" valor={contrasena} alCambiar={setContrasena} requerido autocompletar="current-password" />
      <Boton type="submit" bloque disabled={!correo || !contrasena}>Iniciar sesión</Boton>
      <p class="tc-ayuda" style={{ marginTop: "16px" }}>No hay registro abierto: solo se accede con una invitación.</p>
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

type Carga<T> = { estado: "cargando" } | { estado: "ok"; datos: T } | { estado: "error" | "sin_conexion" };

function useCarga<T>(cargar: () => Promise<T>, alPerder: (e: unknown) => boolean): [Carga<T>, () => void] {
  const [r, setR] = useState<Carga<T>>({ estado: "cargando" });
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    setR({ estado: "cargando" });
    cargar().then((datos) => { if (vivo) setR({ estado: "ok", datos }); }).catch((e: unknown) => {
      if (!vivo || alPerder(e)) return;
      setR({ estado: e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error" });
    });
    return () => { vivo = false; };
  }, [n]);
  return [r, () => setN((x) => x + 1)];
}

function PerfilVista({ token, alPerder, alSalir }: { token: string; alPerder: (e: unknown) => boolean; alSalir: () => void }): JSX.Element {
  const [r, reintentar] = useCarga<Perfil>(() => api.perfilActual(token), alPerder);
  if (r.estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando su perfil…" />;
  if (r.estado !== "ok") return <EstadoVista estado={r.estado} alReintentar={reintentar} />;
  const p = r.datos;
  return (
    <>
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
      <p>El panel administrativo no está implementado en 5A (sin funciones de torneos, equipos ni usuarios).</p>
      <Boton variante="contorno" onClick={() => ir("perfil")}>Volver al perfil</Boton>
    </>
  );
}
