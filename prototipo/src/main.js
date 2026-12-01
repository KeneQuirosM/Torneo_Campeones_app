import "@fontsource/red-hat-display/700.css";
import "@fontsource/red-hat-display/800.css";
import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/500.css";
import "@fontsource/instrument-sans/600.css";
import "@fontsource/red-hat-mono/500.css";
import "@fontsource/red-hat-mono/600.css";
import "@fontsource/red-hat-mono/700.css";
import "@fontsource/material-symbols-outlined/400.css";
import "./styles.css";

import { toast, announce } from "./lib/util.js";
import { buildDraftTournament } from "./data/synthetic.js";
import { state, setRole, getMatch, teamName } from "./state.js";
import { publicShell, adminShell } from "./shell.js";
import * as pub from "./views/public.js";
import * as adm from "./views/admin.js";
import { captura, ensureCapture, PERIOD } from "./views/captura.js";

/* ------------------------------ Rutas ------------------------------ */
const ROUTES = [
  { name: "inicio", re: /^\/$/, view: pub.inicio },
  { name: "torneos", re: /^\/torneos$/, view: pub.torneos },
  { name: "posiciones", re: /^\/posiciones(?:\/([\w-]+))?$/, view: (m) => pub.posiciones({ id: m[1] }) },
  { name: "partidos", re: /^\/partidos$/, view: pub.partidos },
  { name: "equipo", re: /^\/equipo\/([\w-]+)$/, view: (m) => pub.equipo({ id: m[1] }) },
  { name: "acceso", re: /^\/acceso$/, view: pub.acceso },
  { name: "admin", re: /^\/admin$/, view: adm.resumen, admin: true },
  { name: "admin-torneos", re: /^\/admin\/torneos$/, view: adm.adminTorneos, admin: true },
  { name: "admin-organizadores", re: /^\/admin\/organizadores$/, view: adm.adminOrganizadores, admin: true },
  { name: "admin-avisos", re: /^\/admin\/avisos$/, view: adm.adminAvisos, admin: true },
  { name: "admin-captura", re: /^\/admin\/captura$/, view: captura, admin: true },
];

const app = document.getElementById("app");
let current = { name: "inicio" };

