import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo } from "../../dev/scripts/sql-prueba.ts";

// 5E-3 · Trabajo sin conexión desde la interfaz real (datos sintéticos): preparación del dispositivo, pérdida de conexión a mitad del partido, captura local,
// persistencia tras recargar, sincronización al reconectar, conflicto de versión con decisión de la persona, cierre de sesión con pendientes y accesibilidad.
// El torneo se prepara por la API (ya cubierta por otras pruebas) para centrar esta prueba en el comportamiento sin conexión.
const BD = "torneo_test_e2e";
const API = "http://127.0.0.1:8788";
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5e3");
const NOMBRE = `Liga Sin Conexion ${randomUUID().slice(0, 6)}`;
const nuevoContexto = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const capturar = async (page: Page, nombre: string, ancho = 390): Promise<void> => {
  if (process.env["E2E_CAPTURAS"] !== "1") return;
  mkdirSync(CARPETA, { recursive: true });
  await page.setViewportSize({ width: ancho, height: 900 });
  await page.screenshot({ path: join(CARPETA, `${nombre}-${ancho >= 1000 ? "escritorio" : "movil"}.png`), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
};
const llamar = async (ruta: string, token: string | null, cuerpo: unknown): Promise<any> => {
  const r = await fetch(`${API}${ruta}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${ruta} ${r.status} ${JSON.stringify(j)}`);
  return j;
};
const sesionApi = async (clave: string): Promise<string> => {
  const u = fx.usuarios[clave]!;
  let t = (await llamar("/dev-auth/iniciar-sesion", null, { correo: u.correo, contrasena: u.contrasena })).token as string;
  if (u.mfa) t = (await llamar("/dev-auth/mfa/verificar", t, { codigo: codigoDe(Buffer.from(u.secreto_hex!, "hex")) })).token as string;
  return t;
};
const entrarEditor = async (page: Page, clave: string): Promise<void> => {
  await iniciarSesion(page, clave);
  await expect(page.getByRole("button", { name: "Ir al panel" })).toBeVisible();
};
const irACaptura = async (page: Page): Promise<void> => { await page.getByRole("link", { name: "Trabajo sin conexión" }).click(); await expect(page.getByRole("heading", { name: "Trabajo sin conexión" })).toBeVisible(); };
/** «Sincronizar ahora» o, si el reintento automático (espera creciente) se adelantó, el resultado es el mismo: se comprueba después. */
const sincronizarAhora = async (page: Page): Promise<void> => { await page.getByRole("button", { name: "Sincronizar ahora" }).click({ timeout: 2500 }).catch(() => undefined); };
const pendientes = (page: Page) => page.getByTestId("pendientes");

test.describe.serial("5E-3: captura sin conexión y sincronización", () => {
  let equiposIds: string[] = [], proyectado = "", ctx: BrowserContext, page: Page, dueno = "", torneo = "", partido = "", version = 1, jugadores: string[] = [];
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("prepara el torneo (API) con un editor asignado y jugadores", async () => {
    dueno = await sesionApi("dueno_e2e_off5e3");
    const t = await llamar("/rpc/crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: NOMBRE, temporada: "2026", vueltas: 1 });
    torneo = t.resultado.torneo.id;
    const equipos: string[] = [];
    for (const [n, ab] of [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"], ["Heredia Unido", "HER"], ["Limón Sporting", "LIM"]]) {
      equipos.push((await llamar("/rpc/inscribir_equipo", dueno, { torneo_id: torneo, nombre: n, abreviatura: ab, color_principal: "#0A2358", color_secundario: "#FFFFFF" })).equipo.id);
    }
    equiposIds = equipos;
    await darRolTorneo(BD, NOMBRE, fx.usuarios["editor_e2e_off5e3"]!.correo, "editor");
    await darRolTorneo(BD, NOMBRE, fx.usuarios["editor2_e2e_off5e3"]!.correo, "editor");
    await llamar("/rpc/confirmar_calendario", dueno, { torneo_id: torneo, modo: "manual", orden: equipos });
    for (let i = 0; i < 2; i++) for (const k of [1, 2]) {
      const r = await llamar("/rpc/operar_jugador", dueno, { torneo_id: torneo, inscripcion_id: equipos[i], operacion: "alta", clave_idempotencia: randomUUID(), datos: { nombre: `Jug${i}${k}`, apellidos: `Apellido${i}${k}`, es_menor: false, dorsal: k } });
      jugadores.push(r.jugador_id);
    }
    const v = await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo });
    const p = (v.jornadas as { partidos: { id: string; version: number; local: { id: string } }[] }[]).flatMap((j) => j.partidos).find((x) => x.local.id === equipos[0])!;
    partido = p.id; version = p.version;
    await llamar("/rpc/asignar_editor", dueno, { torneo_id: torneo, partido_id: partido, editor_id: fx.usuarios["editor_e2e_off5e3"]!.id });
  });

  test("el editor prepara el dispositivo y ve «Listo para trabajar sin conexión»", async () => {
    await entrarEditor(page, "editor_e2e_off5e3");
    await irACaptura(page);
    await expect(page.getByTestId("estado-preparacion")).toHaveText("Sin preparar");
    await page.getByRole("button", { name: "Preparar este dispositivo" }).click();
    await expect(page.getByTestId("estado-preparacion")).toContainText("Listo para trabajar sin conexión — preparado");
    await expect(page.getByTestId("captura-partido")).toHaveCount(1);
    expect(await violacionesAxe(page)).toEqual([]);
    await capturar(page, "preparado", 390); await capturar(page, "preparado", 1280);
  });

  test("pierde la conexión a mitad del partido: captura local, nada oficial, contador de pendientes", async () => {
    await ctx.setOffline(true);
    await expect(page.getByTestId("indicador-conexion")).toContainText("Sin conexión");
    await page.getByRole("button", { name: "Iniciar partido" }).click();
    await expect(page.getByTestId("confirmacion-local")).toContainText("Guardado en este dispositivo; se enviará al reconectar");
    await expect(page.getByTestId("marcador-local")).toContainText("Local, sin confirmar");
    await page.getByLabel(/^Goles de Real Alajuela/).fill("1");
    await page.getByRole("button", { name: "Guardar marcador" }).click();
    await page.getByRole("button", { name: "Registrar evento" }).click();
    await expect(pendientes(page)).toHaveText("3");
    proyectado = ((await page.getByTestId("marcador-local").locator("strong").textContent()) ?? "").trim();
    expect(proyectado).toMatch(/^\d+ - \d+$/);
    await expect(page.getByTestId("marcador-confirmado")).toContainText("– - –");           // el servidor no sabe nada todavía
    await expect(page.getByTestId("op-local").first()).toContainText("Pendiente de enviar");
    expect(await violacionesAxe(page)).toEqual([]);
    await capturar(page, "sin-conexion", 390); await capturar(page, "sin-conexion", 1280);
  });

  test("doble toque rápido no duplica la operación", async () => {
    await page.waitForTimeout(550);
    await page.getByRole("button", { name: "Guardar marcador" }).dblclick();
    await expect(pendientes(page)).toHaveText("4");
    await page.getByRole("button", { name: "Deshacer" }).click();
    await expect(pendientes(page)).toHaveText("3");
  });

  test("al reconectar sincroniza solo, queda confirmado y la base lo refleja", async () => {
    await ctx.setOffline(false);
    await expect(page.getByTestId("indicador-conexion")).toContainText("En línea");
    await expect(page.getByTestId("op-local").first()).toHaveAttribute("data-estado", "confirmada", { timeout: 20_000 });
    await expect(page.getByTestId("resumen-sync")).toContainText("3 confirmadas");
    await expect(page.getByTestId("marcador-confirmado")).toContainText(proyectado);   // lo que se veía como local coincide con lo que confirma el servidor
    const v = await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo });
    const p = (v.jornadas as { partidos: { id: string; estado: string; goles_local: number; goles_visitante: number }[] }[]).flatMap((j) => j.partidos).find((x) => x.id === partido)!;
    expect(p.estado).toBe("en_juego"); expect(`${p.goles_local} - ${p.goles_visitante}`).toBe(proyectado);
    await capturar(page, "sincronizado", 390);
  });

  test("persistencia tras cerrar y reabrir: lo pendiente sigue ahí y se envía al volver el servidor", async () => {
    await ctx.route("**/rpc/sincronizar_lote", (r) => r.abort("failed"));        // el servidor no se alcanza
    await page.getByRole("button", { name: "Suspender" }).isVisible().catch(() => undefined);
    await page.getByLabel("Motivo de la suspensión").fill("Lluvia fuerte");
    await page.getByRole("button", { name: "Suspender", exact: true }).click();
    await expect(pendientes(page)).toHaveText("1");
    await page.reload();                                                           // «cerrar y reabrir» la aplicación
    const u = fx.usuarios["editor_e2e_off5e3"]!;                                  // tras recargar ya está en #/ingresar (la sesión vive solo en memoria)
    await page.getByLabel("Correo electrónico").fill(u.correo);
    await page.getByLabel("Contraseña").fill(u.contrasena);
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("button", { name: "Ir al panel" })).toBeVisible();
    await expect(page.getByTestId("indicador-conexion")).toContainText("1 pendiente");
    await irACaptura(page);
    await expect(page.getByTestId("op-local").last()).toContainText("Suspender");
    await ctx.unroute("**/rpc/sincronizar_lote");
    await sincronizarAhora(page);
    await expect(page.getByTestId("indicador-conexion")).not.toContainText("pendiente", { timeout: 20_000 });
    await expect(page.getByTestId("marcador-confirmado")).toBeVisible();
  });

  test("conflicto de versión: otra persona cambió el partido; la persona decide aplicar sobre la versión actual", async () => {
    const antes = await page.getByTestId("op-local").count();
    await page.getByRole("button", { name: "Reanudar" }).click();                 // en línea: confirma enseguida
    await expect(page.getByTestId("op-local")).toHaveCount(antes + 1);
    await expect(page.getByTestId("op-local").last()).toHaveAttribute("data-estado", "confirmada", { timeout: 20_000 });
    await ctx.route("**/rpc/sincronizar_lote", (r) => r.abort("failed"));
    await page.getByLabel(/^Goles de Real Alajuela/).fill("4");
    await page.getByLabel(/^Goles de Cartago FC/).fill("4");
    await page.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(pendientes(page)).toHaveText("1");
    // Mientras tanto otra persona (dueño) modifica el marcador oficial.
    const v = await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo });
    const p = (v.jornadas as { partidos: { id: string; version: number }[] }[]).flatMap((j) => j.partidos).find((x) => x.id === partido)!;
    await llamar("/rpc/operar_partido", dueno, { torneo_id: torneo, partido_id: partido, operacion: "marcador", version_base: p.version, clave_idempotencia: randomUUID(), datos: { goles_local: 0, goles_visitante: 2 } });
    await ctx.unroute("**/rpc/sincronizar_lote");
    await sincronizarAhora(page);
    const ultima = page.getByTestId("op-local").last();
    await expect(ultima).toHaveAttribute("data-estado", "en_conflicto", { timeout: 20_000 });
    await expect(ultima).toContainText("Otra persona cambió el partido");
    await expect(page.getByTestId("indicador-conexion")).toContainText("1 en conflicto");
    // OFF-09: las dos versiones lado a lado antes de decidir, y lo oficial al día en la tarjeta.
    const filas = page.getByTestId("comparacion").getByRole("row");
    await expect(filas.nth(1)).toHaveText(/Marcador\s*4 - 4\s*0 - 2/);
    await expect(filas.nth(2)).toHaveText(/Estado\s*En juego\s*En juego/);
    await expect(page.getByTestId("marcador-confirmado")).toContainText("0 - 2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env["E2E_VER"]) await page.screenshot({ path: `${process.env["E2E_VER"]}/conflicto.png`, fullPage: true });
    await expect(page.getByTestId("marcador-confirmado")).not.toContainText("4 - 4");
    expect(await violacionesAxe(page)).toEqual([]);
    await capturar(page, "conflicto", 390); await capturar(page, "conflicto", 1280);
    await page.getByRole("button", { name: "Aplicar sobre la versión actual" }).click();
    await expect(ultima).toHaveAttribute("data-estado", "confirmada", { timeout: 20_000 });
    await expect(page.getByTestId("marcador-confirmado")).toContainText("4 - 4");
  });

  test("cerrar sesión con operaciones locales exige confirmación explícita y no pierde nada si se cancela", async () => {
    await ctx.route("**/rpc/sincronizar_lote", (r) => r.abort("failed"));
    await page.getByLabel(/^Goles de Real Alajuela/).fill("5");
    await page.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(pendientes(page)).toHaveText("1");
    await page.goto("/#/perfil");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByText("Hay operaciones sin sincronizar")).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByText("Hay operaciones sin sincronizar")).toHaveCount(0);
    await expect(pendientes(page)).toHaveText("1");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.getByRole("button", { name: "Cerrar sesión y borrar datos locales" }).click();
    await expect(page.getByRole("heading", { name: "Acceso" })).toBeVisible();
    await ctx.unroute("**/rpc/sincronizar_lote");
  });

  test("recargar sin conexión no restaura la sesión; al volver Internet y volver a iniciar sesión, lo capturado sigue ahí y se sincroniza", async () => {
    await entrarEditor(page, "editor_e2e_off5e3");
    await irACaptura(page);
    await page.getByRole("button", { name: "Preparar este dispositivo" }).click();
    await expect(page.getByTestId("estado-preparacion")).toContainText("Listo para trabajar sin conexión");
    await ctx.setOffline(true);
    await page.getByLabel(/^Goles de Real Alajuela/).fill("9");
    await page.getByLabel(/^Goles de Cartago FC/).fill("8");
    await page.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(pendientes(page)).toHaveText("1");
    // Con el service worker (5G) la aplicación abre sin red, pero la sesión vivía solo en memoria: no se restaura ni se muestra la cola.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Acceso", level: 1 })).toBeVisible();
    await expect(page.getByText("Lo que haya capturado en este dispositivo sigue guardado")).toBeVisible();
    await expect(page.getByTestId("indicador-conexion")).toHaveCount(0);
    await ctx.setOffline(false);
    await page.goto("/#/ingresar"); await page.reload();
    const u = fx.usuarios["editor_e2e_off5e3"]!;
    await page.getByLabel("Correo electrónico").fill(u.correo);
    await page.getByLabel("Contraseña").fill(u.contrasena);
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("button", { name: "Ir al panel" })).toBeVisible();
    await expect(page.getByTestId("indicador-conexion")).toBeVisible();      // la cola local sobrevivió a la recarga y a la caída de red
    await expect(page.getByTestId("indicador-conexion")).not.toContainText("pendiente", { timeout: 20_000 });   // y se sincronizó al volver a iniciar sesión (OFF-23: revalida permisos)
    await irACaptura(page);
    await expect(page.getByTestId("marcador-confirmado")).toContainText("9 - 8");
  });

  test("OFF-09 fila 6: el jugador fue dado de baja; se elige otro del mismo equipo y el gol se aplica una sola vez", async () => {
    await ctx.route("**/rpc/sincronizar_lote", (r) => r.abort("failed"));
    const sel = page.getByTestId("captura-partido").getByRole("combobox", { name: /^Jugador/ });
    const baja = await sel.locator("option", { hasText: "(RAL)" }).first().getAttribute("value");
    await sel.selectOption(baja!);
    await page.getByRole("button", { name: "Registrar evento" }).click();
    await expect(pendientes(page)).toHaveText("1");
    await llamar("/rpc/operar_jugador", dueno, { torneo_id: torneo, inscripcion_id: equiposIds[0], jugador_id: baja, operacion: "baja", version_base: 1, clave_idempotencia: randomUUID(), datos: { motivo: "Baja sintética" } });
    await ctx.unroute("**/rpc/sincronizar_lote");
    await sincronizarAhora(page);
    const op = page.getByTestId("op-local").last();
    await expect(op).toHaveAttribute("data-estado", "en_conflicto", { timeout: 20_000 });
    await expect(op).toContainText("El jugador ya no está activo");
    await expect(op).toContainText("En el servidor: En juego, 9 - 8.");
    const enviar = op.getByRole("button", { name: "Cambiar jugador y enviar" });
    await expect(enviar).toBeDisabled();
    expect(await op.getByLabel("Jugador correcto").locator("option").allTextContents()).not.toContainEqual(expect.stringContaining("CAR"));
    await op.getByLabel("Jugador correcto").selectOption({ index: 1 });
    expect(await violacionesAxe(page)).toEqual([]);
    if (process.env["E2E_VER"]) await op.screenshot({ path: `${process.env["E2E_VER"]}/jugador.png` });
    await enviar.click();
    await expect(op).toHaveAttribute("data-estado", "confirmada", { timeout: 20_000 });
    await expect(page.getByTestId("marcador-confirmado")).toContainText("10 - 8");
  });

  test("OFF-09: si el partido ya fue finalizado en el servidor, la captura se compara y se conserva, pero no se ofrece aplicarla", async () => {
    await ctx.route("**/rpc/sincronizar_lote", (r) => r.abort("failed"));
    await page.getByLabel(/^Goles de Real Alajuela/).fill("12");
    await page.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(pendientes(page)).toHaveText("1");
    const oficial = async (): Promise<any> => ((await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo })).jornadas as { partidos: any[] }[]).flatMap((j) => j.partidos).find((x) => x.id === partido);
    await llamar("/rpc/operar_partido", dueno, { torneo_id: torneo, partido_id: partido, operacion: "finalizar", version_base: (await oficial()).version, clave_idempotencia: randomUUID(), datos: { goles_local: 9, goles_visitante: 8, confirma: true } });
    await ctx.unroute("**/rpc/sincronizar_lote");
    await sincronizarAhora(page);
    const op = page.getByTestId("op-local").last();
    await expect(op).toHaveAttribute("data-estado", "en_conflicto", { timeout: 20_000 });
    await expect(op.getByRole("row").nth(1)).toHaveText(/Marcador\s*12 - 8\s*9 - 8/);
    await expect(op.getByRole("row").nth(2)).toHaveText(/Estado\s*En juego\s*Finalizado/);
    await expect(op).toContainText("El partido ya está cerrado en el servidor");
    await expect(page.getByRole("button", { name: "Aplicar sobre la versión actual" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Copiar resumen/ })).toBeVisible();
    expect(await violacionesAxe(page)).toEqual([]);
    expect(await oficial()).toMatchObject({ estado: "finalizado", goles_local: 9, goles_visitante: 8 });
  });

  test("asignación retirada mientras se trabaja sin conexión: queda rechazada, sin «aplicar de nuevo», se descarta con confirmación", async ({ browser }) => {
    const v = await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo });
    const p2 = (v.jornadas as { partidos: { id: string; version: number; local: { id: string } }[] }[]).flatMap((j) => j.partidos).find((x) => x.local.id === equiposIds[2])!;
    await llamar("/rpc/asignar_editor", dueno, { torneo_id: torneo, partido_id: p2.id, editor_id: fx.usuarios["editor2_e2e_off5e3"]!.id });
    const ctx2 = await nuevoContexto(browser); const pg2 = await ctx2.newPage();
    try {
      await entrarEditor(pg2, "editor2_e2e_off5e3");
      await irACaptura(pg2);
      await pg2.getByRole("button", { name: "Preparar este dispositivo" }).click();
      await expect(pg2.getByTestId("captura-partido")).toHaveCount(1);
      await ctx2.setOffline(true);
      await pg2.getByRole("button", { name: "Iniciar partido" }).click();
      await expect(pg2.getByTestId("pendientes")).toHaveText("1");
      await llamar("/rpc/quitar_editor", dueno, { torneo_id: torneo, partido_id: p2.id, motivo: "Reasignación sintética" });
      await ctx2.setOffline(false);
      const op = pg2.getByTestId("op-local").first();
      await expect(op).toHaveAttribute("data-estado", "rechazada", { timeout: 20_000 });
      await expect(op).toContainText("Ya no tiene permiso sobre este partido");
      await expect(pg2.getByRole("button", { name: "Aplicar sobre la versión actual" })).toHaveCount(0);   // una rechazada no se puede «reintentar»
      expect(await violacionesAxe(pg2)).toEqual([]);
      const r = await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo });
      expect((r.jornadas as { partidos: { id: string; estado: string }[] }[]).flatMap((j) => j.partidos).find((x) => x.id === p2.id)!.estado).toBe("programado");
      pg2.once("dialog", (d) => void d.accept());
      await pg2.getByRole("button", { name: "Descartar…" }).click();
      await expect(pg2.getByTestId("op-local")).toHaveCount(0);
    } finally { await ctx2.close(); }
  });

  test("aislamiento entre usuarios: otro editor en el mismo dispositivo no ve operaciones locales ajenas", async () => {
    await entrarEditor(page, "editor2_e2e_off5e3");
    await irACaptura(page);
    await expect(page.getByTestId("estado-preparacion")).toHaveText("Sin preparar");
    await expect(page.getByTestId("op-local")).toHaveCount(0);
  });
});
