import { esc, icon, fmtDate } from "../lib/util.js";
import { standings, squadOf, DEMO_TODAY } from "../data/synthetic.js";
import { state, getTournament, getTeam, teamTournament, teamName, leader, currentRoundOf, STATUS_LABEL } from "../state.js";
import { teamBadge, statusChip, matchRow, standingsTable, sectionTitle, infoAlert, matchStateChip } from "../components.js";
import logoCompleto from "../assets/logo-completo.png";

/* ------------------------------ Inicio ------------------------------ */
export function inicio() {
  const active = state.tournaments.filter((t) => t.status === "en_curso");
  const main = state.tournaments.find((t) => t.id === "t1");
  const today = state.tournaments.flatMap((t) => t.matches).filter((m) => m.date === DEMO_TODAY && getTournament(m.tournamentId).status === "en_curso");
  const live = today.find((m) => m.status === "LIVE");
  const others = today.filter((m) => m !== live).slice(0, 4);
  const rows = standings(main);

  const featured = active
    .map((t) => {
      const l = leader(t);
      return `<a href="#/posiciones/${esc(t.id)}" class="card block p-4 hover:bg-light-surface-container-low">
        <div class="mb-2 flex items-center justify-between gap-2">${statusChip(t.status)}<span class="tabular font-mono text-mono-sm text-light-on-surface-variant">JORNADA ${currentRoundOf(t)} / ${t.totalRounds}</span></div>
        <h3 class="font-headline text-headline-sm text-brand-navy">${esc(t.name)}</h3>
        <p class="mt-1 font-body text-body-md text-light-on-surface-variant">${t.teams.length} equipos · ${esc(t.formatLabel)}${l ? ` · Líder: ${esc(l.team.name)} (${l.pts} pts)` : ""}</p></a>`;
    })
    .join("");

  const liveCard = live
    ? `<a href="#/partidos" class="block rounded-lg bg-brand-navy p-4 text-on-brand-navy hover:bg-primary-20">
        <div class="mb-3 flex items-center justify-between gap-2">${matchStateChip(live)}<span class="font-label text-label-md text-primary-90">${esc(live.venue)}</span></div>
        <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div><div class="font-headline text-headline-sm">${esc(teamName(live.home))}</div><div class="font-label text-label-md text-primary-90">Local</div></div>
          <div class="tabular font-mono text-mono-lg text-brand-gold" aria-label="${live.hg} a ${live.ag}">${live.hg} – ${live.ag}</div>
          <div class="text-right"><div class="font-headline text-headline-sm">${esc(teamName(live.away))}</div><div class="font-label text-label-md text-primary-90">Visita</div></div>
        </div></a>`
    : "";

  return {
    title: "Inicio",
    html: `
    <section class="-mx-page-margin -mt-gutter-lg mb-gutter-xl bg-brand-navy px-page-margin py-gutter-xl text-on-brand-navy md:mx-0 md:mt-0 md:rounded-lg md:px-gutter-xl" aria-labelledby="hero-title">
      <div class="grid items-center gap-gutter-lg md:grid-cols-[1.4fr_1fr]">
        <div>
          <span class="chip chip-gold mb-3">${icon("emoji_events", "!text-[16px]")}Temporada Demo 2026</span>
          <h1 id="hero-title" tabindex="-1" class="font-display text-display-lg-mobile md:text-display-lg">Resultados y tablas de las ligas amateur</h1>
          <p class="mt-3 max-w-xl font-body text-body-lg text-primary-90">Consulte marcadores, tabla de posiciones y calendario de cada torneo. Todo lo que ve en esta demostración es ficticio.</p>
          <div class="mt-5 flex flex-wrap gap-3">
            <a href="#/torneos" class="btn btn-gold">Explorar torneos</a>
            <a href="#/posiciones" class="btn btn-ghost-dark">Ver posiciones</a>
          </div>
        </div>
        <img src="${logoCompleto}" alt="Logotipo de Torneo de Campeones (referencia visual candidata)" width="210" height="240" class="mx-auto hidden h-60 w-auto md:block" />
      </div>
    </section>
    <div class="grid gap-gutter-lg lg:grid-cols-3">
      <section aria-labelledby="dest-title">
        ${sectionTitle("Torneos destacados", `<a href="#/torneos" class="font-label text-label-lg text-brand-navy underline">Ver todos</a>`).replace("<h2", '<h2 id="dest-title"')}
        <div class="grid gap-3">${featured}</div>
      </section>
      <section aria-labelledby="hoy-title">
        ${sectionTitle("Jornada de hoy", `<span class="tabular font-mono text-mono-sm text-light-on-surface-variant">${esc(fmtDate(DEMO_TODAY).toUpperCase())}</span>`).replace("<h2", '<h2 id="hoy-title"')}
        <div class="grid gap-3">${liveCard}
          <div class="card divide-y divide-light-outline-variant">${others.map((m) => matchRow(m, { showVenue: false })).join("")}</div></div>
      </section>
      <section aria-labelledby="top-title">
        ${sectionTitle("Top 3 · " + main.name, `<a href="#/posiciones/${main.id}" class="font-label text-label-lg text-brand-navy underline">Tabla completa</a>`).replace("<h2", '<h2 id="top-title"')}
        ${standingsTable(rows, { caption: "Los tres primeros de " + main.name, limit: 3, compact: true })}
      </section>
    </div>`,
  };
}

