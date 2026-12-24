import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { ConflictoInteres } from "@torneo/client";
import { Aviso, Boton, Chip } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje, requiereMfaReciente } from "../comun.ts";
import { fecha } from "./comun.tsx";
import type { PropsAcceso } from "./invitar.tsx";
import { Revocacion } from "./listas.tsx";

const ESTADO: Record<ConflictoInteres["estado"], string> = { vigente: "Restringida: es delegada", historico: "Restringida: fue delegada", levantado: "Restricción levantada" };

/** RF-ACC-17 · Quien administra el torneo y es o fue delegado de un equipo no opera sobre ese equipo; otro dueño puede levantar la restricción histórica. */
export function Conflictos({ token, alPerder, alReverificar, torneoId }: PropsAcceso & { torneoId: string }): JSX.Element | null {
  const [items, setItems] = useState<ConflictoInteres[]>([]), [falla, setFalla] = useState<string | null>(null), [n, setN] = useState(0);
  const [abierto, setAbierto] = useState<string | null>(null), [ocupado, setOcupado] = useState(false);
  const [anuncio, setAnuncio] = useState<string | null>(null), [error, setError] = useState<{ texto: string; mfa: boolean } | null>(null);
  useEffect(() => {
    let vivo = true;
    api.listarConflictos(token, torneoId).then((r) => { if (vivo) { setItems(r.items); setFalla(null); } }).catch((e: unknown) => { if (vivo && !alPerder(e)) setFalla(mensaje(e)); });
    return () => { vivo = false; };
  }, [torneoId, n]);
  const levantar = async (c: ConflictoInteres, motivo: string): Promise<void> => {
    setOcupado(true); setError(null); setAnuncio(null);
    try { await api.levantarConflicto(token, { torneo_id: torneoId, usuario_id: c.usuario_id, equipo_id: c.equipo_id, motivo }); setAnuncio(`Se levantó la restricción de ${c.correo} sobre ${c.equipo}.`); setAbierto(null); setN((x) => x + 1); }
    catch (e) { if (!alPerder(e)) setError({ texto: mensaje(e), mfa: requiereMfaReciente(e) }); } finally { setOcupado(false); }
  };
  if (items.length === 0 && !falla) return null;
  return (
    <section aria-labelledby="t-conflictos">
      <div class="tc-fila"><h2 id="t-conflictos">Conflictos de interés</h2><Boton variante="contorno" onClick={() => setN((x) => x + 1)}>Actualizar<span class="tc-solo-lectores"> los conflictos de interés</span></Boton></div>
      <p class="tc-ayuda">Quien administra el torneo y es o fue delegado de un equipo no puede operar sobre ese equipo. Si ya no es delegado, otro dueño sin conflicto con ese equipo puede levantar la restricción.</p>
      {anuncio ? <div role="status"><Aviso tono="ok">{anuncio}</Aviso></div> : null}
      {falla ? <Aviso tono="error" titulo="No pudimos cargar los conflictos de interés" alerta>{falla}</Aviso> : null}
      {error ? <Aviso tono="error" titulo="No se completó la acción" alerta>{error.texto}{error.mfa ? <> <Boton variante="contorno" onClick={alReverificar}>Verificar segundo factor</Boton></> : null}</Aviso> : null}
      <ul class="tc-tarjetas" aria-label="Conflictos de interés">
        {items.map((c) => {
          const clave = `${c.usuario_id}|${c.equipo_id}`;
          return (
            <li key={clave} data-testid="conflicto">
              <div class="tc-fila"><strong>{c.correo}</strong><Chip tono={c.estado === "levantado" ? "ok" : "aviso"}>{ESTADO[c.estado]}</Chip></div>
              <p class="tc-meta">Equipo: {c.equipo}</p>
              {c.estado === "levantado" && c.levantado_en ? <p class="tc-meta">Levantada por {c.levantado_por} el {fecha(c.levantado_en)} · Motivo: {c.motivo}</p> : null}
              {c.puede_levantar && abierto !== clave ? <div class="tc-acciones"><Boton variante="contorno" onClick={() => { setAbierto(clave); setError(null); }}>Levantar restricción<span class="tc-solo-lectores"> de {c.correo} sobre {c.equipo}</span></Boton></div> : null}
              {abierto === clave ? <Revocacion accion="levantamiento" etiqueta={`¿Levantar la restricción de ${c.correo}?`} descripcion={`Podrá operar sobre ${c.equipo} solo en este torneo. No recibe permisos nuevos y, si vuelve a ser delegado de ese equipo, la restricción regresa.`}
                ocupado={ocupado} alConfirmar={(m) => void levantar(c, m)} alCancelar={() => setAbierto(null)} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
