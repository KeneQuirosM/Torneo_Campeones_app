// Componentes base accesibles. Estados con texto e ícono (no solo color). Íconos provisionales propios (sin licencias de terceros).
import type { ComponentChildren, JSX } from "preact";

type Tono = "info" | "aviso" | "error" | "ok";

export function Icono({ nombre }: { nombre: "info" | "alerta" | "error" | "ok" | "candado" | "sin-red" }): JSX.Element {
  const rutas: Record<string, string> = {
    info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01",
    alerta: "M12 3l10 18H2zM12 10v5M12 18h.01",
    error: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9l6 6M15 9l-6 6",
    ok: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l3 3 5-6",
    candado: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
    "sin-red": "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4-2.4M19 12.5a10 10 0 0 0-4.5-2.6M12 20h.01",
  };
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <path d={rutas[nombre]} />
    </svg>
  );
}

export interface BotonProps {
  children?: ComponentChildren; variante?: "primario" | "contorno"; bloque?: boolean; type?: "button" | "submit";
  disabled?: boolean; onClick?: () => void;
}
export function Boton({ children, variante = "primario", bloque, type = "button", disabled, onClick }: BotonProps): JSX.Element {
  return <button type={type} disabled={disabled} onClick={onClick} class={`tc-btn tc-btn--${variante}${bloque ? " tc-btn--bloque" : ""}`}>{children}</button>;
}

export interface CampoProps {
  id: string; etiqueta: string; valor: string; alCambiar: (v: string) => void; tipo?: "text" | "email" | "password";
  requerido?: boolean; error?: string | null; ayuda?: string; autocompletar?: string; modoEntrada?: "numeric" | "text"; maxLength?: number;
}
type TipoEntrada = "text" | "email" | "password";
export function Campo(p: CampoProps): JSX.Element {
  const idAyuda = p.ayuda ? `${p.id}-ayuda` : undefined, idError = p.error ? `${p.id}-error` : undefined;
  return (
    <div class="tc-campo">
      <label class="tc-etiqueta" for={p.id}>{p.etiqueta}{p.requerido ? <> <span class="tc-requerido" aria-hidden="true">*</span></> : null}</label>
      <input
        id={p.id} class="tc-entrada" type={(p.tipo ?? "text") as TipoEntrada & "text"} value={p.valor} required={p.requerido} maxLength={p.maxLength}
        autoComplete={p.autocompletar} inputMode={p.modoEntrada} aria-invalid={p.error ? "true" : "false"}
        aria-describedby={[idError, idAyuda].filter(Boolean).join(" ") || undefined}
        onInput={(e) => p.alCambiar((e.currentTarget as HTMLInputElement).value)}
      />
      {p.error ? <p id={idError} class="tc-error-campo"><Icono nombre="error" /> {p.error}</p> : null}
      {p.ayuda ? <p id={idAyuda} class="tc-ayuda">{p.ayuda}</p> : null}
    </div>
  );
}

export function Aviso({ tono = "info", titulo, children, alerta, encabezado }: { tono?: Tono; titulo?: string; children?: ComponentChildren; alerta?: boolean; encabezado?: boolean }): JSX.Element {
  const icono = tono === "error" ? "error" : tono === "aviso" ? "alerta" : tono === "ok" ? "ok" : "info";
  return (
    <div class={`tc-aviso tc-aviso--${tono}`} role={alerta ? "alert" : "status"}>
      <Icono nombre={icono} />
      <div>
        {titulo ? (encabezado ? <h2 class="tc-aviso__titulo">{titulo}</h2> : <span class="tc-aviso__titulo">{titulo}</span>) : null}
        {children}
      </div>
    </div>
  );
}

export function Chip({ tono, children }: { tono?: "ok" | "aviso" | "error"; children: ComponentChildren }): JSX.Element {
  return <span class={`tc-chip${tono ? ` tc-chip--${tono}` : ""}`}>{children}</span>;
}

export type VistaEstado = "cargando" | "error" | "sin_conexion" | "denegado";
/** Estados de carga, error, sin conexión y acceso denegado (con texto; no dependen del color). */
export function EstadoVista({ estado, mensaje, alReintentar }: { estado: VistaEstado; mensaje?: string; alReintentar?: () => void }): JSX.Element {
  if (estado === "cargando") {
    return <div class="tc-estado" role="status" aria-live="polite"><span class="tc-cargando" aria-hidden="true" /><p>{mensaje ?? "Cargando…"}</p></div>;
  }
  const titulo = estado === "sin_conexion" ? "Sin conexión" : estado === "denegado" ? "Acceso denegado" : "Algo salió mal";
  const tono: Tono = estado === "denegado" ? "aviso" : estado === "sin_conexion" ? "aviso" : "error";
  const texto = mensaje ?? (estado === "sin_conexion" ? "No hay conexión con el servidor. Revise su red e intente de nuevo." : estado === "denegado" ? "Su cuenta no tiene acceso a esta sección." : "No pudimos completar la operación. Intente de nuevo.");
  return (
    <div role={estado === "denegado" ? "status" : "alert"}>
      <Aviso tono={tono} titulo={titulo} encabezado>{texto}</Aviso>
      {alReintentar ? <Boton variante="contorno" onClick={alReintentar}>Reintentar</Boton> : null}
    </div>
  );
}

export function Marca(): JSX.Element { return <div class="tc-marca" aria-hidden="true">TC</div>; }
