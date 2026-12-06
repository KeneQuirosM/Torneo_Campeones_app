// SOLO DESARROLLO. Segundo factor sintético (TOTP, RFC 6238) con parámetros de desarrollo configurables.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generarSecreto(): Buffer {
  return randomBytes(20);
}

export function base32(datos: Uint8Array): string {
  let bits = 0, valor = 0, salida = "";
  for (const b of datos) {
    valor = (valor << 8) | b; bits += 8;
    while (bits >= 5) { salida += ALFABETO[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) salida += ALFABETO[(valor << (5 - bits)) & 31];
  return salida;
}

export interface ParametrosTotp { periodo: number; digitos: number; tolerancia: number }

export function paso(ahoraMs: number, periodo: number): number {
  return Math.floor(ahoraMs / 1000 / periodo);
}

export function codigo(secreto: Uint8Array, pasoActual: number, digitos: number): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(pasoActual));
  const h = createHmac("sha1", secreto).update(contador).digest();
  const desplazamiento = (h[h.length - 1] ?? 0) & 0x0f;
  const bin =
    (((h[desplazamiento] ?? 0) & 0x7f) << 24) | (((h[desplazamiento + 1] ?? 0) & 0xff) << 16) |
    (((h[desplazamiento + 2] ?? 0) & 0xff) << 8) | ((h[desplazamiento + 3] ?? 0) & 0xff);
  return String(bin % 10 ** digitos).padStart(digitos, "0");
}

/** Devuelve el paso que coincide (dentro de la tolerancia) o null. Comparación en tiempo constante. */
export function verificarCodigo(secreto: Uint8Array, recibido: string, p: ParametrosTotp, ahoraMs = Date.now()): number | null {
  if (!new RegExp(`^[0-9]{${p.digitos}}$`).test(recibido)) return null;
  const base = paso(ahoraMs, p.periodo);
  let encontrado: number | null = null;
  for (let d = -p.tolerancia; d <= p.tolerancia; d++) {
    const esperado = Buffer.from(codigo(secreto, base + d, p.digitos));
    if (timingSafeEqual(esperado, Buffer.from(recibido))) encontrado = base + d;
  }
  return encontrado;
}
