import { esc, icon, fmtSigned, signedClass } from "./lib/util.js";
import { getTeam, teamName, teamAbbr, teamTone, STATUS_LABEL } from "./state.js";

const TONE = { dark: "badge-team-dark", gold: "badge-team-gold", info: "", grey: "badge-team-grey" };

export const teamBadge = (teamId) => `<span class="badge-team ${TONE[teamTone(teamId)] ?? ""}" aria-hidden="true">${esc(teamAbbr(teamId))}</span>`;

export function statusChip(status) {
  const cls = status === "en_curso" ? "chip-live" : status === "proximo" ? "chip-info" : "chip-neutral";
  const ic = status === "en_curso" ? "play_circle" : status === "proximo" ? "schedule" : "inventory_2";
  return `<span class="chip ${cls}">${icon(ic, "!text-[16px]")}${esc(STATUS_LABEL[status])}</span>`;
}

export function statusChipShort(status) {
  const cls = status === "en_curso" ? "chip-live" : status === "proximo" ? "chip-info" : "chip-neutral";
  const label = status === "en_curso" ? "En curso" : status === "proximo" ? "Próximo" : "Archivado";
  return `<span class="chip ${cls} shrink-0">${esc(label)}</span>`;
}

export function matchStateChip(m) {
  if (m.status === "LIVE") return `<span class="chip chip-live tabular" aria-label="En vivo, minuto ${m.minute}">${icon("sensors", "!text-[16px]")}En vivo · ${m.minute}′</span>`;
  if (m.status === "FT") return `<span class="chip chip-neutral tabular">Final</span>`;
  return `<span class="chip chip-info tabular">${esc(m.time ?? "—")}</span>`;
}

/** Fila de marcador compacta: una sola línea cuando el contenedor es ancho; dos líneas en contenedores angostos. */
export function matchRow(m, { showVenue = true, live = false } = {}) {
  const scored = m.status !== "SCHEDULED";
  const score = scored
    ? `<span class="match-score" aria-label="${m.hg} a ${m.ag}">${m.hg} – ${m.ag}</span>`
    : `<span class="match-score match-vs">vs</span>`;
  const venue = showVenue ? esc(m.venue) : "";
  return `<div class="match-wrap${live ? " match-live" : ""}"><article class="match-row">
    <div class="match-meta-m">${matchStateChip(m)}${venue ? `<span>${venue}</span>` : ""}</div>
    <span class="match-state">${matchStateChip(m)}</span>
    <a href="#/equipo/${esc(m.home)}" class="match-home"><span class="match-name">${esc(teamName(m.home))}</span>${teamBadge(m.home)}</a>
    ${score}
    <a href="#/equipo/${esc(m.away)}" class="match-away">${teamBadge(m.away)}<span class="match-name">${esc(teamName(m.away))}</span></a>
    <span class="match-venue">${venue}</span>
  </article></div>`;
}

/** Tabla de posiciones. En móvil prioriza Pos, Equipo, PJ, DG y Pts; en escritorio muestra el desglose completo. */
export function standingsTable(rows, { caption, limit = null, mobileLimit = null, linkTeams = true, compact = false } = {}) {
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
    .map((r, i) => {
      const hide = mobileLimit !== null && i >= mobileLimit ? "hidden lg:table-row" : "";
      const lead = r.pos === 1 && r.pj > 0;
      const name = linkTeams ? `<a href="#/equipo/${esc(r.team.id)}" class="font-semibold hover:underline">${esc(r.team.name)}</a>` : `<span class="font-semibold">${esc(r.team.name)}</span>`;
      return `<tr class="${hide} ${lead ? "bg-secondary-95" : "even:bg-light-surface-container-low/60"} border-t border-light-outline-variant">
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
  return `<div class="mb-3 flex min-h-[44px] items-center justify-between gap-3"><h2 class="font-headline text-headline-md text-brand-navy">${esc(text)}</h2>${right}</div>`;
}

export function infoAlert(textHtml, kind = "info") {
  const cls = kind === "warn" ? "border-light-warning bg-light-warning-container text-light-on-warning-container" : kind === "error" ? "border-light-error bg-light-error-container text-light-on-error-container" : "border-primary-90 bg-primary-90 text-brand-navy";
  const ic = kind === "warn" ? "warning" : kind === "error" ? "error" : "info";
  return `<div class="flex items-start gap-3 rounded-md border p-3 font-body text-body-md ${cls}" role="${kind === "info" ? "note" : "alert"}">${icon(ic, "mt-0.5 !text-[20px]")}<div>${textHtml}</div></div>`;
}

export { getTeam };
