import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { codigoDe, fx, iniciarSesion, violacionesAxe } from "./ayudas.ts";
import { darRolTorneo } from "../../dev/scripts/sql-prueba.ts";

// OFF-10/11/24 · Una captura rechazada se conserva con su plazo a la vista, se puede exportar aunque el partido ya no esté asignado, y al vencer deja constancia.
const API = "http://127.0.0.1:8788", BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173", DIA = 86_400_000;
const NOMBRE = `Liga Retencion ${randomUUID().slice(0, 6)}`;
const llamar = async (ruta: string, token: string | null, cuerpo: unknown): Promise<any> => {
  const r = await fetch(`${API}${ruta}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${ruta} ${r.status} ${JSON.stringify(j)}`);
  return j;
};
const fecha = (t: number): string => new Date(t).toLocaleDateString("es-CR", { dateStyle: "long", timeZone: "America/Costa_Rica" });

test("captura rechazada: plazo visible, resumen exportable tras perder la asignación, aviso previo y constancia al vencer", async ({ browser }) => {
  const u = fx.usuarios["dueno_e2e_ret"]!, ed = fx.usuarios["editor_e2e_ret"]!;
  const t0 = (await llamar("/dev-auth/iniciar-sesion", null, { correo: u.correo, contrasena: u.contrasena })).token as string;
  const dueno = (await llamar("/dev-auth/mfa/verificar", t0, { codigo: codigoDe(Buffer.from(u.secreto_hex!, "hex")) })).token as string;
  const torneo = (await llamar("/rpc/crear_torneo", dueno, { clave_idempotencia: randomUUID(), nombre: NOMBRE, temporada: "2026", vueltas: 1 })).resultado.torneo.id as string;
  const equipos: string[] = [];
  for (const [n, ab] of [["Real Alajuela", "RAL"], ["Cartago FC", "CAR"]]) equipos.push((await llamar("/rpc/inscribir_equipo", dueno, { torneo_id: torneo, nombre: n, abreviatura: ab, color_principal: "#0A2358", color_secundario: "#FFFFFF" })).equipo.id);
  await darRolTorneo("torneo_test_e2e", NOMBRE, ed.correo, "editor");
  await llamar("/rpc/confirmar_calendario", dueno, { torneo_id: torneo, modo: "manual", orden: equipos });
  const partido = async (): Promise<any> => (await llamar("/rpc/obtener_resultados", dueno, { torneo_id: torneo })).jornadas[0].partidos[0];
  const p = await partido();
  await llamar("/rpc/asignar_editor", dueno, { torneo_id: torneo, partido_id: p.id, editor_id: ed.id });
  await llamar("/rpc/operar_partido", dueno, { torneo_id: torneo, partido_id: p.id, operacion: "iniciar", version_base: p.version, clave_idempotencia: randomUUID(), datos: {} });

  const ctx = await browser.newContext({ baseURL: BASE, locale: "es-CR", timezoneId: "America/Costa_Rica", viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const inicio = Date.now();
  const entrar = async (): Promise<void> => { await iniciarSesion(page, "editor_e2e_ret"); await expect(page.getByTestId("correo")).toHaveText(ed.correo); await page.goto("/#/captura"); };
  try {
    await page.clock.install();
    await entrar();
    await page.getByRole("button", { name: "Preparar este dispositivo" }).click();
    await expect(page.getByTestId("captura-partido")).toHaveCount(1);
    await ctx.setOffline(true);
    await page.getByLabel(/^Goles de Real Alajuela/).fill("3"); await page.getByLabel(/^Goles de Cartago FC/).fill("1");
    await page.getByRole("button", { name: "Guardar marcador" }).click();
    await expect(page.getByTestId("pendientes")).toHaveText("1");
    await llamar("/rpc/quitar_editor", dueno, { torneo_id: torneo, partido_id: p.id, motivo: "Reasignación sintética" });
    await ctx.setOffline(false);
    const op = page.getByTestId("op-local");
    await expect(op).toHaveAttribute("data-estado", "rechazada", { timeout: 20_000 });
    await expect(op).toContainText(`Se conserva en este dispositivo hasta el ${fecha(inicio + 30 * DIA)}`);

    // El partido ya no está asignado: al volver a preparar desaparece, pero lo capturado sigue identificado y se puede exportar.
    await page.getByRole("button", { name: "Volver a preparar" }).click();
    await expect(page.getByTestId("captura-partido")).toHaveCount(0);
    await expect(page.getByTestId("panel-cola").getByRole("heading", { name: "CAR - RAL" })).toBeVisible();
    await page.getByRole("button", { name: /^Copiar resumen/ }).click();
    await expect(page.getByText("Resumen copiado (no oficial)")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`partido ${p.id}\nCAR 1 - 3 RAL\n(marcador local, no oficial)`);
    expect(await violacionesAxe(page)).toEqual([]);
    if (process.env["E2E_VER"]) await page.screenshot({ path: `${process.env["E2E_VER"]}/rechazada.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);   // cabe en 390 px
    expect((await partido()).goles_local ?? 0).toBe(0);                                   // nada de esto llegó a ser oficial

    // Día 23: sin aviso. Día 29: aviso de 1 día. Día 31: se elimina y queda constancia hasta leerla.
    const dia = async (n: number): Promise<void> => { await page.goto("about:blank"); await page.clock.setSystemTime(inicio + n * DIA - 60_000); await page.goto("/"); await entrar(); await expect(page.getByTestId("panel-cola")).toBeVisible(); };
    await dia(22.9); await expect(op).toHaveCount(1); await expect(page.getByText("Operaciones por vencer")).toHaveCount(0);
    await dia(29.5); await expect(op).toHaveCount(1); await expect(page.getByText("vencen en 1 día o menos")).toBeVisible();
    await dia(31); await expect(op).toHaveCount(0);
    await expect(page.getByText(`Se eliminó 1 operación sin resolver de este dispositivo el ${fecha(inicio + 31 * DIA - 60_000)}`)).toBeVisible();
    expect(await violacionesAxe(page)).toEqual([]);
    await dia(32); await expect(page.getByText("Se eliminó 1 operación sin resolver")).toBeVisible();   // sigue tras reabrir
    await page.getByRole("button", { name: "Entendido" }).click();
    await expect(page.getByText("Se eliminó 1 operación sin resolver")).toHaveCount(0);
    await dia(33); await expect(page.getByText("Se eliminó 1 operación sin resolver")).toHaveCount(0);
  } finally { await ctx.close(); }
});
