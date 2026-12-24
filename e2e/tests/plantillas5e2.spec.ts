import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo } from "../../dev/scripts/sql-prueba.ts";

// 5E-2 (incremento 1) · Plantillas desde la interfaz real, con identidades sintéticas: altas, dorsal duplicado, edición, baja con historial, delegado
// limitado a su equipo, homónimo entre equipos con verificación del organizador, accesibilidad (axe) y uso con teclado.
const BD = "torneo_test_e2e";
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5e");
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const NOMBRE = "Liga Plantillas 5E2";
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
const inscribir = async (page: Page, nombre: string, abrev: string): Promise<void> => {
  await page.getByLabel("Nombre del equipo").last().fill(nombre);
  await page.getByLabel("Abreviatura").last().fill(abrev);
  await page.getByRole("button", { name: "Inscribir equipo" }).click();
  await expect(page.getByText(`Se inscribió «${nombre}».`)).toBeVisible();
};
const filaDe = (page: Page, texto: string): Locator => page.getByTestId("jugador").filter({ hasText: texto });
const equipoDe = (page: Page, nombre: string): Locator => page.getByTestId("plantilla-equipo").filter({ has: page.getByRole("heading", { name: nombre }) });
const agregar = async (t: Locator, nombre: string, apellidos: string, dorsal: string, posicion?: string, menor = false): Promise<void> => {
  await t.getByRole("button", { name: /^Agregar jugador/ }).first().click();
  await t.getByLabel("Nombre").fill(nombre);
  await t.getByLabel("Apellidos").fill(apellidos);
  await t.getByLabel(/^Dorsal/).fill(dorsal);
  if (posicion) await t.getByLabel("Posición").selectOption(posicion);
  if (menor) await t.getByLabel("Es menor de edad").check();
  await t.getByRole("button", { name: "Agregar jugador", exact: true }).click();
};

