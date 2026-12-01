import { esc, icon } from "../lib/util.js";
import { state, organizerOf, currentRoundOf, ROLE_LABEL } from "../state.js";
import { statusChipShort, sectionTitle, infoAlert } from "../components.js";

const createDialog = `
<dialog id="dlg-crear" class="modal" aria-labelledby="dlg-crear-title">
  <form method="dialog" data-form="crear-torneo" class="grid grid-cols-1 gap-4 p-5">
    <h2 id="dlg-crear-title" class="font-headline text-headline-md text-brand-navy">Crear torneo (simulado)</h2>
    <p class="font-body text-body-md text-light-on-surface-variant">Solo agrega una fila local a esta demostración. No se guarda en ningún servidor.</p>
    <div><label class="label" for="f-nombre">Nombre del torneo (ficticio)</label><input id="f-nombre" name="nombre" class="field" required maxlength="60" autocomplete="off" /></div>
    <div><label class="label" for="f-formato">Formato</label>
      <select id="f-formato" name="formato" class="field"><option>Liga a una vuelta</option><option>Liga a dos vueltas</option><option>Torneo relámpago</option></select></div>
    <div><label class="label" for="f-equipos">Cantidad de equipos</label><input id="f-equipos" name="equipos" type="number" class="field" min="4" max="20" value="8" required /></div>
    <div class="flex justify-end gap-2 pt-2">
      <button type="button" class="btn btn-outline" data-action="cerrar-dialogo" data-target="dlg-crear">Cancelar</button>
      <button type="submit" class="btn btn-primary">Crear torneo</button></div>
  </form>
</dialog>`;

const inviteDialog = `
<dialog id="dlg-invitar" class="modal" aria-labelledby="dlg-invitar-title">
  <form method="dialog" data-form="invitar" class="grid grid-cols-1 gap-4 p-5">
    <h2 id="dlg-invitar-title" class="font-headline text-headline-md text-brand-navy">Invitar organizador (simulado)</h2>
    <p class="font-body text-body-md text-light-on-surface-variant">No se envía ningún correo ni se pide una dirección real: solo se agrega un alias ficticio.</p>
    <div><label class="label" for="f-alias">Alias del organizador (ficticio)</label><input id="f-alias" name="alias" class="field" required maxlength="40" autocomplete="off" /></div>
    <div class="flex justify-end gap-2 pt-2">
      <button type="button" class="btn btn-outline" data-action="cerrar-dialogo" data-target="dlg-invitar">Cancelar</button>
      <button type="submit" class="btn btn-primary">Agregar invitación</button></div>
  </form>
</dialog>`;

const createBtn = `<button type="button" class="btn btn-primary" data-action="abrir-dialogo" data-target="dlg-crear">${icon("add", "!text-[20px]")}<span class="hidden sm:inline">Crear torneo</span><span class="sm:hidden">Crear</span></button>`;

const roundLabel = (t) => (t.status === "proximo" ? "—" : `${currentRoundOf(t)} / ${t.totalRounds}`);

