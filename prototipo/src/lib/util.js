// Utilidades de presentación. Todo el contenido es sintético; igual se escapa por higiene.

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

export const icon = (name, cls = "") =>
  `<span class="material-symbols-outlined ${cls}" aria-hidden="true">${esc(name)}</span>`;

const DOW = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Fecha fija "aaaa-mm-dd" → "Sáb 28 nov" (sin zonas horarias: datos ficticios). */
export function fmtDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = DOW[dt.getUTCDay()];
  return `${dow.charAt(0).toUpperCase()}${dow.slice(1)} ${d} ${MON[m - 1]}`;
}
export const fmtSigned = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

export const signedClass = (n) =>
  n > 0 ? "text-light-success" : n < 0 ? "text-light-error" : "text-light-on-surface-variant";

export function toast(message) {
  const region = document.getElementById("toast-region");
  if (!region) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  region.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

export function announce(message) {
  const el = document.getElementById("route-announcer");
  if (el) el.textContent = message;
}
