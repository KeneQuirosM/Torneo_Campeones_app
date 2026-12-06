// Demostración funcional de 5D con la interfaz y la pasarela reales (base torneo_dev, datos sintéticos, sin proveedores).
// Recorrido: preparar → generar (vista previa sin guardar, sorteo reproducible y orden manual) → confirmar → ajustar con advertencias →
// publicar por jornada → asignar editor → informe de localías y descansos → regenerar con consecuencias → restricción RT-14.
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { codigo, paso } from "../../dev/gateway/src/totp.ts";
import type { Fixtures } from "../../dev/scripts/sembrar.ts";
import { darRolTorneo } from "../../dev/scripts/sql-prueba.ts";

const raiz = join(import.meta.dirname, "..", "..");
const fx = JSON.parse(readFileSync(join(raiz, ".dev", "fixtures.torneo_dev.json"), "utf8")) as Fixtures;
const BD = "torneo_dev";
const CARPETA = join(raiz, "docs", "torneo-campeones", "evidencia-5d", "demostracion");
mkdirSync(CARPETA, { recursive: true });
const BASE = "http://127.0.0.1:4173";
const NOMBRE = "Liga Demostración 5D";
const EQUIPOS: [string, string][] = [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"], ["Heredia Unido", "HER"], ["Limón Sporting", "LIM"]];
const codigoDe = (secreto: Buffer): string => codigo(secreto, paso(Date.now(), 30), 6);
const iniciarSesion = async (page: Page, clave: string): Promise<void> => {
  const u = fx.usuarios[clave]!;
  await page.goto("/#/ingresar");
  await page.getByLabel("Correo electrónico").fill(u.correo);
  await page.getByLabel("Contraseña").fill(u.contrasena);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
};
const violacionesAxe = async (page: Page): Promise<string[]> =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations.map((v) => `${v.id}: ${v.help}`);
const nuevoContexto = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const capturar = async (page: Page, nombre: string, ancho = 390): Promise<void> => {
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

test.describe.serial("Demostración 5D: dueño genera, ajusta, publica, asigna editores y regenera", () => {
  let ctx: BrowserContext, page: Page;
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("prepara un torneo con 4 equipos, un organizador y dos editores", async () => {
    await entrar(page, "dueno_demo_5d");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill(NOMBRE);
    await page.getByLabel("Temporada").fill("2026");
    await page.getByLabel("Nombre del torneo").press("Enter");
    await expect(page.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await page.getByRole("link", { name: "Equipos" }).click();
    for (const [n, a] of EQUIPOS) await inscribir(page, n, a);
    await page.getByRole("link", { name: "Organizadores" }).click();
    await page.getByLabel(/Persona/).selectOption({ label: fx.usuarios["organizador_demo_5d"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Responsable del calendario");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
    await page.getByLabel(/Persona/).selectOption({ label: fx.usuarios["organizador2_demo_5d"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Segundo organizador");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/).last()).toBeVisible();
    // El alta de editores por torneo es de 5C; aquí se prepara por la vía administrativa de prueba.
    await darRolTorneo(BD, NOMBRE, fx.usuarios["editor_5d"]!.correo, "editor");
    await darRolTorneo(BD, NOMBRE, fx.usuarios["editor2_5d"]!.correo, "editor");
  });

  test("generar: la vista previa no guarda nada; el orden manual se respeta; confirmar crea el calendario", async () => {
    await page.getByRole("link", { name: "Calendario" }).click();
    await expect(page.getByRole("heading", { name: "Generar calendario" })).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "01-generar");
    await page.getByLabel("Orden manual").check();
    // El orden inicial depende de los identificadores (aleatorios): se mueve siempre el primero, que sí puede bajar.
    const filas = page.getByRole("list", { name: "Orden manual de los equipos" }).getByRole("listitem");
    const primero = (await filas.first().locator(".tc-orden__nombre").textContent())!;
    await page.getByRole("button", { name: `Bajar ${primero}` }).click();
    await expect(filas.nth(1)).toContainText(primero);
    await page.getByRole("button", { name: "Previsualizar" }).click();
    const prev = page.getByTestId("previsualizacion");
    await expect(prev.getByText("Vista previa (no guardada)")).toBeVisible();
    await expect(prev.getByText("3 jornadas · 6 partidos")).toBeVisible();
    await expect(prev.getByRole("table")).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "02-vista-previa");
    await page.getByRole("link", { name: "Equipos" }).click();          // el token vive solo en memoria: se vuelve a cargar desde la API sin recargar la página
    await expect(page.getByTestId("cupo")).toBeVisible();                   // se espera a que la otra sección se muestre: así Calendario se monta de nuevo
    await page.getByRole("link", { name: "Calendario" }).click();          // sin confirmar, no queda calendario
    await expect(page.getByRole("heading", { name: "Generar calendario" })).toBeVisible();
    await page.getByLabel("Sorteo reproducible (con semilla)").check();
    await page.getByRole("button", { name: "Previsualizar" }).click();
    const semilla = await page.getByTestId("previsualizacion").getByText(/^Semilla \d+$/).textContent();
    const lista1 = await page.getByTestId("previsualizacion").getByRole("list").first().innerText();
    await page.getByRole("button", { name: "Actualizar vista previa" }).click();    // misma semilla ⇒ mismo calendario
    await expect(page.getByTestId("previsualizacion").getByText(semilla!)).toBeVisible();
    expect(await page.getByTestId("previsualizacion").getByRole("list").first().innerText()).toBe(lista1);
    await page.getByRole("button", { name: "Confirmar calendario" }).click();
    await expect(page.getByText("Calendario confirmado.")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Calendario vigente · versión 1/ })).toBeVisible();
    await expect(page.getByTestId("sin-editor")).toContainText("6 partidos sin editor");
    await expect(page.getByRole("heading", { name: /Jornada \d/ })).toHaveCount(3);
    await sinViolaciones(page); await capturarAmbos(page, "03-calendario-confirmado");
  });

  test("ajustar con advertencia, publicar y despublicar, asignar editor", async () => {
    const p1 = page.getByTestId("partido").nth(0);
    await p1.getByRole("button", { name: "Ajustar partido" }).click();
    await p1.getByLabel("Fecha").fill("2026-06-06"); await p1.getByLabel("Hora").fill("15:00"); await p1.getByLabel("Sede").fill("Estadio Nacional");
    await p1.getByRole("button", { name: "Guardar ajuste" }).click();
    await expect(page.getByText("Ajuste guardado y auditado.")).toBeVisible();
    const q2 = page.getByTestId("partido").nth(1);
    await q2.getByRole("button", { name: "Ajustar partido" }).click();
    await q2.getByLabel("Fecha").fill("2026-06-06"); await q2.getByLabel("Hora").fill("15:00"); await q2.getByLabel("Sede").fill("Estadio Nacional");
    await q2.getByRole("button", { name: "Guardar ajuste" }).click();
    await expect(q2.getByText("Esa sede ya está ocupada a esa hora.")).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "04-advertencia-ajuste");
    await q2.getByRole("button", { name: "Confirmar a pesar de las advertencias" }).click();
    await expect(page.getByText("Ajuste guardado y auditado.")).toBeVisible();
    await expect(page.getByText("Modificado manualmente")).toHaveCount(0);   // fecha, hora y sede no alteran la estructura del calendario
    const sw = page.getByTestId("partido").nth(2);
    await sw.getByRole("button", { name: "Ajustar partido" }).click();
    await sw.getByLabel("Intercambiar localía").check();
    await sw.getByRole("button", { name: "Guardar ajuste" }).click();
    await expect(page.getByText("Modificado manualmente")).toBeVisible();      // el intercambio de localía sí la marca
    await page.getByRole("button", { name: "Publicar jornada 1" }).click();
    await expect(page.getByText("Jornada 1 publicada.")).toBeVisible();
    await page.getByRole("button", { name: "Despublicar jornada 1" }).click();
    await page.getByLabel("Motivo de la despublicación").fill("Corrección de sede");
    await page.getByRole("button", { name: "Confirmar despublicación" }).click();
    await expect(page.getByText("Jornada 1 despublicada.")).toBeVisible();
    await page.getByRole("button", { name: "Publicar jornada 1" }).click();
    await expect(page.getByText("Jornada 1 publicada.")).toBeVisible();
    const r1 = page.getByTestId("partido").nth(0);
    await r1.getByLabel("Editor del partido").selectOption({ label: fx.usuarios["editor_5d"]!.correo });
    await r1.getByRole("button", { name: "Asignar editor" }).click();
    await expect(page.getByText("Editor asignado.")).toBeVisible();
    await expect(page.getByTestId("sin-editor")).toContainText("5 partidos sin editor");
    await sinViolaciones(page); await capturarAmbos(page, "05-publicada-y-editor");
  });

  test("informe de localías y descansos; regenerar exige aceptar las consecuencias y archiva el anterior", async () => {
    await expect(page.getByRole("heading", { name: "Informe de localías y descansos" })).toBeVisible();
    await expect(page.getByTestId("informe").last().getByRole("row")).toHaveCount(5);
    await capturarAmbos(page, "06-informe");
    await page.getByRole("button", { name: "Regenerar calendario" }).click();
    await expect(page.getByText("Consecuencias de regenerar")).toBeVisible();
    await expect(page.getByText(/1 jornadas publicadas dejarán de ser visibles/)).toBeVisible();
    await page.getByLabel("Sorteo reproducible (con semilla)").check();
    await page.getByRole("button", { name: "Previsualizar" }).click();
    await expect(page.getByRole("button", { name: "Confirmar regeneración" })).toBeDisabled();
    await page.getByLabel("Acepto las consecuencias de regenerar").check();
    await page.getByLabel("Motivo de la regeneración").fill("Cambio de orden acordado");
    await sinViolaciones(page); await capturarAmbos(page, "07-regenerar");
    await page.getByRole("button", { name: "Confirmar regeneración" }).click();
    await expect(page.getByText("Calendario regenerado. El anterior quedó archivado.")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Calendario vigente · versión 2/ })).toBeVisible();
    await expect(page.getByTestId("sin-editor")).toContainText("6 partidos sin editor");
  });
});

test.describe.serial("Demostración 5D: RT-14 — el organizador que es delegado de un equipo no ejecuta operaciones restringidas", () => {
  let ctx: BrowserContext, page: Page;
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });
  test("ve el aviso de conflicto, no puede regenerar ni ajustar partidos propios, pero sí consultar y publicar", async () => {
    await darRolTorneo(BD, NOMBRE, fx.usuarios["organizador2_demo_5d"]!.correo, "delegado", EQUIPOS[0]![0]);
    await entrar(page, "organizador2_demo_5d");
    await page.getByRole("link", { name: NOMBRE }).click();
    await page.getByRole("link", { name: "Calendario" }).click();
    await expect(page.getByText("Conflicto de interés (RT-14)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Regenerar calendario" })).toBeDisabled();
    const propios = page.getByTestId("partido").filter({ hasText: "Real Alajuela" });
    await expect(propios).toHaveCount(3);
    await expect(propios.first().getByRole("button", { name: "Ajustar partido" })).toHaveCount(0);
    await expect(propios.first().getByText(/solo lectura/)).toBeVisible();
    const ajeno = page.getByTestId("partido").filter({ hasNotText: "Real Alajuela" }).first();
    await expect(ajeno.getByRole("button", { name: "Ajustar partido" })).toBeVisible();
    await page.getByRole("button", { name: "Publicar jornada 2" }).click();
    await expect(page.getByText("Jornada 2 publicada.")).toBeVisible();
    await sinViolaciones(page); await capturarAmbos(page, "08-conflicto-rt14");
  });
});
