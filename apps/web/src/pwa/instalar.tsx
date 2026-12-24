import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { Aviso, Boton } from "@torneo/ui";

// RF-PWA-01: guía de instalación por plataforma. En Chrome/Edge se ofrece además el diálogo nativo cuando el navegador lo habilita.
interface EventoInstalar extends Event { prompt(): Promise<unknown> }
let evento: EventoInstalar | null = null;
const oyentes = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); evento = e as EventoInstalar; for (const f of oyentes) f(); });
  window.addEventListener("appinstalled", () => { evento = null; for (const f of oyentes) f(); });
}
const instalada = (): boolean => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export function Instalar(): JSX.Element {
  const [, pintar] = useState(0);
  useEffect(() => { const f = (): void => pintar((x) => x + 1); oyentes.add(f); return () => { oyentes.delete(f); }; }, []);
  const pedir = async (): Promise<void> => { const e = evento; evento = null; pintar((x) => x + 1); await e?.prompt().catch(() => undefined); };
  return (
    <>
      {instalada() ? <Aviso tono="ok">Ya está usando la aplicación instalada.</Aviso> : null}
      <p>Instálela para abrirla desde la pantalla de inicio. Después de la primera visita también abre sin conexión.</p>
      {evento ? <p><Boton onClick={() => { void pedir(); }}>Instalar en este dispositivo</Boton></p> : null}
      <section class="tc-tarjeta" aria-labelledby="t-android">
        <h2 id="t-android">Android (Chrome)</h2>
        <ol><li>Abra el menú de Chrome (tres puntos).</li><li>Elija «Instalar aplicación» o «Agregar a la pantalla principal».</li><li>Confirme con «Instalar».</li></ol>
      </section>
      <section class="tc-tarjeta" aria-labelledby="t-iphone">
        <h2 id="t-iphone">iPhone (Safari)</h2>
        <ol><li>Toque el botón «Compartir».</li><li>Elija «Agregar a inicio».</li><li>Confirme con «Agregar».</li></ol>
      </section>
      <p class="tc-ayuda">El navegador puede borrar los datos guardados en el dispositivo: sincronice lo capturado cuanto antes.</p>
      <p><a href="#/ingresar">Acceso</a> · <a href="#/publico">Torneos publicados</a></p>
    </>
  );
}
