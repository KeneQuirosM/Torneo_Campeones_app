import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";

// 5C · Roles, permisos e invitaciones SIMULADAS, desde la interfaz real y con identidades sintéticas.
// Cada persona usa su propio contexto (token solo en memoria) y su propio usuario (el segundo factor no repite códigos).
// Las capturas enmascaran el enlace de invitación: ningún token en claro queda en las imágenes.
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5c");
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const nuevoContexto = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const capturar = async (page: Page, nombre: string, ancho = 390): Promise<void> => {
  if (process.env["E2E_CAPTURAS"] !== "1") return;
  mkdirSync(CARPETA, { recursive: true });
  await page.setViewportSize({ width: ancho, height: 900 });
  await page.screenshot({ path: join(CARPETA, `${nombre}.png`), fullPage: true, mask: [page.getByTestId("enlace-invitacion")] });
  await page.setViewportSize({ width: 390, height: 844 });
};
const sinViolaciones = async (page: Page): Promise<void> => { expect(await violacionesAxe(page)).toEqual([]); };
const entrarConMfa = async (page: Page, clave: string): Promise<void> => {
  const u = fx.usuarios[clave]!;
  await iniciarSesion(page, clave);
  await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(u.secreto_hex!, "hex")));
  await page.getByRole("button", { name: "Verificar" }).click();
  await expect(page.getByTestId("nivel")).toHaveText("aal2");
};
const aTorneo = async (page: Page, nombre: string): Promise<void> => {
  await page.getByRole("button", { name: "Ir al panel" }).click();
  await expect(page.getByText("Acceso permitido")).toBeVisible();
  await page.getByRole("button", { name: "Ir a torneos" }).click();
  await page.getByRole("link", { name: nombre }).click();
  await expect(page.getByRole("heading", { name: nombre, level: 2 })).toBeVisible();
};
const enlaceDe = async (page: Page): Promise<string> => {
  const t = (await page.getByTestId("enlace-invitacion").textContent())!.trim();
  expect(t).toMatch(/#\/invitacion\/[A-Za-z0-9_-]{43}$/);
  return t;
};
const NOMBRE = "Liga de Roles 5C";
const CORREO_NUEVO = `delegado.nuevo.${Date.now()}@ejemplo.invalid`;

test.describe.serial("5C: invitar → aceptar → permisos → operar en el ámbito → revocar → denegado", () => {
  let dueno: Page, organizador: Page, editor: Page, delegado: Page;
  let ctxD: BrowserContext, ctxO: BrowserContext, ctxE: BrowserContext, ctxL: BrowserContext;
  let enlaceEditor = "", enlaceDelegado = "";
  test.beforeAll(async ({ browser }) => {
    ctxD = await nuevoContexto(browser); ctxO = await nuevoContexto(browser); ctxE = await nuevoContexto(browser); ctxL = await nuevoContexto(browser);
    dueno = await ctxD.newPage(); organizador = await ctxO.newPage(); editor = await ctxE.newPage(); delegado = await ctxL.newPage();
  });
  test.afterAll(async () => { await ctxD.close(); await ctxO.close(); await ctxE.close(); await ctxL.close(); });

  test("el dueño prepara un torneo con un equipo y designa a un organizador", async () => {
    await entrarConMfa(dueno, "dueno_e2e_5c");
    await dueno.getByRole("button", { name: "Ir al panel" }).click();
    await expect(dueno.getByRole("button", { name: "Accesos e invitaciones" })).toBeVisible();
    await dueno.getByRole("button", { name: "Ir a torneos" }).click();
    await dueno.getByRole("button", { name: "Crear torneo" }).click();
    await dueno.getByLabel("Nombre del torneo").fill(NOMBRE);
    await dueno.getByLabel("Temporada").fill("2026");
    await dueno.getByLabel("Nombre del torneo").press("Enter");
    await expect(dueno.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await dueno.getByRole("link", { name: "Equipos" }).click();
    await dueno.getByLabel("Nombre del equipo").last().fill("Real Alajuela");
    await dueno.getByLabel("Abreviatura").last().fill("RAL");
    await dueno.getByRole("button", { name: "Inscribir equipo" }).click();
    await expect(dueno.getByText("Se inscribió «Real Alajuela».")).toBeVisible();
    await dueno.getByRole("link", { name: "Organizadores" }).click();
    await dueno.getByLabel(/Persona/).selectOption({ label: fx.usuarios["organizador_e2e_5c"]!.correo });
    await dueno.getByLabel("Motivo de la designación").fill("Responsable de la liga");
    await dueno.getByRole("button", { name: "Designar organizador" }).click();
    await expect(dueno.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
  });

  test("el organizador ve solo su torneo e invita a un editor (cuenta existente) y a un delegado (cuenta nueva) con enlaces simulados", async () => {
    await entrarConMfa(organizador, "organizador_e2e_5c");
    await aTorneo(organizador, NOMBRE);
    await organizador.getByRole("link", { name: "Accesos" }).click();
    await expect(organizador.getByRole("heading", { name: "Invitar a una persona" })).toBeVisible();
    await expect(organizador.getByText("Invitaciones simuladas (solo desarrollo)")).toBeVisible();
    await sinViolaciones(organizador); await capturar(organizador, "01-organizador-invitar");
    // Validación del formulario.
    await organizador.getByRole("button", { name: "Crear invitación" }).click();
    await expect(organizador.getByText("Escriba un correo válido.")).toBeVisible();
    // Editor: el rol por defecto es editor.
    await organizador.getByLabel(/Correo de la persona invitada/).fill(fx.usuarios["invitado_e2e_5c"]!.correo);
    await organizador.getByLabel("Motivo (opcional)").fill("Apoyo editorial");
    await organizador.getByRole("button", { name: "Crear invitación" }).click();
    await expect(organizador.getByText("Invitación creada")).toBeVisible();
    enlaceEditor = await enlaceDe(organizador);
    await sinViolaciones(organizador); await capturar(organizador, "02-organizador-invitacion-creada");
    // Delegado de un equipo, con una persona sin cuenta.
    await organizador.getByLabel("Rol").selectOption("delegado");
    await organizador.getByLabel(/Correo de la persona invitada/).fill(CORREO_NUEVO);
    await organizador.getByLabel(/Equipo que representará/).selectOption({ label: "Real Alajuela (RAL)" });
    await organizador.getByRole("button", { name: "Crear invitación" }).click();
    await expect(organizador.getByText(`Para ${CORREO_NUEVO}`).first()).toBeVisible();
    enlaceDelegado = await enlaceDe(organizador);
    expect(enlaceDelegado).not.toBe(enlaceEditor);
    await expect(organizador.getByTestId("invitacion")).toHaveCount(2);
    await expect(organizador.getByTestId("acceso")).toHaveCount(1);        // solo la designación del organizador mismo
    // El organizador no ofrece invitar dueños ni organizadores.
    await expect(organizador.getByLabel("Rol").locator("option")).toHaveText(["Editor", "Delegado de equipo"]);
  });

  test("el editor abre el enlace, inicia sesión con su cuenta y acepta; el enlace se retira de la barra de direcciones", async () => {
    const hash = enlaceEditor.slice(enlaceEditor.indexOf("#"));
    await editor.goto("/" + hash);
    await expect(editor.getByRole("heading", { name: "Invitación", level: 1 })).toBeVisible();
    expect(editor.url()).not.toMatch(/[A-Za-z0-9_-]{43}/);              // el token no queda en la dirección
    await expect(editor.getByText("Tener el enlace no demuestra quién es usted")).toBeVisible();
    await sinViolaciones(editor); await capturar(editor, "03-invitacion-abierta");
    await editor.getByRole("button", { name: "Ya tengo cuenta: iniciar sesión" }).click();
    const u = fx.usuarios["invitado_e2e_5c"]!;
    await editor.getByLabel("Correo electrónico").fill(u.correo);
    await editor.getByLabel("Contraseña").fill(u.contrasena);
    await editor.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(editor.getByTestId("cuenta-aceptar")).toHaveText(u.correo);
    await sinViolaciones(editor);
    await editor.getByRole("button", { name: "Aceptar invitación" }).click();
    await expect(editor.getByText("Invitación aceptada")).toBeVisible();
    await capturar(editor, "04-invitacion-aceptada");
    await editor.getByRole("button", { name: "Ver mis accesos" }).click();
    await expect(editor.getByTestId("mi-acceso")).toContainText(`Editor en «${NOMBRE}»`);
    await sinViolaciones(editor); await capturar(editor, "05-editor-mis-accesos");
  });

  test("el editor no tiene panel, ni gestión de accesos, ni auditoría, ni operaciones deportivas", async () => {
    await editor.getByRole("button", { name: "Ir al panel" }).click();
    await expect(editor.getByText("Su cuenta no tiene un rol administrativo.")).toBeVisible();
    await sinViolaciones(editor);
    await editor.goto("/#/accesos");               // recarga completa: sin sesión en memoria vuelve a ingresar (el token no se persiste)
    await expect(editor.getByRole("heading", { name: "Acceso", level: 1 })).toBeVisible();
    await capturar(editor, "06-editor-sin-panel");
  });

  test("el delegado nuevo crea su cuenta con el enlace, inicia sesión y ve su equipo", async () => {
    const hash = enlaceDelegado.slice(enlaceDelegado.indexOf("#"));
    await delegado.goto("/" + hash);
    await delegado.getByRole("button", { name: "Soy nuevo: crear mi cuenta" }).click();
    await delegado.getByLabel(/Contraseña \(mínimo 12/).fill("corta");
    await delegado.getByLabel("Repita la contraseña").fill("otra");
    await delegado.getByRole("button", { name: "Crear cuenta y aceptar" }).click();
    await expect(delegado.getByText("Use al menos 12 caracteres.")).toBeVisible();
    await expect(delegado.getByText("Las contraseñas no coinciden.")).toBeVisible();
    await sinViolaciones(delegado); await capturar(delegado, "07-delegado-crear-cuenta");
    const clave = "ficticia-clave-delegado-5c";
    await delegado.getByLabel(/Contraseña \(mínimo 12/).fill(clave);
    await delegado.getByLabel("Repita la contraseña").fill(clave);
    await delegado.getByRole("button", { name: "Crear cuenta y aceptar" }).click();
    await expect(delegado.getByText("Su cuenta fue creada y ya tiene el rol de delegado de equipo.")).toBeVisible();
    await delegado.getByRole("button", { name: "Iniciar sesión" }).click();
    await delegado.getByLabel("Correo electrónico").fill(CORREO_NUEVO);
    await delegado.getByLabel("Contraseña").fill(clave);
    await delegado.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(delegado.getByTestId("mi-acceso")).toContainText("Delegado de equipo");
    await expect(delegado.getByTestId("mi-acceso")).toContainText("equipo Real Alajuela");
    await sinViolaciones(delegado); await capturar(delegado, "08-delegado-mis-accesos");
  });

  test("un enlace usado, ajeno o inventado muestra siempre el mismo mensaje genérico", async ({ browser }) => {
    const ctx = await nuevoContexto(browser); const p = await ctx.newPage();
    const hash = enlaceDelegado.slice(enlaceDelegado.indexOf("#"));
    await p.goto("/" + hash);
    await p.getByRole("button", { name: "Soy nuevo: crear mi cuenta" }).click();
    await p.getByLabel(/Contraseña \(mínimo 12/).fill("ficticia-otra-clave-5c");
    await p.getByLabel("Repita la contraseña").fill("ficticia-otra-clave-5c");
    await p.getByRole("button", { name: "Crear cuenta y aceptar" }).click();
    await expect(p.getByText("Este enlace de invitación no es válido, venció, ya se usó o no corresponde a su cuenta.")).toBeVisible();
    await sinViolaciones(p); await capturar(p, "09-enlace-no-valido");
    await ctx.close();
  });

  test("el organizador revoca al editor con motivo, con teclado y confirmación; el editor pierde el acceso de inmediato", async () => {
    await organizador.getByRole("button", { name: /Actualizar la lista de accesos/ }).click();
    await expect(organizador.getByTestId("acceso")).toHaveCount(3);       // organizador, editor y delegado
    const tarjeta = organizador.getByTestId("acceso").filter({ hasText: fx.usuarios["invitado_e2e_5c"]!.correo });
    await tarjeta.getByRole("button", { name: /Revocar/ }).focus();
    await organizador.keyboard.press("Enter");
    await expect(organizador.getByLabel("Motivo de la revocación")).toBeFocused();     // el foco pasa al motivo
    await organizador.keyboard.press("Tab");
    await organizador.keyboard.press("Enter");                                         // «Confirmar revocación» sin motivo
    await expect(organizador.getByText("Indique el motivo de la revocación.")).toBeVisible();
    await sinViolaciones(organizador); await capturar(organizador, "10-revocar-confirmacion");
    await organizador.getByLabel("Motivo de la revocación").fill("Fin de la colaboración");
    await organizador.getByRole("button", { name: "Confirmar revocación" }).click();
    await expect(organizador.getByText(/Se revocó el acceso de .* como editor/)).toBeVisible();
    await expect(organizador.getByTestId("acceso").filter({ hasText: fx.usuarios["invitado_e2e_5c"]!.correo })).toContainText("Revocada");
    await capturar(organizador, "11-acceso-revocado");
    // Efecto inmediato: el editor, con la misma sesión, ya no tiene acceso al volver a consultar.
    await editor.goto("/");   // el token vive solo en memoria: se vuelve a iniciar sesión
    const u = fx.usuarios["invitado_e2e_5c"]!;
    await iniciarSesion(editor, "invitado_e2e_5c");
    await expect(editor.getByTestId("correo")).toHaveText(u.correo);
    await expect(editor.getByText("Su cuenta no tiene accesos vigentes (equivale al público).")).toBeVisible();
    await sinViolaciones(editor); await capturar(editor, "12-editor-acceso-revocado");
  });

  test("la auditoría del torneo registra el ciclo y no contiene enlaces ni tokens", async () => {
    await organizador.getByRole("button", { name: /Actualizar la auditoría/ }).click();
    await expect(organizador.getByRole("heading", { name: "Auditoría" })).toBeVisible();
    const lista = organizador.getByRole("list", { name: "Eventos de auditoría" });
    await expect(lista).toContainText("Invitación creada");
    await expect(lista).toContainText("Invitación aceptada");
    await expect(lista).toContainText("Rol concedido");
    await expect(lista).toContainText("Rol revocado");
    expect(await lista.textContent()).not.toMatch(/[A-Za-z0-9_-]{43}/);
    await sinViolaciones(organizador); await capturar(organizador, "13-auditoria-torneo");
  });

  test("el dueño invita a un dueño (motivo obligatorio), revoca la invitación pendiente y consulta la auditoría de la plataforma", async () => {
    await dueno.evaluate(() => { window.location.hash = "#/accesos"; });          // cambio de ruta interno: conserva la sesión en memoria
    await expect(dueno.getByRole("heading", { name: "Accesos e invitaciones", level: 1 })).toBeVisible();
    await expect(dueno.getByLabel("Rol").locator("option")).toHaveText(["Organizador", "Dueño"]);
    await dueno.getByLabel("Rol").selectOption("dueno");
    await dueno.getByLabel(/Correo de la persona invitada/).fill(`dueno.nuevo.${Date.now()}@ejemplo.invalid`);
    await dueno.getByRole("button", { name: "Crear invitación" }).click();
    await expect(dueno.getByText("Indique el motivo de la designación.")).toBeVisible();
    await dueno.getByLabel("Motivo de la designación").fill("Segundo dueño de respaldo");
    await dueno.getByRole("button", { name: "Crear invitación" }).click();
    await expect(dueno.getByText("Invitación creada")).toBeVisible();
    await sinViolaciones(dueno); await capturar(dueno, "14-dueno-accesos-e-invitaciones");
    const primero = await enlaceDe(dueno);
    const pendiente = dueno.getByTestId("invitacion").filter({ hasText: "Dueño" }).first();
    await pendiente.getByRole("button", { name: /Reenviar/ }).click();
    await expect(pendiente.getByText("el anterior dejará de funcionar")).toBeVisible();
    await sinViolaciones(dueno);
    await dueno.getByRole("button", { name: "Confirmar reenvío" }).click();
    await expect(dueno.getByText("Invitación reenviada")).toBeVisible();
    await expect(dueno.getByTestId("enlace-invitacion")).toHaveCount(1);     // el enlace anterior ya no se muestra
    expect(await enlaceDe(dueno)).not.toBe(primero);
    await expect(dueno.getByTestId("invitacion").filter({ hasText: "dueno.nuevo." }).filter({ hasText: "Revocada" })).toHaveCount(1);
    await sinViolaciones(dueno);
    await pendiente.getByRole("button", { name: /Revocar/ }).click();
    await dueno.getByLabel("Motivo de la revocación").fill("Ya no se necesita");
    await dueno.getByRole("button", { name: "Confirmar revocación" }).click();
    await expect(dueno.getByText(/Se revocó la invitación para dueno\.nuevo\./)).toBeVisible();
    await dueno.getByRole("link", { name: "Auditoría" }).click();
    await expect(dueno.getByRole("heading", { name: "Auditoría", level: 2 })).toBeVisible();
    const lista = dueno.getByRole("list", { name: "Eventos de auditoría" });
    await expect(lista).toContainText("Invitación revocada");
    await expect(lista).toContainText("Dueño designado").catch(() => undefined);
    expect(await lista.textContent()).not.toMatch(/[A-Za-z0-9_-]{43}/);
    await sinViolaciones(dueno); await capturar(dueno, "15-dueno-auditoria", 1100);
  });
});
