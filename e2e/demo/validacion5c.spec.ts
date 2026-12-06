// Demostración funcional de 5C con la interfaz y la pasarela reales (base torneo_dev, datos sintéticos, invitaciones SIMULADAS).
// Recorrido: invitar → aceptar → consultar permisos → operar dentro del ámbito → revocar → verificar la denegación.
// Cada paso se hace con la interfaz; las capturas enmascaran el enlace de invitación (ningún token queda en las imágenes).
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { codigo, paso } from "../../dev/gateway/src/totp.ts";
import type { Fixtures } from "../../dev/scripts/sembrar.ts";

const raiz = join(import.meta.dirname, "..", "..");
const fx = JSON.parse(readFileSync(join(raiz, ".dev", "fixtures.torneo_dev.json"), "utf8")) as Fixtures;
const CARPETA = join(raiz, "docs", "torneo-campeones", "evidencia-5c", "demostracion");
mkdirSync(CARPETA, { recursive: true });
const BASE = "http://127.0.0.1:4173";
const nuevo = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const foto = (page: Page, n: string, ancho = 390): Promise<Buffer> =>
  page.setViewportSize({ width: ancho, height: 900 }).then(() => page.screenshot({ path: join(CARPETA, `${n}.png`), fullPage: true, mask: [page.getByTestId("enlace-invitacion")] }))
    .finally(() => page.setViewportSize({ width: 390, height: 844 }));
