import { expect, test } from "@playwright/test";
import { codigoDe, decodificarBase32, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";

test.describe("flujos de 5A con identidades sintéticas", () => {
  test("dueño con segundo factor: inicia sesión, verifica, ve aal2 y accede al panel; al cerrar sesión no hay retorno", async ({ page }) => {
    const u = fx.usuarios["dueno_con_mfa"]!;
    await iniciarSesion(page, "dueno_con_mfa");
    await expect(page.getByRole("heading", { name: "Segundo factor" })).toBeFocused();
    await page.getByLabel("Código de 6 dígitos").fill("000000");
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page.getByRole("alert")).toContainText("El código no es válido o ya se usó");
    await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(u.secreto_hex!, "hex")));
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeVisible();
    await expect(page.getByTestId("nivel")).toHaveText("aal2");
    await expect(page.getByTestId("correo")).toHaveText(u.correo);
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByText("Acceso permitido")).toBeVisible();
    await page.getByRole("button", { name: "Volver al perfil" }).click();
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByRole("heading", { name: "Acceso" })).toBeVisible();
    await page.goto("/#/perfil");
    await expect(page.getByRole("heading", { name: "Acceso" })).toBeVisible();   // sin sesión no hay acceso por URL
  });

  test("dueño sin factor: genera el factor de desarrollo, lo confirma y obtiene aal2", async ({ page }) => {
    await iniciarSesion(page, "dueno_sin_mfa");
    await page.getByRole("button", { name: "Generar factor de desarrollo" }).click();
    const secreto = (await page.getByTestId("secreto-dev").textContent())!.trim();
    await page.getByLabel("Código de 6 dígitos").fill(codigoDe(decodificarBase32(secreto)));
    await page.getByRole("button", { name: "Confirmar factor" }).click();
    await expect(page.getByTestId("nivel")).toHaveText("aal2");
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByText("Acceso permitido")).toBeVisible();
  });

  test("editor: entra sin segundo factor y el panel queda denegado con su motivo", async ({ page }) => {
    await iniciarSesion(page, "editor");
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeVisible();
    await expect(page.getByTestId("nivel")).toHaveText("aal1");
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await expect(page.getByText("Su cuenta no tiene un rol administrativo.")).toBeVisible();
  });

  test("organizador con factor pero sin verificar: panel denegado por garantía insuficiente", async ({ page }) => {
    await iniciarSesion(page, "organizador_con_mfa");
    await page.getByRole("button", { name: "Cerrar sesión" }).first().click();   // cierra sin verificar
    await expect(page.getByRole("heading", { name: "Acceso" })).toBeVisible();
  });

  test("credenciales inválidas: mensaje genérico; no hay opción de registro", async ({ page }) => {
    await page.goto("/#/ingresar");
    await expect(page.getByText("No hay registro abierto: solo se accede con una invitación.")).toBeVisible();
    for (const t of ["Crear cuenta", "Registrarse", "Regístrese", "Registro de usuario"]) await expect(page.getByText(t, { exact: false })).toHaveCount(0);
    await expect(page.getByRole("link")).toHaveCount(2);                       // solo «Saltar al contenido» y el acceso público de solo lectura (5F), sin registro
    await expect(page.getByRole("link", { name: /Ver torneos publicados/ })).toHaveAttribute("href", "#/publico");
    await page.getByLabel("Correo electrónico").fill("nadie@ejemplo.invalid");
    await page.getByLabel("Contraseña").fill("incorrecta");
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("alert")).toContainText("Correo o contraseña incorrectos");
  });

  test("sesión vencida o revocada: vuelve al acceso con un mensaje claro", async ({ page }) => {
    await iniciarSesion(page, "sin_rol");
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeVisible();
    await page.route("**/rpc/acceso_panel", (r) => r.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ codigo: "token_vencido" }) }));
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByRole("heading", { name: "Acceso" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Su sesión venció");
  });
});

