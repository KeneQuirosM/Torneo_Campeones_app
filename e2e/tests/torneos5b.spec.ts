import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";

// Flujo completo de 5B con identidades sintéticas, desde la interfaz real. Cada rol usa su propio usuario y una sola sesión
// (el segundo factor no admite repetir un código ya usado y el token vive solo en memoria).
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5b-hito2");
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const nuevoContexto = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const capturar = async (page: Page, nombre: string, ancho = 390): Promise<void> => {
  if (process.env["E2E_CAPTURAS"] !== "1") return;
  mkdirSync(CARPETA, { recursive: true });
  await page.setViewportSize({ width: ancho, height: 900 });
  await page.screenshot({ path: join(CARPETA, `${nombre}.png`), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
};
const entrar = async (page: Page, clave: string): Promise<void> => {
  const u = fx.usuarios[clave]!;
  await iniciarSesion(page, clave);
  await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(u.secreto_hex!, "hex")));
  await page.getByRole("button", { name: "Verificar" }).click();
  await expect(page.getByTestId("nivel")).toHaveText("aal2");
};
const aTorneos = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: "Ir al panel" }).click();
  await expect(page.getByText("Acceso permitido")).toBeVisible();
  await page.getByRole("button", { name: "Ir a torneos" }).click();
  await expect(page.getByRole("heading", { name: "Torneos", level: 1 })).toBeVisible();
};
const sinViolaciones = async (page: Page): Promise<void> => { expect(await violacionesAxe(page)).toEqual([]); };
const inscribir = async (page: Page, nombre: string, abrev: string, c1: string, c2: string): Promise<void> => {
  await page.getByLabel("Nombre del equipo").last().fill(nombre);
  await page.getByLabel("Abreviatura").last().fill(abrev);
  await page.getByLabel("Color principal").last().fill(c1);
  await page.getByLabel("Color secundario").last().fill(c2);
  await page.getByRole("button", { name: "Inscribir equipo" }).click();
};