/* ------------------------------ Torneos ------------------------------ */
export function torneos() {
  const f = state.ui.torneosFilter;
  const filters = [
    ["todos", "Todos"],
    ["en_curso", "En curso"],
    ["proximo", "Próximos"],
    ["archivado", "Archivados"],
  ];
  const list = state.tournaments.filter((t) => f === "todos" || t.status === f);
  const cards = list
    .map((t) => {
      const l = leader(t);
      return `<li><a href="#/posiciones/${esc(t.id)}" class="card flex h-full flex-col gap-2 p-4 hover:bg-light-surface-container-low">
        <div class="flex items-center justify-between gap-2">${statusChip(t.status)}<span class="tabular font-mono text-mono-sm text-light-on-surface-variant">${t.teams.length} EQUIPOS</span></div>
        <h2 class="font-headline text-headline-sm text-brand-navy">${esc(t.name)}</h2>
        <p class="font-body text-body-md text-light-on-surface-variant">${esc(t.formatLabel)} · ${t.totalRounds} jornadas${t.status === "proximo" ? ` · Inicia ${esc(fmtDate(t.startDate))}` : ""}</p>
        ${l ? `<p class="font-body text-body-md">Líder: <strong>${esc(l.team.name)}</strong> <span class="tabular">(${l.pts} pts)</span></p>` : ""}
        <span class="mt-auto inline-flex items-center gap-1 pt-2 font-label text-label-lg text-brand-navy">Ver tabla ${icon("chevron_right", "!text-[20px]")}</span></a></li>`;
    })
    .join("");
  return {
    title: "Torneos",
    html: `
    <h1 id="view-title" tabindex="-1" class="page-title">Torneos</h1>
    <p class="mt-1 mb-4 font-body text-body-lg text-light-on-surface-variant">Ligas y copas de la demostración. Los torneos archivados se muestran solo en modo consulta.</p>
    <div class="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
      ${filters
        .map(([k, label]) => `<button type="button" data-action="filter-torneos" data-value="${k}" aria-pressed="${f === k}" class="btn !min-h-[44px] ${f === k ? "btn-primary" : "btn-outline"} rounded-full">${esc(label)}</button>`)
        .join("")}
    </div>
    ${list.length ? `<ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${cards}</ul>` : infoAlert("No hay torneos con este filtro.")}`,
  };
}

