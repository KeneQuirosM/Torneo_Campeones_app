// 5D · Reglas deportivas PURAS del calendario de liga (D4-03, híbrido acotado): método del círculo (RD-CAL-01), orden manual o sorteo
// reproducible con semilla (RD-CAL-03) e informe de localías y descansos (RD-CAL-09). No accede a datos ni a la red.
// El navegador NUNCA es la autoridad: la ejecución que se persiste ocurre en el entorno controlado del servidor, y PostgreSQL valida
// cada propiedad estructural y los permisos antes de confirmar. Misma entrada + misma semilla ⇒ mismo calendario (determinista).

export const ALGORITMO_CALENDARIO = "circulo-v1";
export const MIN_EQUIPOS = 2;
export const MAX_EQUIPOS = 16;
export type ModoOrden = "manual" | "sorteo";

export interface ParametrosCalendario {
  /** Identificadores de las inscripciones (cualquier orden de entrada; el orden efectivo lo fija `modo`). */
  equipos: readonly string[];
  vueltas: 1 | 2;
  modo: ModoOrden;
  /** Solo `manual`: permutación exacta de `equipos` (primero = posición 1). */
  orden?: readonly string[];
  /** Solo `sorteo`: entero sin signo de 32 bits. */
  semilla?: number;
}
export interface PartidoGenerado { jornada: number; vuelta: 1 | 2; local: string; visitante: string }
export interface CalendarioGenerado {
  algoritmo: string;
  modo: ModoOrden;
  semilla: number | null;
  orden: string[];
  vueltas: 1 | 2;
  jornadas: number;
  partidos: PartidoGenerado[];
}
export interface InformeEquipo {
  equipo: string; locales: number; visitantes: number; rachaMaxLocal: number; rachaMaxVisitante: number; descansos: number[];
}

export class ErrorCalendario extends Error {
  readonly codigo: string;
  constructor(codigo: string) { super(codigo); this.codigo = codigo; }
}

