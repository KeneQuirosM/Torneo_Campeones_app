// RF-ACC-07 · Detección de accesos perdidos en una sesión abierta (packages/domain), sin base de datos.
import { describe, expect, it } from "vitest";
import { accesosPerdidos, pantallaAfectada, type AccesosPropios } from "../../../packages/domain/src/index.ts";

const t = (rol: string, torneo_id: string, equipo: string | null = null, desde = "2026-01-01") => ({ rol, torneo_id, torneo: `Liga ${torneo_id}`, equipo, desde });
const a = (globales: string[], ...por_torneo: AccesosPropios["por_torneo"]): AccesosPropios => ({ globales: globales.map((rol) => ({ rol })), por_torneo });

describe("accesosPerdidos", () => {
  it("sin cambios, o solo con accesos nuevos, no hay pérdidas", () => {
    expect(accesosPerdidos(a(["dueno"], t("editor", "A")), a(["dueno"], t("editor", "A")))).toEqual([]);
    expect(accesosPerdidos(a([]), a(["organizador"], t("editor", "A")))).toEqual([]);
  });
  it("informa solo lo perdido, por rol y torneo", () => {
    expect(accesosPerdidos(a([], t("editor", "A"), t("editor", "B"), t("delegado", "A", "Uno")), a([], t("editor", "B"), t("delegado", "A", "Uno"))))
      .toEqual([{ rol: "editor", torneo_id: "A", torneo: "Liga A", equipo: null }]);
  });
  it("perder el rol global de organizador no repite sus asignaciones, pero sí conserva otras pérdidas", () => {
    expect(accesosPerdidos(a(["organizador"], t("organizador", "A"), t("editor", "B")), a([])).map((x) => `${x.rol}|${x.torneo_id}`)).toEqual(["organizador|null", "editor|B"]);
  });
  it("renombrar el equipo no es una pérdida; pasar a otro equipo sí", () => {
    expect(accesosPerdidos(a([], t("delegado", "A", "Uno")), a([], t("delegado", "A", "Uno FC")))).toEqual([]);
    expect(accesosPerdidos(a([], t("delegado", "A", "Uno")), a([], t("delegado", "A", "Dos", "2026-02-02")))).toHaveLength(1);
  });
});

describe("pantallaAfectada", () => {
  const enA = [{ rol: "organizador", torneo_id: "A", torneo: "Liga A", equipo: null }], global = [{ rol: "organizador", torneo_id: null, torneo: null, equipo: null }];
  it.each([["torneos/A/equipos", true], ["torneos/B/equipos", false], ["torneos/nuevo", false], ["torneos", true], ["panel", true], ["mis-partidos", true], ["captura", false], ["publico/A", false]])("%s → %s", (ruta, esperado) => {
    expect(pantallaAfectada(ruta, enA)).toBe(esperado);
  });
  it("una pérdida global afecta a cualquier torneo, pero nunca interrumpe la captura", () => {
    expect(pantallaAfectada("torneos/B/equipos", global)).toBe(true); expect(pantallaAfectada("torneos/nuevo", global)).toBe(true); expect(pantallaAfectada("captura", global)).toBe(false);
  });
});
