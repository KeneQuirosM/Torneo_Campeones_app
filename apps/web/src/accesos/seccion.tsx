import { useState } from "preact/hooks";
import type { JSX } from "preact";
import { Aviso, Boton } from "@torneo/ui";
import { ir } from "../comun.ts";
import { Invitar, type PropsAcceso } from "./invitar.tsx";
import { ListaAccesos, ListaInvitaciones } from "./listas.tsx";
import { Conflictos } from "./conflictos.tsx";
import { Auditoria } from "./auditoria.tsx";

/** Plataforma (solo el dueño): #/accesos y #/accesos/auditoria. */
export function SeccionAccesos(p: PropsAcceso & { ruta: string }): JSX.Element {
  const [, sub] = p.ruta.split("/");
  const [version, setVersion] = useState(0), [cambios, setCambios] = useState(0);
  const enlace = (clave: string, href: string, texto: string): JSX.Element => <li><a href={href} aria-current={(sub ?? "") === clave ? "page" : undefined}>{texto}</a></li>;
  return (
    <>
      <p><a href="#/panel">← Panel</a></p>
      <nav aria-label="Secciones de accesos"><ul class="tc-nav">{enlace("", "#/accesos", "Accesos e invitaciones")}{enlace("auditoria", "#/accesos/auditoria", "Auditoría")}</ul></nav>
      {sub === "auditoria" ? <Auditoria {...p} /> : sub === undefined || sub === "" ? (
        <>
          <Aviso tono="info" titulo="Roles de la plataforma">Solo el dueño invita a dueños y organizadores y revoca sus accesos. Siempre debe quedar al menos un dueño activo. Los editores y delegados se invitan desde cada torneo.</Aviso>
          <Invitar {...p} roles={["organizador", "dueno"]} cambios={cambios} alCrear={() => setVersion((x) => x + 1)} />
          <ListaInvitaciones {...p} version={version} alCambiar={() => setCambios((x) => x + 1)} />
          <ListaAccesos {...p} puedeRevocarOrganizador version={version} />
        </>
      ) : <><Aviso tono="aviso" titulo="Página no encontrada" alerta>La dirección no corresponde a ninguna sección.</Aviso><Boton variante="contorno" onClick={() => ir("accesos")}>Volver a accesos</Boton></>}
    </>
  );
}

/** Sección «Accesos» dentro de un torneo: invitar editores y delegados, ver y revocar sus accesos. */
export function AccesosTorneo(p: PropsAcceso & { torneoId: string; esDueno: boolean }): JSX.Element {
  const [version, setVersion] = useState(0), [cambios, setCambios] = useState(0);
  return (
    <>
      <Aviso tono="info" titulo="Quién puede qué">Editores y delegados solo actúan dentro de este torneo; los delegados, además, solo sobre su equipo. {p.esDueno ? "Los organizadores se designan en la sección Organizadores." : ""}</Aviso>
      <Invitar {...p} roles={["editor", "delegado"]} torneoId={p.torneoId} cambios={cambios} alCrear={() => setVersion((x) => x + 1)} />
      <ListaInvitaciones {...p} torneoId={p.torneoId} version={version} alCambiar={() => setCambios((x) => x + 1)} />
      <ListaAccesos {...p} torneoId={p.torneoId} puedeRevocarOrganizador={false} version={version} />
      <Conflictos {...p} torneoId={p.torneoId} />
      <Auditoria {...p} torneoId={p.torneoId} />
    </>
  );
}
