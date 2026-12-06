// 5D · Algoritmo del círculo (packages/domain): propiedades para n = 2…16 con 1 y 2 vueltas, determinismo con semilla, orden manual y sorteo.
import { describe, expect, it } from "vitest";
import { ALGORITMO_CALENDARIO, ErrorCalendario, generarCalendario, informeLocalias, ordenEfectivo, prng, validarEstructura } from "../../../packages/domain/src/index.ts";

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);

const REFERENCIA_4: string[] = ["1:D-A", "1:B-C", "2:B-D", "2:C-A", "3:D-C", "3:A-B"];

describe("método del círculo (RD-CAL-01)", () => {
  for (const vueltas of [1, 2] as const) {
    for (let n = 2; n <= 16; n++) {
      it(`n = ${n}, ${vueltas} vuelta(s): cada pareja una vez por vuelta, nadie dos veces por jornada, ${n % 2 ? "un descanso por equipo y vuelta" : "sin descansos"}, total correcto`, () => {
        const eq = ids(n);
        const c = generarCalendario({ equipos: eq, vueltas, modo: "manual", orden: eq });
        const porVuelta = n % 2 === 0 ? n - 1 : n;
        expect(c.jornadas).toBe(porVuelta * vueltas);
        expect(c.partidos).toHaveLength((n * (n - 1)) / 2 * vueltas);
        expect(validarEstructura(c.partidos, eq, vueltas)).toBeNull();
        const inf = informeLocalias(c.partidos, eq, c.jornadas);
        for (const e of inf) {
          expect(e.descansos).toHaveLength(n % 2 ? vueltas : 0);
          expect(e.locales + e.visitantes).toBe((n - 1) * vueltas);
          expect(Math.max(e.rachaMaxLocal, e.rachaMaxVisitante)).toBeLessThanOrEqual(vueltas === 1 ? 2 : 3);   // en 2 vueltas, la unión entre vueltas puede sumar una
        }
        if (vueltas === 2) {   // vuelta 2 = mismos cruces con la localía invertida
          const v1 = c.partidos.filter((x) => x.vuelta === 1), v2 = c.partidos.filter((x) => x.vuelta === 2);
          for (const a of v1) expect(v2.some((b) => b.local === a.visitante && b.visitante === a.local && b.jornada === a.jornada + porVuelta)).toBe(true);
        }
        // localías: en una vuelta cada equipo juega ⌊(n-1)/2⌋ o ⌈(n-1)/2⌉ de local (diferencia ≤ 1 en las fixtures; el método no lo garantiza en general: RD-CAL-09)
        if (vueltas === 1) for (const e of inf) expect(Math.abs(e.locales - e.visitantes)).toBeLessThanOrEqual(1);
      });
    }
  }
  it("rechaza cantidades fuera de 2…16, vueltas inválidas y equipos duplicados", () => {
    expect(() => generarCalendario({ equipos: ids(1), vueltas: 1, modo: "manual", orden: ids(1) })).toThrow(ErrorCalendario);
    expect(() => generarCalendario({ equipos: ids(17), vueltas: 1, modo: "manual", orden: ids(17) })).toThrow(ErrorCalendario);
    expect(() => generarCalendario({ equipos: ids(4), vueltas: 3 as 1, modo: "manual", orden: ids(4) })).toThrow(ErrorCalendario);
    expect(() => generarCalendario({ equipos: ["a", "a"], vueltas: 1, modo: "manual", orden: ["a", "a"] })).toThrow(ErrorCalendario);
  });
});

describe("orden manual y sorteo reproducible (RD-CAL-03)", () => {
  it("el orden manual debe ser una permutación exacta de los equipos", () => {
    const e = ids(4);
    expect(() => ordenEfectivo({ equipos: e, modo: "manual", orden: e.slice(1) })).toThrow();
    expect(() => ordenEfectivo({ equipos: e, modo: "manual", orden: [...e.slice(1), "00000000-0000-4000-8000-0000000000ff"] })).toThrow();
    expect(() => ordenEfectivo({ equipos: e, modo: "manual", orden: [e[0]!, e[0]!, e[1]!, e[2]!] })).toThrow();
    expect(ordenEfectivo({ equipos: e, modo: "manual", orden: [...e].reverse() })).toEqual([...e].reverse());
  });
  it("misma semilla ⇒ mismo calendario (independiente del orden de entrada); otra semilla ⇒ otro orden", () => {
    const e = ids(10);
    const a = generarCalendario({ equipos: e, vueltas: 2, modo: "sorteo", semilla: 123456789 });
    const b = generarCalendario({ equipos: [...e].reverse(), vueltas: 2, modo: "sorteo", semilla: 123456789 });
    const c = generarCalendario({ equipos: e, vueltas: 2, modo: "sorteo", semilla: 987654321 });
    expect(b).toEqual(a);
    expect(c.orden).not.toEqual(a.orden);
    expect(a.semilla).toBe(123456789);
    expect(a.algoritmo).toBe(ALGORITMO_CALENDARIO);
    expect([...a.orden].sort()).toEqual([...e].sort());
  });
  it("reproduce un calendario de referencia fijo (protege contra cambios accidentales del algoritmo)", () => {
    const c = generarCalendario({ equipos: ["A", "B", "C", "D"], vueltas: 1, modo: "manual", orden: ["A", "B", "C", "D"] });
    expect(c.partidos.map((p) => `${p.jornada}:${p.local}-${p.visitante}`)).toEqual(REFERENCIA_4);
  });
  it("semillas inválidas (negativa, decimal, fuera de 32 bits, ausente) se rechazan", () => {
    for (const s of [-1, 1.5, 2 ** 32, Number.NaN, undefined]) expect(() => generarCalendario({ equipos: ids(4), vueltas: 1, modo: "sorteo", semilla: s as number })).toThrow(ErrorCalendario);
    const r = prng(1); const x = r(), y = r();
    expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); expect(x).not.toBe(y);
  });
  it("el sorteo es una permutación uniforme razonable (cada equipo puede quedar en cada posición)", () => {
    const e = ids(5); const cuenta = Array.from({ length: 5 }, () => Array(5).fill(0) as number[]);
    for (let s = 0; s < 2000; s++) ordenEfectivo({ equipos: e, modo: "sorteo", semilla: s }).forEach((x, pos) => { cuenta[e.indexOf(x)]![pos]!++; });
    for (const f of cuenta) for (const v of f) expect(v).toBeGreaterThan(250);   // esperado 400
  });
});

describe("validador estructural (el mismo criterio que repite la base)", () => {
  it("detecta pareja repetida, equipo dos veces en jornada, jornada fuera de rango y total incorrecto", () => {
    const e = ids(4); const c = generarCalendario({ equipos: e, vueltas: 1, modo: "manual", orden: e });
    expect(validarEstructura(c.partidos, e, 1)).toBeNull();
    expect(validarEstructura(c.partidos.slice(1), e, 1)).toBe("total_incorrecto");
    const repetida = c.partidos.map((p, i) => (i === 0 ? { ...c.partidos[1]!, jornada: p.jornada } : p));
    expect(validarEstructura(repetida, e, 1)).not.toBeNull();
    expect(validarEstructura(c.partidos.map((p, i) => (i === 0 ? { ...p, jornada: 99 } : p)), e, 1)).toBe("jornada_fuera_de_rango");
    const dos = c.partidos.map((p, i) => (i === 0 ? { ...p, jornada: c.partidos[2]!.jornada } : p));
    expect(validarEstructura(dos, e, 1)).not.toBeNull();
  });
});
