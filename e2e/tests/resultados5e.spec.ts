import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo } from "../../dev/scripts/sql-prueba.ts";

// 5E-1 · Captura y corrección de resultados en línea desde la interfaz real, con identidades sintéticas: inicio, marcador, suspensión, reanudación,
// finalización con resumen, corrección con motivo, W.O. individual y doble (con reversión), inicio irreversible, editor asignado, conflicto de versión.
const BD = "torneo_test_e2e";
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5e");
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const NOMBRE = "Liga Resultados 5E";
const EQUIPOS: [string, string][] = [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"], ["Heredia Unido", "HER"], ["Limón Sporting", "LIM"]];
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
const tarjetas = (page: Page): Locator => page.getByTestId("partido-resultado");
const enfrentamiento = (page: Page, a: string, b: string): Locator => tarjetas(page).filter({ hasText: a }).filter({ hasText: b });
const nombresDe = async (t: Locator): Promise<[string, string]> => {
  const n = t.locator(".tc-equipo__nombre");
  return [(await n.nth(0).textContent())!, (await n.nth(1).textContent())!];
};
const irAResultados = async (page: Page): Promise<void> => {
  await page.getByRole("link", { name: NOMBRE }).click();
  await page.getByRole("link", { name: "Resultados" }).click();
  await expect(page.getByRole("heading", { name: "Resumen de partidos" })).toBeVisible();
};
const goles = (t: Locator, l: string, v: string): Promise<void> => t.getByLabel(/^Goles de /).first().fill(l).then(() => t.getByLabel(/^Goles de /).nth(1).fill(v));

test.describe.serial("5E-1: el dueño opera un partido completo y los W.O.", () => {
  let ctx: BrowserContext, page: Page;
  let a = "", b = "";              // partido con editor
  let c = "", d = "";              // partido para W.O.
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("prepara torneo, equipos, calendario, organizador, editor y asignación", async () => {
    await entrar(page, "dueno_e2e_5e");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill(NOMBRE);
    await page.getByLabel("Temporada").fill("2026");
    await page.getByLabel("Nombre del torneo").press("Enter");
    await expect(page.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await page.getByRole("link", { name: "Equipos" }).click();
    for (const [n, ab] of EQUIPOS) await inscribir(page, n, ab);
    await page.getByRole("link", { name: "Organizadores" }).click();
    await page.getByLabel(/Persona/).selectOption({ label: fx.usuarios["organizador_e2e_5e"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Responsable de resultados");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/)).toBeVisible();
    await page.getByLabel(/Persona/).selectOption({ label: fx.usuarios["organizador2_e2e_5e"]!.correo });
    await page.getByLabel("Motivo de la designación").fill("Segundo organizador");
    await page.getByRole("button", { name: "Designar organizador" }).click();
    await expect(page.getByText(/ahora es organizadora de este torneo/).last()).toBeVisible();
    await darRolTorneo(BD, NOMBRE, fx.usuarios["editor_e2e_5e"]!.correo, "editor");
    await page.getByRole("link", { name: "Calendario" }).click();
    await page.getByRole("button", { name: "Previsualizar" }).click();
    await page.getByRole("button", { name: "Confirmar calendario" }).click();
    await expect(page.getByText("Calendario confirmado.")).toBeVisible();
    const p0 = page.getByTestId("partido").nth(0);
    await p0.getByLabel("Editor del partido").selectOption({ label: fx.usuarios["editor_e2e_5e"]!.correo });
    await p0.getByRole("button", { name: "Asignar editor" }).click();
    await expect(page.getByText("Editor asignado.")).toBeVisible();
    const p1 = page.getByTestId("partido").nth(1);        // un segundo partido para el editor (se opera desde su propia página)
    await p1.getByLabel("Editor del partido").selectOption({ label: fx.usuarios["editor_e2e_5e"]!.correo });
    await p1.getByRole("button", { name: "Asignar editor" }).click();
    await expect(page.getByText("Editor asignado.")).toBeVisible();
  });

  test("vista por jornada: todo programado y el torneo aún no inició", async () => {
    await page.getByRole("link", { name: "Resultados" }).click();
    await expect(page.getByRole("heading", { name: "Resumen de partidos" })).toBeVisible();
    await expect(page.getByTestId("resumen-resultados")).toContainText("6 programados");
    await expect(page.getByRole("heading", { name: /Jornada \d/ })).toHaveCount(3);
    await expect(page.getByText("Torneo iniciado")).toHaveCount(0);
    const conEditor = tarjetas(page).filter({ hasText: fx.usuarios["editor_e2e_5e"]!.correo });
    await expect(conEditor).toHaveCount(2);
    [a, b] = await nombresDe(conEditor.first());
    [e1, e2] = await nombresDe(conEditor.nth(1));
    const sin = tarjetas(page).filter({ hasNotText: "Editor:" });
    [c, d] = await nombresDe(sin.first());
    await sinViolaciones(page); await capturarAmbos(page, "01-resultados-programados");
  });

  test("iniciar → marcador → suspender → reanudar: el inicio del torneo queda registrado", async () => {
    const t = enfrentamiento(page, a, b);
    await t.getByRole("button", { name: "Iniciar partido" }).click();
    await expect(page.getByText("Partido iniciado.")).toBeVisible();
    await expect(t.getByTestId("estado-partido")).toHaveText("En juego");
    await expect(page.getByText("Torneo iniciado")).toBeVisible();
    await t.getByRole("button", { name: "Registrar marcador" }).click();
    await goles(t, "2", "1");
    await t.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(page.getByText("Marcador registrado.")).toBeVisible();
    await expect(t.getByTestId("marcador")).toHaveText("2 – 1");
    await t.getByRole("button", { name: "Suspender" }).click();
    await expect(t.getByTestId("estado-partido")).toHaveText("Suspendido");
    await t.getByRole("button", { name: "Reanudar" }).click();
    await expect(t.getByTestId("estado-partido")).toHaveText("En juego");
    await sinViolaciones(page); await capturarAmbos(page, "02-en-juego");
  });

  test("finalizar exige revisar el resumen y confirmar; el marcador no numérico o fuera de 0–99 no se acepta", async () => {
    const t = enfrentamiento(page, a, b);
    await t.getByRole("button", { name: "Finalizar" }).click();
    await goles(t, "9x", "1");
    await expect(t.getByText("Escriba un entero entre 0 y 99.")).toBeVisible();
    await expect(t.getByRole("button", { name: "Revisar y finalizar" })).toBeDisabled();
    await goles(t, "3", "1");
    await t.getByRole("button", { name: "Revisar y finalizar" }).click();
    const resumen = t.getByTestId("resumen-finalizacion");
    await expect(resumen).toContainText(`${a} 3 – 1 ${b}`);
    await sinViolaciones(page); await capturarAmbos(page, "03-confirmar-finalizacion");
    await resumen.getByRole("button", { name: "Confirmar finalización" }).click();
    await expect(page.getByText("Partido finalizado.")).toBeVisible();
    await expect(t.getByTestId("estado-partido")).toHaveText("Finalizado");
    await expect(t.getByTestId("marcador")).toHaveText("3 – 1");
  });

  test("corregir exige motivo de al menos 10 caracteres y queda en el historial", async () => {
    const t = enfrentamiento(page, a, b);
    await t.getByRole("button", { name: "Corregir resultado" }).click();
    await goles(t, "3", "2");
    await t.getByLabel("Motivo de la corrección").fill("corto");
    await expect(t.getByRole("button", { name: "Guardar corrección" })).toBeDisabled();
    await t.getByLabel("Motivo de la corrección").fill("Gol anotado en el minuto 88 omitido");
    await sinViolaciones(page); await capturarAmbos(page, "04-correccion");
    await t.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(page.getByText(/Resultado corregido/)).toBeVisible();
    await expect(t.getByTestId("marcador")).toHaveText("3 – 2");
    await t.getByRole("button", { name: "Ver historial" }).click();
    const h = t.getByTestId("historial");
    await expect(h.getByRole("listitem")).toHaveCount(6);                    // iniciar, marcador, suspender, reanudar, finalizar, corregir
    await expect(h.getByRole("listitem").first()).toContainText("Motivo: Gol anotado en el minuto 88 omitido");
    await expect(h.getByRole("listitem").first()).toContainText("marcador 3 – 1 → 3 – 2");
    await sinViolaciones(page); await capturarAmbos(page, "05-historial");
  });

  test("W.O. individual con reversión y luego doble W.O.; el inicio ya era irreversible", async () => {
    const t = enfrentamiento(page, c, d);
    await t.getByRole("button", { name: "Declarar W.O." }).click();
    await t.getByLabel(`${c} ausente`).check();
    await t.getByLabel("Motivo del W.O.").fill("corto");
    await expect(t.getByRole("button", { name: "Confirmar W.O." })).toBeDisabled();
    await t.getByLabel("Motivo del W.O.").fill("El equipo local no se presentó");
    await sinViolaciones(page); await capturarAmbos(page, "06-wo");
    await t.getByRole("button", { name: "Confirmar W.O." }).click();
    await expect(page.getByText("W.O. declarado.")).toBeVisible();
    await expect(t.getByTestId("estado-partido")).toHaveText("W.O.");
    await expect(t.getByTestId("marcador")).toHaveText("0 – 3");
    await t.getByRole("button", { name: "Revertir W.O." }).click();
    await t.getByLabel("Motivo de la reversión").fill("El partido sí se jugó otro día");
    await t.getByRole("button", { name: "Confirmar reversión" }).click();
    await expect(t.getByTestId("estado-partido")).toHaveText("Programado");
    await t.getByRole("button", { name: "Declarar W.O." }).click();
    await t.getByLabel("Doble W.O. (ambos ausentes)").check();
    await t.getByLabel("Motivo del W.O.").fill("Ninguno de los dos equipos llegó");
    await t.getByRole("button", { name: "Confirmar W.O." }).click();
    await expect(page.getByText("Doble W.O. declarado.")).toBeVisible();
    await expect(t.getByTestId("marcador")).toHaveText("0 – 0");
    await t.getByRole("button", { name: "Ver historial" }).click();
    await expect(t.getByTestId("historial").getByRole("listitem")).toHaveCount(3);
    await expect(page.getByTestId("resumen-resultados")).toContainText("1 finalizados");
    await expect(page.getByTestId("resumen-resultados")).toContainText("1 W.O.");
    await capturarAmbos(page, "07-doble-wo");
  });

  test("con el torneo iniciado, el calendario ya no se puede regenerar", async () => {
    await page.getByRole("link", { name: "Calendario" }).click();
    await expect(page.getByText(/Calendario vigente/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Regenerar calendario" })).toBeVisible();
    await page.getByRole("button", { name: "Regenerar calendario" }).click();
    await page.getByRole("button", { name: "Previsualizar" }).click();
    await page.getByLabel("Acepto las consecuencias de regenerar").check();
    await page.getByLabel("Motivo de la regeneración").fill("Intento de rehacer el calendario");
    await expect(page.getByRole("button", { name: "Confirmar regeneración" })).toBeEnabled();
    await page.getByRole("button", { name: "Confirmar regeneración" }).click();
    await expect(page.getByText("El calendario ya no se puede regenerar porque hay partidos que dejaron de estar programados.")).toBeVisible();
  });
});

let e1 = "", e2 = "";
test.describe.serial("5E-1: organizador, editor asignado y conflicto de versión", () => {
  let ctxO: BrowserContext, ctxE: BrowserContext, pO: Page, pE: Page;
  test.beforeAll(async ({ browser }) => { ctxO = await nuevoContexto(browser); ctxE = await nuevoContexto(browser); pO = await ctxO.newPage(); pE = await ctxE.newPage(); });
  test.afterAll(async () => { await ctxO.close(); await ctxE.close(); });

  test("el editor ve solo su partido y solo las acciones permitidas (sin W.O. ni corrección), también con teclado", async () => {
    await iniciarSesion(pE, "editor_e2e_5e");
    await pE.getByRole("link", { name: "Mis partidos (editor)" }).click();
    await expect(pE.getByRole("heading", { name: "Mis partidos", level: 1 })).toBeVisible();
    await expect(tarjetas(pE)).toHaveCount(2);
    const fin = tarjetas(pE).filter({ hasText: "Finalizado" });
    await expect(fin).toHaveCount(1);
    await expect(fin.getByRole("button", { name: "Corregir resultado" })).toHaveCount(0);   // el editor no corrige
    const mio = enfrentamiento(pE, e1, e2);
    await expect(mio.getByRole("button", { name: "Declarar W.O." })).toHaveCount(0);         // ni declara W.O.
    await sinViolaciones(pE); await capturarAmbos(pE, "08-editor-mis-partidos");
    await mio.getByRole("button", { name: "Iniciar partido" }).focus();
    await pE.keyboard.press("Enter");                                                          // operación completa solo con teclado
    await expect(mio.getByTestId("estado-partido")).toHaveText("En juego");
    await mio.getByRole("button", { name: "Registrar marcador" }).focus();
    await pE.keyboard.press("Enter");
    await goles(mio, "1", "0");
    await mio.getByRole("button", { name: "Guardar marcador" }).focus();
    await pE.keyboard.press("Enter");
    await expect(mio.getByTestId("marcador")).toHaveText("1 – 0");
    await mio.getByRole("button", { name: "Ver historial" }).click();
    await expect(mio.getByTestId("historial").getByRole("listitem").first()).toContainText("editor");
  });

  test("dos organizadores: la versión desactualizada se rechaza sin pisar el cambio y se puede recargar", async () => {
    await entrar(pO, "organizador_e2e_5e");
    await irAResultados(pO);
    const libres = tarjetas(pO).filter({ hasText: "Programado" });
    const objetivo = libres.first();
    const [x, y] = await nombresDe(objetivo);
    // Otra sesión (segundo organizador) modifica el mismo partido mientras el organizador tiene la versión anterior abierta.
    const ctxD = await nuevoContexto(pO.context().browser()!);
    const pD = await ctxD.newPage();
    try {
      await entrar(pD, "organizador2_e2e_5e");
      await irAResultados(pD);
      await enfrentamiento(pD, x, y).getByRole("button", { name: "Iniciar partido" }).click();
      await expect(enfrentamiento(pD, x, y).getByTestId("estado-partido")).toHaveText("En juego");
    } finally { await ctxD.close(); }
    await enfrentamiento(pO, x, y).getByRole("button", { name: "Iniciar partido" }).click();
    await expect(pO.getByText("El partido cambió")).toBeVisible();
    await expect(pO.getByText("Otra persona modificó este registro")).toBeVisible();
    await expect(pO.getByTestId("version-vigente")).toContainText("Versión vigente: 2 · En juego");   // RD-RES-04: la versión vigente viene en la respuesta 409
    await expect(pO.getByTestId("version-vigente")).toContainText("Su cambio no se aplicó");
    await expect(enfrentamiento(pO, x, y).getByTestId("estado-partido")).toHaveText("Programado");   // la vista no se pisó con datos ajenos hasta que la persona decide recargar
    await sinViolaciones(pO); await capturarAmbos(pO, "09-conflicto-version");
    await pO.getByRole("button", { name: "Ver el estado vigente" }).click();
    await expect(enfrentamiento(pO, x, y).getByTestId("estado-partido")).toHaveText("En juego");
    await enfrentamiento(pO, x, y).getByRole("button", { name: "Registrar marcador" }).click();
    await goles(enfrentamiento(pO, x, y), "1", "0");
    await enfrentamiento(pO, x, y).getByRole("button", { name: "Guardar marcador" }).click();
    await expect(enfrentamiento(pO, x, y).getByTestId("marcador")).toHaveText("1 – 0");
  });
});
