import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type EventoAuditoria } from "@torneo/client";
import { Aviso, Boton, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje } from "../comun.ts";
import { fecha, textoAccion } from "./comun.tsx";
import type { PropsAcceso } from "./invitar.tsx";

export function Auditoria({ token, alPerder, torneoId }: PropsAcceso & { torneoId?: string }): JSX.Element {
  const [items, setItems] = useState<EventoAuditoria[]>([]), [siguiente, setSiguiente] = useState<string | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando"), [n, setN] = useState(0);
  const [errorMas, setErrorMas] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    api.listarAuditoria(token, { ...(torneoId ? { torneo_id: torneoId } : {}), limite: 20 }).then((r) => { if (!vivo) return; setItems(r.items); setSiguiente(r.siguiente); setEstado("ok"); })
      .catch((e: unknown) => { if (!vivo || alPerder(e)) return; setEstado(e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error"); });
    return () => { vivo = false; };
  }, [torneoId, n]);
  const mas = async (): Promise<void> => {
    if (!siguiente) return;
    setErrorMas(null);
    try { const r = await api.listarAuditoria(token, { ...(torneoId ? { torneo_id: torneoId } : {}), limite: 20, cursor: siguiente }); setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { if (!alPerder(e)) setErrorMas(mensaje(e)); }
  };
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando la auditoría…" />;
  if (estado !== "ok") return <EstadoVista estado={estado} alReintentar={estado === "denegado" ? undefined : () => setN((x) => x + 1)} />;
  return (
    <section aria-labelledby="t-auditoria">
      <div class="tc-fila"><h2 id="t-auditoria">Auditoría</h2><Boton variante="contorno" onClick={() => setN((x) => x + 1)}>Actualizar<span class="tc-solo-lectores"> la auditoría</span></Boton></div>
      <p class="tc-ayuda">Registro de solo lectura, del más reciente al más antiguo. Nunca incluye enlaces, tokens ni contraseñas.</p>
      {items.length === 0 ? <Aviso tono="info">Todavía no hay eventos registrados.</Aviso> : (
        <ul class="tc-tarjetas" aria-label="Eventos de auditoría">
          {items.map((e) => (
            <li key={e.id} data-testid="evento-auditoria">
              <div class="tc-fila"><strong>{textoAccion(e.accion)}</strong><span class="tc-meta">{fecha(e.ocurrido_en)}</span></div>
              <p class="tc-meta">Por {e.actor} ({e.rol_actor}){e.motivo ? ` · Motivo: ${e.motivo}` : ""}</p>
            </li>
          ))}
        </ul>
      )}
      {errorMas ? <Aviso tono="error" alerta>{errorMas}</Aviso> : null}
      {siguiente ? <p><Boton variante="contorno" onClick={mas}>Cargar más eventos</Boton></p> : null}
    </section>
  );
}
