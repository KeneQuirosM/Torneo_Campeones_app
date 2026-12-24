import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo } from "../../dev/scripts/sql-prueba.ts";

// 5G · PWA: manifiesto e instalación, apertura sin red, última versión pública con su hora, actualización sin perder la cola (OFF-16) e incidencias (OFF-20).
const API = "http://127.0.0.1:8788", BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const NOMBRE = `Liga PWA ${randomUUID().slice(0, 6)}`;
const SW = join(import.meta.dirname, "..", "..", "apps", "web", "dist", "sw.js");
const swOriginal = readFileSync(SW, "utf8");
const nuevoContexto = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const llamar = async (ruta: string, token: string | null, cuerpo: unknown): Promise<any> => {
  const r = await fetch(`${API}${ruta}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${ruta} ${r.status} ${JSON.stringify(j)}`);
  return j;
};
const conSw = (page: Page): Promise<void> => page.waitForFunction(() => navigator.serviceWorker.controller !== null).then(() => undefined);
const buscarVersion = async (page: Page, contenido: string): Promise<void> => {
  writeFileSync(SW, contenido);
  await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
};
const colaLocal = (page: Page): Promise<string[]> => page.evaluate(() => new Promise<string[]>((res, rej) => {
  const a = indexedDB.open("torneo-sin-conexion");
  a.onerror = () => rej(a.error);
  a.onsuccess = () => { const q = a.result.transaction("kv").objectStore("kv").get("cola"); q.onsuccess = () => { a.result.close(); res(((q.result ?? []) as { id: string; estado: string }[]).filter((o) => o.estado !== "confirmada").map((o) => o.id)); }; };
}));

