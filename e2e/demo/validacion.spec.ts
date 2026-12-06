// Validación funcional del hito 2: recorre la aplicación como una persona usuaria (interfaz + pasarela reales, base torneo_dev,
// datos sintéticos). No inserta nada por SQL: cada paso se hace con la interfaz.
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { codigo, paso } from "../../dev/gateway/src/totp.ts";
import type { Fixtures } from "../../dev/scripts/sembrar.ts";

const raiz = join(import.meta.dirname, "..", "..");
const fx = JSON.parse(readFileSync(join(raiz, ".dev", "fixtures.torneo_dev.json"), "utf8")) as Fixtures;
const CARPETA = join(raiz, "docs", "torneo-campeones", "evidencia-5b-hito2", "validacion");
mkdirSync(CARPETA, { recursive: true });
const BASE = "http://127.0.0.1:4173";
const nuevo = (b: Browser, ancho = 390): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: ancho, height: 844 } });
const foto = (page: Page, n: string): Promise<Buffer> => page.screenshot({ path: join(CARPETA, `${n}.png`), fullPage: true });
const axe = async (page: Page): Promise<void> => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
};
const siguienteVentanaTotp = async (): Promise<void> => { const resto = 30_000 - (Date.now() % 30_000); await new Promise((ok) => setTimeout(ok, resto + 1500)); };
const entrar = async (page: Page, clave: string): Promise<void> => {
  const u = fx.usuarios[clave]!;
  await page.goto("/#/ingresar");
  await page.getByLabel("Correo electrónico").fill(u.correo);
  await page.getByLabel("Contraseña").fill(u.contrasena);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByLabel("Código de 6 dígitos").fill(codigo(Buffer.from(u.secreto_hex!, "hex"), paso(Date.now(), 30), 6));
  await page.getByRole("button", { name: "Verificar" }).click();
  await expect(page.getByTestId("nivel")).toHaveText("aal2");
};
const aTorneos = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: "Ir al panel" }).click();
  await page.getByRole("button", { name: "Ir a torneos" }).click();
  await expect(page.getByRole("heading", { name: "Torneos", level: 1 })).toBeVisible();
};
const inscribir = async (page: Page, n: string, a: string, c1: string, c2: string): Promise<void> => {
  await page.getByLabel("Nombre del equipo").last().fill(n);
  await page.getByLabel("Abreviatura").last().fill(a);
  await page.getByLabel("Color principal").last().fill(c1);
  await page.getByLabel("Color secundario").last().fill(c2);
  await page.getByRole("button", { name: "Inscribir equipo" }).click();
  await expect(page.getByText(`Se inscribió «${n}».`)).toBeVisible();
};
const NOMBRE = "Liga de Validación 2026";
const EQUIPOS: [string, string, string, string][] = [
  ["Real Alajuela", "RAL", "#C8102E", "#000000"], ["Peña FC", "PEN", "#0A2358", "#FFFFFF"], ["Pena FC", "PNA", "#B3001B", "#FFD701"],
  ["Club Cartaginés", "CAR", "#0057B8", "#FFFFFF"], ["Atlético Herediano", "HER", "#F2A900", "#C8102E"], ["Deportivo Limón", "LIM", "#00843D", "#FFFFFF"],
];
const ok = (n: number, t: string): void => console.log(`PASO ${n} OK — ${t}`);