test.describe("estados de carga, error, sin conexión y acceso denegado", () => {
  test("carga: se anuncia con role=status mientras responde la API", async ({ page }) => {
    await iniciarSesion(page, "sin_rol");
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeVisible();
    await page.route("**/rpc/acceso_panel", async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue(); });
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Verificando acceso…" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
  });
  test("error del servidor: mensaje con «Reintentar» que recupera", async ({ page }) => {
    await iniciarSesion(page, "sin_rol");
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeVisible();
    let falla = true;
    await page.route("**/rpc/acceso_panel", (r) => (falla ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ codigo: "error_interno" }) }) : r.continue()));
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByRole("alert")).toContainText("Algo salió mal");
    falla = false;
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
  });
  test("sin conexión: se informa y se recupera al reintentar con red", async ({ page, context }) => {
    await iniciarSesion(page, "sin_rol");
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeVisible();
    await expect(page.getByTestId("correo")).toBeVisible();   // el encabezado aparece mientras el perfil aún carga: se espera a que termine antes de cortar la red
    await expect(page.getByRole("heading", { name: "Mis accesos" })).toBeVisible();   // 5C: «Mis accesos» carga aparte; si la red se corta antes, su propio error de conexión satisface la espera siguiente por la razón equivocada
    await context.setOffline(true);
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByRole("alert")).toContainText("Sin conexión");
    await context.setOffline(false);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
  });
  test("sin conexión al iniciar sesión", async ({ page, context }) => {
    await page.goto("/#/ingresar");
    await context.setOffline(true);
    await page.getByLabel("Correo electrónico").fill("a@ejemplo.invalid");
    await page.getByLabel("Contraseña").fill("x");
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("alert")).toContainText("Sin conexión");
    await context.setOffline(false);
  });
});

test.describe("teclado y foco", () => {
  test("el primer Tab llega al enlace «Saltar al contenido»; Enter envía el formulario; el foco pasa al encabezado", async ({ page }) => {
    const u = fx.usuarios["editor"]!;
    await page.goto("/#/ingresar");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Saltar al contenido" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Correo electrónico")).toBeFocused();
    await page.keyboard.type(u.correo);
    await page.keyboard.press("Tab");
    await page.keyboard.type(u.contrasena);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeFocused();
  });
  test("el indicador de foco es visible (contorno de 3 px)", async ({ page }) => {
    await page.goto("/#/ingresar");
    await page.getByLabel("Correo electrónico").focus();
    const contorno = await page.getByLabel("Correo electrónico").evaluate((e) => getComputedStyle(e).outlineWidth);
    expect(contorno).toBe("3px");
  });
});

test.describe("accesibilidad automatizada (axe-core, WCAG 2.x A/AA)", () => {
  test("acceso", async ({ page }) => { await page.goto("/#/ingresar"); await expect(page.getByRole("heading", { name: "Acceso" })).toBeVisible(); expect(await violacionesAxe(page)).toEqual([]); });
  test("acceso con error", async ({ page }) => {
    await page.goto("/#/ingresar");
    await page.getByLabel("Correo electrónico").fill("nadie@ejemplo.invalid"); await page.getByLabel("Contraseña").fill("mal");
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("alert")).toBeVisible(); expect(await violacionesAxe(page)).toEqual([]);
  });
  test("segundo factor (verificar y enrolar)", async ({ page }) => {
    await iniciarSesion(page, "dueno_sin_mfa_axe");
    await expect(page.getByRole("button", { name: "Generar factor de desarrollo" })).toBeVisible();
    expect(await violacionesAxe(page)).toEqual([]);
    await page.getByRole("button", { name: "Generar factor de desarrollo" }).click();
    await expect(page.getByTestId("secreto-dev")).toBeVisible(); expect(await violacionesAxe(page)).toEqual([]);
  });
  test("perfil, panel permitido y panel denegado", async ({ page }) => {
    const u = fx.usuarios["dueno_con_mfa_axe"]!;   // usuario propio: el segundo factor no admite repetir un código ya usado
    await iniciarSesion(page, "dueno_con_mfa_axe");
    await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(u.secreto_hex!, "hex")));
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page.getByTestId("nivel")).toHaveText("aal2"); expect(await violacionesAxe(page)).toEqual([]);
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByText("Acceso permitido")).toBeVisible(); expect(await violacionesAxe(page)).toEqual([]);
    await page.goto("/#/ingresar"); await iniciarSesion(page, "editor");
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible(); expect(await violacionesAxe(page)).toEqual([]);
  });
  test("estados de error y sin conexión", async ({ page, context }) => {
    await iniciarSesion(page, "sin_rol");
    await expect(page.getByRole("heading", { name: "Mi perfil" })).toBeVisible();
    await page.route("**/rpc/acceso_panel", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ codigo: "error_interno" }) }));
    await page.getByRole("button", { name: "Ir al panel" }).click();
    await expect(page.getByRole("alert")).toContainText("Algo salió mal"); expect(await violacionesAxe(page)).toEqual([]);
    await page.unroute("**/rpc/acceso_panel");
    await context.setOffline(true);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("alert")).toContainText("Sin conexión"); expect(await violacionesAxe(page)).toEqual([]);
    await context.setOffline(false);
  });
});