/* ------------------------------ Posiciones ------------------------------ */
export function posiciones({ id } = {}) {
  const t = getTournament(id) ?? state.tournaments.find((x) => x.id === "t1");
  const rows = standings(t);
  const opts = state.tournaments.map((x) => `<option value="${esc(x.id)}" ${x.id === t.id ? "selected" : ""}>${esc(x.name)}</option>`).join("");
  const chip = t.status === "en_curso" ? `<span class="chip chip-live">En curso · Jornada ${currentRoundOf(t)} de ${t.totalRounds}</span>` : statusChip(t.status);
  return {
    title: `Posiciones · ${t.name}`,
    html: `
    <div class="mb-gutter-lg flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div><div class="flex flex-wrap items-center gap-3"><h1 id="view-title" tabindex="-1" class="page-title">Tabla de posiciones</h1>${chip}</div>
        <p class="mt-1 font-body text-body-lg text-light-on-surface-variant">Clasificación calculada con los partidos finalizados de la demostración.</p></div>
      <div class="md:w-80"><label for="sel-torneo" class="label">Torneo</label>
        <select id="sel-torneo" class="field" data-action="select-torneo">${opts}</select></div>
    </div>
    <div class="mb-4">${infoAlert("Criterios de desempate de la demostración: 1. Diferencia de goles (DG) · 2. Goles a favor (GF) · 3. Orden alfabético. <span class='whitespace-nowrap'>(Criterios reales: pendientes de definición.)</span>")}</div>
    ${t.status === "proximo" ? infoAlert("Este torneo aún no comienza: la tabla se llenará con los resultados.", "warn") + '<div class="mt-4"></div>' : ""}
    ${standingsTable(rows, { caption: "Tabla de posiciones de " + t.name })}
    ${t.status === "archivado" ? `<p class="mt-3 font-body text-body-md text-light-on-surface-variant">${icon("inventory_2", "!text-[18px] align-text-bottom")} Torneo archivado: visible solo en modo consulta.</p>` : ""}`,
  };
}

/* ------------------------------ Partidos ------------------------------ */
function allDates() {
  return [...new Set(state.tournaments.filter((t) => t.status !== "archivado").flatMap((t) => t.matches.map((m) => m.date)))].sort();
}
export function partidos() {
  const dates = allDates();
  if (state.ui.partidosIndex === null) state.ui.partidosIndex = Math.max(0, dates.indexOf(DEMO_TODAY));
  const idx = Math.min(Math.max(state.ui.partidosIndex, 0), dates.length - 1);
  const date = dates[idx];
  const label = date === DEMO_TODAY ? `Hoy · ${fmtDate(date)}` : fmtDate(date);
  const groups = state.tournaments
    .filter((t) => t.status !== "archivado")
    .map((t) => ({ t, ms: t.matches.filter((m) => m.date === date) }))
    .filter((g) => g.ms.length);
  const total = groups.reduce((n, g) => n + g.ms.length, 0);
  return {
    title: "Partidos",
    html: `
    <h1 id="view-title" tabindex="-1" class="page-title">Partidos</h1>
    <div class="my-4 flex items-center justify-between gap-3">
      <button type="button" class="btn btn-outline !px-3 rounded-full" data-action="dia" data-dir="-1" aria-label="Día anterior" ${idx === 0 ? "disabled" : ""}>${icon("chevron_left")}</button>
      <div class="text-center"><div class="font-headline text-headline-sm text-brand-navy">${esc(label)}</div>
        <div class="font-body text-body-md text-light-on-surface-variant">${total} partido${total === 1 ? "" : "s"} · ${groups.length} liga${groups.length === 1 ? "" : "s"}</div></div>
      <button type="button" class="btn btn-outline !px-3 rounded-full" data-action="dia" data-dir="1" aria-label="Día siguiente" ${idx === dates.length - 1 ? "disabled" : ""}>${icon("chevron_right")}</button>
    </div>
    <div class="grid gap-gutter-md lg:grid-cols-2">
      ${groups
        .map(
          (g) => `<section class="card overflow-hidden" aria-label="${esc(g.t.name)}">
        <div class="flex items-center justify-between gap-2 border-b border-light-outline-variant bg-light-surface-container-low px-4 py-3">
          <h2 class="font-headline text-headline-sm text-brand-navy">${esc(g.t.name)}</h2><a href="#/posiciones/${esc(g.t.id)}" class="font-label text-label-lg text-brand-navy underline">Ver tabla</a></div>
        <div class="divide-y divide-light-outline-variant">${g.ms.map((m) => matchRow(m)).join("")}</div></section>`,
        )
        .join("")}
    </div>`,
  };
}

