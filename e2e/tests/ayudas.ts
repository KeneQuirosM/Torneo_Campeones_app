import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { codigo, paso } from "../../dev/gateway/src/totp.ts";
import type { Fixtures } from "../../dev/scripts/sembrar.ts";

export const fx = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", ".dev", "fixtures.torneo_test_e2e.json"), "utf8")) as Fixtures;

export function decodificarBase32(s: string): Buffer {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, valor = 0; const salida: number[] = [];
  for (const ch of s.replace(/=+$/, "")) { valor = (valor << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { salida.push((valor >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(salida);
}
export const codigoDe = (secreto: Buffer): string => codigo(secreto, paso(Date.now(), 30), 6);

export async function iniciarSesion(page: Page, clave: string): Promise<void> {
  const u = fx.usuarios[clave]!;
  await page.goto("/#/ingresar");
  await page.getByLabel("Correo electrónico").fill(u.correo);
  await page.getByLabel("Contraseña").fill(u.contrasena);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

/** Accesibilidad automatizada (axe-core, reglas WCAG 2.x A y AA). Devuelve las violaciones para poder afirmarlas. */
export async function violacionesAxe(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} nodo(s) — ${v.help}`);
}
