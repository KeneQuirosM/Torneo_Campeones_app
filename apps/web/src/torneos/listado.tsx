import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type Acciones, type Torneo } from "@torneo/client";
import { Aviso, Boton, Chip, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { ir, mensaje } from "../comun.ts";
import type { PropsSeccion } from "./seccion.tsx";

export const textoVueltas = (v: number): string => (v === 2 ? "Ida y vuelta" : "Solo ida");

export function Listado({ token, alPerder }: PropsSeccion): JSX.Element {
  const [items, setItems] = useState<Torneo[]>([]);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [acciones, setAcciones] = useState<Acciones | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando");
  const [msg, setMsg] = useState<string | undefined>(undefined);
  const [masCargando, setMasCargando] = useState(false);
  const [errorMas, setErrorMas] = useState<string | null>(null);
  const [n, setN] = useState(0);

  const fallo = (e: unknown, enPagina: boolean): void => {
    if (alPerder(e)) return;
    if (enPagina) { setErrorMas(mensaje(e)); return; }
    if (e instanceof ErrorApi && e.codigo === "acceso_denegado") { setMsg(mensaje(e)); setEstado("denegado"); }
    else setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error");
  };
  useEffect(() => {
    let vivo = true;
    setEstado("cargando"); setItems([]); setSiguiente(null); setErrorMas(null);
    api.listarTorneos(token).then((r) => { if (!vivo) return; setItems(r.items); setSiguiente(r.siguiente); setAcciones(r.acciones); setEstado("ok"); }).catch((e: unknown) => { if (vivo) fallo(e, false); });
    return () => { vivo = false; };
  }, [n]);
  const masTorneos = async (): Promise<void> => {
    if (!siguiente) return;
    setMasCargando(true); setErrorMas(null);
    try { const r = await api.listarTorneos(token, { cursor: siguiente }); setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { fallo(e, true); } finally { setMasCargando(false); }
  };

  if (estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando torneos…" />;
  if (estado !== "ok") return <EstadoVista estado={estado} mensaje={msg} alReintentar={estado === "denegado" ? undefined : () => setN((x) => x + 1)} />;
  return (
    <>
      <p class="tc-acciones">{acciones?.crear_torneo ? <Boton onClick={() => ir("torneos/nuevo")}>Crear torneo</Boton> : null}</p>
      {items.length === 0 ? (
        <Aviso tono="info" titulo="Todavía no hay torneos">{acciones?.crear_torneo ? "Cree el primero: nace en borrador y puede configurarlo antes de inscribir equipos." : "No tiene torneos asignados."}</Aviso>
      ) : (
        <ul class="tc-tarjetas" aria-label="Torneos">
          {items.map((t) => (
            <li key={t.id}>
              <h2><a href={`#/torneos/${t.id}`}>{t.nombre}</a></h2>
              <div class="tc-meta"><span>Temporada {t.temporada}</span><span>{textoVueltas(t.vueltas)}</span><Chip tono={t.estado === "publicado" ? "ok" : undefined}>{t.estado === "publicado" ? "Publicado" : "Borrador"}</Chip></div>
            </li>
          ))}
        </ul>
      )}
      {errorMas ? <Aviso tono="error" alerta>{errorMas}</Aviso> : null}
      {siguiente ? <Boton variante="contorno" disabled={masCargando} onClick={masTorneos}>{masCargando ? "Cargando…" : "Cargar más torneos"}</Boton> : null}
    </>
  );
}