/* ------------------------------ Equipo ------------------------------ */
export function equipo({ id }) {
  const team = getTeam(id);
  if (!team) return noEncontrado("Equipo");
  const t = teamTournament(id);
  const rows = standings(t);
  const me = rows.find((r) => r.team.id === id);
  const tab = state.ui.equipoTab;
  const tabs = [["resumen", "Resumen"], ["plantilla", "Plantilla"], ["partidos", "Partidos"], ["tabla", "Tabla"]];
  const mine = t.matches.filter((m) => m.home === id || m.away === id);
  const next = mine.find((m) => m.status !== "FT");
  let body = "";
  if (tab === "resumen") {
    body = `<div class="grid gap-3 sm:grid-cols-2">
      <div class="card p-4"><h2 class="font-headline text-headline-sm mb-2">Rendimiento</h2>
        <dl class="grid grid-cols-3 gap-2 text-center"><div><dt class="font-label text-label-md text-light-on-surface-variant">PJ</dt><dd class="tabular font-mono text-mono-lg">${me.pj}</dd></div>
        <div><dt class="font-label text-label-md text-light-on-surface-variant">DG</dt><dd class="tabular font-mono text-mono-lg">${me.dg}</dd></div>
        <div><dt class="font-label text-label-md text-light-on-surface-variant">PTS</dt><dd class="tabular font-mono text-mono-lg">${me.pts}</dd></div></dl></div>
      <div class="card p-4"><h2 class="font-headline text-headline-sm mb-2">${next ? (next.status === "LIVE" ? "Partido en curso" : "Próximo partido") : "Sin partidos pendientes"}</h2>${next ? matchRow(next, { showVenue: true }) : '<p class="font-body text-body-md text-light-on-surface-variant">El calendario de este equipo está completo.</p>'}</div></div>`;
  } else if (tab === "plantilla") {
    const sq = squadOf(team);
    body = `<div class="card overflow-hidden"><div class="flex items-center justify-between bg-light-surface-container-low px-4 py-3"><h2 class="font-headline text-headline-sm">Plantilla (ficticia)</h2><span class="tabular font-mono text-mono-sm text-light-on-surface-variant">${sq.length} INSCRITOS</span></div>
      <ul class="divide-y divide-light-outline-variant">${sq
        .map((p) => `<li class="flex items-center gap-3 px-4 py-3"><span class="badge-team !h-9 !w-9 !text-[13px]">${p.number}</span>
          <div class="flex-1"><div class="font-body text-body-lg">Jugador n.º ${p.number}</div><div class="font-body text-body-md text-light-on-surface-variant">${esc(p.position)}</div></div>
          <div class="tabular text-right font-mono text-mono-sm"><div>${p.pj} PJ</div><div class="text-light-success">${p.goals} goles</div></div></li>`)
        .join("")}</ul></div>
      <p class="mt-3 font-body text-body-md text-light-on-surface-variant">${icon("shield_person", "!text-[18px] align-text-bottom")} El prototipo no muestra nombres de personas: los jugadores aparecen como «Jugador n.º». La política real de datos públicos sigue pendiente (Q-20, PEND-JUR).</p>`;
  } else if (tab === "partidos") {
    body = `<div class="card divide-y divide-light-outline-variant">${mine.map((m) => `<div><p class="px-4 pt-3 font-label text-label-md text-light-on-surface-variant">Jornada ${m.round} · ${esc(fmtDate(m.date))}</p>${matchRow(m)}</div>`).join("")}</div>`;
  } else {
    body = standingsTable(rows, { caption: "Tabla de " + t.name });
  }
  return {
    title: team.name,
    html: `
    <div class="-mx-page-margin -mt-gutter-lg mb-gutter-lg bg-brand-navy px-page-margin pt-4 text-on-brand-navy md:mx-0 md:mt-0 md:rounded-lg md:px-gutter-lg">
      <a href="#/posiciones/${esc(t.id)}" class="btn btn-ghost-dark !px-3 mb-3" aria-label="Volver a la tabla de ${esc(t.name)}">${icon("arrow_back")}</a>
      <div class="flex items-center gap-4 pb-4"><span class="badge-team badge-team-gold !h-16 !w-16 !text-[22px]" aria-hidden="true">${esc(team.abbr)}</span>
        <div><h1 id="view-title" tabindex="-1" class="font-display text-headline-lg">${esc(team.name)}</h1>
        <p class="font-body text-body-md text-primary-90">${esc(t.name)} · Posición ${me.pos}.º · ${me.pts} pts</p></div></div>
      <div role="tablist" aria-label="Secciones del equipo" class="flex gap-1 overflow-x-auto">
        ${tabs.map(([k, label]) => `<button type="button" role="tab" id="tab-${k}" aria-selected="${tab === k}" tabindex="${tab === k ? 0 : -1}" data-action="equipo-tab" data-value="${k}" class="min-h-[44px] whitespace-nowrap border-b-4 px-4 font-label text-label-lg ${tab === k ? "border-brand-gold text-brand-gold" : "border-transparent text-on-brand-navy"}">${esc(label)}</button>`).join("")}
      </div></div>
    <div role="tabpanel" aria-labelledby="tab-${tab}">${body}</div>`,
  };
}

