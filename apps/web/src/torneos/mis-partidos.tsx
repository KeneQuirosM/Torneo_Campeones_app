import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type MiPartido } from "@torneo/client";
import { Aviso, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { TarjetaPartido } from "./resultados.tsx";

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
      .then((r) => { if (!vivo) return; setItems(r.items); setEstado("ok"); if (pendiente.current) { setAnuncio(pendiente.current); pendiente.current = null; } })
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
              <TarjetaPartido token={token} alPerder={alPerder} torneoId={i.torneo.id} partido={i.partido} acciones={i.acciones} esEditor alHecho={hecho} alRecargar={recargar} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
