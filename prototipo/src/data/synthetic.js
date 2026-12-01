// DATOS COMPLETAMENTE SINTÉTICOS. Ningún nombre corresponde a personas, equipos ni organizaciones reales.
// Los jugadores se muestran como «Jugador n.º N» (coherente con la regla de minimización PRV-02):
// el prototipo no maneja nombres de personas.

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEAM_POOL = [
  ["Halcones del Valle", "HV"],
  ["Tigres de la Ribera", "TR"],
  ["Atlético Los Cedros", "AC"],
  ["Deportivo Montaña", "DM"],
  ["Real Bosque Verde", "RB"],
  ["Sporting Alameda", "SA"],
  ["Unión Río Claro", "UR"],
  ["Club Estrella Norte", "EN"],
  ["Leones del Sur", "LS"],
  ["Pumas de la Sierra", "PS"],
  ["Rápidos de Altura", "RA"],
  ["Cóndores FC", "CF"],
  ["Mineros Unidos", "MU"],
  ["Costeños del Pacífico", "CP"],
  ["Volcán Juniors", "VJ"],
  ["Guardianes del Lago", "GL"],
  ["Ciclón Rojo", "CR"],
  ["Fénix Central", "FC"],
  ["Orquídeas Atlético", "OA"],
  ["Jaguares del Este", "JE"],
];

const POSITIONS = ["Portero", "Defensa", "Defensa", "Defensa", "Defensa", "Mediocampista", "Mediocampista", "Mediocampista", "Delantero", "Delantero", "Delantero", "Mediocampista"];

/** Rotación de «método del círculo»: devuelve las jornadas (cada una, lista de pares [local, visita]). */
function roundRobin(ids) {
  const list = [...ids];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a !== null && b !== null) pairs.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop());
  }
  return rounds;
}

function score(rnd) {
  const g = () => {
    const x = rnd();
    return x < 0.28 ? 0 : x < 0.6 ? 1 : x < 0.85 ? 2 : x < 0.96 ? 3 : 4;
  };
  return [g(), g()];
}

/**
 * Construye un torneo de liga a una vuelta con resultados deterministas.
 * opts.finished: jornadas completas · opts.mixed: jornada con partidos en vivo / programados.
 */
function buildLeague({ id, name, status, formatLabel, teamOffset, teamCount, finished, mixed, startDate, seed, venueBase }) {
  const rnd = mulberry32(seed);
  const teams = TEAM_POOL.slice(teamOffset, teamOffset + teamCount).map(([n, abbr], i) => ({
    id: `${id}-e${i + 1}`,
    name: n,
    abbr,
    tournamentId: id,
    tone: ["dark", "gold", "info", "grey"][i % 4],
  }));
  const rounds = roundRobin(teams.map((t) => t.id));
  const matches = [];
  const [y, m, d] = startDate.split("-").map(Number);
  rounds.forEach((pairs, r) => {
    const dt = new Date(Date.UTC(y, m - 1, d + r * 7));
    const iso = dt.toISOString().slice(0, 10);
    pairs.forEach(([home, away], k) => {
      const base = { id: `${id}-p${r + 1}-${k + 1}`, tournamentId: id, round: r + 1, date: iso, home, away, venue: `${venueBase} ${(k % 3) + 1}` };
      if (r < finished) {
        const [hg, ag] = score(rnd);
        matches.push({ ...base, status: "FT", hg, ag, events: [] });
      } else if (mixed && r === finished) {
        if (k === 0) matches.push({ ...base, status: "LIVE", minute: 68, hg: 2, ag: 1, events: [] });
        else if (k === 1) {
          const [hg, ag] = score(rnd);
          matches.push({ ...base, status: "FT", hg, ag, events: [] });
        } else matches.push({ ...base, status: "SCHEDULED", time: k === 2 ? "18:00" : "20:00" });
      } else {
        matches.push({ ...base, status: "SCHEDULED", time: k % 2 ? "20:00" : "16:00" });
      }
    });
  });
  return {
    id,
    name,
    status, // en_curso | proximo | archivado
    formatLabel,
    teams,
    matches,
    totalRounds: rounds.length,
    currentRound: mixed ? finished + 1 : Math.max(finished, 1),
    startDate,
  };
}

