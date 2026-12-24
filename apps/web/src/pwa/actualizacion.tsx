import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { FORMATO_COLA } from "@torneo/domain";
import { Aviso, Boton } from "@torneo/ui";
import { operacionesSinConfirmar } from "../offline/almacen.ts";

// RF-PWA-03 / OFF-16: la versión nueva se instala en segundo plano y solo se activa cuando la persona lo pide. No se descarta la cola: si la versión nueva
// no entiende el formato de la cola y queda algo sin confirmar en este dispositivo, la actualización se bloquea hasta sincronizar.
let enEspera: ServiceWorker | null = null;
let pedida = false;
const oyentes = new Set<() => void>();
const avisar = (w: ServiceWorker): void => { enEspera = w; for (const f of oyentes) f(); };

export function registrarServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (pedida) window.location.reload(); });
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) avisar(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) avisar(w); });
    });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void reg.update().catch(() => undefined); });
  }).catch(() => undefined);   // sin service worker la aplicación funciona igual, solo que no abre sin red
}

const formatosDe = (w: ServiceWorker): Promise<number[]> => new Promise((res) => {
  const canal = new MessageChannel();
  const t = setTimeout(() => res([]), 2000);
  canal.port1.onmessage = (e: MessageEvent<number[]>) => { clearTimeout(t); res(e.data); };
  w.postMessage("formatos", [canal.port2]);
});

export function AvisoActualizacion(): JSX.Element | null {
  const [, pintar] = useState(0);
  const [bloqueada, setBloqueada] = useState(false);
  useEffect(() => { const f = (): void => pintar((x) => x + 1); oyentes.add(f); f(); return () => { oyentes.delete(f); }; }, []);
  if (!enEspera) return null;
  const actualizar = async (): Promise<void> => {
    const w = enEspera;
    if (!w) return;
    if (!(await formatosDe(w)).includes(FORMATO_COLA) && (await operacionesSinConfirmar()) > 0) { setBloqueada(true); return; }
    pedida = true;
    w.postMessage("activar");
  };
  return (
    <div data-testid="aviso-actualizacion">
      <Aviso tono="info" titulo="Hay una versión nueva de la aplicación">
        Al actualizar, la aplicación se recarga y deberá iniciar sesión de nuevo. Lo capturado sin conexión en este dispositivo se conserva.
        <p><Boton variante="contorno" onClick={() => { void actualizar(); }}>Actualizar ahora</Boton></p>
        {bloqueada ? <p role="alert">Primero sincronice o resuelva las operaciones guardadas en este dispositivo: la versión nueva no puede leerlas.</p> : null}
      </Aviso>
    </div>
  );
}
