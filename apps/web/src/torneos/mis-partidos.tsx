import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type MiPartido } from "@torneo/client";
import { compararPorFecha } from "@torneo/domain";
import { Aviso, Chip, EstadoVista } from "@torneo/ui";
import { useSinConexion } from "../offline/captura.tsx";
import { sinConexion } from "../offline/servicio.ts";
import { api } from "../api.ts";
import { TarjetaPartido } from "./resultados.tsx";

/** RF-ADM-02: ¿está el partido preparado en este dispositivo y queda algo suyo sin confirmar? Lo terminado no se prepara. */
export function EstadoDispositivo({ partido }: { partido: MiPartido["partido"] }): JSX.Element | null {
  const s = useSinConexion();
  const ops = sinConexion.cola?.deUsuario(partido.id) ?? [];
  const cuenta = (...e: string[]): number => ops.filter((o) => e.includes(o.estado)).length;
  const porEnviar = cuenta("pendiente", "enviando"), revisar = cuenta("en_conflicto", "rechazada");
  const jugable = ["programado", "en_juego", "suspendido"].includes(partido.estado);
  const preparado = s.preparacion?.partidos.some((p) => p.partido_id === partido.id) ?? false;
  if (!jugable && porEnviar + revisar === 0) return null;
  return (
    <p class="tc-meta" data-testid="estado-dispositivo">
      {jugable ? <Chip tono={preparado ? "ok" : undefined}>{preparado ? "Preparado sin conexión" : "Sin preparar"}</Chip> : null}
      {porEnviar > 0 ? <Chip tono="aviso">Sin sincronizar: {porEnviar}</Chip> : null}
      {revisar > 0 ? <Chip tono="error">Requieren su decisión: {revisar}</Chip> : null}
    </p>
  );
}

/** Página del editor asignado: solo sus partidos y solo las acciones permitidas (la autorización real la repite PostgreSQL). */
export function MisPartidos({ token, alPerder }: { token: string; alPerder: (e: unknown) => boolean }): JSX.Element {
  const [items, setItems] = useState<MiPartido[] | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion">("cargando");
  const [n, setN] = useState(0);
  const [anuncio, setAnuncio] = useState<string | null>(null);
  const pendiente = useRef<string | null>(null);
  const recargar = (): void => setN((x) => x + 1);
  useEffect(() => {
    let vivo = true;
    api.misPartidos(token)
      .then((r) => { if (!vivo) return; setItems([...r.items].sort((a, b) => compararPorFecha(a.partido, b.partido))); setEstado("ok"); if (pendiente.current) { setAnuncio(pendiente.current); pendiente.current = null; } })
      .catch((e: unknown) => { if (!vivo || alPerder(e)) return; setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error"); });
    return () => { vivo = false; };
  }, [n]);
  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando sus partidos…" />;
  if (estado !== "ok" || !items) return <EstadoVista estado={estado === "ok" ? "error" : estado} alReintentar={recargar} />;
  const hecho = (t: string): void => { pendiente.current = t; setAnuncio(null); recargar(); };
  return (
    <>
      <div role="status" aria-live="polite">{anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}</div>
      {items.length === 0 ? <Aviso tono="info" titulo="Sin partidos asignados">Todavía no tiene partidos asignados como editor.</Aviso> : (
        <ul class="tc-tarjetas" aria-label="Mis partidos">
          {items.map((i) => (
            <li key={i.partido.id}>
              <h2 class="tc-subtitulo">{i.torneo.nombre} · Jornada {i.partido.jornada}</h2>
              <EstadoDispositivo partido={i.partido} />
              <TarjetaPartido token={token} alPerder={alPerder} torneoId={i.torneo.id} partido={i.partido} acciones={i.acciones} esEditor alHecho={hecho} alRecargar={recargar} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
