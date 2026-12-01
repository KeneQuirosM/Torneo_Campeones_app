import { esc, icon } from "./lib/util.js";
import { state, ROLE_LABEL } from "./state.js";
import logoMarca from "./assets/logo-marca.png";

export const PROTO_NOTICE = "PROTOTIPO DESECHABLE — NO ES LA IMPLEMENTACIÓN DEL MVP";

const PUBLIC_NAV = [
  { href: "#/", name: "inicio", label: "Inicio", icon: "home" },
  { href: "#/torneos", name: "torneos", label: "Torneos", icon: "emoji_events" },
  { href: "#/posiciones", name: "posiciones", label: "Posiciones", icon: "leaderboard" },
  { href: "#/partidos", name: "partidos", label: "Partidos", icon: "calendar_month" },
];

const ADMIN_NAV = [
  { href: "#/admin", name: "admin", label: "Resumen global", short: "Resumen", icon: "dashboard" },
  { href: "#/admin/torneos", name: "admin-torneos", label: "Torneos", short: "Torneos", icon: "emoji_events" },
  { href: "#/admin/organizadores", name: "admin-organizadores", label: "Organizadores", short: "Equipo", icon: "groups", only: ["dueno"] },
  { href: "#/admin/avisos", name: "admin-avisos", label: "Avisos del sistema", short: "Avisos", icon: "campaign" },
  { href: "#/admin/captura", name: "admin-captura", label: "Captura en cancha", short: "Captura", icon: "sports_soccer" },
];

const adminItems = () => ADMIN_NAV.filter((i) => !i.only || i.only.includes(state.role));

function protoBar() {
  return `<aside aria-label="Aviso de prototipo" class="sticky top-0 z-50 flex min-h-[32px] items-center justify-center gap-2 bg-brand-gold px-3 py-1 text-center font-label text-label-md font-semibold text-on-brand-gold" data-proto-notice>
    ${icon("science", "!text-[16px]")}<span>${esc(PROTO_NOTICE)}</span><span class="hidden sm:inline">· Datos ficticios</span>
  </aside>`;
}

function brand(subtitle, light = true) {
  return `<a href="#/" class="flex min-h-[44px] items-center gap-3 rounded">
    <img src="${logoMarca}" alt="" width="40" height="41" class="h-10 w-auto rounded" />
    <span class="leading-tight"><span class="block font-headline text-headline-sm ${light ? "text-on-brand-navy" : ""}">Torneo de Campeones</span>
    <span class="block font-label text-label-md text-brand-gold">${esc(subtitle)}</span></span>
  </a>`;
}

function accessButton() {
  return state.role
    ? `<a href="#/admin" class="btn btn-ghost-dark">${icon("admin_panel_settings", "!text-[20px]")}<span>Panel</span></a>`
    : `<a href="#/acceso" class="btn btn-ghost-dark">${icon("login", "!text-[20px]")}<span>Acceso</span></a>`;
}

export function publicShell(routeName, content) {
  const nav = PUBLIC_NAV.map((i) => {
    const active = routeName === i.name || (i.name === "torneos" && routeName === "equipo");
    return `<a href="${i.href}" ${active ? 'aria-current="page"' : ""} class="flex min-h-[44px] items-center rounded px-4 font-label text-label-lg ${active ? "bg-primary-20 text-brand-gold" : "text-on-brand-navy hover:bg-primary-20"}">${esc(i.label)}</a>`;
  }).join("");
  const bottom = PUBLIC_NAV.map((i) => {
    const active = routeName === i.name || (i.name === "torneos" && routeName === "equipo");
    return `<a href="${i.href}" ${active ? 'aria-current="page"' : ""} class="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 rounded font-label text-label-md ${active ? "bg-primary-95 text-brand-navy font-semibold" : "text-light-on-surface-variant"}">${icon(i.icon)}<span>${esc(i.label)}</span></a>`;
  }).join("");
  return `${protoBar()}
  <header class="sticky top-8 z-40 bg-brand-navy text-on-brand-navy">
    <div class="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-page-margin py-2">
      ${brand("Fútbol amateur · Costa Rica")}
      <nav aria-label="Principal" class="hidden items-center gap-1 md:flex">${nav}</nav>
      <div>${accessButton()}</div>
    </div>
  </header>
  <main id="main" tabindex="-1" class="mx-auto min-h-[calc(100vh-200px)] max-w-[1280px] px-page-margin py-gutter-lg pb-28 md:pb-gutter-xl">${content}</main>
  <footer class="border-t border-light-outline-variant bg-light-surface-container-low pb-24 md:pb-0">
    <div class="mx-auto flex max-w-[1280px] flex-col gap-1 px-page-margin py-4 font-body text-body-md text-light-on-surface-variant md:flex-row md:justify-between">
      <span>Torneo de Campeones · Demostración visual con datos ficticios</span>
      <span>${esc(PROTO_NOTICE)}</span>
    </div>
  </footer>
  <nav aria-label="Principal (móvil)" class="fixed inset-x-0 bottom-0 z-40 flex border-t border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 md:hidden">${bottom}</nav>`;
}

