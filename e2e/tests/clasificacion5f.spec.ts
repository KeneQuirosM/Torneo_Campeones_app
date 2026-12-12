import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";

// 5F · Clasificación desde la interfaz real (identidades sintéticas): tabla V/E/D desde el marcador oficial, W.O. doble, corrección que recalcula,
// filtro por jornada, avance del torneo, estado vacío, accesibilidad (axe) y teclado.
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5f");
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const NOMBRE = "Liga Clasificación 5F";
const EQUIPOS: [string, string][] = [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"], ["Heredia Unido", "HER"]];
const nuevoContexto = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const capturar = async (page: Page, nombre: string, ancho = 390): Promise<void> => {
  if (process.env["E2E_CAPTURAS"] !== "1") return;
  mkdirSync(CARPETA, { recursive: true });
  await page.setViewportSize({ width: ancho, height: 900 });
  await page.screenshot({ path: join(CARPETA, `${nombre}-${ancho >= 1000 ? "escritorio" : "movil"}.png`), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
};
const capturarAmbos = async (page: Page, nombre: string): Promise<void> => { await capturar(page, nombre, 1280); await capturar(page, nombre, 390); };
const sinViolaciones = async (page: Page): Promise<void> => { expect(await violacionesAxe(page)).toEqual([]); };
const entrar = async (page: Page, clave: string): Promise<void> => {
  const u = fx.usuarios[clave]!;
  await iniciarSesion(page, clave);
  await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(u.secreto_hex!, "hex")));
  await page.getByRole("button", { name: "Verificar" }).click();
  await expect(page.getByTestId("nivel")).toHaveText("aal2");
  await page.getByRole("button", { name: "Ir al panel" }).click();
  await expect(page.getByText("Acceso permitido")).toBeVisible();
  await page.getByRole("button", { name: "Ir a torneos" }).click();
};
const tarjetas = (page: Page): Locator => page.getByTestId("partido-resultado");
const goles = (t: Locator, l: string, v: string): Promise<void> => t.getByLabel(/^Goles de /).first().fill(l).then(() => t.getByLabel(/^Goles de /).nth(1).fill(v));
const filas = (page: Page): Locator => page.getByTestId("fila-clasificacion");
// Celdas de una fila por posición: Pos., Equipo, PJ, G, E, P, GF, GC, DG, Pts.
const celdas = async (fila: Locator): Promise<string[]> => (await fila.locator("th, td").allTextContents()).map((x) => x.replace(/\s+/g, " ").trim());

test.describe.serial("5F · clasificación del torneo", () => {
  let ctx: BrowserContext, page: Page;
  let ganador = "", perdedor = "";
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("sin calendario muestra el estado vacío; con calendario, todos los equipos en 0 y posición compartida", async () => {
    await entrar(page, "dueno_e2e_cl5f");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill(NOMBRE);
    await page.getByLabel("Temporada").fill("2026");
    await page.getByLabel("Nombre del torneo").press("Enter");
    await expect(page.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await page.getByRole("link", { name: "Clasificación" }).click();
    await expect(page.getByText("Sin calendario")).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "01-vacio");
    await page.getByRole("link", { name: "Equipos" }).click();
    for (const [n, ab] of EQUIPOS) {
      await page.getByLabel("Nombre del equipo").last().fill(n);
      await page.getByLabel("Abreviatura").last().fill(ab);
      await page.getByRole("button", { name: "Inscribir equipo" }).click();
      await expect(page.getByText(`Se inscribió «${n}».`)).toBeVisible();
    }
    await page.getByRole("link", { name: "Calendario" }).click();
    await page.getByRole("button", { name: "Previsualizar" }).click();
    await page.getByRole("button", { name: "Confirmar calendario" }).click();
    await expect(page.getByText("Calendario confirmado.")).toBeVisible();
    await page.getByRole("link", { name: "Clasificación" }).click();
    await expect(filas(page)).toHaveCount(3);
    for (let i = 0; i < 3; i++) expect((await celdas(filas(page).nth(i))).slice(2)).toEqual(["0", "0", "0", "0", "0", "0", "0", "0"]);
    await expect(page.getByTestId("progreso-clasificacion")).toContainText("0 de 3 partidos jugados");
    await expect(page.getByText("Empate sin resolver")).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "02-inicial");
  });

  test("finalizar un partido 3–1 actualiza la tabla (V/E/D, GF/GC/DG, puntos 3/1/0)", async () => {
    await page.getByRole("link", { name: "Resultados" }).click();
    await expect(page.getByRole("heading", { name: "Resumen de partidos" })).toBeVisible();
    const t = tarjetas(page).first();
    const nom = t.locator(".tc-equipo__nombre");
    ganador = (await nom.nth(0).textContent())!; perdedor = (await nom.nth(1).textContent())!;
    await t.getByRole("button", { name: "Iniciar partido" }).click();
    await expect(page.getByText("Partido iniciado.")).toBeVisible();
    await t.getByRole("button", { name: "Finalizar" }).click();
    await goles(t, "3", "1");
    await t.getByRole("button", { name: "Revisar y finalizar" }).click();
    await t.getByTestId("resumen-finalizacion").getByRole("button", { name: "Confirmar finalización" }).click();
    await expect(page.getByText("Partido finalizado.")).toBeVisible();
    await page.getByRole("link", { name: "Clasificación" }).click();
    await expect(page.getByTestId("progreso-clasificacion")).toContainText("1 de 3 partidos jugados");
    await expect(filas(page).first()).toContainText(ganador);
    const primera = await celdas(filas(page).first());
    expect(primera[0]).toBe("1"); expect(primera[1]).toContain(ganador);
    expect(primera.slice(2)).toEqual(["1", "1", "0", "0", "3", "1", "2", "3"]);
    const fila2 = filas(page).filter({ hasText: perdedor });
    await expect.poll(async () => (await celdas(fila2)).slice(2)).toEqual(["1", "0", "0", "1", "1", "3", "-2", "0"]);
    await sinViolaciones(page); await capturarAmbos(page, "03-un-partido");
  });

  test("una corrección del resultado recalcula la tabla (empate 2–2)", async () => {
    await page.getByRole("link", { name: "Resultados" }).click();
    const t = tarjetas(page).filter({ hasText: ganador }).filter({ hasText: perdedor });
    await t.getByRole("button", { name: "Corregir resultado" }).click();
    await goles(t, "2", "2");
    await t.getByLabel("Motivo de la corrección").fill("Gol anulado tras revisar el acta");
    await t.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(page.getByText(/Resultado corregido/)).toBeVisible();
    await page.getByRole("link", { name: "Clasificación" }).click();
    await expect(filas(page)).toHaveCount(3);
    for (const n of [ganador, perdedor]) await expect.poll(async () => (await celdas(filas(page).filter({ hasText: n }))).slice(2)).toEqual(["1", "0", "1", "0", "2", "2", "0", "1"]);
  });

  test("doble W.O.: 0 puntos, sin goles, cuenta PJ y W.O.; el filtro por jornada limita el cálculo", async () => {
    await page.getByRole("link", { name: "Resultados" }).click();
    const t = tarjetas(page).filter({ hasText: "Programado" }).first();
    const nom = t.locator(".tc-equipo__nombre");
    const [x, y] = [(await nom.nth(0).textContent())!, (await nom.nth(1).textContent())!];
    await t.getByRole("button", { name: "Declarar W.O." }).click();
    await t.getByLabel("Doble W.O. (ambos ausentes)").check();
    await t.getByLabel("Motivo del W.O.").fill("Ninguno de los dos equipos llegó");
    await t.getByRole("button", { name: "Confirmar W.O." }).click();
    await expect(page.getByText("Doble W.O. declarado.")).toBeVisible();
    await page.getByRole("link", { name: "Clasificación" }).click();
    await expect(page.getByTestId("progreso-clasificacion")).toContainText("2 de 3 partidos jugados");
    for (const n of [x, y]) {
      const f = filas(page).filter({ hasText: n });
      await expect(f).toContainText("1 W.O.");
    }
    // Filtro «hasta la jornada 1»: solo cuenta el primer partido.
    await page.getByLabel("Ver hasta la jornada").selectOption({ label: "Jornada 1" });
    await expect(page.getByRole("heading", { name: "Clasificación hasta la jornada 1" })).toBeVisible();
    const pj = await Promise.all([0, 1, 2].map(async (i) => (await celdas(filas(page).nth(i)))[2]));
    expect(pj.filter((v) => v === "1")).toHaveLength(2);
    await page.getByLabel("Ver hasta la jornada").selectOption({ label: "Todas" });
    await expect(page.getByRole("heading", { name: "Clasificación", exact: true })).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "04-doble-wo");
  });

  test("teclado: el selector y la región de la tabla son alcanzables; sin desborde horizontal de la página en móvil", async () => {
    const sel = page.getByLabel("Ver hasta la jornada");
    await sel.focus(); await expect(sel).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("region", { name: /Tabla de clasificación/ })).toBeFocused();
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(desborde).toBe(false);
  });
});