/** Lista en tarjetas (móvil) + tabla (≥ md) de los torneos: evita el doble desplazamiento en pantallas angostas. */
function tournamentList({ withLinks = false, caption }) {
  const ts = state.tournaments;
  const cards = ts
    .map(
      (t) => `<li class="card flex items-center justify-between gap-3 p-3">
        <div class="min-w-0"><div class="font-headline text-title-md text-brand-navy">${esc(t.name)}</div>
          <div class="font-body text-body-md text-light-on-surface-variant">${esc(organizerOf(t))} · ${t.teams.length} equipos${t.status === "proximo" ? "" : ` · J${roundLabel(t)}`}</div></div>
        <div class="flex shrink-0 flex-col items-end gap-2">${statusChipShort(t.status)}${withLinks ? `<a href="#/posiciones/${esc(t.id)}" class="font-label text-label-lg text-brand-navy underline">Ver tabla</a>` : ""}</div></li>`,
    )
    .join("");
  const rows = ts
    .map(
      (t) => `<tr class="border-t border-light-outline-variant"><th scope="row" class="td whitespace-nowrap text-left font-semibold">${esc(t.name)}</th>
        ${withLinks ? `<td class="td whitespace-nowrap">${esc(t.formatLabel)}</td>` : `<td class="td whitespace-nowrap">${esc(organizerOf(t))}</td>`}
        <td class="td">${statusChipShort(t.status)}</td><td class="td tabular text-right">${t.teams.length}</td>
        ${withLinks ? `<td class="td tabular text-right">${roundLabel(t)}</td><td class="td text-right"><a href="#/posiciones/${esc(t.id)}" class="btn btn-outline">Ver tabla</a></td>` : ""}</tr>`,
    )
    .join("");
  const head = withLinks
    ? `<th scope="col" class="th">Torneo</th><th scope="col" class="th">Formato</th><th scope="col" class="th">Estado</th><th scope="col" class="th text-right">Equipos</th><th scope="col" class="th text-right">Jornada</th><th scope="col" class="th"><span class="sr-only">Acciones</span></th>`
    : `<th scope="col" class="th">Torneo</th><th scope="col" class="th">Organizador</th><th scope="col" class="th">Estado</th><th scope="col" class="th text-right">Equipos</th>`;
  return `<ul class="grid grid-cols-1 gap-2 md:hidden" aria-label="${esc(caption)} (lista)">${cards}</ul>
    <div class="table-scroll card hidden md:block" tabindex="0" role="region" aria-label="${esc(caption)} (tabla)"><table class="w-full border-collapse"><caption class="sr-only">${esc(caption)}</caption>
      <thead class="bg-light-surface-container-low"><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function orgList() {
  return `<ul class="card divide-y divide-light-outline-variant">${state.organizers
    .map(
      (o) => `<li class="flex items-center justify-between gap-3 p-4"><div class="min-w-0"><div class="font-body text-body-lg font-semibold">${esc(o.name)}</div>
      <div class="font-body text-body-md text-light-on-surface-variant">${esc(o.scope)}${o.pending ? " · invitación pendiente" : ""}</div></div>
      <button type="button" class="btn btn-outline shrink-0" data-action="toast" data-msg="Acción simulada: no hace nada en esta demostración.">Administrar</button></li>`,
    )
    .join("")}</ul>`;
}

/* ------------------------------ Resumen ------------------------------ */
export function resumen() {
  const ts = state.tournaments;
  const activos = ts.filter((t) => t.status === "en_curso" || t.status === "proximo");
  const enCurso = ts.filter((t) => t.status === "en_curso").length;
  const proximos = ts.filter((t) => t.status === "proximo").length;
  const equipos = ts.reduce((n, t) => n + t.teams.length, 0);
  const alertas = state.alerts.filter((a) => a.open);
  const stat = (label, value, sub, tone = "") => `<div class="card flex min-w-0 flex-col justify-between p-4"><div class="font-label text-label-md text-light-on-surface-variant">${esc(label)}</div>
    <div class="tabular my-1 font-mono text-mono-lg text-brand-navy">${value}</div><div class="font-label text-label-md ${tone}">${esc(sub)}</div></div>`;
  return {
    title: "Panel de administración",
    admin: { name: "admin", heading: "Panel de administración", actions: createBtn },
    html: `
    <div class="mx-auto grid max-w-[1200px] grid-cols-1 gap-gutter-lg">
      ${infoAlert("Panel simulado: los datos son ficticios y nada se guarda fuera del navegador. Rol elegido: <strong>" + esc(ROLE_LABEL[state.role] ?? "—") + "</strong>.")}
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        ${stat("Torneos activos", activos.length, `${enCurso} en curso · ${proximos} próximos`, "text-light-success")}
        ${stat("Organizadores", state.organizers.length, "alias ficticios", "text-light-on-surface-variant")}
        ${stat("Equipos inscritos", equipos, "datos ficticios", "text-light-on-surface-variant")}
        ${stat("Alertas abiertas", alertas.length, alertas.length ? "Conflicto de sincronización" : "Sin alertas", alertas.length ? "text-light-error" : "text-light-success")}
      </div>
      ${alertas
        .map(
          (a) => `<div class="flex flex-col gap-3 rounded-md border border-light-error bg-light-error-container p-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
        <p class="flex items-start gap-3 font-label text-label-lg text-light-on-error-container">${icon("warning", "mt-0.5")}<span><strong>Incidencia técnica (simulada):</strong> ${esc(a.text)}</span></p>
        <a href="#/admin/captura" class="btn btn-danger shrink-0">Ver detalle</a></div>`,
        )
        .join("")}
      <div class="grid grid-cols-1 items-start gap-gutter-lg xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="res-torneos" class="min-w-0">${sectionTitle("Resumen de torneos").replace("<h2", '<h2 id="res-torneos"')}
          ${tournamentList({ caption: "Resumen de torneos" })}</section>
        <section aria-labelledby="res-orgs" class="min-w-0">${sectionTitle("Gestión de organizadores", state.role === "dueno" ? `<button type="button" class="btn btn-outline" data-action="abrir-dialogo" data-target="dlg-invitar">Invitar</button>` : "").replace("<h2", '<h2 id="res-orgs"')}
          ${orgList()}</section>
      </div>
    </div>
    ${createDialog}${inviteDialog}`,
  };
}

/* ------------------------------ Torneos ------------------------------ */
export function adminTorneos() {
  return {
    title: "Torneos (admin)",
    admin: { name: "admin-torneos", heading: "Torneos", actions: createBtn },
    html: `
    <div class="mx-auto grid max-w-[1200px] grid-cols-1 gap-3">
      ${tournamentList({ withLinks: true, caption: "Torneos de la demostración" })}
      <p class="font-body text-body-md text-light-on-surface-variant">Los torneos creados aquí existen solo mientras esta pestaña esté abierta.</p>
    </div>
    ${createDialog}`,
  };
}

/* ------------------------------ Organizadores ------------------------------ */
export function adminOrganizadores() {
  return {
    title: "Organizadores (admin)",
    admin: { name: "admin-organizadores", heading: "Organizadores", actions: `<button type="button" class="btn btn-primary" data-action="abrir-dialogo" data-target="dlg-invitar">${icon("person_add", "!text-[20px]")}<span>Invitar</span></button>` },
    html: `<div class="mx-auto grid max-w-[1200px] grid-cols-1 gap-4">${infoAlert("Las invitaciones de esta demostración no envían correos ni piden direcciones reales.")}${orgList()}</div>${inviteDialog}`,
  };
}

/* ------------------------------ Avisos ------------------------------ */
export function adminAvisos() {
  return {
    title: "Avisos del sistema (admin)",
    admin: { name: "admin-avisos", heading: "Avisos del sistema", actions: "" },
    html: `<ul class="mx-auto grid max-w-[1200px] grid-cols-1 gap-3">${state.notices
      .map((n) => `<li class="card flex items-start gap-3 p-4">${icon(n.kind === "warn" ? "warning" : "info", n.kind === "warn" ? "text-light-warning" : "text-brand-navy")}
        <div class="min-w-0"><h2 class="font-headline text-headline-sm text-brand-navy">${esc(n.title)}</h2><p class="font-body text-body-md text-light-on-surface-variant">${esc(n.text)}</p></div></li>`)
      .join("")}</ul>`,
  };
}
