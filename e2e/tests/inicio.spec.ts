import { expect, test, type Browser, type BrowserContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import jsQR from "jsqr";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo } from "../../dev/scripts/sql-prueba.ts";

// RF-ADM-01/02 · inicio por rol y «Mis partidos»; RF-TOR-06 · QR; RF-PUB-08 · aviso de privacidad. El torneo se prepara por la API.
const API = "http://127.0.0.1:8788", BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173";
const NOMBRE = `Liga Inicio ${randomUUID().slice(0, 6)}`;
const nuevoContexto = (b: Browser): Promise<BrowserContext> => b.newContext({ baseURL: BASE, locale: "es-CR", viewport: { width: 390, height: 844 } });
const llamar = async (ruta: string, token: string | null, cuerpo: unknown): Promise<any> => {
  const r = await fetch(`${API}${ruta}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${ruta} ${r.status} ${JSON.stringify(j)}`);
  return j;
};
const dia = (n: number): string => new Date(Date.now() - 6 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);

test.describe.serial("Inicio por rol, QR y privacidad", () => {
  let dueno = "", torneo = "", partidos: { id: string; version: number; local: { nombre: string }; visitante: { nombre: string } }[] = [];
  test.beforeAll(async () => {
    const u = fx.usuarios["dueno_e2e_inicio"]!;
    const t = (await llamar("/dev-auth/iniciar-sesion", null, { correo: u.correo, contrasena: u.contrasena })).token as string;
    dueno = (await llamar("/dev-auth/mfa/verificar", t, { codigo: codigoDe(Buffer.from(u.secreto_hex!, "hex")) })).token as string;
    torneo = (await llamar("/rpc/crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: NOMBRE, temporada: "2026", vueltas: 1 })).resultado.torneo.id;
    const equipos: string[] = [];
    for (const [n, ab] of [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"], ["Heredia Unido", "HER"], ["Limón Sporting", "LIM"]]) equipos.push((await llamar("/rpc/inscribir_equipo", dueno, { torneo_id: torneo, nombre: n, abreviatura: ab, color_principal: "#0A2358", color_secundario: "#FFFFFF" })).equipo.id);
    await darRolTorneo("torneo_test_e2e", NOMBRE, fx.usuarios["editor_e2e_inicio"]!.correo, "editor");
    await darRolTorneo("torneo_test_e2e", NOMBRE, fx.usuarios["delegado_e2e_inicio"]!.correo, "delegado", "Cartago FC");
    await llamar("/rpc/confirmar_calendario", dueno, { torneo_id: torneo, modo: "manual", orden: equipos });
    partidos = (await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo })).jornadas.flatMap((j: { partidos: unknown[] }) => j.partidos);
    // 0: dentro de 5 días; 1: mañana (ambos con editor); 2: mañana SIN editor → alerta.
    for (const [i, d, editor] of [[0, 5, true], [1, 1, true], [2, 1, false]] as const) {
      await llamar("/rpc/ajustar_partido", dueno, { torneo_id: torneo, partido_id: partidos[i]!.id, version_base: partidos[i]!.version, cambios: { fecha: dia(d), hora: "00:30" }, confirma: true });
      if (editor) await llamar("/rpc/asignar_editor", dueno, { torneo_id: torneo, partido_id: partidos[i]!.id, editor_id: fx.usuarios["editor_e2e_inicio"]!.id });
    }
    await llamar("/rpc/publicar_torneo", dueno, { torneo_id: torneo, publicar: true });
  });
  // Otras pruebas comprueban la lista pública vacía: este torneo no queda publicado al terminar.
  test.afterAll(async () => { await llamar("/rpc/publicar_torneo", dueno, { torneo_id: torneo, publicar: false, motivo: "Fin de la prueba" }); });

  test("editor: ve sus próximos partidos por fecha con el estado de preparación; no ve inicio de otros roles", async ({ browser }) => {
    const ctx = await nuevoContexto(browser); const page = await ctx.newPage();
    try {
      await iniciarSesion(page, "editor_e2e_inicio");
      const ini = page.getByTestId("inicio-editor");
      await expect(ini.getByRole("listitem").first()).toContainText("Sin preparar");
      const dias = (await ini.getByRole("listitem").allTextContents()).map((x) => (/(\d\d)\/(\d\d)\/(\d{4})/.exec(x) ?? []).slice(1).reverse().join("-"));
      expect(dias.length).toBeGreaterThan(1); expect(dias[0]).toBe(dia(1)); expect([...dias].sort()).toEqual(dias);
      await expect(page.getByTestId("inicio-delegado")).toHaveCount(0);
      expect(await violacionesAxe(page)).toEqual([]);
      if (process.env["E2E_VER"]) await page.screenshot({ path: `${process.env["E2E_VER"]}/editor.png`, fullPage: true });
      await page.getByRole("link", { name: "Trabajo sin conexión" }).click();
      await page.getByRole("button", { name: "Preparar este dispositivo" }).click();
      await expect(page.getByTestId("estado-preparacion")).toContainText("Listo");
      await page.goto("/#/mis-partidos");
      await expect(page.getByTestId("estado-dispositivo").first()).toContainText("Preparado sin conexión");
      const propios = page.getByRole("list", { name: "Mis partidos" }).locator(":scope > li").filter({ hasText: NOMBRE });   // solo los 2 asignados de 6
      await expect(propios).toHaveCount(2);
      for (const [k, i] of [[0, 1], [1, 0]] as const) { await expect(propios.nth(k)).toContainText(partidos[i]!.local.nombre); await expect(propios.nth(k)).toContainText(partidos[i]!.visitante.nombre); }
      expect(await violacionesAxe(page)).toEqual([]);
      await page.goto("/#/panel");
      await expect(page.getByText("Su cuenta no tiene un rol administrativo.")).toBeVisible();
      await expect(page.getByTestId("inicio-alertas")).toHaveCount(0);
    } finally { await ctx.close(); }
  });

  test("delegado: ve solo su equipo y llega al calendario publicado", async ({ browser }) => {
    const ctx = await nuevoContexto(browser); const page = await ctx.newPage();
    try {
      await iniciarSesion(page, "delegado_e2e_inicio");
      const li = page.getByTestId("inicio-delegado").getByRole("listitem").filter({ hasText: NOMBRE });
      await expect(li).toContainText("Cartago FC");
      await expect(page.getByTestId("inicio-delegado")).not.toContainText("Real Alajuela");
      await expect(page.getByTestId("inicio-editor")).toHaveCount(0);
      expect(await violacionesAxe(page)).toEqual([]);
      await li.getByRole("link", { name: "Calendario y resultados publicados" }).click();
      await expect(page.getByRole("heading", { name: NOMBRE })).toBeVisible();
    } finally { await ctx.close(); }
  });

  test("dueño: alertas y próximos partidos en el panel; el QR publicado abre la página pública", async ({ browser }) => {
    const ctx = await nuevoContexto(browser); const page = await ctx.newPage();
    try {
      await iniciarSesion(page, "dueno2_e2e_inicio");
      await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(fx.usuarios["dueno2_e2e_inicio"]!.secreto_hex!, "hex")));
      await page.getByRole("button", { name: "Verificar" }).click();
      await page.getByRole("button", { name: "Ir al panel" }).click();
      const alerta = page.getByTestId("inicio-alertas").getByRole("listitem").filter({ hasText: NOMBRE });
      await expect(alerta).toContainText("Sin editor: 1");
      await expect(page.getByTestId("inicio-proximos")).toContainText(NOMBRE);
      expect(await violacionesAxe(page)).toEqual([]);
      if (process.env["E2E_VER"]) await page.screenshot({ path: `${process.env["E2E_VER"]}/panel.png`, fullPage: true });
      await page.getByRole("button", { name: "Ir a torneos" }).click();
      await expect(page.getByRole("list", { name: "Torneos" }).getByRole("listitem").filter({ hasText: NOMBRE })).toContainText("Publicado");
      await page.getByRole("link", { name: NOMBRE }).click();
      await expect(page.getByTestId("codigo-qr")).toBeVisible();
      expect(await violacionesAxe(page)).toEqual([]);
      // Se decodifica el archivo que se descarga, como lo haría un teléfono.
      const img = await page.getByRole("link", { name: "Descargar código QR" }).evaluate(async (a) => {
        const i = new Image(); i.src = (a as HTMLAnchorElement).href; await i.decode();
        const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d")!; x.drawImage(i, 0, 0, 512, 512);
        return [...x.getImageData(0, 0, 512, 512).data];
      });
      const url = jsQR(Uint8ClampedArray.from(img), 512, 512)?.data;
      expect(url).toBe(`${BASE}/#/publico/${torneo}`);
      const anonimo = await nuevoContexto(browser);
      try { const v = await anonimo.newPage(); await v.goto(url!); await expect(v.getByRole("heading", { name: NOMBRE })).toBeVisible(); } finally { await anonimo.close(); }
    } finally { await ctx.close(); }
  });

  test("RF-ADM-03: el dueño filtra el historial por torneo, tipo, persona y fecha, y ve qué cambió", async ({ browser }) => {
    // Datos propios para la paginación (> 20 registros): no depende de lo que dejen otros archivos de prueba.
    for (let i = 0; i < 6; i++) for (const publicar of [false, true]) await llamar("/rpc/publicar_torneo", dueno, { torneo_id: torneo, publicar, ...(publicar ? {} : { motivo: "Prueba de historial" }) });
    const ctx = await nuevoContexto(browser); const page = await ctx.newPage();
    try {
      await iniciarSesion(page, "dueno3_e2e_inicio");
      await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(fx.usuarios["dueno3_e2e_inicio"]!.secreto_hex!, "hex")));
      await page.getByRole("button", { name: "Verificar" }).click();
      await page.getByRole("button", { name: "Ir al panel" }).click();
      await page.getByRole("button", { name: "Accesos e invitaciones" }).click();
      await page.getByRole("link", { name: "Auditoría" }).click();
      const filas = page.getByTestId("evento-auditoria");
      await page.getByLabel("Torneo", { exact: true }).selectOption(torneo);
      await page.getByLabel("Qué cambió").selectOption({ label: "Equipos" });
      await expect(filas).toHaveCount(4);
      for (const x of await filas.allTextContents()) { expect(x).toContain("Equipo inscrito"); expect(x).toContain(NOMBRE); }
      await filas.first().getByText("Ver cambios").click();
      await expect(filas.first()).toContainText("LIM");
      expect(await filas.first().textContent()).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);                 // sin identificadores internos
      expect(await violacionesAxe(page)).toEqual([]);
      if (process.env["E2E_VER"]) await page.screenshot({ path: `${process.env["E2E_VER"]}/historial.png`, fullPage: true });
      await page.getByLabel("Hasta el día").fill(dia(-1));
      await expect(page.getByText("Ningún registro coincide con los filtros.")).toBeVisible();
      await page.getByLabel("Desde el día").fill(dia(0));
      await expect(page.getByRole("alert")).toContainText("El día inicial debe ser anterior o igual al final.");
      expect(await violacionesAxe(page)).toEqual([]);
      await page.getByLabel("Hasta el día").fill(dia(0));
      await expect(filas).toHaveCount(4);
      await page.getByLabel("Quién lo hizo").selectOption({ label: fx.usuarios["dueno_e2e_inicio"]!.correo });
      await expect(filas).toHaveCount(4);
      await page.getByRole("button", { name: "Quitar filtros" }).click();
      await expect(filas).toHaveCount(20);
      await page.getByRole("button", { name: "Cargar más eventos" }).click();
      await expect.poll(() => filas.count()).toBeGreaterThan(20);
    } finally { await ctx.close(); }
  });

  test("RF-ACC-17: otro dueño levanta la restricción histórica; el organizador interesado la ve pero no puede levantarla", async ({ browser }) => {
    const org = fx.usuarios["organizador_e2e_inicio"]!, motivo = "Dejó de representar al equipo";
    await llamar("/rpc/asignar_organizador", dueno, { torneo_id: torneo, usuario_id: org.id, motivo: "Apoyo" });
    await darRolTorneo("torneo_test_e2e", NOMBRE, org.correo, "delegado", "Real Alajuela");
    await llamar("/rpc/revocar_acceso", dueno, { usuario_id: org.id, rol: "delegado", torneo_id: torneo, motivo: "Cambio de delegado" });
    const abrir = async (clave: string, seccion: string) => {
      const ctx = await nuevoContexto(browser), page = await ctx.newPage();
      await iniciarSesion(page, clave);
      await page.getByLabel("Código de 6 dígitos").fill(codigoDe(Buffer.from(fx.usuarios[clave]!.secreto_hex!, "hex")));
      await page.getByRole("button", { name: "Verificar" }).click();
      await expect(page.getByTestId("nivel")).toHaveText("aal2");
      await page.goto(`/#/torneos/${torneo}/${seccion}`);
      return { ctx, page };
    };
    const o = await abrir("organizador_e2e_inicio", "calendario");
    const d = await abrir("dueno4_e2e_inicio", "accesos");
    try {
      const propio = o.page.getByTestId("partido").filter({ hasText: "Real Alajuela" }).first();
      await expect(o.page.getByText("Conflicto de interés (RT-14)")).toBeVisible();
      await expect(propio.getByRole("button", { name: "Ajustar partido" })).toHaveCount(0);
      await o.page.getByRole("link", { name: "Accesos" }).click();
      await expect(o.page.getByTestId("conflicto")).toContainText("Restringida: fue delegada");
      await expect(o.page.getByRole("button", { name: /Levantar restricción/ })).toHaveCount(0);

      const fila = d.page.getByTestId("conflicto").filter({ hasText: org.correo });
      await fila.getByRole("button", { name: /Levantar restricción/ }).click();
      await fila.getByRole("button", { name: "Confirmar levantamiento" }).click();
      await expect(fila.getByText("Indique el motivo del levantamiento.")).toBeVisible();
      expect(await violacionesAxe(d.page)).toEqual([]);
      await fila.getByLabel("Motivo del levantamiento").fill(motivo);
      await fila.getByRole("button", { name: "Confirmar levantamiento" }).click();
      await expect(d.page.getByText(`Se levantó la restricción de ${org.correo} sobre Real Alajuela.`)).toBeVisible();
      await expect(fila).toContainText("Restricción levantada"); await expect(fila).toContainText(motivo);
      expect(await violacionesAxe(d.page)).toEqual([]);
      if (process.env["E2E_VER"]) await d.page.screenshot({ path: `${process.env["E2E_VER"]}/conflictos.png`, fullPage: true });

      await o.page.getByRole("link", { name: "Calendario" }).click();
      await expect(propio.getByRole("button", { name: "Ajustar partido" })).toBeVisible();
      await expect(o.page.getByText("Conflicto de interés (RT-14)")).toHaveCount(0);
    } finally { await o.ctx.close(); await d.ctx.close(); }
  });

  test("toda vista pública enlaza el aviso de privacidad, que se declara provisional", async ({ page }) => {
    for (const r of ["publico", `publico/${torneo}`, `publico/${torneo}/calendario`, `publico/${randomUUID()}`]) {
      await page.goto(`/#/${r}`);
      await expect(page.getByRole("link", { name: "Aviso de privacidad" })).toBeVisible();
    }
    await page.getByRole("link", { name: "Aviso de privacidad" }).click();
    await expect(page.getByText("Texto provisional")).toBeVisible();
    expect(await violacionesAxe(page)).toEqual([]);
  });
});