test.describe.serial("5E-2 · plantillas: dueño, delegados y verificación de homónimos", () => {
  let ctx: BrowserContext, page: Page;
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("prepara torneo, equipos, organizadores y delegados", async () => {
    await entrar(page, "dueno_e2e_5e2");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill(NOMBRE);
    await page.getByLabel("Temporada").fill("2026");
    await page.getByLabel("Nombre del torneo").press("Enter");
    await expect(page.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await page.getByRole("link", { name: "Equipos" }).click();
    for (const [n, ab] of EQUIPOS) await inscribir(page, n, ab);
    await page.getByRole("link", { name: "Organizadores" }).click();
    await page.getByLabel(/Persona/).selectOption({ label: fx.usuarios["organizador_e2e_5e2"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Responsable de plantillas");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
    await darRolTorneo(BD, NOMBRE, fx.usuarios["delegado_e2e_5e2"]!.correo, "delegado", "Real Alajuela");
    await darRolTorneo(BD, NOMBRE, fx.usuarios["delegado2_e2e_5e2"]!.correo, "delegado", "Cartago FC");
  });

  test("el dueño agrega jugadores; un dorsal repetido en el mismo equipo se rechaza con un mensaje claro", async () => {
    await page.getByRole("link", { name: "Plantillas" }).click();
    await expect(page.getByRole("heading", { name: "Real Alajuela" })).toBeVisible();
    const ral = equipoDe(page, "Real Alajuela");
    await agregar(ral, "Luis", "Vega Mora", "9", "delantero");
    await expect(page.getByText("Jugador agregado.")).toBeVisible();
    await expect(filaDe(page, "Luis Vega Mora")).toContainText("Delantero");
    await agregar(equipoDe(page, "Real Alajuela"), "Iván", "Quesada", "9");
    await expect(page.getByText("Ese dorsal ya lo usa otro jugador activo del equipo.")).toBeVisible();
    await equipoDe(page, "Real Alajuela").getByRole("button", { name: "Cancelar" }).click();
    await agregar(equipoDe(page, "Cartago FC"), "Iván", "Quesada", "9");          // el mismo dorsal en otro equipo sí se permite
    await expect(filaDe(page, "Iván Quesada")).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "20-plantillas-dueno");
  });

  test("el delegado ve y gestiona solo su equipo: alta de un menor, edición, baja con motivo; todo con teclado y sin violaciones de accesibilidad", async ({ browser }) => {
    const c = await nuevoContexto(browser); const pD = await c.newPage();
    await iniciarSesion(pD, "delegado_e2e_5e2");
    await pD.getByRole("link", { name: "Mi equipo (delegado)" }).click();
    await expect(pD.getByRole("heading", { name: "Mi equipo", level: 1 })).toBeVisible();
    await expect(pD.getByRole("heading", { name: "Real Alajuela" })).toBeVisible();
    await expect(pD.getByText("Cartago FC")).toHaveCount(0);                                 // nada de equipos ajenos
    await expect(pD.getByText("Iván Quesada")).toHaveCount(0);
    await expect(pD.getByText("Posible duplicado")).toHaveCount(0);                          // el delegado no ve el panel de verificación
    const eq = equipoDe(pD, "Real Alajuela");
    await agregar(eq, "Marco", "Solís Vega", "7", "defensa", true);
    await expect(pD.getByText("Jugador agregado.")).toBeVisible();
    await expect(filaDe(pD, "Marco Solís Vega")).toContainText("Menor (interno)");
    await sinViolaciones(pD); await capturarAmbos(pD, "21-plantilla-delegado");
    const fila = filaDe(pD, "Marco Solís Vega");
    await fila.getByRole("button", { name: /^Editar/ }).focus();
    await pD.keyboard.press("Enter");                                                          // edición completa solo con teclado
    await pD.getByLabel(/^Dorsal/).fill("8");
    await pD.getByLabel(/^Dorsal/).press("Enter");
    await expect(pD.getByText("Jugador actualizado.")).toBeVisible();
    await expect(filaDe(pD, "Marco Solís Vega")).toHaveAttribute("data-estado", "activo");
    await filaDe(pD, "Marco Solís Vega").getByRole("button", { name: /^Dar de baja/ }).click();
    await pD.getByLabel("Motivo (opcional)").fill("Se mudó de comunidad");
    await sinViolaciones(pD);
    await pD.getByRole("button", { name: "Confirmar baja" }).click();
    await expect(pD.getByText("Jugador dado de baja.")).toBeVisible();
    await expect(filaDe(pD, "Marco Solís Vega")).toHaveCount(0);
    await expect(pD.getByText("1 baja conservada")).toBeVisible();                            // la baja es lógica: el historial se conserva
    await c.close();
  });

  test("un homónimo en otro equipo queda pendiente (el delegado solo ve el estado); el organizador verifica y los acepta como personas distintas", async ({ browser }) => {
    const c = await nuevoContexto(browser); const pD = await c.newPage();
    await iniciarSesion(pD, "delegado2_e2e_5e2");
    await pD.getByRole("link", { name: "Mi equipo (delegado)" }).click();
    const eq = equipoDe(pD, "Cartago FC");
    await agregar(eq, "LUIS", "vega  mora", "11");
    await expect(pD.getByText(/Quedó pendiente de verificación/)).toBeVisible();
    await expect(filaDe(pD, "LUIS vega mora")).toContainText("Requiere verificación");
    await expect(pD.getByText("Luis Vega Mora", { exact: true })).toHaveCount(0);                              // sin datos del otro registro
    await expect(pD.getByText("Real Alajuela")).toHaveCount(0);
    await sinViolaciones(pD); await capturarAmbos(pD, "22-homonimo-delegado");
    await c.close();
    // El organizador (no delegado de ninguno de los dos equipos) resuelve.
    const co = await nuevoContexto(browser); const pO = await co.newPage();
    await entrar(pO, "organizador_e2e_5e2");
    await pO.getByRole("link", { name: NOMBRE }).click();
    await pO.getByRole("link", { name: "Plantillas" }).click();
    await expect(pO.getByRole("heading", { name: /Verificación de posibles duplicados \(1\)/ })).toBeVisible();
    const pend = pO.getByTestId("pendiente");
    await expect(pend).toContainText(/LUIS vega\s+mora/); await expect(pend).toContainText(/Luis Vega Mora/);   // ve ambos registros
    await sinViolaciones(pO); await capturarAmbos(pO, "23-verificacion-organizador");
    await pend.getByRole("button", { name: "Son personas distintas (homónimos)" }).click();
    await expect(pO.getByText(/Se aceptaron como personas distintas/)).toBeVisible();
    await expect(pO.getByTestId("pendiente")).toHaveCount(0);
    await pO.getByText("Cómo se detectan los posibles duplicados").click();                 // RD-JUG-09
    await expect(pO.getByText("La revisión de quien organiza es la garantía final")).toBeVisible();
    await expect(pO.getByTestId("jugador").filter({ hasText: /LUIS vega\s+mora/ })).toHaveAttribute("data-estado", "activo");
    await co.close();
  });
});
