import { esc, icon, fmtDate } from "../lib/util.js";
import { state, getMatch, teamName } from "../state.js";
import { infoAlert } from "../components.js";

const CAPTURE_MATCH = "t1-p6-1";
export const PHASES = ["1er tiempo", "Entretiempo", "2.º tiempo"];
export const PERIOD = { "1er tiempo": "1T", Entretiempo: "ET", "2.º tiempo": "2T" };

/** Prepara (una sola vez) la sesión de captura sobre el partido en vivo de la demostración. */
export function ensureCapture() {
  if (state.capture) return state.capture;
  const m = getMatch(CAPTURE_MATCH);
  state.capture = {
    matchId: m.id,
    online: true,
    phase: "2.º tiempo",
    period: "2T",
    minute: m.minute ?? 68,
    seq: 3,
    events: [
      { id: "ev1", minute: 66, text: `Gol ${teamName(m.home)} (Jugador n.º 10)`, status: "pendiente", note: "Guardado localmente" },
      { id: "ev2", minute: 62, text: "Tarjeta amarilla (Jugador n.º 8)", status: "conflicto", note: "Conflicto: el servidor registró el minuto 61′ (simulado)" },
      { id: "ev3", minute: 24, text: `Gol ${teamName(m.away)} (Jugador n.º 9)`, status: "confirmado", note: "Confirmado por el servidor (simulado)" },
    ],
  };
  return state.capture;
}

const STATUS = {
  confirmado: { chip: "chip-live", label: "Confirmado", ic: "cloud_done", row: "border-light-outline-variant bg-light-surface-container-lowest" },
  pendiente: { chip: "chip-warn", label: "Pendiente", ic: "schedule", row: "border-light-warning bg-light-surface-container-lowest" },
  conflicto: { chip: "chip-error", label: "Conflicto", ic: "error", row: "border-light-error bg-light-error-container/40" },
};

export function captura() {
  const c = ensureCapture();
  const m = getMatch(c.matchId);
  const pendientes = c.events.filter((e) => e.status === "pendiente").length;
  const final = m.status === "FT";
  const quick = (action, label, cls, ic) => `<button type="button" class="btn ${cls} !min-h-[56px] !text-label-lg" data-action="${action}" ${final ? "disabled" : ""}>${icon(ic, "!text-[22px]")}${esc(label)}</button>`;
  const phase = (label) => `<button type="button" class="btn !min-h-[44px] !px-2 ${c.phase === label ? "btn-gold" : "btn-ghost-dark"} flex-1 whitespace-nowrap" data-action="fase" data-value="${esc(label)}" aria-pressed="${c.phase === label}" ${final ? "disabled" : ""}>${esc(label)}</button>`;
  return {
    title: "Captura en cancha",
    admin: {
      name: "admin-captura",
      heading: "Captura en cancha",
      actions: `<button type="button" class="chip ${c.online ? "chip-live" : "chip-warn"} min-h-[44px] !px-4" data-action="toggle-conexion" aria-pressed="${!c.online}" aria-label="Alternar conexión simulada. Estado actual: ${c.online ? "en línea" : "sin conexión"}">${icon(c.online ? "cloud_done" : "cloud_off", "!text-[18px]")}${c.online ? "En línea" : "Sin conexión"}</button>`,
    },
    html: `
    <div class="mx-auto grid max-w-6xl grid-cols-1 gap-4">
      ${!c.online ? infoAlert(`<strong>Modo sin conexión activo (${pendientes} evento${pendientes === 1 ? "" : "s"} local${pendientes === 1 ? "" : "es"}).</strong> Los registros se guardan en este navegador y se enviarán al recuperar la señal (simulado).`, "warn") : ""}
      <div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div class="grid grid-cols-1 gap-4">
          <section class="rounded-lg bg-brand-navy p-4 text-on-brand-navy" aria-label="Marcador">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2"><span class="chip chip-gold tabular">${esc(c.period)} · ${c.minute}′</span><span class="font-label text-label-md text-primary-90">${esc(m.venue)} · ${esc(fmtDate(m.date))}</span></div>
            <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
              <div><div class="font-headline text-headline-sm">${esc(teamName(m.home))}</div><div class="font-label text-label-md text-primary-90">Local</div></div>
              <div class="tabular whitespace-nowrap font-mono text-[36px] font-bold text-brand-gold" aria-live="polite" aria-label="Marcador ${m.hg} a ${m.ag}">${m.hg} – ${m.ag}</div>
              <div class="text-right"><div class="font-headline text-headline-sm">${esc(teamName(m.away))}</div><div class="font-label text-label-md text-primary-90">Visita</div></div>
            </div>
            <div class="mt-4 flex flex-wrap gap-2 border-t border-primary-30 pt-4">${PHASES.map(phase).join("")}${final ? `<span class="chip chip-neutral min-h-[44px] flex-1 justify-center">Finalizado</span>` : `<button type="button" class="btn btn-ghost-dark !min-h-[44px] !px-2 flex-1" data-action="finalizar">Finalizar</button>`}</div>
          </section>
          <section class="card p-4" aria-labelledby="rapido"><h2 id="rapido" class="mb-3 font-headline text-headline-sm text-brand-navy">Acciones rápidas de captura</h2>
            <div class="grid grid-cols-2 gap-3">${quick("gol-local", "+ Gol local", "btn-primary", "sports_soccer")}${quick("gol-visita", "+ Gol visita", "btn-primary", "sports_soccer")}
            ${quick("tarjeta-amarilla", "Tarjeta amarilla", "btn-gold", "style")}${quick("tarjeta-roja", "Tarjeta roja", "btn-danger", "style")}</div></section>
        </div>
        <section class="card p-4" aria-labelledby="eventos"><div class="mb-3 flex items-center justify-between gap-2"><h2 id="eventos" class="font-headline text-headline-sm text-brand-navy">Bitácora de eventos y sincronización</h2>
          <button type="button" class="btn btn-outline shrink-0" data-action="reintentar" ${pendientes && c.online ? "" : "disabled"}>${icon("sync", "!text-[20px]")}<span>Reintentar</span></button></div>
          <ul class="grid grid-cols-1 gap-2">${c.events
            .map((e) => {
              const s = STATUS[e.status];
              return `<li class="flex items-center justify-between gap-3 rounded-md border p-3 ${s.row}"><div class="min-w-0"><div class="font-body text-body-lg font-semibold"><span class="tabular">${e.minute}′</span> · ${esc(e.text)}</div><div class="font-body text-body-md text-light-on-surface-variant">${esc(e.note)}</div></div>
              <div class="flex shrink-0 flex-col items-end gap-2"><span class="chip ${s.chip}">${icon(s.ic, "!text-[16px]")}${s.label}</span>
              ${e.status === "conflicto" ? `<button type="button" class="btn btn-outline !min-h-[44px] !px-3 text-center" data-action="resolver" data-id="${esc(e.id)}">Aceptar versión del servidor</button>` : ""}</div></li>`;
            })
            .join("")}</ul></section>
      </div>
      <p class="font-body text-body-md text-light-on-surface-variant">Simulación local: no existe servidor, cola de sincronización ni validación de permisos reales.</p>
    </div>`,
  };
}
