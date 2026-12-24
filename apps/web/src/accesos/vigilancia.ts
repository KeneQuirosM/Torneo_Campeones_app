import { useEffect, useRef } from "preact/hooks";
import { ErrorApi } from "@torneo/client";
import { accesosPerdidos, type AccesoPerdido, type AccesosPropios } from "@torneo/domain";
import { api } from "../api.ts";

const INTERVALO_MS = 30_000;   // con variación ±20 % y 8 s de tiempo máximo de respuesta queda por debajo del objetivo de 60 s

/**
 * RF-ACC-07 · Mientras la sesión está abierta, con conexión y a la vista, consulta los accesos propios para reflejar una revocación sin esperar a que la
 * persona haga algo. Es solo informativa: el servidor ya rechaza cada operación sin permiso. Un fallo de red o del servidor no cierra ni cambia nada.
 */
export function useVigilarAccesos(token: string | null, alPerderAccesos: (p: AccesoPerdido[]) => void, alSesionRevocada: (e: ErrorApi) => void): void {
  const avisos = useRef({ alPerderAccesos, alSesionRevocada });
  avisos.current = { alPerderAccesos, alSesionRevocada };
  useEffect(() => {
    if (!token) return;
    let vivo = true, enCurso = false, temporizador: ReturnType<typeof setTimeout> | undefined, base: AccesosPropios | null = null;
    const terminar = (): void => { vivo = false; clearTimeout(temporizador); };
    const programar = (): void => { clearTimeout(temporizador); if (vivo) temporizador = setTimeout(() => void revisar(), INTERVALO_MS * (0.8 + Math.random() * 0.4)); };
    const revisar = async (): Promise<void> => {
      if (!vivo || enCurso) return;
      if (document.visibilityState === "hidden" || !navigator.onLine) { programar(); return; }
      enCurso = true;
      try {
        const ahora = await api.misAccesos(token);
        if (!vivo) return;
        const perdidos = base ? accesosPerdidos(base, ahora) : [];
        base = ahora;
        if (perdidos.length > 0) avisos.current.alPerderAccesos(perdidos);
      } catch (e) {
        if (!vivo) return;
        if (e instanceof ErrorApi && e.codigo === "sesion_no_vigente") { terminar(); avisos.current.alSesionRevocada(e); return; }
        if (e instanceof ErrorApi && e.estado === 401) { terminar(); return; }   // token vencido: no es una revocación; lo atiende la siguiente operación, como siempre
      } finally { enCurso = false; }
      programar();
    };
    const alVolver = (): void => { if (document.visibilityState === "visible") void revisar(); };
    void revisar();
    document.addEventListener("visibilitychange", alVolver); window.addEventListener("online", alVolver);
    return () => { terminar(); document.removeEventListener("visibilitychange", alVolver); window.removeEventListener("online", alVolver); };
  }, [token]);
}
