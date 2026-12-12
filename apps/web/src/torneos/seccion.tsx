import type { JSX } from "preact";
import { Aviso, Boton } from "@torneo/ui";
import { Listado } from "./listado.tsx";
import { Crear } from "./crear.tsx";
import { Marco, Resumen } from "./detalle.tsx";
import { Reglamento } from "./reglamento.tsx";
import { Equipos } from "./equipos.tsx";
import { Organizadores } from "./organizadores.tsx";
import { Calendario } from "./calendario.tsx";
import { Resultados } from "./resultados.tsx";
import { Clasificacion } from "./clasificacion.tsx";
import { Plantillas } from "./plantillas.tsx";
import { ir } from "../comun.ts";
import { AccesosTorneo } from "../accesos/seccion.tsx";

export interface PropsSeccion { token: string; alPerder: (e: unknown) => boolean; alReverificar: () => void }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Enrutador de la sección de torneos: #/torneos, #/torneos/nuevo, #/torneos/<id>[/reglamento|equipos|organizadores]. */
export function SeccionTorneos(p: PropsSeccion & { ruta: string }): JSX.Element {
  const [, a, b] = p.ruta.split("/");
  if (a === undefined || a === "") return <Listado {...p} />;
  if (a === "nuevo" && b === undefined) return <Crear {...p} />;
  if (!UUID.test(a) || (b !== undefined && !["reglamento", "equipos", "calendario", "resultados", "clasificacion", "plantillas", "organizadores", "accesos"].includes(b))) {
    return <><Aviso tono="aviso" titulo="Página no encontrada" alerta>La dirección no corresponde a ninguna sección de torneos.</Aviso><Boton variante="contorno" onClick={() => ir("torneos")}>Volver a torneos</Boton></>;
  }
  return (
    <Marco {...p} id={a} seccion={b ?? "resumen"}>
      {(ficha, recargar) =>
        b === "reglamento" ? <Reglamento {...p} ficha={ficha} recargar={recargar} /> :
        b === "equipos" ? <Equipos {...p} ficha={ficha} recargar={recargar} /> :
        b === "calendario" ? <Calendario {...p} ficha={ficha} /> :
        b === "resultados" ? <Resultados {...p} ficha={ficha} /> :
        b === "clasificacion" ? <Clasificacion {...p} ficha={ficha} /> :
        b === "plantillas" ? <Plantillas {...p} ficha={ficha} /> :
        b === "organizadores" ? <Organizadores {...p} ficha={ficha} /> :
        b === "accesos" ? <AccesosTorneo {...p} torneoId={ficha.torneo.id} esDueno={ficha.rol_efectivo === "dueno"} /> :
        <Resumen {...p} ficha={ficha} recargar={recargar} />}
    </Marco>
  );
}