const axe = async (page: Page): Promise<void> => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
};
const ahoraTotp = (hex: string): string => codigo(Buffer.from(hex, "hex"), paso(Date.now(), 30), 6);
const entrarConMfa = async (page: Page, clave: string): Promise<void> => {
  const u = fx.usuarios[clave]!;
  await page.goto("/#/ingresar");
  await page.getByLabel("Correo electrónico").fill(u.correo);
  await page.getByLabel("Contraseña").fill(u.contrasena);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByLabel("Código de 6 dígitos").fill(ahoraTotp(u.secreto_hex!));
  await page.getByRole("button", { name: "Verificar" }).click();
  await expect(page.getByTestId("nivel")).toHaveText("aal2");
};
const hashDe = async (page: Page): Promise<string> => {
  const t = (await page.getByTestId("enlace-invitacion").textContent())!.trim();
  expect(t).toMatch(/#\/invitacion\/[A-Za-z0-9_-]{43}$/);
  return t.slice(t.indexOf("#"));
};
const TORNEO_A = "Liga Demostración A", TORNEO_B = "Liga Demostración B";
const CORREO_ORG = `organizador.invitado.${Date.now()}@ejemplo.invalid`;
const CLAVE_ORG = "ficticia-clave-organizador-5c";

test.describe.serial("Demostración de 5C", () => {
  let dueno: Page, org: Page, editor: Page;
  let ctxD: BrowserContext, ctxO: BrowserContext, ctxE: BrowserContext;
  let enlaceOrg = "", enlaceEditor = "";
  test.beforeAll(async ({ browser }) => { ctxD = await nuevo(browser); ctxO = await nuevo(browser); ctxE = await nuevo(browser); dueno = await ctxD.newPage(); org = await ctxO.newPage(); editor = await ctxE.newPage(); });
  test.afterAll(async () => { await ctxD.close(); await ctxO.close(); await ctxE.close(); });

  test("1. El dueño crea dos torneos (A con un equipo) y consulta quién tiene acceso", async () => {
    await entrarConMfa(dueno, "dueno_demo_5c");
    await dueno.getByRole("button", { name: "Ir al panel" }).click();
    await dueno.getByRole("button", { name: "Ir a torneos" }).click();
    for (const n of [TORNEO_A, TORNEO_B]) {
      await dueno.getByRole("button", { name: "Crear torneo" }).click();
      await dueno.getByLabel("Nombre del torneo").fill(n);
      await dueno.getByLabel("Temporada").fill("2026");
      await dueno.getByLabel("Nombre del torneo").press("Enter");
      await expect(dueno.getByRole("heading", { name: n, level: 2 })).toBeVisible();
      if (n === TORNEO_A) {
        await dueno.getByRole("link", { name: "Equipos" }).click();
        await dueno.getByLabel("Nombre del equipo").last().fill("Real Alajuela");
        await dueno.getByLabel("Abreviatura").last().fill("RAL");
        await dueno.getByRole("button", { name: "Inscribir equipo" }).click();
        await expect(dueno.getByText("Se inscribió «Real Alajuela».")).toBeVisible();
      }
      await dueno.getByRole("link", { name: "← Todos los torneos" }).click();
    }
    await foto(dueno, "01-dueno-torneos");
  });

  test("2. INVITAR: el dueño invita a una persona sin cuenta como organizadora (enlace simulado, mostrado una sola vez)", async () => {
    await dueno.evaluate(() => { window.location.hash = "#/accesos"; });
    await expect(dueno.getByRole("heading", { name: "Accesos e invitaciones", level: 1 })).toBeVisible();
    await dueno.getByLabel("Rol").selectOption("organizador");
    await dueno.getByLabel(/Correo de la persona invitada/).fill(CORREO_ORG);
    await dueno.getByRole("button", { name: "Crear invitación" }).click();
    await expect(dueno.getByText("Invitación creada")).toBeVisible();
    enlaceOrg = await hashDe(dueno);
    await axe(dueno); await foto(dueno, "02-dueno-invitacion-creada");
  });

  test("3. ACEPTAR: la persona invitada abre el enlace, crea su cuenta, enrola el segundo factor y entra", async () => {
    await org.goto("/" + enlaceOrg);
    await expect(org.getByRole("heading", { name: "Invitación", level: 1 })).toBeVisible();
    await axe(org); await foto(org, "03-invitado-abre-enlace");
    await org.getByRole("button", { name: "Soy nuevo: crear mi cuenta" }).click();
    await org.getByLabel(/Contraseña \(mínimo 12/).fill(CLAVE_ORG);
    await org.getByLabel("Repita la contraseña").fill(CLAVE_ORG);
    await org.getByRole("button", { name: "Crear cuenta y aceptar" }).click();
    await expect(org.getByText(/Su cuenta fue creada y ya tiene el rol de organizador/)).toBeVisible();
    await expect(org.getByText(/Este rol exige segundo factor/)).toBeVisible();
    await org.getByRole("button", { name: "Iniciar sesión" }).click();
    await org.getByLabel("Correo electrónico").fill(CORREO_ORG);
    await org.getByLabel("Contraseña").fill(CLAVE_ORG);
    await org.getByRole("button", { name: "Iniciar sesión" }).click();
    await org.getByRole("button", { name: "Generar factor de desarrollo" }).click();
    const secreto = (await org.getByTestId("secreto-dev").textContent())!.trim();
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, v = 0; const bytes: number[] = [];
    for (const ch of secreto) { v = (v << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((v >>> (bits - 8)) & 255); bits -= 8; } }
    await org.getByLabel("Código de 6 dígitos").fill(codigo(Buffer.from(bytes), paso(Date.now(), 30), 6));
    await org.getByRole("button", { name: "Confirmar factor" }).click();
    await expect(org.getByTestId("nivel")).toHaveText("aal2");
  });

  test("4. CONSULTAR PERMISOS: la organizadora ve su rol, pero todavía ningún torneo (no tiene torneos asignados)", async () => {
    await expect(org.getByTestId("mi-acceso")).toContainText("Organizador en toda la plataforma");
    await axe(org); await foto(org, "04-organizadora-mis-accesos");
    await org.getByRole("button", { name: "Ir al panel" }).click();
    await org.getByRole("button", { name: "Ir a torneos" }).click();
    await expect(org.getByText("Todavía no hay torneos")).toBeVisible();   // sin torneos asignados (no ve los del dueño)
    await expect(org.getByRole("button", { name: "Crear torneo" })).toBeVisible();   // un organizador puede crear sus propios torneos
  });

  test("5. El dueño la designa organizadora del torneo A (no del B)", async () => {
    await dueno.evaluate(() => { window.location.hash = "#/torneos"; });
    await dueno.getByRole("link", { name: TORNEO_A }).click();
    await dueno.getByRole("link", { name: "Organizadores" }).click();
    await dueno.getByLabel(/Persona/).selectOption({ label: CORREO_ORG });
    await dueno.getByLabel("Motivo de la designación").fill("Responsable del torneo A");
    await dueno.getByRole("button", { name: "Designar organizador" }).click();
    await expect(dueno.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
    await foto(dueno, "05-dueno-designa-organizadora");
  });

  test("6. OPERAR DENTRO DEL ÁMBITO: en el torneo A inscribe un equipo e invita a un editor; el torneo B le está vedado", async () => {
    await org.evaluate(() => { window.location.hash = "#/panel"; });
    await org.evaluate(() => { window.location.hash = "#/torneos"; });
    await expect(org.getByRole("link", { name: TORNEO_A })).toBeVisible();
    await expect(org.getByRole("link", { name: TORNEO_B })).toHaveCount(0);           // aislamiento entre torneos
    await org.getByRole("link", { name: TORNEO_A }).click();
    await org.getByRole("link", { name: "Equipos" }).click();
    await org.getByLabel("Nombre del equipo").last().fill("Peña FC");
    await org.getByLabel("Abreviatura").last().fill("PEN");
    await org.getByRole("button", { name: "Inscribir equipo" }).click();
    await expect(org.getByText("Se inscribió «Peña FC».")).toBeVisible();
    await org.getByRole("link", { name: "Accesos" }).click();
    await org.getByLabel(/Correo de la persona invitada/).fill(fx.usuarios["invitado_demo_5c"]!.correo);
    await org.getByRole("button", { name: "Crear invitación" }).click();
    await expect(org.getByText("Invitación creada")).toBeVisible();
    enlaceEditor = await hashDe(org);
    await foto(org, "06-organizadora-invita-editor");
    // Intenta invitar a un organizador: la opción ni siquiera existe, y la base lo denegaría.
    await expect(org.getByLabel("Rol").locator("option")).toHaveText(["Editor", "Delegado de equipo"]);
  });

  test("7. El editor invitado acepta con su cuenta y consulta sus permisos (sin panel ni operaciones deportivas)", async () => {
    await editor.goto("/" + enlaceEditor);
    await editor.getByRole("button", { name: "Ya tengo cuenta: iniciar sesión" }).click();
    const u = fx.usuarios["invitado_demo_5c"]!;
    await editor.getByLabel("Correo electrónico").fill(u.correo);
    await editor.getByLabel("Contraseña").fill(u.contrasena);
    await editor.getByRole("button", { name: "Iniciar sesión" }).click();
    await editor.getByRole("button", { name: "Aceptar invitación" }).click();
    await expect(editor.getByText("Invitación aceptada")).toBeVisible();
    await editor.getByRole("button", { name: "Ver mis accesos" }).click();
    await expect(editor.getByTestId("mi-acceso")).toContainText(`Editor en «${TORNEO_A}»`);
    await axe(editor); await foto(editor, "07-editor-mis-accesos");
    await editor.getByRole("button", { name: "Ir al panel" }).click();
    await expect(editor.getByText("Su cuenta no tiene un rol administrativo.")).toBeVisible();
    await foto(editor, "08-editor-sin-panel");
  });

  test("8. REVOCAR y VERIFICAR LA DENEGACIÓN: el dueño revoca a la organizadora y su sesión abierta queda sin acceso al instante", async () => {
    await dueno.evaluate(() => { window.location.hash = "#/accesos"; });
    await expect(dueno.getByRole("heading", { name: "Accesos e invitaciones", level: 1 })).toBeVisible();
    await dueno.getByRole("button", { name: /Actualizar la lista de accesos/ }).click();
    const fila = dueno.getByTestId("acceso").filter({ hasText: CORREO_ORG }).filter({ hasText: "Organizador" }).first();
    await expect(fila).toContainText("Activa");
    await fila.getByRole("button", { name: /Revocar/ }).click();
    await dueno.getByLabel("Motivo de la revocación").fill("Fin del encargo (demostración)");
    await foto(dueno, "09-dueno-confirma-revocacion");
    await dueno.getByRole("button", { name: "Confirmar revocación" }).click();
    await expect(dueno.getByText(/Se revocó el acceso de .* como organizador/)).toBeVisible();
    await foto(dueno, "10-dueno-acceso-revocado");
    // La organizadora conserva su sesión (token), pero la base ya no le reconoce autoridad.
    await org.evaluate(() => { window.location.hash = "#/panel"; });
    await expect(org.getByText("Su cuenta no tiene un rol administrativo.")).toBeVisible();
    await org.evaluate(() => { window.location.hash = "#/torneos"; });
    await expect(org.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await expect(org.getByRole("link", { name: TORNEO_A })).toHaveCount(0);
    await axe(org); await foto(org, "11-organizadora-denegada");
    // El editor invitado por ella conserva su acceso (cada concesión es independiente) hasta que alguien con autoridad lo revoque.
  });

  test("9. AUDITORÍA: el dueño ve el ciclo completo, sin enlaces ni tokens", async () => {
    await dueno.evaluate(() => { window.location.hash = "#/accesos/auditoria"; });
    const lista = dueno.getByRole("list", { name: "Eventos de auditoría" });
    for (const t of ["Invitación creada", "Invitación aceptada", "Rol concedido", "Rol revocado"]) await expect(lista).toContainText(t);
    expect(await lista.textContent()).not.toMatch(/[A-Za-z0-9_-]{43}/);
    await axe(dueno); await foto(dueno, "12-dueno-auditoria", 1100);
  });
});
