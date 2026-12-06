import { useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { ErrorApi } from "@torneo/client";
import { Aviso, AreaTexto, Boton, Campo, EstadoVista } from "@torneo/ui";
import { api } from "../api.ts";
import { ir, mensaje } from "../comun.ts";
import type { PropsSeccion } from "./seccion.tsx";

export function Crear({ token, alPerder }: PropsSeccion): JSX.Element {
  const clave = useRef(crypto.randomUUID());   // misma clave en los reintentos de este formulario: no se duplica el torneo
  const [nombre, setNombre] = useState(""), [temporada, setTemporada] = useState(String(new Date().getFullYear()));
  const [descripcion, setDescripcion] = useState(""), [vueltas, setVueltas] = useState<1 | 2>(1);
  const [cargando, setCargando] = useState(false);
  const [errores, setErrores] = useState<{ nombre?: string; temporada?: string; general?: string; conexion?: boolean }>({});

  const enviar = async (ev: Event): Promise<void> => {
    ev.preventDefault();
    const e: typeof errores = {};
    if (nombre.trim().length < 3 || nombre.trim().length > 80) e.nombre = "El nombre debe tener entre 3 y 80 caracteres.";
    if (!/^(\d{4})(-(\d{4}))?$/.test(temporada.trim())) e.temporada = "Use un año (2026) o dos años consecutivos (2026-2027).";
    else { const [a, b] = temporada.trim().split("-").map(Number); if (b !== undefined && b !== (a ?? 0) + 1) e.temporada = "Los dos años deben ser consecutivos (2026-2027)."; }
    if (e.nombre || e.temporada) { setErrores(e); return; }
    setCargando(true); setErrores({});
    try {
      const r = await api.crearTorneo(token, { clave_idempotencia: clave.current, nombre: nombre.trim(), temporada: temporada.trim(), descripcion: descripcion.trim() || null, vueltas });
      ir(`torneos/${r.resultado.torneo.id}`);
    } catch (x) {
      if (alPerder(x)) return;
      if (x instanceof ErrorApi && x.codigo === "sin_conexion") setErrores({ conexion: true });
      else if (x instanceof ErrorApi && x.codigo === "torneo_duplicado") setErrores({ nombre: mensaje(x) });
      else if (x instanceof ErrorApi && x.codigo === "clave_idempotencia_reutilizada") { clave.current = crypto.randomUUID(); setErrores({ general: mensaje(x) }); }
      else setErrores({ general: mensaje(x) });
    } finally { setCargando(false); }
  };
  if (cargando) return <EstadoVista estado="cargando" mensaje="Creando el torneo…" />;
  return (
    <form onSubmit={enviar} noValidate>
      <h2>Nuevo torneo</h2>
      <Aviso tono="info">El torneo se crea en <strong>borrador</strong>, con un reglamento inicial editable. Calendario, resultados y publicación no forman parte de este paso.</Aviso>
      {errores.conexion ? <EstadoVista estado="sin_conexion" alReintentar={() => void enviar(new Event("submit"))} /> : null}
      {errores.general ? <Aviso tono="error" titulo="No pudimos crear el torneo" alerta>{errores.general}</Aviso> : null}
      <Campo id="nombre" etiqueta="Nombre del torneo" valor={nombre} alCambiar={setNombre} requerido error={errores.nombre} maxLength={80} ayuda="Entre 3 y 80 caracteres. Debe ser único en la temporada." />
      <Campo id="temporada" etiqueta="Temporada" valor={temporada} alCambiar={setTemporada} requerido error={errores.temporada} maxLength={9} modoEntrada="numeric" ayuda="Un año (2026) o dos años consecutivos (2026-2027)." />
      <AreaTexto id="descripcion" etiqueta="Descripción (opcional)" valor={descripcion} alCambiar={setDescripcion} maxLength={500} ayuda="Hasta 500 caracteres." />
      <fieldset class="tc-grupo">
        <legend>Vueltas</legend>
        <label class="tc-opcion"><input type="radio" name="vueltas" checked={vueltas === 1} onChange={() => setVueltas(1)} /> Solo ida (cada equipo juega una vez contra los demás)</label>
        <label class="tc-opcion"><input type="radio" name="vueltas" checked={vueltas === 2} onChange={() => setVueltas(2)} /> Ida y vuelta (dos veces)</label>
      </fieldset>
      <div class="tc-acciones"><Boton type="submit">Crear torneo</Boton><Boton variante="contorno" onClick={() => ir("torneos")}>Cancelar</Boton></div>
    </form>
  );
}