/** Generador pseudoaleatorio determinista de 32 bits (mulberry32). Solo para el sorteo reproducible; no es criptográfico. */
export function prng(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const semillaValida = (s: unknown): s is number => typeof s === "number" && Number.isInteger(s) && s >= 0 && s <= 0xffffffff;

/** Orden efectivo: manual (permutación validada) o sorteo (Fisher–Yates sobre la base canónica = identificadores ordenados). */
export function ordenEfectivo(p: Pick<ParametrosCalendario, "equipos" | "modo" | "orden" | "semilla">): string[] {
  const base = [...p.equipos];
  if (new Set(base).size !== base.length) throw new ErrorCalendario("equipos_duplicados");
  if (base.length < MIN_EQUIPOS || base.length > MAX_EQUIPOS) throw new ErrorCalendario("cantidad_equipos_invalida");
  if (p.modo === "manual") {
    const o = p.orden;
    if (!o || o.length !== base.length || new Set(o).size !== o.length || !o.every((x) => base.includes(x))) throw new ErrorCalendario("orden_invalido");
    return [...o];
  }
  if (!semillaValida(p.semilla)) throw new ErrorCalendario("semilla_invalida");
  const a = base.sort();                       // base canónica independiente del orden de entrada
  const rnd = prng(p.semilla);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Método del círculo. Con n impar se añade un «descanso» (equipo fantasma); cada equipo descansa una jornada por vuelta. */
export function generarCalendario(p: ParametrosCalendario): CalendarioGenerado {
  if (p.vueltas !== 1 && p.vueltas !== 2) throw new ErrorCalendario("vueltas_invalidas");
  const orden = ordenEfectivo(p);
  const n = orden.length;
  // Construcción canónica del círculo: c = m − 1 equipos giran y el último (fijo) juega contra el que ocupa la posición r.
  // Con n impar el equipo fijo es el «descanso» (índice n): quien le toca descansa esa jornada.
  const m = n % 2 === 0 ? n : n + 1;
  const c = m - 1;
  const porRonda: Array<Array<[number, number]>> = [];
  for (let r = 0; r < c; r++) {
    const pares: Array<[number, number]> = [[r % 2 === 0 ? c : r, r % 2 === 0 ? r : c]];     // [local, visitante]
    for (let k = 1; k < m / 2; k++) {
      const a = (r + k) % c, b = (((r - k) % c) + c) % c;
      pares.push(k % 2 === 1 ? [a, b] : [b, a]);
    }
    porRonda.push(pares.filter(([x, y]) => x < n && y < n));                                // el descanso no genera partido
  }
  const partidos: PartidoGenerado[] = [];
  for (let v = 1; v <= p.vueltas; v++) {
    porRonda.forEach((pares, r) => {
      for (const [a, b] of pares) {
        const [l, vi] = v === 1 ? [a, b] : [b, a];           // vuelta 2: mismos cruces con la localía invertida
        partidos.push({ jornada: (v - 1) * porRonda.length + r + 1, vuelta: v as 1 | 2, local: orden[l]!, visitante: orden[vi]! });
      }
    });
  }
  return { algoritmo: ALGORITMO_CALENDARIO, modo: p.modo, semilla: p.modo === "sorteo" ? (p.semilla as number) : null, orden, vueltas: p.vueltas, jornadas: porRonda.length * p.vueltas, partidos };
}

/** Comprueba las propiedades estructurales de RD-CAL-01/02 (la base de datos repite estas comprobaciones de forma independiente). */
export function validarEstructura(partidos: readonly PartidoGenerado[], equipos: readonly string[], vueltas: 1 | 2): string | null {
  const n = equipos.length;
  const porVuelta = n % 2 === 0 ? n - 1 : n;
  const set = new Set(equipos);
  const pares = new Map<string, number>();
  const porJornada = new Map<string, number>();
  for (const x of partidos) {
    if (!set.has(x.local) || !set.has(x.visitante) || x.local === x.visitante) return "equipo_invalido";
    if (x.jornada < 1 || x.jornada > porVuelta * vueltas) return "jornada_fuera_de_rango";
    if (Math.ceil(x.jornada / porVuelta) !== x.vuelta) return "vuelta_incoherente";
    const k = [x.local, x.visitante].sort().join("|") + `#${x.vuelta}`;
    pares.set(k, (pares.get(k) ?? 0) + 1);
    for (const e of [x.local, x.visitante]) {
      const kk = `${x.jornada}#${e}`;
      porJornada.set(kk, (porJornada.get(kk) ?? 0) + 1);
    }
  }
  if (partidos.length !== (n * (n - 1)) / 2 * vueltas) return "total_incorrecto";
  for (const c of pares.values()) if (c !== 1) return "pareja_repetida";
  for (const c of porJornada.values()) if (c !== 1) return "equipo_dos_veces_en_jornada";
  if (pares.size !== (n * (n - 1)) / 2 * vueltas) return "pareja_faltante";
  return null;
}

/** RD-CAL-09: localías, rachas máximas y descansos por equipo (no se garantiza equilibrio perfecto; limitación del método). */
export function informeLocalias(partidos: readonly PartidoGenerado[], equipos: readonly string[], jornadas: number): InformeEquipo[] {
  return equipos.map((e) => {
    let locales = 0, visitantes = 0, rachaL = 0, rachaV = 0, actual: "L" | "V" | null = null, len = 0;
    const descansos: number[] = [];
    for (let j = 1; j <= jornadas; j++) {
      const p = partidos.find((x) => x.jornada === j && (x.local === e || x.visitante === e));
      if (!p) { descansos.push(j); actual = null; len = 0; continue; }
      const lado: "L" | "V" = p.local === e ? "L" : "V";
      if (lado === "L") locales++; else visitantes++;
      if (lado === actual) len++; else { actual = lado; len = 1; }
      if (lado === "L") rachaL = Math.max(rachaL, len); else rachaV = Math.max(rachaV, len);
    }
    return { equipo: e, locales, visitantes, rachaMaxLocal: rachaL, rachaMaxVisitante: rachaV, descansos };
  });
}