function resolve() {
  const path = (location.hash.replace(/^#/, "") || "/").split("?")[0];
  for (const r of ROUTES) {
    const m = path.match(r.re);
    if (m) return { route: r, match: m };
  }
  return { route: { name: "404", view: () => pub.noEncontrado() }, match: [] };
}

function paint() {
  const { route, match } = resolve();
  if (route.admin && !state.role) {
    location.replace("#/acceso");
    return null;
  }
  if (route.name === "admin-organizadores" && state.role !== "dueno") {
    location.replace("#/admin");
    return null;
  }
  if (route.name === "admin-captura") ensureCapture();
  const v = route.view(match);
  app.innerHTML = route.admin ? adminShell(v.admin.name, v.admin.heading, v.html, v.admin.actions) : publicShell(route.name, v.html);
  document.title = `${v.title} — Torneo de Campeones (prototipo)`;
  current = { name: route.name, title: v.title };
  syncBarHeight();
  return v;
}

/** Publica la altura real del aviso de prototipo (varía entre móvil y escritorio) para anclar las cabeceras fijas. */
function syncBarHeight() {
  const bar = document.querySelector("[data-proto-notice]");
  if (bar) document.documentElement.style.setProperty("--bar-h", `${bar.offsetHeight}px`);
}

function focusHeading() {
  const target = document.getElementById("view-title") || document.querySelector("main h1") || document.getElementById("main");
  if (target) {
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  }
}

let lastHash = null;
let firstPaint = true;

function onRoute() {
  if (location.hash === lastHash) return; // evita repintar dos veces por la normalización inicial del hash
  lastHash = location.hash;
  state.ui.equipoTab = current.name === "equipo" ? state.ui.equipoTab : "resumen";
  const v = paint();
  if (!v) return;
  window.scrollTo(0, 0);
  document.getElementById("main")?.classList.add("view-enter");
  // Al cambiar de pantalla el foco pasa al título (lectores de pantalla); en la carga inicial se respeta el primer Tab → «Saltar al contenido».
  if (!firstPaint) focusHeading();
  firstPaint = false;
  announce(`Pantalla: ${v.title}`);
}

/** Re-pinta tras un cambio de estado conservando el foco y el desplazamiento. */
function rerender() {
  const el = document.activeElement;
  const key = el && el.closest ? el.closest("[data-action],[id]") : null;
  const sel = key
    ? key.dataset?.action
      ? `[data-action="${key.dataset.action}"]${key.dataset.value ? `[data-value="${CSS.escape(key.dataset.value)}"]` : ""}${key.dataset.id ? `[data-id="${CSS.escape(key.dataset.id)}"]` : ""}`
      : key.id
        ? `#${CSS.escape(key.id)}`
        : null
    : null;
  const y = window.scrollY;
  paint();
  window.scrollTo(0, y);
  if (sel) {
    const again = document.querySelector(sel);
    if (again && !again.disabled) again.focus({ preventScroll: true });
  }
}

/* ------------------------------ Acciones ------------------------------ */
const actions = {
  "filter-torneos": (el) => { state.ui.torneosFilter = el.dataset.value; rerender(); },
  "dia": (el) => { state.ui.partidosIndex += Number(el.dataset.dir); rerender(); },
  "equipo-tab": (el) => { state.ui.equipoTab = el.dataset.value; rerender(); },
  "login": (el) => {
    setRole(el.dataset.role);
    toast("Sesión simulada: no se verificó ninguna credencial.");
    location.hash = el.dataset.role === "editor" ? "#/admin/captura" : "#/admin";
  },
  "logout": () => { setRole(null); toast("Sesión simulada cerrada."); location.hash = "#/"; },
  "abrir-dialogo": (el) => document.getElementById(el.dataset.target)?.showModal(),
  "cerrar-dialogo": (el) => document.getElementById(el.dataset.target)?.close(),
  "toast": (el) => toast(el.dataset.msg),

  /* captura en cancha (simulada) */
  "gol-local": () => registrar("home", "Gol", true),
  "gol-visita": () => registrar("away", "Gol", true),
  "tarjeta-amarilla": () => registrar("home", "Tarjeta amarilla", false),
  "tarjeta-roja": () => registrar("home", "Tarjeta roja", false),
  "fase": (el) => { const c = state.capture; c.phase = el.dataset.value; c.period = PERIOD[c.phase] ?? c.period; rerender(); },
  "toggle-conexion": () => {
    const c = state.capture;
    c.online = !c.online;
    toast(c.online ? "Conexión simulada restablecida." : "Modo sin conexión simulado.");
    rerender();
  },
  "reintentar": () => {
    const c = state.capture;
    const n = c.events.filter((e) => e.status === "pendiente").length;
    c.events.forEach((e) => { if (e.status === "pendiente") { e.status = "confirmado"; e.note = "Confirmado por el servidor (simulado)"; } });
    toast(n ? `${n} evento${n === 1 ? "" : "s"} sincronizado${n === 1 ? "" : "s"} (simulado).` : "No hay eventos pendientes.");
    rerender();
  },
  "resolver": (el) => {
    const c = state.capture;
    const ev = c.events.find((e) => e.id === el.dataset.id);
    if (ev) { ev.status = "confirmado"; ev.note = "Versión del servidor aceptada (simulado)"; }
    if (!c.events.some((e) => e.status === "conflicto")) state.alerts.forEach((a) => (a.open = false));
    toast("Conflicto resuelto (simulado).");
    rerender();
  },
  "finalizar": () => {
    const c = state.capture;
    const m = getMatch(c.matchId);
    m.status = "FT";
    delete m.minute;
    state.alerts.forEach((a) => (a.open = false));
    toast("Partido finalizado (simulado). La tabla de posiciones se recalculó.");
    rerender();
  },
};

function registrar(side, kind, isGoal) {
  const c = state.capture;
  const m = getMatch(c.matchId);
  if (m.status === "FT") return;
  const team = side === "home" ? m.home : m.away;
  if (isGoal) (side === "home" ? (m.hg += 1) : (m.ag += 1));
  c.seq += 1;
  c.events.unshift({
    id: `ev${c.seq}`,
    minute: c.minute,
    text: isGoal ? `Gol ${teamName(team)} (Jugador n.º ${5 + (c.seq % 6)})` : `${kind} (Jugador n.º ${4 + (c.seq % 7)})`,
    status: c.online ? "confirmado" : "pendiente",
    note: c.online ? "Confirmado por el servidor (simulado)" : "Guardado localmente",
  });
  toast(`${kind} registrado${c.online ? "" : " sin conexión"} (simulado).`);
  rerender();
}

/* ------------------------------ Eventos ------------------------------ */
app.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-action]");
  if (!el || el.disabled || el.tagName === "SELECT") return;
  const fn = actions[el.dataset.action];
  if (fn) fn(el, ev);
});

app.addEventListener("change", (ev) => {
  const el = ev.target.closest("select[data-action='select-torneo']");
  if (el) location.hash = `#/posiciones/${el.value}`;
});

app.addEventListener("keydown", (ev) => {
  const tab = ev.target.closest('[role="tab"]');
  if (!tab || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return;
  const tabs = [...tab.parentElement.querySelectorAll('[role="tab"]')];
  let i = tabs.indexOf(tab);
  if (ev.key === "ArrowRight") i = (i + 1) % tabs.length;
  if (ev.key === "ArrowLeft") i = (i - 1 + tabs.length) % tabs.length;
  if (ev.key === "Home") i = 0;
  if (ev.key === "End") i = tabs.length - 1;
  ev.preventDefault();
  state.ui.equipoTab = tabs[i].dataset.value;
  rerender();
  document.getElementById(`tab-${state.ui.equipoTab}`)?.focus();
});

app.addEventListener("submit", (ev) => {
  const form = ev.target.closest("form[data-form]");
  if (!form) return;
  ev.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (form.dataset.form === "crear-torneo") {
    const name = String(data.nombre || "").trim();
    if (!name) return;
    state.tournaments.push(buildDraftTournament({ id: `t${state.tournaments.length + 1}`, name, formatLabel: String(data.formato), count: data.equipos }));
    toast(`Torneo «${name}» creado (simulado, solo en esta pestaña).`);
  } else if (form.dataset.form === "invitar") {
    const alias = String(data.alias || "").trim();
    if (!alias) return;
    state.organizers.push({ id: `o${state.organizers.length + 1}`, name: alias, scope: "Sin torneo asignado", twofa: false, pending: true });
    toast(`Invitación simulada para «${alias}». No se envió ningún correo.`);
  }
  form.closest("dialog")?.close();
  rerender();
});

window.addEventListener("hashchange", onRoute);
window.addEventListener("resize", syncBarHeight);
document.fonts?.ready.then(syncBarHeight);
if (!location.hash) location.replace("#/");
onRoute();