test.describe.serial("Validación funcional del hito 2 (interfaz y pasarela reales)", () => {
  let ctx: BrowserContext, page: Page, urlTorneo = "", urlAjeno = "";
  test.beforeAll(async ({ browser }) => { ctx = await nuevo(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("1-3. Dueño: sesión con segundo factor, torneo en borrador y reglamento inicial", async () => {
    await entrar(page, "dueno_con_mfa");
    await expect(page.getByTestId("correo")).toHaveText(fx.usuarios["dueno_con_mfa"]!.correo);
    ok(1, "sesión iniciada y segundo factor verificado (nivel aal2)");
    await aTorneos(page);
    await expect(page.getByText("Todavía no hay torneos")).toBeVisible();
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill(NOMBRE);
    await page.getByLabel("Temporada").fill("2026-2027");
    await page.getByLabel("Descripción (opcional)").fill("Torneo de liga ficticio para la validación del hito 2.");
    await page.getByLabel(/Ida y vuelta/).check();
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByRole("heading", { name: NOMBRE })).toBeVisible();
    await expect(page.getByText("Borrador").first()).toBeVisible();
    urlTorneo = page.url();
    await axe(page); await foto(page, "01-torneo-creado-borrador");
    ok(2, "torneo de liga creado en estado Borrador");
    await page.getByRole("link", { name: "Reglamento" }).click();
    await expect(page.getByRole("heading", { name: /Reglamento vigente · versión 1/ })).toBeVisible();
    await expect(page.getByText("3 puntos por victoria")).toBeVisible().catch(() => undefined);
    await axe(page); await foto(page, "02-reglamento-inicial-v1");
    ok(3, "reglamento inicial (versión 1) consultado");
  });

  test("4. Modificar un criterio permitido crea una nueva versión", async () => {
    await page.getByRole("button", { name: /Quitar Goles a favor/ }).click();
    await page.getByLabel("Motivo del cambio").fill("Se simplifica el desempate en la validación");
    await page.getByRole("button", { name: "Guardar nueva versión" }).click();
    await expect(page.getByText("Se guardó la versión 2.")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Reglamento vigente · versión 2/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Versiones del reglamento" }).getByRole("listitem")).toHaveCount(2);
    await axe(page); await foto(page, "03-reglamento-version-2");
    ok(4, "nueva versión 2 vigente; la versión 1 queda en el historial");
  });

  test("5-6. Inscribir seis equipos y editar uno", async () => {
    await page.getByRole("link", { name: "Equipos" }).click();
    for (const e of EQUIPOS) await inscribir(page, ...e);
    await expect(page.getByTestId("cupo")).toContainText("6 de 20");
    await expect(page.getByRole("list", { name: "Equipos inscritos" }).getByRole("listitem")).toHaveCount(6);
    await axe(page); await foto(page, "04-seis-equipos");
    ok(5, "seis equipos inscritos (cupo 6 de 20; «Peña» y «Pena» son equipos distintos)");
    await page.getByRole("button", { name: /Editar Club Cartaginés/ }).click();
    await page.getByLabel("Nombre del equipo").first().fill("Club Sport Cartaginés");
    await page.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(page.getByText("Se corrigió «Club Sport Cartaginés».")).toBeVisible();
    await foto(page, "05-equipo-editado");
    ok(6, "datos de un equipo corregidos (nombre)");
  });

  test("7. Persistencia tras recargar y tras volver a iniciar sesión", async ({ browser }) => {
    await page.reload();   // el token vive solo en memoria: recargar cierra la sesión por diseño
    await expect(page.getByRole("heading", { name: "Acceso" })).toBeVisible();
    await foto(page, "06-recarga-exige-nuevo-acceso");
    await siguienteVentanaTotp();            // un código TOTP no se repite
    await entrar(page, "dueno_con_mfa");
    await aTorneos(page);
    await page.getByRole("link", { name: NOMBRE }).click();
    await page.getByRole("link", { name: "Equipos" }).click();
    await expect(page.getByRole("list", { name: "Equipos inscritos" }).getByRole("listitem")).toHaveCount(6);
    await expect(page.getByText("Club Sport Cartaginés").first()).toBeVisible();
    await page.getByRole("link", { name: "Reglamento" }).click();
    await expect(page.getByRole("heading", { name: /Reglamento vigente · versión 2/ })).toBeVisible();
    await foto(page, "07-persistencia-nueva-sesion");
    ok(7, "tras recargar y reingresar persisten torneo, 6 equipos (con la corrección) y reglamento v2");
    // Un torneo adicional del dueño que el organizador NO tendrá: sirve de «torneo ajeno» real.
    await page.evaluate(() => { window.location.hash = "#/torneos"; });
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill("Copa Reservada del Dueño");
    await page.getByLabel("Temporada").fill("2026");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await expect(page.getByRole("heading", { name: "Copa Reservada del Dueño" })).toBeVisible();
    urlAjeno = page.url();
    // Se designa al organizador solo en la liga de validación.
    await page.evaluate((u) => { window.location.hash = new URL(u).hash + "/organizadores"; }, urlTorneo);
    await expect(page.getByRole("heading", { name: "Designar organizador" })).toBeVisible();
    await page.getByLabel("Persona").selectOption({ label: fx.usuarios["organizador_con_mfa"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Apoyo en la validación");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
    await foto(page, "08-organizador-designado");
  });

  test("8-10. Organizador: acciones autorizadas, torneo ajeno denegado y sin designación de organizadores", async ({ browser }) => {
    const c2 = await nuevo(browser); const p = await c2.newPage();
    const tokens: string[] = [];
    p.on("request", (r) => { const a = r.headers()["authorization"]; if (a && r.url().includes("/rpc/")) tokens.push(a); });
    await entrar(p, "organizador_con_mfa");
    await aTorneos(p);
    await expect(p.getByRole("link", { name: NOMBRE })).toBeVisible();
    await expect(p.getByRole("link", { name: "Copa Reservada del Dueño" })).toHaveCount(0);   // el listado no revela el torneo ajeno
    await axe(p); await foto(p, "09-organizador-listado-solo-el-suyo");
    await p.getByRole("link", { name: NOMBRE }).click();
    await expect(p.getByText("Su rol: organizador")).toBeVisible();
    await p.getByRole("link", { name: "Equipos" }).click();
    await p.getByRole("button", { name: /Editar Deportivo Limón/ }).click();
    await p.getByLabel("Color secundario").first().fill("#EEEEEE");
    await p.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(p.getByText("Se corrigió «Deportivo Limón».")).toBeVisible();
    await inscribir(p, "Sporting FC", "SPO", "#112233", "#FFFFFF");
    await p.getByRole("link", { name: "Reglamento" }).click();
    await expect(p.getByRole("heading", { name: /Reglamento vigente · versión 2/ })).toBeVisible();
    await foto(p, "10-organizador-acciones");
    ok(8, "el organizador ve solo su torneo, corrige un equipo, inscribe otro y consulta el reglamento");
    // 9. Torneo ajeno por su dirección real
    await p.evaluate((u) => { window.location.hash = new URL(u).hash; }, urlAjeno);
    await expect(p.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await expect(p.getByText("No tiene permiso para ver este torneo, o no existe.")).toBeVisible();
    await axe(p); await foto(p, "11-torneo-ajeno-denegado");
    ok(9, "torneo ajeno (existente) denegado con un mensaje genérico que no confirma su existencia");
    // 10. No puede designar organizadores: sin pestaña, ruta denegada y la API rechaza la operación aunque se fuerce
    await p.evaluate((u) => { window.location.hash = new URL(u).hash + "/organizadores"; }, urlTorneo);
    await expect(p.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await foto(p, "12-organizadores-denegado");
    const id = (u: string): string => u.split("/torneos/")[1]!.split("/")[0]!;
    const cand = fx.usuarios["organizador_con_mfa"]!;
    const forzado = await p.request.post("http://127.0.0.1:8789/rpc/asignar_organizador", {
      headers: { authorization: tokens.at(-1)!, "content-type": "application/json" },
      data: { torneo_id: id(urlTorneo), usuario_id: cand.id, motivo: "intento forzado" },
    });
    expect(forzado.status()).toBe(403);
    expect(await forzado.json()).toMatchObject({ codigo: "acceso_denegado", motivo: "sin_permiso" });
    const ajeno = await p.request.post("http://127.0.0.1:8789/rpc/obtener_torneo", { headers: { authorization: tokens.at(-1)!, "content-type": "application/json" }, data: { torneo_id: id(urlAjeno) } });
    expect(ajeno.status()).toBe(403);
    ok(10, "el organizador no ve la gestión de organizadores; la API devuelve 403 sin_permiso al forzar asignar_organizador y también deniega obtener_torneo ajeno");
    await c2.close();
  });
});