/* ------------------------------ Acceso (simulado) ------------------------------ */
export function acceso() {
  const roles = [
    ["dueno", "Dueño (demo)", "Ve todo el panel: torneos, organizadores y avisos.", "admin_panel_settings"],
    ["organizador", "Organizador (demo)", "Gestiona torneos y revisa avisos.", "manage_accounts"],
    ["editor", "Editor (demo)", "Va directo a la captura de partido en cancha.", "edit_note"],
  ];
  return {
    title: "Acceso simulado",
    html: `
    <div class="mx-auto max-w-xl">
      <h1 id="view-title" tabindex="-1" class="page-title">Acceso simulado</h1>
      <div class="my-4">${infoAlert("<strong>Maqueta sin autenticación.</strong> No se pide ni se verifica ninguna credencial; elegir un rol solo cambia lo que muestra esta demostración. La autenticación real (2FA, sesiones, revocación) pertenece al proyecto oficial y no está implementada.", "warn")}</div>
      <ul class="grid gap-3">${roles
        .map(([k, name, desc, ic]) => `<li><button type="button" class="card flex min-h-[72px] w-full items-center gap-4 p-4 text-left hover:bg-light-surface-container-low" data-action="login" data-role="${k}">
          <span class="badge-team badge-team-dark !h-12 !w-12">${icon(ic, "!text-[26px]")}</span><span><span class="block font-headline text-headline-sm text-brand-navy">${esc(name)}</span><span class="block font-body text-body-md text-light-on-surface-variant">${esc(desc)}</span></span></button></li>`)
        .join("")}</ul>
    </div>`,
  };
}

export function noEncontrado(what = "Página") {
  return {
    title: "No encontrado",
    html: `<div class="mx-auto max-w-xl py-gutter-xl text-center"><h1 id="view-title" tabindex="-1" class="page-title">${esc(what)} no encontrada</h1>
      <p class="mt-2 font-body text-body-lg text-light-on-surface-variant">El enlace no corresponde a ningún dato de la demostración.</p>
      <a href="#/" class="btn btn-primary mt-5">Volver al inicio</a></div>`,
  };
}