export function adminShell(routeName, title, content, actions = "") {
  const items = adminItems();
  const side = items
    .map((i) => {
      const active = routeName === i.name;
      return `<a href="${i.href}" ${active ? 'aria-current="page"' : ""} class="flex min-h-[44px] items-center gap-3 rounded px-3 font-label text-label-lg ${active ? "bg-primary-20 text-brand-gold" : "text-on-brand-navy hover:bg-primary-20"}">${icon(i.icon, active ? "!text-brand-gold" : "")}<span>${esc(i.label)}</span></a>`;
    })
    .join("");
  const bottom = items
    .map((i) => {
      const active = routeName === i.name;
      return `<a href="${i.href}" ${active ? 'aria-current="page"' : ""} class="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 rounded font-label text-label-md ${active ? "bg-primary-95 text-brand-navy font-semibold" : "text-light-on-surface-variant"}">${icon(i.icon)}<span>${esc(i.short)}</span></a>`;
    })
    .join("");
  return `${protoBar()}
  <div class="md:flex md:min-h-[calc(100vh-32px)]">
    <aside aria-label="Menú de administración" class="hidden w-64 shrink-0 flex-col bg-brand-navy text-on-brand-navy md:sticky md:top-8 md:flex md:h-[calc(100vh-32px)]">
      <div class="border-b border-primary-20 px-4 py-4">${brand("Rol: " + (ROLE_LABEL[state.role] ?? "—"))}</div>
      <nav aria-label="Administración" class="flex flex-1 flex-col gap-1 p-3">${side}
        <a href="#/" class="mt-2 flex min-h-[44px] items-center gap-3 rounded px-3 font-label text-label-lg text-primary-90 hover:bg-primary-20">${icon("public")}<span>Ver sitio público</span></a>
      </nav>
      <div class="flex items-center justify-between gap-2 border-t border-primary-20 p-4">
        <div class="font-label text-label-md"><div class="font-semibold">Sesión simulada</div><div class="text-primary-90">Sin verificación real</div></div>
        <button type="button" class="btn btn-ghost-dark !px-3" data-action="logout" aria-label="Cerrar sesión simulada">${icon("logout")}</button>
      </div>
    </aside>
    <div class="min-w-0 flex-1">
      <header class="sticky top-8 z-30 flex items-center justify-between gap-3 border-b border-light-outline-variant bg-light-surface-container-lowest px-page-margin py-3 md:px-gutter-lg">
        <div class="flex items-center gap-3"><a href="#/" class="md:hidden" aria-label="Sitio público"><img src="${logoMarca}" alt="" class="h-9 w-auto rounded" /></a>
          <h1 id="view-title" tabindex="-1" class="font-headline text-headline-sm text-brand-navy sm:text-headline-md md:text-headline-lg">${esc(title)}</h1></div>
        <div class="flex items-center gap-2">${actions}
          <button type="button" class="btn btn-outline md:hidden !px-3" data-action="logout" aria-label="Cerrar sesión simulada">${icon("logout")}</button></div>
      </header>
      <main id="main" tabindex="-1" class="px-page-margin py-gutter-lg pb-28 md:px-gutter-lg md:pb-gutter-xl">${content}</main>
    </div>
  </div>
  <nav aria-label="Administración (móvil)" class="fixed inset-x-0 bottom-0 z-40 flex border-t border-light-outline-variant bg-light-surface-container-lowest px-1 py-1 md:hidden">${bottom}</nav>`;
}