test.describe.serial("5B: dueño", () => {
  let ctx: BrowserContext, page: Page, urlTorneo = "";
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("lista vacía: una persona sin torneos asignados ve el estado vacío (independiente de los datos de otros archivos)", async ({ browser }) => {
    const c = await nuevoContexto(browser), p = await c.newPage();
    try {
      await entrar(p, "organizador_vacio_e2e");
      await aTorneos(p);
      await expect(p.getByText("Todavía no hay torneos")).toBeVisible();
      await sinViolaciones(p); await capturar(p, "01-listado-vacio");
    } finally { await c.close(); }
  });

  test("validación del formulario y creación de un torneo en borrador", async () => {
    await entrar(page, "dueno_e2e");
    await aTorneos(page);
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByRole("heading", { name: "Nuevo torneo" })).toBeVisible();
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByText("El nombre debe tener entre 3 y 80 caracteres.")).toBeVisible();
    await sinViolaciones(page); await capturar(page, "02-crear-torneo-con-errores");
    await page.getByLabel("Nombre del torneo").fill("Liga Nacional de Demostración");
    await page.getByLabel("Temporada").fill("2026-2028");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByText("Los dos años deben ser consecutivos (2026-2027).")).toBeVisible();
    await page.getByLabel("Temporada").fill("2026-2027");
    await page.getByLabel("Descripción (opcional)").fill("Torneo de demostración con equipos ficticios.");
    await page.getByLabel(/Ida y vuelta/).check();
    await sinViolaciones(page);
    await page.getByLabel("Nombre del torneo").press("Enter");         // se envía con el teclado
    await expect(page.getByRole("heading", { name: "Liga Nacional de Demostración" })).toBeVisible();
    await expect(page.getByText("Borrador").first()).toBeVisible();
    await expect(page.getByTestId("conteo-equipos")).toHaveText("0 de 20");
    urlTorneo = page.url();
    await sinViolaciones(page); await capturar(page, "03-ficha-del-torneo");
    await page.getByRole("link", { name: "← Todos los torneos" }).click();
    await expect(page.getByRole("link", { name: "Liga Nacional de Demostración" })).toBeVisible();
    await sinViolaciones(page); await capturar(page, "04-listado-con-torneo");
  });

  test("un torneo con el mismo nombre en la temporada se rechaza con un mensaje claro", async () => {
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill("LIGA NACIONAL DE DEMOSTRACIÓN");
    await page.getByLabel("Temporada").fill("2026-2027");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByText("Ya existe un torneo con ese nombre en esa temporada.")).toBeVisible();
    await sinViolaciones(page);
    await page.getByRole("button", { name: "Cancelar" }).click();
  });

  test("teclado: el formulario de creación se recorre con Tab en el orden esperado (el envío con Enter se prueba al crear el torneo)", async () => {
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByRole("heading", { name: "Torneos", level: 1 })).toBeFocused();   // la navegación mueve el foco al encabezado (asíncrono): se espera antes de enfocar el campo
    await page.getByLabel("Nombre del torneo").focus();
    const orden: string[] = [];
    for (let i = 0; i < 6; i++) {
      orden.push(await page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.id || e.getAttribute("name") || e.textContent || e.tagName; }));
      await page.keyboard.press("Tab");
    }
    expect(orden.slice(0, 4)).toEqual(["nombre", "temporada", "descripcion", "vueltas"]);
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("heading", { name: "Torneos", level: 1 })).toBeVisible();
  });

  test("reglamento: nueva versión con motivo y historial de versiones", async () => {
    await page.getByRole("link", { name: "Liga Nacional de Demostración" }).click();
    await page.getByRole("link", { name: "Reglamento" }).click();
    await expect(page.getByRole("heading", { name: /Reglamento vigente · versión 1/ })).toBeVisible();
    await sinViolaciones(page); await capturar(page, "05-reglamento");
    // Móvil: Subir, Bajar y Quitar quedan en una misma fila, con objetivos táctiles de al menos 44 px y foco visible
    const fila = await page.getByRole("list", { name: "Criterios activos, en orden de aplicación" }).getByRole("listitem").nth(1).getByRole("button").evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { y: Math.round(r.y), h: r.height, w: r.width }; }));
    expect(new Set(fila.map((b) => b.y)).size).toBe(1);
    expect(Math.min(...fila.map((b) => b.h))).toBeGreaterThanOrEqual(44);
    expect(Math.min(...fila.map((b) => b.w))).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: /Subir Diferencia de goles/ }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /Bajar Diferencia de goles/ })).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineWidth)).not.toBe("0px");
    await capturar(page, "05b-reglamento-controles-movil");
    await page.getByRole("button", { name: /Quitar Goles a favor/ }).click();
    await page.getByRole("button", { name: /Bajar Puntos/ }).click();
    await page.getByRole("button", { name: "Guardar nueva versión" }).click();
    await expect(page.getByText("Indique el motivo del cambio (obligatorio).")).toBeVisible();
    await page.getByLabel("Motivo del cambio").fill("Se simplifica el desempate");
    await page.getByRole("button", { name: "Guardar nueva versión" }).click();
    await expect(page.getByText("Se guardó la versión 2.")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Reglamento vigente · versión 2/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Versiones del reglamento" }).getByRole("listitem")).toHaveCount(2);
    await expect(page.getByText("Vigente", { exact: true })).toBeVisible();
    await sinViolaciones(page); await capturar(page, "06-reglamento-version-2");
  });

  test("equipos: inscripción, Peña y Pena distintos, duplicados, corrección y cupo", async () => {
    await page.getByRole("link", { name: "Equipos" }).click();
    await expect(page.getByText("Todavía no hay equipos")).toBeVisible();
    await sinViolaciones(page);
    await inscribir(page, "Peña FC", "pen", "#0a2358", "#ffffff");
    await expect(page.getByText("Se inscribió «Peña FC».")).toBeVisible();
    await inscribir(page, "Pena FC", "PNA", "#B3001B", "#FFD701");
    await expect(page.getByText("Se inscribió «Pena FC».")).toBeVisible();
    await inscribir(page, "Real Alajuela", "RAL", "#C8102E", "#000000");
    await expect(page.getByText("Se inscribió «Real Alajuela».")).toBeVisible();
    // Tras inscribir bien: se limpian nombre y abreviatura y se restablecen los colores predeterminados
    await expect(page.getByLabel("Nombre del equipo").last()).toHaveValue("");
    await expect(page.getByLabel("Abreviatura").last()).toHaveValue("");
    await expect(page.getByLabel("Color principal").last()).toHaveValue("#0A2358");
    await expect(page.getByLabel("Color secundario").last()).toHaveValue("#FFFFFF");
    await expect(page.getByTestId("cupo")).toContainText("3 de 20");
    await inscribir(page, "PEÑA fc", "XYZ", "#111111", "#EEEEEE");
    await expect(page.getByText("Ya hay un equipo con ese nombre en este torneo.")).toBeVisible();
    // Si la operación falla NO se borra lo escrito
    await expect(page.getByLabel("Nombre del equipo").last()).toHaveValue("PEÑA fc");
    await expect(page.getByLabel("Abreviatura").last()).toHaveValue("XYZ");
    await expect(page.getByLabel("Color principal").last()).toHaveValue("#111111");
    await inscribir(page, "Otro Club", "ral", "#111111", "#EEEEEE");
    await expect(page.getByText("Ya hay un equipo con esa abreviatura en este torneo.")).toBeVisible();
    await page.getByLabel("Color principal").last().fill("rojo");
    await page.getByRole("button", { name: "Inscribir equipo" }).click();
    await expect(page.getByText("Use el formato #RRGGBB, por ejemplo #0A2358.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Equipos inscritos" }).getByRole("listitem")).toHaveCount(3);
    await sinViolaciones(page); await capturar(page, "07-equipos", 390); await capturar(page, "08-equipos-escritorio", 1100);
    await page.getByRole("button", { name: /Editar Real Alajuela/ }).click();
    await page.getByLabel("Nombre del equipo").first().fill("Real Alajuela Club");
    await sinViolaciones(page);
    await page.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(page.getByText("Se corrigió «Real Alajuela Club».")).toBeVisible();
    await expect(page.getByText("Peña FC").first()).toBeVisible();
  });

  test("organizadores: designar, ver el historial y revocar con confirmación", async () => {
    await page.getByRole("link", { name: "Organizadores" }).click();
    await expect(page.getByRole("heading", { name: "Designar organizador" })).toBeVisible();
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText("Elija a la persona que será organizadora.")).toBeVisible();
    await page.getByLabel("Persona").selectOption({ label: fx.usuarios["organizador_e2e"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Apoyo en la organización");
    await sinViolaciones(page); await capturar(page, "09-organizadores-formulario");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
    await expect(page.getByRole("list", { name: "Asignaciones de organizadores" }).getByText("Activa")).toBeVisible();
    await sinViolaciones(page); await capturar(page, "10-organizador-asignado");
    // Revocación con confirmación explícita (se puede cancelar) y nueva designación para el resto del flujo
    await page.getByRole("button", { name: /Revocar a organizador/ }).click();
    await expect(page.getByRole("group", { name: /Confirmar la revocación/ })).toBeVisible();
    await expect(page.getByLabel("Motivo de la revocación")).toBeFocused();
    await sinViolaciones(page); await capturar(page, "11-confirmar-revocacion");
    await page.getByRole("button", { name: "Confirmar revocación" }).click();
    await expect(page.getByText("Indique el motivo de la revocación.")).toBeVisible();
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("group", { name: /Confirmar la revocación/ })).toHaveCount(0);
    await page.getByRole("button", { name: /Revocar a organizador/ }).click();
    await page.getByLabel("Motivo de la revocación").fill("Prueba de revocación");
    await page.getByRole("button", { name: "Confirmar revocación" }).click();
    await expect(page.getByText(/Se revocó la asignación de/)).toBeVisible();
    await expect(page.getByRole("list", { name: "Asignaciones de organizadores" }).getByText("Revocada")).toBeVisible();
    await page.getByLabel("Persona").selectOption({ label: fx.usuarios["organizador_e2e"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Se designa de nuevo");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
  });
});

test.describe.serial("5B: organizador asignado", () => {
  let ctx: BrowserContext, page: Page;
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("ve solo su torneo, administra equipos y no ve la gestión de organizadores", async () => {
    await entrar(page, "organizador_e2e");
    await aTorneos(page);
    await expect(page.getByRole("link", { name: "Liga Nacional de Demostración" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear torneo" })).toBeVisible();   // el organizador designado también crea
    await sinViolaciones(page); await capturar(page, "12-listado-organizador");
    await page.getByRole("link", { name: "Liga Nacional de Demostración" }).click();
    await expect(page.getByText("Su rol: organizador")).toBeVisible();
    await expect(page.getByRole("link", { name: "Organizadores" })).toHaveCount(0);
    await page.getByRole("link", { name: "Equipos" }).click();
    await expect(page.getByText("Peña FC").first()).toBeVisible();
    await page.getByRole("button", { name: /Editar Pena FC/ }).click();
    await page.getByLabel("Color secundario").first().fill("#FFFFFF");
    await page.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(page.getByText("Se corrigió «Pena FC».")).toBeVisible();
    await sinViolaciones(page); await capturar(page, "13-equipos-organizador");
  });

  test("al crear un torneo queda asignado solo a ese; un torneo ajeno y la ruta de organizadores se deniegan", async () => {
    await page.getByRole("link", { name: "← Todos los torneos" }).click();
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill("Copa del Organizador");
    await page.getByLabel("Temporada").fill("2026");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByRole("heading", { name: "Copa del Organizador" })).toBeVisible();
    await expect(page.getByText("Su rol: organizador")).toBeVisible();
    const propio = page.url();
    await page.evaluate(() => { window.location.hash = "#/torneos/00000000-0000-4000-8000-00000000dead"; });
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await expect(page.getByText("No tiene permiso para ver este torneo, o no existe.")).toBeVisible();
    await sinViolaciones(page); await capturar(page, "14-torneo-denegado");
    await page.evaluate((u) => { window.location.hash = new URL(u).hash + "/organizadores"; }, propio);
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await page.evaluate(() => { window.location.hash = "#/torneos/no-es-un-id"; });
    await expect(page.getByText("Página no encontrada")).toBeVisible();
  });
});

test.describe("5B: estados de carga, error y sin conexión", () => {
  test("el listado muestra carga, error con «Reintentar» y falta de conexión", async ({ page }) => {
    // Sin segundo factor no hay acceso al panel: se usa un usuario con factor propio (un solo inicio de sesión).
    const u = fx.usuarios["dueno_estados_e2e"]!;
    await iniciarSesion(page, "dueno_estados_e2e");
    await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(u.secreto_hex!, "hex")));
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page.getByTestId("nivel")).toHaveText("aal2");
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByText("Acceso permitido")).toBeVisible();
    let modo: "error" | "abortar" | "ok" = "error";
    await page.route("**/rpc/listar_torneos", async (r) => {
      await new Promise((ok) => setTimeout(ok, 600));
      if (modo === "error") await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ codigo: "error_interno" }) });
      else if (modo === "abortar") await r.abort("failed");
      else await r.continue();
    });
    await page.getByRole("button", { name: "Ir a torneos" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Cargando torneos…" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Algo salió mal");
    await sinViolaciones(page);
    modo = "abortar";
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("alert")).toContainText("Sin conexión");
    await sinViolaciones(page);
    modo = "ok";
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("link", { name: "Liga Nacional de Demostración" })).toBeVisible();
  });
});
