import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi, type EventoAuditoria, type FiltrosAuditoria, type OpcionesAuditoria } from "@torneo/client";
import { Aviso, Boton, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { mensaje } from "../comun.ts";
import { Seleccion, fecha, textoAccion, textoEntidad } from "./comun.tsx";
import type { PropsAcceso } from "./invitar.tsx";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/** Aplana los valores para leerlos; omite identificadores internos, que no dicen nada a la persona. */
function aplanar(v: unknown, clave = ""): [string, string][] {
  if (v === null || v === undefined) return clave ? [[clave, "—"]] : [];
  if (Array.isArray(v) && v.every((x) => typeof x !== "object")) { const t = v.filter((x) => !UUID.test(String(x))); return t.length > 0 || v.length === 0 ? [[clave, t.join(", ") || "—"]] : []; }
  if (typeof v === "object") return Object.entries(v).filter(([k]) => !["huella", "creado_en", "actualizado_en"].includes(k)).flatMap(([k, x]) => aplanar(x, clave ? `${clave} · ${k}` : k));
  if (typeof v === "string" && UUID.test(v)) return [];
  return [[clave, typeof v === "boolean" ? (v ? "sí" : "no") : String(v)]];
}
function Cambios({ e }: { e: EventoAuditoria }): JSX.Element | null {
  const antes = new Map(aplanar(e.antes)), despues = new Map(aplanar(e.despues));
  const claves = [...new Set([...antes.keys(), ...despues.keys()])].filter((k) => antes.get(k) !== despues.get(k));
  if (claves.length === 0) return null;
  return (
    <details><summary>Ver cambios</summary>
      <ul class="tc-lista">{claves.map((k) => <li key={k}><strong>{k.replaceAll("_", " ")}</strong>: {antes.has(k) ? <>antes {antes.get(k)}{despues.has(k) ? "; ahora " : ""}</> : null}{despues.get(k) ?? ""}</li>)}</ul>
    </details>
  );
}

const SIN_FILTROS = { torneo_id: "", entidad: "", autor_id: "", desde: "", hasta: "" };
/** RF-ADM-03. Con `torneoId`, el historial de ese torneo; sin él (solo el dueño), el de la plataforma con filtro por torneo. */
export function Auditoria({ token, alPerder, torneoId }: PropsAcceso & { torneoId?: string }): JSX.Element {
  const [items, setItems] = useState<EventoAuditoria[]>([]), [siguiente, setSiguiente] = useState<string | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion" | "denegado">("cargando"), [n, setN] = useState(0);
  const [errorMas, setErrorMas] = useState<string | null>(null);
  const [f, setF] = useState(SIN_FILTROS), [opciones, setOpciones] = useState<OpcionesAuditoria | null>(null);
  const consulta = useRef(0);   // descarta respuestas de filtros anteriores
  const rangoInvalido = f.desde !== "" && f.hasta !== "" && f.desde > f.hasta;
  const filtros = (): FiltrosAuditoria => Object.fromEntries(Object.entries({ ...f, torneo_id: torneoId ?? f.torneo_id }).filter(([, v]) => v !== ""));
  const clave = JSON.stringify(f);
  useEffect(() => {
    const mia = ++consulta.current;
    if (rangoInvalido) return;
    setEstado("cargando"); setErrorMas(null);
    api.listarAuditoria(token, { ...filtros(), limite: 20 }).then((r) => { if (mia !== consulta.current) return; setItems(r.items); setSiguiente(r.siguiente); if (r.opciones) setOpciones(r.opciones); setEstado("ok"); })
      .catch((e: unknown) => { if (mia !== consulta.current || alPerder(e)) return; setEstado(e instanceof ErrorApi && e.codigo === "acceso_denegado" ? "denegado" : e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error"); });
    return () => { consulta.current++; };
  }, [torneoId, n, clave]);
  const mas = async (): Promise<void> => {
    if (!siguiente) return;
    const mia = consulta.current;
    setErrorMas(null);
    try { const r = await api.listarAuditoria(token, { ...filtros(), limite: 20, cursor: siguiente }); if (mia !== consulta.current) return; setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { if (mia === consulta.current && !alPerder(e)) setErrorMas(mensaje(e)); }
  };
  if (!opciones && estado === "cargando") return <EstadoVista estado="cargando" mensaje="Cargando la auditoría…" />;
  if (estado === "denegado" || (!opciones && estado !== "ok")) return <EstadoVista estado={estado} alReintentar={estado === "denegado" ? undefined : () => setN((x) => x + 1)} />;
  const hayFiltros = clave !== JSON.stringify(SIN_FILTROS);
  const dia = (campo: "desde" | "hasta", etiqueta: string): JSX.Element => (
    <div class="tc-campo"><label class="tc-etiqueta" for={`aud-${campo}`}>{etiqueta}</label>
      <input id={`aud-${campo}`} class="tc-entrada" type="date" min="2000-01-01" max="2099-12-31" value={f[campo]} aria-invalid={rangoInvalido ? "true" : "false"} aria-describedby={rangoInvalido ? "aud-rango" : undefined}
        onChange={(e) => { const v = (e.currentTarget as HTMLInputElement).value; setF((x) => ({ ...x, [campo]: v })); }} /></div>
  );
  return (
    <section aria-labelledby="t-auditoria">
      <div class="tc-fila"><h2 id="t-auditoria">Auditoría</h2><Boton variante="contorno" onClick={() => setN((x) => x + 1)}>Actualizar<span class="tc-solo-lectores"> la auditoría</span></Boton></div>
      <p class="tc-ayuda">Registro de solo lectura, del más reciente al más antiguo. Nunca incluye enlaces, tokens ni contraseñas.</p>
      {opciones ? (
        <fieldset class="tc-tarjeta" data-testid="filtros-auditoria">
          <legend>Filtrar el historial</legend>
          {torneoId ? null : <Seleccion id="aud-torneo" etiqueta="Torneo" valor={f.torneo_id} vacio="Todos los torneos" opciones={opciones.torneos.map((t) => ({ valor: t.id, texto: `${t.nombre} (${t.temporada})` }))}
            alCambiar={(v) => setF((x) => ({ ...x, torneo_id: v, entidad: "", autor_id: "" }))} />}
          <Seleccion id="aud-entidad" etiqueta="Qué cambió" valor={f.entidad} vacio="Todo" opciones={opciones.entidades.map((e) => ({ valor: e, texto: textoEntidad(e) }))} alCambiar={(v) => setF((x) => ({ ...x, entidad: v }))} />
          <Seleccion id="aud-actor" etiqueta="Quién lo hizo" valor={f.autor_id} vacio="Todas las personas" opciones={opciones.actores.map((a) => ({ valor: a.id, texto: a.correo }))} alCambiar={(v) => setF((x) => ({ ...x, autor_id: v }))} />
          {dia("desde", "Desde el día")}{dia("hasta", "Hasta el día")}
          {rangoInvalido ? <p id="aud-rango" class="tc-error-campo" role="alert">El día inicial debe ser anterior o igual al final.</p> : null}
          {hayFiltros ? <Boton variante="contorno" onClick={() => setF(SIN_FILTROS)}>Quitar filtros</Boton> : null}
        </fieldset>
      ) : null}
      {rangoInvalido ? null : estado === "cargando" ? <EstadoVista estado="cargando" mensaje="Cargando la auditoría…" /> : estado !== "ok" ? <EstadoVista estado={estado} alReintentar={() => setN((x) => x + 1)} /> : (
        <>
          {items.length === 0 ? <Aviso tono="info">{hayFiltros ? "Ningún registro coincide con los filtros." : "Todavía no hay eventos registrados."}</Aviso> : (
            <ul class="tc-tarjetas" aria-label="Eventos de auditoría">
              {items.map((e) => (
                <li key={e.id} data-testid="evento-auditoria">
                  <div class="tc-fila"><strong>{textoAccion(e.accion)}</strong><span class="tc-meta">{fecha(e.ocurrido_en)}</span></div>
                  <p class="tc-meta">Por {e.actor} ({e.rol_actor}){!torneoId && e.torneo ? ` · Torneo: ${e.torneo}` : ""}{e.motivo ? ` · Motivo: ${e.motivo}` : ""}</p>
                  <Cambios e={e} />
                </li>
              ))}
            </ul>
          )}
          {errorMas ? <Aviso tono="error" alerta>{errorMas}</Aviso> : null}
          {siguiente ? <p><Boton variante="contorno" onClick={mas}>Cargar más eventos</Boton></p> : null}
        </>
      )}
    </section>
  );
}
