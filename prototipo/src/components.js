import { esc, icon, fmtSigned, signedClass } from "./lib/util.js";
import { getTeam, teamName, teamAbbr, teamTone, STATUS_LABEL } from "./state.js";

const TONE = { dark: "badge-team-dark", gold: "badge-team-gold", info: "", grey: "badge-team-grey" };

export const teamBadge = (teamId) => `<span class="badge-team ${TONE[teamTone(teamId)] ?? ""}" aria-hidden="true">${esc(teamAbbr(teamId))}</span>`;

export function statusChip(status) {
  const cls = status === "en_curso" ? "chip-live" : status === "proximo" ? "chip-info" : "chip-neutral";
  const ic = status === "en_curso" ? "play_circle" : status === "proximo" ? "schedule" : "inventory_2";
  return `<span class="chip ${cls}">${icon(ic, "!text-[16px]")}${esc(STATUS_LABEL[status])}</span>`;
}

export function matchStateChip(m) {
  if (m.status === "LIVE") return `<span class="chip chip-live tabular" aria-label="En vivo, minuto ${m.minute}">${icon("sensors", "!text-[16px]")}En vivo · ${m.minute}′</span>`;
  if (m.status === "FT") return `<span class="chip chip-neutral tabular">Final</span>`;
  return `<span class="chip chip-info tabular">${esc(m.time ?? "—")}</span>`;
}

/** Fila de marcador (diseño «Marcadores» de la referencia visual). */
export function matchRow(m, { showVenue = true } = {}) {
  const scored = m.status !== "SCHEDULED";
  const mid = scored
    ? `<span class="tabular whitespace-nowrap font-mono text-mono-lg text-brand-navy" aria-label="${m.hg} a ${m.ag}">${m.hg} – ${m.ag}</span>`
    : `<span class="font-label text-label-lg text-light-on-surface-variant">vs</span>`;
  return `<article class="px-4 py-4">
    <div class="mb-2 flex justify-center">${matchStateChip(m)}</div>
    <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <a href="#/equipo/${esc(m.home)}" class="flex items-center justify-end gap-2 text-right font-body text-body-lg hover:underline"><span>${esc(teamName(m.home))}</span>${teamBadge(m.home)}</a>
      ${mid}
      <a href="#/equipo/${esc(m.away)}" class="flex items-center gap-2 font-body text-body-lg hover:underline">${teamBadge(m.away)}<span>${esc(teamName(m.away))}</span></a>
    </div>
    ${showVenue ? `<p class="mt-2 text-center font-body text-body-md text-light-on-surface-variant">${esc(m.venue)}</p>` : ""}
  </article>`;
}

/** Tabla de posiciones. En móvil prioriza Pos, Equipo, PJ, DG y Pts; en escritorio muestra el desglose completo. */
export function standingsTable(rows, { caption, limit = null, linkTeams = true, compact = false } = {}) {
  const list = limit ? rows.slice(0, limit) : rows;
  const extra = compact ? "hidden" : "hidden md:table-cell";
  const head = `<tr>
    <th scope="col" class="th w-12">Pos</th><th scope="col" class="th">Equipo</th>
    <th scope="col" class="th text-right"><abbr title="Partidos jugados">PJ</abbr></th>
    <th scope="col" class="th text-right ${extra}"><abbr title="Ganados">G</abbr></th>
    <th scope="col" class="th text-right ${extra}"><abbr title="Empatados">E</abbr></th>
    <th scope="col" class="th text-right ${extra}"><abbr title="Perdidos">P</abbr></th>
    <th scope="col" class="th text-right ${extra}"><abbr title="Goles a favor">GF</abbr></th>
    <th scope="col" class="th text-right ${extra}"><abbr title="Goles en contra">GC</abbr></th>
    <th scope="col" class="th text-right"><abbr title="Diferencia de goles">DG</abbr></th>
    <th scope="col" class="th text-right"><abbr title="Puntos">PTS</abbr></th></tr>`;
  const body = list
    .map((r) => {
      const lead = r.pos === 1 && r.pj > 0;
      const name = linkTeams ? `<a href="#/equipo/${esc(r.team.id)}" class="font-semibold hover:underline">${esc(r.team.name)}</a>` : `<span class="font-semibold">${esc(r.team.name)}</span>`;
      return `<tr class="${lead ? "bg-secondary-95" : "even:bg-light-surface-container-low/60"} border-t border-light-outline-variant">
        <td class="td tabular">${lead ? `<span class="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-gold font-mono text-label-md font-bold text-on-brand-gold">${r.pos}</span>` : r.pos}</td>
        <th scope="row" class="td text-left font-normal">${name}</th>
        <td class="td tabular text-right">${r.pj}</td>
        <td class="td tabular text-right ${extra}">${r.g}</td><td class="td tabular text-right ${extra}">${r.e}</td><td class="td tabular text-right ${extra}">${r.p}</td>
        <td class="td tabular text-right ${extra}">${r.gf}</td><td class="td tabular text-right ${extra}">${r.gc}</td>
        <td class="td tabular text-right font-semibold ${signedClass(r.dg)}">${fmtSigned(r.dg)}</td>
        <td class="td tabular text-right text-title-md font-bold text-brand-navy">${r.pts}</td></tr>`;
    })
    .join("");
  return `<div class="table-scroll card" tabindex="0" role="region" aria-label="${esc(caption)}">
    <table class="w-full border-collapse"><caption class="sr-only">${esc(caption)}</caption><thead class="bg-light-surface-container-low">${head}</thead><tbody>${body}</tbody></table></div>`;
}

export function sectionTitle(text, right = "") {
  return `<div class="mb-3 flex items-end justify-between gap-3"><h2 class="font-headline text-headline-md text-brand-navy">${esc(text)}</h2>${right}</div>`;
}

export function infoAlert(textHtml, kind = "info") {
  const cls = kind === "warn" ? "border-light-warning bg-light-warning-container text-light-on-warning-container" : kind === "error" ? "border-light-error bg-light-error-container text-light-on-error-container" : "border-primary-90 bg-primary-90 text-brand-navy";
  const ic = kind === "warn" ? "warning" : kind === "error" ? "error" : "info";
  return `<div class="flex items-start gap-3 rounded-md border p-3 font-body text-body-md ${cls}" role="${kind === "info" ? "note" : "alert"}">${icon(ic, "mt-0.5 !text-[20px]")}<div>${textHtml}</div></div>`;
}

export { getTeam };