test.describe.serial("5G: PWA y red débil", () => {
  let dueno = "", torneo = "", partido = "", ctx: BrowserContext, page: Page;
  test.beforeAll(async ({ browser }) => {
    ctx = await nuevoContexto(browser); page = await ctx.newPage();
    const u = fx.usuarios["dueno_e2e_5g"]!;
    const t = (await llamar("/dev-auth/iniciar-sesion", null, { correo: u.correo, contrasena: u.contrasena })).token as string;
    dueno = (await llamar("/dev-auth/mfa/verificar", t, { codigo: codigoDe(Buffer.from(u.secreto_hex!, "hex")) })).token as string;
    torneo = (await llamar("/rpc/crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: NOMBRE, temporada: "2026", vueltas: 1 })).resultado.torneo.id;
    const equipos: string[] = [];
    for (const [n, ab] of [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"]]) equipos.push((await llamar("/rpc/inscribir_equipo", dueno, { torneo_id: torneo, nombre: n, abreviatura: ab, color_principal: "#0A2358", color_secundario: "#FFFFFF" })).equipo.id);
    await llamar("/rpc/operar_jugador", dueno, { torneo_id: torneo, inscripcion_id: equipos[0], operacion: "alta", clave_idempotencia: randomUUID(), datos: { nombre: "Jug", apellidos: "Sintético", es_menor: false, dorsal: 9 } });
    await darRolTorneo("torneo_test_e2e", NOMBRE, fx.usuarios["editor_e2e_5g"]!.correo, "editor");
    await llamar("/rpc/confirmar_calendario", dueno, { torneo_id: torneo, modo: "manual", orden: equipos });
    partido = (await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo })).jornadas[0].partidos[0].id;
    await llamar("/rpc/asignar_editor", dueno, { torneo_id: torneo, partido_id: partido, editor_id: fx.usuarios["editor_e2e_5g"]!.id });
    await llamar("/rpc/publicar_torneo", dueno, { torneo_id: torneo, publicar: true });
  });
  test.afterEach(() => writeFileSync(SW, swOriginal));
  test.afterAll(async () => { await ctx.close(); });

  test("manifiesto instalable y guía de instalación accesible", async () => {
    await page.goto("/#/instalar");
    await expect(page.getByRole("heading", { name: "iPhone (Safari)" })).toBeVisible();
    const m = await page.evaluate(async () => (await fetch(document.querySelector<HTMLLinkElement>("link[rel=manifest]")!.href)).json());
    expect(m).toMatchObject({ name: "Torneo de Campeones", display: "standalone", start_url: "/", lang: "es-CR" });
    for (const i of m.icons as { src: string; sizes: string }[]) {
      const lado = await page.evaluate(async (s) => { const x = new Image(); x.src = s; await x.decode(); return `${x.naturalWidth}x${x.naturalHeight}`; }, i.src);
      expect(lado).toBe(i.sizes);
    }
    expect(await violacionesAxe(page)).toEqual([]);
  });

  test("sin red abre la aplicación y muestra la última versión pública visitada, con hora y aviso", async () => {
    await page.goto("/#/publico");
    await page.getByRole("link", { name: NOMBRE }).click();
    await expect(page.getByTestId("actualizado")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Clasificación", level: 2 })).toBeVisible();
    await conSw(page);
    await ctx.setOffline(true);
    const t0 = Date.now();
    await page.reload();
    await expect(page.getByRole("heading", { name: NOMBRE })).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(3000);                                   // RF-PWA-02
    await expect(page.getByTestId("aviso-copia")).toContainText("Puede estar desactualizada");
    await expect(page.getByTestId("actualizado")).toContainText(/Actualizado a las \d\d:\d\d/);
    expect(await violacionesAxe(page)).toEqual([]);
    await page.getByRole("link", { name: "← Torneos publicados" }).click();
    await expect(page.getByRole("link", { name: NOMBRE })).toBeVisible();          // la lista visitada también
    await page.goto(`/#/publico/${randomUUID()}`);
    await expect(page.getByText(/Sin conexión/).first()).toBeVisible();              // lo no visitado no se inventa
    await expect(page.getByTestId("aviso-copia")).toHaveCount(0);
  });

  test("el service worker solo guarda el cascarón: ninguna respuesta de la API", async () => {
    const urls = await page.evaluate(async () => { const u: string[] = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) u.push(r.url); return u; });
    expect(urls.length).toBeGreaterThan(3);
    for (const u of urls) expect(u).toMatch(new RegExp(`^${BASE}/(|assets/.+|iconos/.+|manifest\\.webmanifest)$`));
  });

  test("al volver la red se actualiza solo; si el torneo se despublica, la copia se borra del dispositivo", async () => {
    await page.goto(`/#/publico/${torneo}`);
    await expect(page.getByTestId("aviso-copia")).toBeVisible();
    await ctx.setOffline(false);
    await expect(page.getByTestId("aviso-copia")).toHaveCount(0);
    await llamar("/rpc/publicar_torneo", dueno, { torneo_id: torneo, publicar: false, motivo: "Despublicación sintética" });
    await page.reload();
    await expect(page.getByText("Torneo no encontrado")).toBeVisible();
    await ctx.setOffline(true);
    await page.reload();
    await expect(page.getByText(/Sin conexión/).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: NOMBRE })).toHaveCount(0);
    await ctx.setOffline(false);
  });

  test("actualización con 5 operaciones pendientes: se bloquea si el formato no es compatible y, si lo es, las conserva en orden", async () => {
    await iniciarSesion(page, "editor_e2e_5g");
    await page.getByRole("link", { name: "Trabajo sin conexión" }).click();
    await page.getByRole("button", { name: "Preparar este dispositivo" }).click();
    await expect(page.getByTestId("captura-partido")).toHaveCount(1);
    await ctx.route("**/rpc/sincronizar_lote", (r) => r.abort("failed"));
    await page.getByRole("button", { name: "Iniciar partido" }).click();
    for (let i = 1; i <= 2; i++) {
      await page.waitForTimeout(550);                                              // protección contra doble toque (OFF-14)
      await page.getByLabel(/^Goles de Real Alajuela/).fill(String(i));
      await page.getByRole("button", { name: "Guardar marcador" }).click();
      await expect(page.getByTestId("pendientes")).toHaveText(String(i + 1));
    }
    await page.getByRole("button", { name: "Registrar evento" }).click();
    await expect(page.getByTestId("pendientes")).toHaveText("4");
    await expect(page.getByTestId("confirmacion-local")).not.toContainText("Posible duplicado");
    await page.waitForTimeout(550);
    await page.getByRole("button", { name: "Registrar evento" }).click();         // OFF-14: advierte, pero no impide
    await expect(page.getByTestId("confirmacion-local")).toContainText("Posible duplicado");
    await expect(page.getByTestId("pendientes")).toHaveText("5");
    await expect(page.getByTestId("advertencia-local")).toBeVisible();
    const antes = await colaLocal(page);
    expect(antes).toHaveLength(5);

    await buscarVersion(page, swOriginal.replace(/const VERSION = "\w+"/, 'const VERSION = "incompatible"').replace("FORMATOS_COLA = [1]", "FORMATOS_COLA = [99]"));
    await expect(page.getByTestId("aviso-actualizacion")).toBeVisible();
    expect(await violacionesAxe(page)).toEqual([]);
    await page.getByRole("button", { name: "Actualizar ahora" }).click();
    await expect(page.getByTestId("aviso-actualizacion").getByRole("alert")).toContainText("Primero sincronice");
    await expect(page.getByTestId("pendientes")).toHaveText("5");                 // no se recargó

    await buscarVersion(page, swOriginal.replace(/const VERSION = "\w+"/, 'const VERSION = "siguiente"'));
    await expect.poll(() => page.evaluate(() => caches.keys())).toContain("torneo-cascaron-siguiente");
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).waiting !== null)).toBe(true);
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Actualizar ahora" }).click();
    await expect(page.getByRole("heading", { name: "Acceso", level: 1 })).toBeVisible();
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(["torneo-cascaron-siguiente"]);
    expect(await colaLocal(page)).toEqual(antes);
  });

  test("OFF-20: lo que el servidor rechazó aparece en el panel de quien administra, sin el contenido de la captura", async ({ browser }) => {
    await llamar("/rpc/quitar_editor", dueno, { torneo_id: torneo, partido_id: partido, motivo: "Reasignación sintética" });
    await ctx.unroute("**/rpc/sincronizar_lote");
    const pa = (await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo })).jornadas[0].partidos[0];
    const manana = new Date(Date.now() + 18 * 3600_000).toISOString().slice(0, 10);   // 24 h menos 6 h de diferencia horaria
    await llamar("/rpc/ajustar_partido", dueno, { torneo_id: torneo, partido_id: partido, version_base: pa.version, cambios: { fecha: manana, hora: "12:00" } });
    await iniciarSesion(page, "editor_e2e_5g");
    await expect(page.getByTestId("indicador-conexion")).toContainText("rechazada", { timeout: 20_000 });
    const c2 = await nuevoContexto(browser); const adm = await c2.newPage();
    try {
      await iniciarSesion(adm, "dueno2_e2e_5g");
      await adm.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(fx.usuarios["dueno2_e2e_5g"]!.secreto_hex!, "hex")));
      await adm.getByRole("button", { name: "Verificar" }).click();
      await expect(adm.getByTestId("nivel")).toHaveText("aal2");
      await adm.goto(`/#/torneos/${torneo}/resultados`);
      const s = adm.getByTestId("incidencias");
      await expect(s).toContainText("Rechazadas: 1");
      await expect(adm.getByTestId("sin-editor")).toContainText("próximas 48 horas");
      await s.getByText("Ver detalle").click();
      await expect(s.getByTestId("incidencia")).toContainText(/(Real Alajuela – Cartago FC|Cartago FC – Real Alajuela) \(jornada 1\)/);
      await expect(s.getByTestId("incidencia")).toContainText("Ya no tiene permiso sobre este partido");
      expect(await violacionesAxe(adm)).toEqual([]);
      if (process.env["E2E_VER"]) { await adm.screenshot({ path: `${process.env["E2E_VER"]}/inc.png`, fullPage: true }); await page.goto("/#/instalar"); await page.screenshot({ path: `${process.env["E2E_VER"]}/inst.png`, fullPage: true }); }
    } finally { await c2.close(); }
  });
});
