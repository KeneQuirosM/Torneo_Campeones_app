import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";

// 5F público mínimo desde la interfaz real: el organizador publica el torneo y una jornada; una persona SIN sesión consulta la lista, la clasificación y el
// calendario con resultados; lo no publicado no se ve; las correcciones se reflejan; accesibilidad (axe), teclado y 390 px sin desborde.
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5f-publico");
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const NOMBRE = "Liga Pública 5F";
const BORRADOR = "Liga Borrador 5F";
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
const sinDesborde = async (page: Page): Promise<void> => { expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false); };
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
const celdas = async (fila: Locator): Promise<string[]> => (await fila.locator("th, td").allTextContents()).map((x) => x.replace(/\s+/g, " ").trim());
const crearTorneo = async (page: Page, nombre: string): Promise<void> => {
  await page.getByRole("button", { name: "Crear torneo" }).click();
  await page.getByLabel("Nombre del torneo").fill(nombre);
  await page.getByLabel("Temporada").fill("2026");
  await page.getByLabel("Nombre del torneo").press("Enter");
  await expect(page.getByRole("heading", { name: nombre, level: 2 })).toBeVisible();
};

test.describe.serial("5F público · consulta sin sesión", () => {
  let adm: BrowserContext, admin: Page, pubCtx: BrowserContext, vis: Page;
  let urlTorneo = "", local = "", visitante = "";
  test.beforeAll(async ({ browser }) => { adm = await nuevoContexto(browser); admin = await adm.newPage(); pubCtx = await nuevoContexto(browser); vis = await pubCtx.newPage(); });
  test.afterAll(async () => { await adm.close(); await pubCtx.close(); });

  test("sin torneos publicados: estado vacío accesible, sin iniciar sesión", async () => {
    await vis.goto("/#/publico");
    await expect(vis.getByRole("heading", { name: "Torneos publicados", level: 1 })).toBeVisible();
    await expect(vis.getByText("Aún no hay torneos publicados")).toBeVisible();
    await sinViolaciones(vis); await capturarAmbos(vis, "01-lista-vacia");
  });

  test("el organizador prepara y publica el torneo y la jornada 1; un torneo en borrador sigue invisible", async () => {
    await entrar(admin, "dueno_e2e_pub5f");
    await crearTorneo(admin, BORRADOR);
    await admin.getByRole("link", { name: "← Todos los torneos" }).click();
    await crearTorneo(admin, NOMBRE);
    await admin.getByRole("link", { name: "Equipos" }).click();
    for (const [n, ab] of EQUIPOS) {
      await admin.getByLabel("Nombre del equipo").last().fill(n);
      await admin.getByLabel("Abreviatura").last().fill(ab);
      await admin.getByRole("button", { name: "Inscribir equipo" }).click();
      await expect(admin.getByText(`Se inscribió «${n}».`)).toBeVisible();
    }
    await admin.getByRole("link", { name: "Calendario" }).click();
    await admin.getByRole("button", { name: "Previsualizar" }).click();
    await admin.getByRole("button", { name: "Confirmar calendario" }).click();
    await expect(admin.getByText("Calendario confirmado.")).toBeVisible();
    // Resultado oficial en la jornada 1 y en la 2 (la 2 NO se publicará).
    await admin.getByRole("link", { name: "Resultados" }).click();
    await expect(admin.getByRole("heading", { name: "Resumen de partidos" })).toBeVisible();
    const pares: [string, string][] = [];
    for (let i = 0; i < 2; i++) {
      const nom = tarjetas(admin).nth(i).locator(".tc-equipo__nombre");
      pares.push([(await nom.nth(0).textContent())!, (await nom.nth(1).textContent())!]);
    }
    [local, visitante] = pares[0]!;
    for (const [k, g] of ([["3", "1"], ["2", "2"]] as const).entries()) {
      const t = tarjetas(admin).filter({ hasText: pares[k]![0] }).filter({ hasText: pares[k]![1] });
      await t.getByRole("button", { name: "Iniciar partido" }).click();
      await expect(admin.getByText("Partido iniciado.")).toBeVisible();
      await t.getByRole("button", { name: "Finalizar" }).click();
      await goles(t, g[0], g[1]);
      await t.getByRole("button", { name: "Revisar y finalizar" }).click();
      await t.getByTestId("resumen-finalizacion").getByRole("button", { name: "Confirmar finalización" }).click();
      await expect(t.getByTestId("estado-partido")).toHaveText("Finalizado");
    }
    await admin.getByRole("link", { name: "Calendario" }).click();
    await admin.getByRole("button", { name: "Publicar jornada 1" }).click();
    await expect(admin.getByText("Jornada 1 publicada.")).toBeVisible();
    await admin.getByRole("link", { name: "Resumen" }).click();
    await admin.getByRole("button", { name: "Publicar torneo" }).click();
    await expect(admin.getByRole("button", { name: "Despublicar torneo" })).toBeVisible();
    const href = await admin.getByTestId("enlace-publico").getAttribute("href");
    expect(href).toMatch(/^#\/publico\/[0-9a-f-]{36}$/);
    urlTorneo = `/${href}`;
    await sinViolaciones(admin); await capturarAmbos(admin, "02-publicar-torneo");
  });

  test("la persona visitante (sin sesión) ve el torneo publicado y no el borrador", async () => {
    await vis.goto("/#/publico");
    await vis.reload();
    const lista = vis.getByTestId("lista-publica");
    await expect(lista).toContainText(NOMBRE);
    await expect(lista).not.toContainText(BORRADOR);
    await expect(vis.getByRole("link", { name: NOMBRE })).toBeVisible();
    await sinViolaciones(vis); await capturarAmbos(vis, "03-lista");
  });

  test("clasificación pública: solo la jornada publicada cuenta; enlace compartible; actualizado a; reglas provisionales identificadas", async () => {
    await vis.goto(urlTorneo); await vis.reload();
    await expect(vis.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await expect(filas(vis)).toHaveCount(3);
    await expect(vis.getByTestId("avance-publico")).toContainText("1 de 1 partidos jugados");       // la jornada 2 no publicada no se cuenta ni se revela
    await expect(vis.getByTestId("actualizado")).toContainText(/Actualizado a las \d{2}:\d{2}/);
    const primera = await celdas(filas(vis).first());
    expect(primera[1]).toContain(local); expect(primera.slice(2)).toEqual(["1", "1", "0", "0", "3", "1", "2", "3"]);
    const total = (await Promise.all([0, 1, 2].map(async (i) => Number((await celdas(filas(vis).nth(i)))[2])))).reduce((a, b) => a + b, 0);
    expect(total).toBe(2);
    await expect(vis.getByTestId("reglas-provisionales")).toContainText("Reglas provisionales");
    await expect(vis.getByRole("button", { name: "Compartir enlace" })).toBeVisible();
    await sinViolaciones(vis); await sinDesborde(vis); await capturarAmbos(vis, "04-clasificacion");
  });

  test("calendario y resultados públicos: solo jornada 1, sin jugadores ni eventos", async () => {
    await vis.getByRole("link", { name: "Calendario y resultados" }).click();
    await expect(vis.getByRole("heading", { name: "Jornada 1", exact: true })).toBeVisible();
    await expect(vis.getByRole("heading", { name: "Jornada 2", exact: true })).toHaveCount(0);
    const pp = vis.getByTestId("partido-publico");
    await expect(pp).toHaveCount(1);
    await expect(pp.getByTestId("marcador-publico")).toHaveText("3 – 1");
    await expect(pp).toContainText(local); await expect(pp).toContainText(visitante);
    const texto = await vis.locator("main").innerText();
    expect(texto).not.toMatch(/ejemplo\.invalid|Jugador|Editor|@/);
    await sinViolaciones(vis); await sinDesborde(vis); await capturarAmbos(vis, "05-calendario");
  });

  test("una corrección del resultado se refleja en la consulta pública", async () => {
    await admin.getByRole("link", { name: "Resultados" }).click();
    const t = tarjetas(admin).filter({ hasText: local }).filter({ hasText: visitante });
    await t.getByRole("button", { name: "Corregir resultado" }).click();
    await goles(t, "1", "1");
    await t.getByLabel("Motivo de la corrección").fill("Gol anulado tras revisar el acta");
    await t.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(admin.getByText(/Resultado corregido/)).toBeVisible();
    await vis.goto(urlTorneo); await vis.reload();
    await expect.poll(async () => (await celdas(filas(vis).first())).slice(2)).toEqual(["1", "0", "1", "0", "1", "1", "0", "1"]);
    await vis.getByRole("link", { name: "Calendario y resultados" }).click();
    await expect(vis.getByTestId("marcador-publico")).toHaveText("1 – 1");
  });

  test("al publicar la jornada 2 aparece su resultado; al despublicar el torneo deja de ser accesible (404 indistinguible)", async () => {
    await admin.getByRole("link", { name: "Calendario" }).click();
    await admin.getByRole("button", { name: "Publicar jornada 2" }).click();
    await expect(admin.getByText("Jornada 2 publicada.")).toBeVisible();
    await vis.reload();
    await expect(vis.getByRole("heading", { name: "Jornada 2", exact: true })).toBeVisible();
    await sinViolaciones(vis); await capturarAmbos(vis, "06-dos-jornadas");
    await admin.getByRole("link", { name: "Resumen" }).click();
    await admin.getByRole("button", { name: "Despublicar torneo" }).click();
    await admin.getByLabel("Motivo de la despublicación").fill("Se corrige el nombre del torneo");
    await admin.getByRole("button", { name: "Confirmar despublicación" }).click();
    await expect(admin.getByRole("button", { name: "Publicar torneo" })).toBeVisible();
    await vis.reload();
    await expect(vis.getByText("Torneo no encontrado")).toBeVisible();
    await vis.goto("/#/publico/00000000-0000-4000-8000-000000000000"); await vis.reload();
    await expect(vis.getByText("Torneo no encontrado")).toBeVisible();
    await sinViolaciones(vis); await capturarAmbos(vis, "07-no-encontrado");
  });

  test("teclado: enlaces de la lista alcanzables; sin sesión no se accede a secciones privadas", async () => {
    await admin.getByRole("button", { name: "Publicar torneo" }).click();
    await expect(admin.getByRole("button", { name: "Despublicar torneo" })).toBeVisible();
    await vis.goto("/#/publico"); await vis.reload();
    const enlace = vis.getByRole("link", { name: NOMBRE });
    await enlace.focus(); await expect(enlace).toBeFocused();
    await vis.keyboard.press("Enter");
    await expect(vis.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await vis.goto("/#/torneos"); await vis.reload();
    await expect(vis.getByRole("heading", { name: "Acceso", level: 1 })).toBeVisible();      // lo privado sigue exigiendo sesión
  });
});
