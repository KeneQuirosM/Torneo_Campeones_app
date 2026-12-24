import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo, sqlPrueba } from "../../dev/scripts/sql-prueba.ts";

// RF-ACC-07 · Una sesión abierta refleja la revocación sin que la persona haga nada. El reloj del navegador se adelanta 60 s (el objetivo).
const API = "http://127.0.0.1:8788", BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173", BD = "torneo_test_e2e";
const A = `Liga Vigilada ${randomUUID().slice(0, 6)}`, B = `Liga Vecina ${randomUUID().slice(0, 6)}`;
const llamar = async (ruta: string, token: string | null, cuerpo: unknown): Promise<any> => {
  const r = await fetch(`${API}${ruta}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${ruta} ${r.status} ${JSON.stringify(j)}`);
  return j;
};
const abrir = async (b: Browser): Promise<{ ctx: BrowserContext; page: Page }> => {
  const ctx = await b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } }), page = await ctx.newPage();
  await page.clock.install();
  return { ctx, page };
};
/** Inicia sesión y espera la primera consulta de la vigilancia, que fija el punto de partida. */
const entrar = async (page: Page, clave: string): Promise<void> => {
  const u = fx.usuarios[clave]!, primera = page.waitForResponse((r) => r.url().endsWith("/rpc/mis_accesos") && r.ok());
  await iniciarSesion(page, clave);
  if (u.mfa) { await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(u.secreto_hex!, "hex"))); await page.getByRole("button", { name: "Verificar" }).click(); }
  await expect(page.getByTestId("correo")).toHaveText(u.correo);
  await primera;
  await page.waitForLoadState("networkidle");
};
const sesentaSegundos = (page: Page): Promise<void> => page.clock.fastForward(60_000);

test.describe.serial("RF-ACC-07: la sesión abierta refleja la revocación", () => {
  let dueno = "", a = "", b = "";
  const editor = fx.usuarios["editor_e2e_vig"]!, org = fx.usuarios["organizador_e2e_vig"]!;
  test.beforeAll(async () => {
    const u = fx.usuarios["dueno_e2e_vig"]!;
    const t = (await llamar("/dev-auth/iniciar-sesion", null, { correo: u.correo, contrasena: u.contrasena })).token as string;
    dueno = (await llamar("/dev-auth/mfa/verificar", t, { codigo: codigoDe(Buffer.from(u.secreto_hex!, "hex")) })).token as string;
    const crear = async (nombre: string): Promise<string> => (await llamar("/rpc/crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre, temporada: "2026", vueltas: 1 })).resultado.torneo.id;
    a = await crear(A); b = await crear(B);
    for (const id of [a, b]) await llamar("/rpc/asignar_organizador", dueno, { torneo_id: id, usuario_id: org.id, motivo: "Apoyo" });
    for (const n of [A, B]) await darRolTorneo(BD, n, editor.correo, "editor");
  });
  const revocar = (usuario: string, rol: string, torneo: string | null) => llamar("/rpc/revocar_acceso", dueno, { usuario_id: usuario, rol, ...(torneo ? { torneo_id: torneo } : {}), motivo: "Fin de la colaboración" });

  test("editor en su perfil: aparece el aviso y la lista de accesos queda al día, sin tocar nada", async ({ browser }) => {
    const { ctx, page } = await abrir(browser);
    try {
      await entrar(page, "editor_e2e_vig");
      await expect(page.getByTestId("mi-acceso")).toHaveCount(2);
      await sesentaSegundos(page);
      await expect(page.getByText("Sus accesos cambiaron")).toHaveCount(0);          // sin cambios no hay aviso
      await revocar(editor.id, "editor", a);
      await sesentaSegundos(page);
      await expect(page.getByRole("alert").filter({ hasText: "Sus accesos cambiaron" })).toContainText(`Editor en «${A}»`);
      await expect(page.getByTestId("mi-acceso")).toHaveCount(1); await expect(page.getByTestId("mi-acceso")).toContainText(B);
      expect(await violacionesAxe(page)).toEqual([]);
      if (process.env["E2E_VER"]) await page.screenshot({ path: `${process.env["E2E_VER"]}/vigilancia.png`, fullPage: true });
      await page.getByRole("button", { name: "Entendido" }).click();
      await expect(page.getByText("Sus accesos cambiaron")).toHaveCount(0);
    } finally { await ctx.close(); }
  });

  test("organizador: perder un torneo ajeno a la pantalla avisa sin borrar lo escrito; perder el abierto lo cierra", async ({ browser }) => {
    const { ctx, page } = await abrir(browser);
    try {
      await entrar(page, "organizador_e2e_vig");
      await page.goto(`/#/torneos/${b}/accesos`);
      await page.getByLabel("Correo de la persona invitada").fill("a-medias@ejemplo.invalid");
      await revocar(org.id, "organizador", a);
      await sesentaSegundos(page);
      await expect(page.getByText("Sus accesos cambiaron")).toBeVisible();
      await expect(page.getByLabel("Correo de la persona invitada")).toHaveValue("a-medias@ejemplo.invalid");
      await revocar(org.id, "organizador", b);
      await sesentaSegundos(page);
      await expect(page.getByLabel("Correo de la persona invitada")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
      expect(await violacionesAxe(page)).toEqual([]);
    } finally { await ctx.close(); }
  });

  test("un fallo del servidor no saca a nadie; una sesión cerrada en el servidor sí, y quien captura conserva su pantalla", async ({ browser }) => {
    const uno = await abrir(browser), dos = await abrir(browser);
    try {
      await entrar(uno.page, "editor_e2e_vig"); await entrar(dos.page, "editor_e2e_vig");
      await dos.page.goto("/#/captura");
      await expect(dos.page.getByTestId("estado-preparacion")).toBeVisible();
      await uno.page.route("**/rpc/mis_accesos", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ codigo: "error_interno" }) }));
      await sesentaSegundos(uno.page);
      await expect(uno.page.getByTestId("correo")).toHaveText(editor.correo);
      await uno.page.unroute("**/rpc/mis_accesos");
      await sqlPrueba(BD, "UPDATE app.usuario SET estado = 'desactivado' WHERE id = $1", [editor.id]);
      await sesentaSegundos(uno.page); await sesentaSegundos(dos.page);
      await expect(uno.page.getByRole("alert")).toContainText("Su sesión ya no está vigente");
      await expect(dos.page.getByText("Puede seguir capturando")).toBeVisible();
      await expect(dos.page.getByTestId("estado-preparacion")).toBeVisible();
    } finally { await uno.ctx.close(); await dos.ctx.close(); }
  });
});
