// Estado local del prototipo. No hay red, ni base de datos, ni servicios: todo vive en memoria
// (y el «rol simulado» en sessionStorage para no perderlo al recargar la página).
import { buildTournaments, buildOrganizers, buildNotices, standings } from "./data/synthetic.js";

const ROLE_KEY = "tdc-proto-rol";

function readRole() {
  try {
    return sessionStorage.getItem(ROLE_KEY);
  } catch {
    return null;
  }
}

export const state = {
  tournaments: buildTournaments(),
  organizers: buildOrganizers(),
  notices: buildNotices(),
  alerts: [
    { id: "al1", text: "Conflicto de sincronización simulado en Liga Demo Norte (J6 · min 62).", matchId: "t1-p6-1", open: true },
  ],
  role: readRole(), // null | "dueno" | "organizador" | "editor"  (SIMULADO: no hay autenticación)
  capture: null,
  ui: { torneosFilter: "todos", partidosIndex: null, equipoTab: "resumen" },
};

export function setRole(role) {
  state.role = role;
  try {
    if (role) sessionStorage.setItem(ROLE_KEY, role);
    else sessionStorage.removeItem(ROLE_KEY);
  } catch {
    /* sin almacenamiento: el prototipo sigue funcionando */
  }
}

export const ROLE_LABEL = { dueno: "Dueño (demo)", organizador: "Organizador (demo)", editor: "Editor (demo)" };

export const getTournament = (id) => state.tournaments.find((t) => t.id === id);
export const getTeam = (id) => state.tournaments.flatMap((t) => t.teams).find((t) => t.id === id);
export const teamTournament = (teamId) => state.tournaments.find((t) => t.teams.some((x) => x.id === teamId));
export const teamName = (id) => getTeam(id)?.name ?? "—";
export const teamAbbr = (id) => getTeam(id)?.abbr ?? "—";
export const teamTone = (id) => getTeam(id)?.tone ?? "info";
export const getMatch = (id) => state.tournaments.flatMap((t) => t.matches).find((m) => m.id === id);

export const STATUS_LABEL = { en_curso: "En curso", proximo: "Próximo", archivado: "Archivado · solo consulta" };

export function leader(t) {
  const rows = standings(t);
  return rows[0] && rows[0].pj > 0 ? rows[0] : null;
}

export function organizerOf(t) {
  return state.organizers.find((o) => o.scope.startsWith(t.name))?.name ?? "Sin asignar";
}

/** Jornada «actual» de un torneo para mostrar: la primera con partidos sin finalizar, o la última. */
export function currentRoundOf(t) {
  const open = t.matches.filter((m) => m.status !== "FT").map((m) => m.round);
  return open.length ? Math.min(...open) : t.totalRounds;
}