export function buildTournaments() {
  return [
    buildLeague({
      id: "t1", name: "Liga Demo Norte", status: "en_curso", formatLabel: "Liga a una vuelta",
      teamOffset: 0, teamCount: 8, finished: 5, mixed: true, startDate: "2026-10-24", seed: 11, venueBase: "Cancha Norte",
    }),
    buildLeague({
      id: "t2", name: "Copa Demo Relámpago", status: "proximo", formatLabel: "Torneo relámpago",
      teamOffset: 8, teamCount: 6, finished: 0, mixed: false, startDate: "2026-12-12", seed: 22, venueBase: "Complejo Central",
    }),
    buildLeague({
      id: "t3", name: "Liga Demo Sur", status: "en_curso", formatLabel: "Liga a una vuelta",
      teamOffset: 12, teamCount: 6, finished: 3, mixed: false, startDate: "2026-11-07", seed: 33, venueBase: "Cancha Sur",
    }),
    buildLeague({
      id: "t4", name: "Torneo Demo 2025", status: "archivado", formatLabel: "Liga a una vuelta",
      teamOffset: 14, teamCount: 6, finished: 5, mixed: false, startDate: "2025-08-02", seed: 44, venueBase: "Estadio Demo",
    }),
  ];
}

/** Torneo «borrador» creado desde el panel simulado (solo en memoria). */
export function buildDraftTournament({ id, name, formatLabel, count }) {
  const n = Math.min(Math.max(Number(count) || 8, 4), TEAM_POOL.length);
  return buildLeague({
    id, name, status: "proximo", formatLabel, teamOffset: 0, teamCount: n,
    finished: 0, mixed: false, startDate: "2027-01-16", seed: 100 + n, venueBase: "Cancha Demo",
  });
}

/** Tabla de posiciones calculada solo con partidos finalizados. Desempate: DG, GF, nombre. */
export function standings(tournament) {
  const rows = new Map(
    tournament.teams.map((t) => [t.id, { team: t, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, dg: 0, pts: 0 }]),
  );
  for (const m of tournament.matches) {
    if (m.status !== "FT") continue;
    const h = rows.get(m.home);
    const a = rows.get(m.away);
    h.pj++; a.pj++;
    h.gf += m.hg; h.gc += m.ag; a.gf += m.ag; a.gc += m.hg;
    if (m.hg > m.ag) { h.g++; h.pts += 3; a.p++; }
    else if (m.hg < m.ag) { a.g++; a.pts += 3; h.p++; }
    else { h.e++; a.e++; h.pts++; a.pts++; }
  }
  const list = [...rows.values()];
  list.forEach((r) => (r.dg = r.gf - r.gc));
  list.sort((x, y) => y.pts - x.pts || y.dg - x.dg || y.gf - x.gf || x.team.name.localeCompare(y.team.name, "es"));
  return list.map((r, i) => ({ ...r, pos: i + 1 }));
}

/** Plantilla sintética de un equipo (sin nombres de personas). */
export function squadOf(team) {
  const rnd = mulberry32([...team.id].reduce((a, c) => a + c.charCodeAt(0), 7));
  return POSITIONS.map((pos, i) => ({
    number: i === 0 ? 1 : i + 1 + (i > 8 ? 1 : 0),
    position: pos,
    pj: 3 + Math.floor(rnd() * 3),
    goals: pos === "Delantero" ? Math.floor(rnd() * 5) : pos === "Mediocampista" ? Math.floor(rnd() * 3) : pos === "Portero" ? 0 : Math.floor(rnd() * 2),
  }));
}

export function buildOrganizers() {
  return [
    { id: "o1", name: "Organizador demo A", scope: "Liga Demo Norte", twofa: true },
    { id: "o2", name: "Organizador demo B", scope: "Liga Demo Sur", twofa: true },
    { id: "o3", name: "Organizador demo C", scope: "Torneo Demo 2025 · solo consulta", twofa: true },
  ];
}

export function buildNotices() {
  return [
    { id: "a1", kind: "warn", title: "Mantenimiento simulado", text: "Aviso de ejemplo: no existe ningún sistema real detrás de este prototipo." },
    { id: "a2", kind: "info", title: "Sincronización", text: "Los eventos capturados sin conexión se envían al recuperar la señal (simulado)." },
    { id: "a3", kind: "info", title: "Datos ficticios", text: "Equipos, resultados y personas de esta demostración son inventados." },
  ];
}

/** «Hoy» de la demostración (fecha ficticia fija, sin reloj del sistema). */
export const DEMO_TODAY = "2026-11-28";
