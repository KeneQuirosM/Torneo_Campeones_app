import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo, sqlPrueba } from "../../dev/scripts/sql-prueba.ts";

// 5E-2 (incremento 2) · Eventos desde la interfaz real, con identidades sintéticas: gol nuevo, atribución de un gol sin autor, autogol al rival, anulación
// con efecto explícito, finalización con goles sin autor (advertencia visible), corrección atómica con eventos, editor con vista mínima (etiqueta y dorsal,
// sin nombres), accesibilidad (axe) y uso con teclado.
const BD = "torneo_test_e2e";
const CARPETA = join(import.meta.dirname, "..", "..", "docs", "torneo-campeones", "evidencia-5e");
const BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const NOMBRE = "Liga Eventos 5E2";
const EQUIPOS: [string, string][] = [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"], ["Heredia Unido", "HER"]];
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
const nombresDe = async (t: Locator): Promise<[string, string]> => {
  const nom = t.locator(".tc-equipo__nombre");
  return [(await nom.nth(0).textContent())!, (await nom.nth(1).textContent())!];
};
const irAResultados = async (page: Page): Promise<void> => {
  await page.getByRole("link", { name: "Resultados" }).click();
  await expect(page.getByRole("heading", { name: "Resumen de partidos" })).toBeVisible();
};
const registrar = async (panel: Locator, tipo: string, jugadorIdx: number, modo?: RegExp, minuto?: string): Promise<void> => {
  await panel.getByLabel("Tipo de evento").selectOption({ label: tipo });
  await panel.getByLabel(/^Jugador/).selectOption({ index: jugadorIdx });
  if (minuto) await panel.getByLabel(/^Minuto/).fill(minuto);
  if (modo) await panel.getByLabel(modo).check();
  await panel.getByRole("button", { name: "Registrar evento" }).click();
};

test.describe.serial("5E-2 · eventos: dueño, goles sin autor, corrección atómica y editor", () => {
  let ctx: BrowserContext, page: Page;
  let local = "", visitante = "", cEd: string[] = [];
  test.beforeAll(async ({ browser }) => { ctx = await nuevoContexto(browser); page = await ctx.newPage(); });
  test.afterAll(async () => { await ctx.close(); });

  test("prepara torneo, equipos, calendario, jugadores (sintéticos) y editor asignado", async () => {
    await entrar(page, "dueno_e2e_ev5e2");
    await page.getByRole("button", { name: "Crear torneo" }).click();
    await page.getByLabel("Nombre del torneo").fill(NOMBRE);
    await page.getByLabel("Temporada").fill("2026");
    await page.getByLabel("Nombre del torneo").press("Enter");
    await expect(page.getByRole("heading", { name: NOMBRE, level: 2 })).toBeVisible();
    await page.getByRole("link", { name: "Equipos" }).click();
    for (const [n, ab] of EQUIPOS) await inscribir(page, n, ab);
    await sqlPrueba(BD, `INSERT INTO app.jugador (torneo_id, inscripcion_id, nombre, apellidos, nombre_normalizado, dorsal, es_menor, estado, creado_por, actualizado_por)
      SELECT i.torneo_id, i.id, 'Jugador' || g, i.abreviatura, app.nombre_normalizado_jugador('Jugador' || g, i.abreviatura), g, false, 'activo', t.creado_por, t.creado_por
        FROM app.inscripcion i JOIN app.torneo t ON t.id = i.torneo_id, generate_series(1, 2) g WHERE t.nombre = $1`, [NOMBRE]);
    await darRolTorneo(BD, NOMBRE, fx.usuarios["editor_e2e_5e2"]!.correo, "editor");
    await page.getByRole("link", { name: "Calendario" }).click();
    await page.getByRole("button", { name: "Previsualizar" }).click();
    await page.getByRole("button", { name: "Confirmar calendario" }).click();
    await expect(page.getByText("Calendario confirmado.")).toBeVisible();
    const p1 = page.getByTestId("partido").nth(1);                      // el segundo partido es del editor
    await p1.getByLabel("Editor del partido").selectOption({ label: fx.usuarios["editor_e2e_5e2"]!.correo });
    await p1.getByRole("button", { name: "Asignar editor" }).click();
    await expect(page.getByText("Editor asignado.")).toBeVisible();
    cEd = [await p1.locator(".tc-equipo__nombre").nth(0).textContent() ?? "", await p1.locator(".tc-equipo__nombre").nth(1).textContent() ?? ""];
  });

  test("gol nuevo, marcador manual con goles sin autor, atribución, autogol al rival y anulación con efecto explícito", async () => {
    await irAResultados(page);
    const t = tarjetas(page).filter({ hasNotText: cEd[0]! }).first();            // un partido sin el editor
    [local, visitante] = await nombresDe(t);
    await t.getByRole("button", { name: "Iniciar partido" }).click();
    await expect(page.getByText("Partido iniciado.")).toBeVisible();
    const card = tarjetas(page).filter({ hasText: local }).filter({ hasText: visitante }).first();
    await card.getByRole("button", { name: "Eventos", exact: true }).click();
    const panel = card.getByTestId("panel-eventos");
    // gol nuevo del local (jugador 1 de la lista: primeros dos son del local)
    await registrar(panel, "Gol", 1, /Es un gol nuevo/, "12");
    await expect(page.getByText("Gol registrado.")).toBeVisible();
    await expect(card.getByTestId("marcador")).toHaveText("1 – 0");
    await expect(panel.getByText("El marcador coincide con los eventos.")).toBeVisible();
    await sinViolaciones(page);
    // marcador manual 3-0: dos goles sin autor derivados (sin inventar jugadores)
    await card.getByRole("button", { name: "Registrar marcador" }).click();
    await card.getByLabel(`Goles de ${local}`).fill("3");
    await card.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(page.getByText("Marcador registrado.")).toBeVisible();
    await expect(card.getByTestId("sin-autor").first()).toContainText(`${local} 2`);
    await card.getByRole("button", { name: "Eventos", exact: true }).click();
    await expect(card.getByTestId("evento")).toHaveCount(1);
    // atribuir un gol que ya estaba en el marcador: el marcador no cambia
    await registrar(card.getByTestId("panel-eventos"), "Gol", 2, /Ya estaba en el marcador/);
    await expect(card.getByTestId("marcador")).toHaveText("3 – 0");
    await expect(card.getByTestId("sin-autor").first()).toContainText(`${local} 1`);
    // autogol de un jugador local: suma al visitante
    await registrar(card.getByTestId("panel-eventos"), "Autogol", 1, /Es un gol nuevo/, "70");
    await expect(card.getByTestId("marcador")).toHaveText("3 – 1");
    // anular el primer gol con efecto «conservar»: queda como gol sin autor
    const e1 = card.getByTestId("evento").filter({ hasText: "Gol" }).filter({ hasText: "12′" });
    await e1.getByRole("button", { name: /^Anular/ }).click();
    await card.getByLabel("Motivo de la anulación").fill("El gol fue anotado por otro jugador");
    await expect(card.getByRole("button", { name: "Confirmar anulación" })).toBeDisabled();   // el efecto es obligatorio en goles
    await card.getByLabel(/conservarlo en el marcador/).check();
    await card.getByRole("button", { name: "Confirmar anulación" }).click();
    await expect(page.getByText("Evento anulado.")).toBeVisible();
    await expect(card.getByTestId("marcador")).toHaveText("3 – 1");
    await expect(e1).toContainText("Anulado");
    await expect(card.getByTestId("sin-autor").first()).toContainText(`${local} 2`);
    await sinViolaciones(page); await capturarAmbos(page, "30-eventos-panel");
  });

  test("finalizar con goles sin autor: advertencia visible, permitido con confirmación; después, corrección atómica de marcador y eventos", async () => {
    const card = tarjetas(page).filter({ hasText: local }).filter({ hasText: visitante }).first();
    await card.getByRole("button", { name: "Finalizar", exact: true }).click();
    await card.getByLabel(`Goles de ${local}`).fill("0");
    await expect(card.getByText(/No puede ser menor que los/)).toHaveCount(0);                // Q-30 B: ya no hay mínimo; solo se advierte
    await expect(card.getByRole("button", { name: "Revisar y finalizar" })).toBeEnabled();
    await card.getByLabel(`Goles de ${local}`).fill("3");
    await card.getByRole("button", { name: "Revisar y finalizar" }).click();
    await expect(card.getByTestId("aviso-sin-autor")).toContainText(`${local}: 2`);
    await sinViolaciones(page); await capturarAmbos(page, "31-finalizar-sin-autor");
    await card.getByRole("button", { name: "Confirmar finalización" }).click();
    await expect(page.getByText("Partido finalizado.")).toBeVisible();
    await expect(card.getByTestId("estado-partido")).toHaveText("Finalizado");
    await expect(card.getByTestId("sin-autor").first()).toContainText(`${local} 2`);         // la diferencia sigue visible
    // corrección atómica: anular el autogol y fijar el marcador final
    await card.getByRole("button", { name: "Corregir resultado" }).click();
    const corr = card.getByTestId("correccion-eventos");
    await corr.getByLabel(/^Anular:.*Autogol/).check();
    await card.getByLabel(`Goles de ${visitante}`).fill("0");
    await card.getByLabel("Motivo de la corrección").fill("El autogol fue acreditado por error");
    await sinViolaciones(page); await capturarAmbos(page, "32-correccion-eventos");
    await card.getByRole("button", { name: "Guardar corrección con eventos" }).click();
    await expect(page.getByText(/Resultado y eventos corregidos/)).toBeVisible();
    await expect(card.getByTestId("marcador")).toHaveText("3 – 0");
    await card.getByRole("button", { name: "Ver historial" }).click();
    await expect(card.getByTestId("historial")).toContainText("Corregir resultado");
    await expect(card.getByTestId("historial")).toContainText("Evento");
    await capturarAmbos(page, "33-historial-eventos");
  });

  test("exceso de eventos: marcador por debajo del gol atribuido se advierte, se puede finalizar y corregir (Q-30 B)", async () => {
    await expect(page.getByRole("heading", { name: "Resumen de partidos" })).toBeVisible();
    const libre = tarjetas(page).filter({ hasText: "Programado" }).filter({ hasNotText: "Editor:" }).first();
    const [loc, vis] = await nombresDe(libre);
    await libre.getByRole("button", { name: "Iniciar partido" }).click();
    await expect(page.getByText("Partido iniciado.")).toBeVisible();
    const card = tarjetas(page).filter({ hasText: loc }).filter({ hasText: vis }).first();
    await card.getByRole("button", { name: "Eventos", exact: true }).click();
    await registrar(card.getByTestId("panel-eventos"), "Gol", 1, /Es un gol nuevo/, "20");
    await expect(page.getByText("Gol registrado.")).toBeVisible();
    await expect(card.getByTestId("marcador")).toHaveText("1 – 0");
    // el marcador oficial baja a 0-0: se permite (no hay mínimo) y se advierte el exceso de eventos
    await card.getByRole("button", { name: "Registrar marcador" }).click();
    await card.getByLabel(`Goles de ${loc}`).fill("0");
    await expect(card.getByRole("button", { name: "Guardar marcador" })).toBeEnabled();
    await card.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(page.getByText("Marcador registrado.")).toBeVisible();
    await expect(card.getByTestId("marcador")).toHaveText("0 – 0");
    await expect(card.getByTestId("exceso-eventos").first()).toContainText(`${loc} 1`);
    await sinViolaciones(page); await capturarAmbos(page, "35-exceso-eventos");
    // finalizar con exceso: advertencia clara, sin bloqueo, con confirmación
    await card.getByRole("button", { name: "Finalizar", exact: true }).click();
    await card.getByLabel(`Goles de ${loc}`).fill("0");
    await card.getByRole("button", { name: "Revisar y finalizar" }).click();
    await expect(card.getByTestId("aviso-exceso-eventos")).toContainText(`${loc}: 1`);
    await sinViolaciones(page); await capturarAmbos(page, "36-finalizar-con-exceso");
    await card.getByRole("button", { name: "Confirmar finalización" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Partido finalizado.")).toBeVisible();
    await expect(card.getByTestId("estado-partido")).toHaveText("Finalizado");
    await expect(card.getByTestId("exceso-eventos").first()).toContainText(`${loc} 1`);          // la diferencia sigue visible
    // corregir un finalizado que mantiene el exceso: se puede guardar con la advertencia
    await card.getByRole("button", { name: "Corregir resultado" }).click();
    await card.getByLabel(`Goles de ${vis}`).fill("1");
    await card.getByLabel("Motivo de la corrección").fill("El acta oficial registra un gol del visitante");
    await expect(card.getByTestId("aviso-exceso-correccion")).toContainText(`${loc}: 1`);
    await sinViolaciones(page); await capturarAmbos(page, "37-correccion-con-exceso");
    await card.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(page.getByText("Resultado corregido. Quedó en el historial.")).toBeVisible();
  });

  test("el editor asignado registra eventos con teclado y ve solo etiqueta y dorsal (sin nombres de jugadores)", async ({ browser }) => {
    const c = await nuevoContexto(browser); const pE = await c.newPage();
    await iniciarSesion(pE, "editor_e2e_5e2");
    await pE.getByRole("link", { name: "Mis partidos (editor)" }).click();
    await expect(pE.getByRole("heading", { name: "Mis partidos", level: 1 })).toBeVisible();
    const card = tarjetas(pE).first();
    await card.getByRole("button", { name: "Iniciar partido" }).focus();
    await pE.keyboard.press("Enter");
    await expect(card.getByTestId("estado-partido")).toHaveText("En juego");
    await card.getByRole("button", { name: "Eventos", exact: true }).focus();
    await pE.keyboard.press("Enter");
    const panel = card.getByTestId("panel-eventos");
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel(/^Jugador/)).toContainText(/Jugador n\.º 1 \([A-Z]+\)/);
    await expect(pE.locator("body")).not.toContainText(/Jugador\d [A-Z]{3}/);                // PRV-11: sin nombres
    await registrar(panel, "Tarjeta amarilla", 1, undefined, "33");
    await expect(pE.getByText("Tarjeta amarilla registrado.")).toBeVisible();
    await expect(card.getByTestId("evento")).toHaveCount(1);
    await expect(card.getByTestId("marcador")).toHaveText("0 – 0");                            // una tarjeta no toca el marcador
    await sinViolaciones(pE); await capturarAmbos(pE, "34-editor-eventos");
    await expect(card.getByRole("button", { name: "Declarar W.O." })).toHaveCount(0);
    await c.close();
  });
});
