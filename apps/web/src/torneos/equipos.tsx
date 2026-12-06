import { useEffect, useState } from "preact/hooks";

const COLOR_1 = "#0A2358", COLOR_2 = "#FFFFFF";   // colores predeterminados del formulario de inscripción
import type { JSX } from "preact";
import { ErrorApi, type DatosEquipo, type Equipo, type FichaTorneo } from "@torneo/client";
import { Aviso, Boton, Campo, Chip, EstadoVista, InsigniaEquipo } from "@torneo/ui";
import { api } from "../api.ts";
import { esConflicto, mensaje } from "../comun.ts";
import type { PropsSeccion } from "./seccion.tsx";

const HEX = /^#[0-9A-Fa-f]{6}$/;

export function Equipos({ token, alPerder, ficha, recargar }: PropsSeccion & { ficha: FichaTorneo; recargar: () => void }): JSX.Element {
  const torneoId = ficha.torneo.id;
  const [items, setItems] = useState<Equipo[]>([]);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [total, setTotal] = useState(ficha.equipos);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error" | "sin_conexion">("cargando");
  const [editando, setEditando] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [mas, setMas] = useState(false);
  const puedeInscribir = ficha.acciones.inscribir_equipos, puedeCorregir = ficha.acciones.corregir_equipos;

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    api.listarEquipos(token, torneoId).then((r) => { if (!vivo) return; setItems(r.items); setSiguiente(r.siguiente); setEstado("ok"); })
      .catch((e: unknown) => { if (vivo && !alPerder(e)) setEstado(e instanceof ErrorApi && e.codigo === "sin_conexion" ? "sin_conexion" : "error"); });
    return () => { vivo = false; };
  }, [torneoId, n]);
  const cargarMas = async (): Promise<void> => {
    if (!siguiente) return;
    setMas(true);
    try { const r = await api.listarEquipos(token, torneoId, { cursor: siguiente }); setItems((x) => [...x, ...r.items]); setSiguiente(r.siguiente); }
    catch (e) { if (!alPerder(e)) setEstado("error"); } finally { setMas(false); }
  };

  const inscribir = async (d: DatosEquipo): Promise<void> => {
    const r = await api.inscribirEquipo(token, torneoId, d);
    setItems((x) => [...x, r.equipo]); setTotal((t) => t + 1); setAnuncio(`Se inscribió «${r.equipo.nombre}».`);
  };
  const corregir = (e: Equipo) => async (d: DatosEquipo): Promise<void> => {
    const r = await api.corregirEquipo(token, e.id, e.version, d);
    setItems((x) => x.map((y) => (y.id === e.id ? r.equipo : y))); setEditando(null); setAnuncio(`Se corrigió «${r.equipo.nombre}».`);
  };
  const lleno = total >= ficha.cupo;

  return (
    <>
      <p class="tc-meta" data-testid="cupo"><strong>{total}</strong> de <strong>{ficha.cupo}</strong> equipos inscritos <Chip tono={lleno ? "aviso" : "ok"}>{lleno ? "Cupo completo" : "Hay cupo"}</Chip></p>
      {anuncio ? <Aviso tono="ok">{anuncio}</Aviso> : null}
      {estado === "cargando" ? <EstadoVista estado="cargando" mensaje="Cargando equipos…" /> : null}
      {estado === "error" || estado === "sin_conexion" ? <EstadoVista estado={estado} alReintentar={() => setN((x) => x + 1)} /> : null}
      {estado === "ok" ? (
        items.length === 0 ? <Aviso tono="info" titulo="Todavía no hay equipos">Inscriba el primer equipo con el formulario de abajo.</Aviso> : (
          <ul class="tc-tarjetas" aria-label="Equipos inscritos">
            {items.map((e) => (
              <li key={e.id}>
                {editando === e.id ? (
                  <FormEquipo titulo={`Corregir ${e.nombre}`} inicial={e} etiquetaBoton="Guardar corrección" alEnviar={corregir(e)} alCancelar={() => setEditando(null)} alPerder={alPerder} recargar={recargar} />
                ) : (
                  <div class="tc-equipo">
                    <InsigniaEquipo abreviatura={e.abreviatura} principal={e.color_principal} secundario={e.color_secundario} />
                    <span class="tc-equipo__nombre">{e.nombre}</span>
                    <span class="tc-meta">{e.abreviatura} · <span class="tc-muestra" style={{ background: e.color_principal }} aria-hidden="true" />{e.color_principal} · <span class="tc-muestra" style={{ background: e.color_secundario }} aria-hidden="true" />{e.color_secundario}</span>
                    {puedeCorregir ? <Boton variante="contorno" onClick={() => { setAnuncio(null); setEditando(e.id); }}>Editar<span class="tc-solo-lectores"> {e.nombre}</span></Boton> : null}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      ) : null}
      {siguiente ? <p><Boton variante="contorno" disabled={mas} onClick={cargarMas}>{mas ? "Cargando…" : "Cargar más equipos"}</Boton></p> : null}
      {puedeInscribir ? (
        lleno ? <Aviso tono="aviso" titulo="Cupo completo">El torneo alcanzó el máximo de {ficha.cupo} equipos.</Aviso>
        : <section class="tc-tarjeta" aria-labelledby="t-inscribir"><FormEquipo titulo="Inscribir equipo" etiquetaBoton="Inscribir equipo" alEnviar={inscribir} alPerder={alPerder} recargar={recargar} limpiarAlGuardar /></section>
      ) : null}
    </>
  );
}

interface PropsForm { titulo: string; etiquetaBoton: string; inicial?: Equipo; alEnviar: (d: DatosEquipo) => Promise<void>; alCancelar?: () => void; alPerder: (e: unknown) => boolean; recargar: () => void; limpiarAlGuardar?: boolean }

function FormEquipo(p: PropsForm): JSX.Element {
  const i = p.inicial, sufijo = i ? i.id.slice(0, 8) : "nuevo";
  const [nombre, setNombre] = useState(i?.nombre ?? ""), [abrev, setAbrev] = useState(i?.abreviatura ?? "");
  const [c1, setC1] = useState(i?.color_principal ?? COLOR_1), [c2, setC2] = useState(i?.color_secundario ?? COLOR_2);
  const [cargando, setCargando] = useState(false);
  const [err, setErr] = useState<{ nombre?: string; abrev?: string; c1?: string; c2?: string; general?: string; conflicto?: boolean; conexion?: boolean }>({});

  const enviar = async (ev: Event): Promise<void> => {
    ev.preventDefault();
    const e: typeof err = {}, a = abrev.trim().toUpperCase();
    if (nombre.trim().length < 2 || nombre.trim().length > 60) e.nombre = "El nombre debe tener entre 2 y 60 caracteres.";
    if (!/^[A-ZÑ0-9]{3,4}$/.test(a)) e.abrev = "La abreviatura son 3 o 4 letras o números, sin espacios.";
    if (!HEX.test(c1.trim())) e.c1 = "Use el formato #RRGGBB, por ejemplo #0A2358.";
    if (!HEX.test(c2.trim())) e.c2 = "Use el formato #RRGGBB, por ejemplo #FFFFFF.";
    if (e.nombre || e.abrev || e.c1 || e.c2) { setErr(e); return; }
    setCargando(true); setErr({});
    try {
      await p.alEnviar({ nombre: nombre.trim(), abreviatura: a, color_principal: c1.trim().toUpperCase(), color_secundario: c2.trim().toUpperCase() });
      if (p.limpiarAlGuardar) { setNombre(""); setAbrev(""); setC1(COLOR_1); setC2(COLOR_2); }   // solo tras el éxito; si falla se conservan los datos escritos
    } catch (x) {
      if (p.alPerder(x)) return;
      if (x instanceof ErrorApi && x.codigo === "sin_conexion") setErr({ conexion: true });
      else if (x instanceof ErrorApi && x.codigo === "equipo_nombre_duplicado") setErr({ nombre: mensaje(x) });
      else if (x instanceof ErrorApi && x.codigo === "equipo_abreviatura_duplicada") setErr({ abrev: mensaje(x) });
      else setErr({ general: mensaje(x), conflicto: esConflicto(x, "version_desactualizada") });
    } finally { setCargando(false); }
  };
  if (cargando) return <EstadoVista estado="cargando" mensaje="Guardando…" />;
  const previsto = HEX.test(c1.trim()) && HEX.test(c2.trim()) && /^[A-Za-zÑñ0-9]{3,4}$/.test(abrev.trim());
  return (
    <form onSubmit={enviar} noValidate>
      <h2 id={i ? undefined : "t-inscribir"}>{p.titulo}</h2>
      {err.conexion ? <EstadoVista estado="sin_conexion" /> : null}
      {err.general ? <Aviso tono="error" titulo="No pudimos guardar el equipo" alerta>{err.general}{err.conflicto ? <> <Boton variante="contorno" onClick={p.recargar}>Recargar</Boton></> : null}</Aviso> : null}
      <Campo id={`nombre-${sufijo}`} etiqueta="Nombre del equipo" valor={nombre} alCambiar={setNombre} requerido maxLength={60} error={err.nombre} />
      <Campo id={`abrev-${sufijo}`} etiqueta="Abreviatura" valor={abrev} alCambiar={(v) => setAbrev(v.toUpperCase())} requerido maxLength={4} error={err.abrev} ayuda="3 o 4 caracteres (letras o números), en mayúsculas." />
      <div class="tc-dos">
        <Campo id={`c1-${sufijo}`} etiqueta="Color principal" valor={c1} alCambiar={setC1} requerido maxLength={7} error={err.c1} ayuda="Formato #RRGGBB." />
        <Campo id={`c2-${sufijo}`} etiqueta="Color secundario" valor={c2} alCambiar={setC2} requerido maxLength={7} error={err.c2} ayuda="Formato #RRGGBB." />
      </div>
      {previsto ? <p class="tc-meta">Vista previa: <InsigniaEquipo abreviatura={abrev.trim().toUpperCase()} principal={c1.trim().toUpperCase()} secundario={c2.trim().toUpperCase()} /> <span>el texto se muestra en blanco o negro según el contraste.</span></p> : null}
      <div class="tc-acciones"><Boton type="submit">{p.etiquetaBoton}</Boton>{p.alCancelar ? <Boton variante="contorno" onClick={p.alCancelar}>Cancelar</Boton> : null}</div>
    </form>
  );
}
