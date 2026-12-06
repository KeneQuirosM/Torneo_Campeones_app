// SOLO DESARROLLO. Emisor/verificador de tokens sintéticos HS256. No es el contrato definitivo del proveedor.
import { createHmac, timingSafeEqual } from "node:crypto";

export const EMISOR = "torneo-dev-emisor";
export const AUDIENCIA = "torneo-app";

export type MotivoToken =
  | "formato" | "algoritmo" | "firma" | "emisor" | "audiencia" | "vencido" | "iat_futuro" | "reclamos";

export class TokenInvalido extends Error {
  readonly motivo: MotivoToken;
  constructor(motivo: MotivoToken) { super(motivo); this.motivo = motivo; }
}

export interface Amr { method: "password" | "totp"; timestamp: number }
export interface Reclamos {
  iss: string; aud: string; sub: string; sid: string; iat: number; exp: number; aal: "aal1" | "aal2"; amr: Amr[];
}

const b64 = (b: Buffer | string): string => Buffer.from(b).toString("base64url");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function firmar(reclamos: Reclamos, clave: Buffer): string {
  const cabecera = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const carga = b64(JSON.stringify(reclamos));
  const firma = createHmac("sha256", clave).update(`${cabecera}.${carga}`).digest("base64url");
  return `${cabecera}.${carga}.${firma}`;
}

export function verificar(token: string, clave: Buffer, ahoraS = Math.floor(Date.now() / 1000)): Reclamos {
  if (typeof token !== "string" || token.length > 4096) throw new TokenInvalido("formato");
  const partes = token.split(".");
  if (partes.length !== 3 || partes.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) throw new TokenInvalido("formato");
  const [cab, car, fir] = partes as [string, string, string];
  let cabecera: unknown;
  try { cabecera = JSON.parse(Buffer.from(cab, "base64url").toString("utf8")); } catch { throw new TokenInvalido("formato"); }
  // Solo HS256: se rechaza «none» y cualquier otro algoritmo (evita confusión de algoritmos).
  if (typeof cabecera !== "object" || cabecera === null || (cabecera as { alg?: unknown }).alg !== "HS256") {
    throw new TokenInvalido("algoritmo");
  }
  const esperada = createHmac("sha256", clave).update(`${cab}.${car}`).digest();
  const recibida = Buffer.from(fir, "base64url");
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) throw new TokenInvalido("firma");
  let r: Partial<Reclamos>;
  try { r = JSON.parse(Buffer.from(car, "base64url").toString("utf8")) as Partial<Reclamos>; } catch { throw new TokenInvalido("formato"); }
  if (r.iss !== EMISOR) throw new TokenInvalido("emisor");
  if (r.aud !== AUDIENCIA) throw new TokenInvalido("audiencia");
  if (!Number.isInteger(r.exp) || !Number.isInteger(r.iat)) throw new TokenInvalido("reclamos");
  if ((r.exp as number) <= ahoraS) throw new TokenInvalido("vencido");
  if ((r.iat as number) > ahoraS + 5) throw new TokenInvalido("iat_futuro");
  if (typeof r.sub !== "string" || !UUID.test(r.sub) || typeof r.sid !== "string" || !UUID.test(r.sid)) throw new TokenInvalido("reclamos");
  if (r.aal !== "aal1" && r.aal !== "aal2") throw new TokenInvalido("reclamos");
  if (!Array.isArray(r.amr) || r.amr.some((a) => (a?.method !== "password" && a?.method !== "totp") || !Number.isInteger(a?.timestamp))) {
    throw new TokenInvalido("reclamos");
  }
  return r as Reclamos;
}
