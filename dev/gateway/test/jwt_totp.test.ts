// Pruebas unitarias (sin base de datos): tokens sintéticos y segundo factor de desarrollo.
import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { AUDIENCIA, EMISOR, TokenInvalido, firmar, verificar, type Reclamos } from "../src/jwt.ts";
import { base32, codigo, generarSecreto, paso, verificarCodigo } from "../src/totp.ts";

const CLAVE = Buffer.from("a".repeat(64), "hex");
const SUB = "11111111-1111-4111-8111-111111111111";
const SID = "22222222-2222-4222-8222-222222222222";
const ahora = 1_800_000_000;
const base = (extra: Partial<Reclamos> = {}): Reclamos => ({
  iss: EMISOR, aud: AUDIENCIA, sub: SUB, sid: SID, iat: ahora, exp: ahora + 900, aal: "aal1",
  amr: [{ method: "password", timestamp: ahora }], ...extra,
});
const motivo = (fn: () => unknown): string | undefined => { try { fn(); return undefined; } catch (e) { return e instanceof TokenInvalido ? e.motivo : "otro"; } };
const reemplazarCarga = (t: string, cambios: object): string => {
  const [h, c, f] = t.split(".") as [string, string, string];
  const carga = { ...(JSON.parse(Buffer.from(c, "base64url").toString()) as object), ...cambios };
  return `${h}.${Buffer.from(JSON.stringify(carga)).toString("base64url")}.${f}`;
};

describe("tokens sintéticos (jwt.ts)", () => {
  it("acepta un token válido y devuelve los reclamos", () => {
    const r = verificar(firmar(base(), CLAVE), CLAVE, ahora + 10);
    expect(r.sub).toBe(SUB); expect(r.aal).toBe("aal1"); expect(r.amr[0]?.method).toBe("password");
  });
  it("rechaza una carga alterada (firma ya no coincide)", () => {
    expect(motivo(() => verificar(reemplazarCarga(firmar(base(), CLAVE), { aal: "aal2" }), CLAVE, ahora + 1))).toBe("firma");
  });
  it("rechaza firma de otra clave", () => {
    expect(motivo(() => verificar(firmar(base(), Buffer.from("b".repeat(64), "hex")), CLAVE, ahora + 1))).toBe("firma");
  });
  it("rechaza alg=none", () => {
    const h = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const c = Buffer.from(JSON.stringify(base())).toString("base64url");
    expect(motivo(() => verificar(`${h}.${c}.AAAA`, CLAVE, ahora + 1))).toBe("algoritmo");
  });
  it("rechaza otro algoritmo firmado correctamente (HS512)", () => {
    const h = Buffer.from(JSON.stringify({ alg: "HS512", typ: "JWT" })).toString("base64url");
    const c = Buffer.from(JSON.stringify(base())).toString("base64url");
    const f = createHmac("sha512", CLAVE).update(`${h}.${c}`).digest("base64url");
    expect(motivo(() => verificar(`${h}.${c}.${f}`, CLAVE, ahora + 1))).toBe("algoritmo");
  });
  it("rechaza formatos inválidos", () => {
    for (const t of ["", "a.b", "a.b.c.d", "!!!.###.$$$", "x".repeat(5000)]) expect(motivo(() => verificar(t, CLAVE, ahora))).toBe("formato");
  });
  it("rechaza tokens vencidos (exp en el pasado o igual a ahora)", () => {
    expect(motivo(() => verificar(firmar(base(), CLAVE), CLAVE, ahora + 900))).toBe("vencido");
    expect(motivo(() => verificar(firmar(base(), CLAVE), CLAVE, ahora + 5000))).toBe("vencido");
  });
  it("rechaza emisor y audiencia incorrectos", () => {
    expect(motivo(() => verificar(firmar(base({ iss: "otro" }), CLAVE), CLAVE, ahora + 1))).toBe("emisor");
    expect(motivo(() => verificar(firmar(base({ aud: "otra" }), CLAVE), CLAVE, ahora + 1))).toBe("audiencia");
  });
  it("rechaza iat en el futuro", () => {
    expect(motivo(() => verificar(firmar(base({ iat: ahora + 3600, exp: ahora + 7200 }), CLAVE), CLAVE, ahora))).toBe("iat_futuro");
  });
  it("rechaza reclamos mal formados", () => {
    expect(motivo(() => verificar(firmar(base({ sub: "no-uuid" }), CLAVE), CLAVE, ahora + 1))).toBe("reclamos");
    expect(motivo(() => verificar(firmar(base({ sid: "xyz" }), CLAVE), CLAVE, ahora + 1))).toBe("reclamos");
    expect(motivo(() => verificar(firmar(base({ aal: "aal9" as "aal1" }), CLAVE), CLAVE, ahora + 1))).toBe("reclamos");
    expect(motivo(() => verificar(firmar(base({ amr: [{ method: "sms" as "totp", timestamp: 1 }] }), CLAVE), CLAVE, ahora + 1))).toBe("reclamos");
    expect(motivo(() => verificar(firmar(base({ exp: "x" as unknown as number }), CLAVE), CLAVE, ahora + 1))).toBe("reclamos");
  });
});

describe("segundo factor de desarrollo (totp.ts)", () => {
  it("coincide con el vector RFC 6238 (SHA-1, T = 59 s → 94287082 con 8 dígitos)", () => {
    expect(codigo(Buffer.from("12345678901234567890"), Math.floor(59 / 30), 8)).toBe("94287082");
  });
  it("acepta el código actual y la tolerancia configurada; rechaza fuera de ella", () => {
    const s = generarSecreto(); const t = 1_700_000_000_000; const p = { periodo: 30, digitos: 6, tolerancia: 1 };
    expect(verificarCodigo(s, codigo(s, paso(t, 30), 6), p, t)).toBe(paso(t, 30));
    expect(verificarCodigo(s, codigo(s, paso(t, 30) - 1, 6), p, t)).toBe(paso(t, 30) - 1);
    expect(verificarCodigo(s, codigo(s, paso(t, 30) - 2, 6), p, t)).toBeNull();
    expect(verificarCodigo(s, codigo(s, paso(t, 30) - 1, 6), { ...p, tolerancia: 0 }, t)).toBeNull();
  });
  it("rechaza formatos de código inválidos", () => {
    const s = generarSecreto(); const p = { periodo: 30, digitos: 6, tolerancia: 1 };
    for (const c of ["", "12345", "1234567", "abcdef", "12 456"]) expect(verificarCodigo(s, c, p)).toBeNull();
  });
  it("codifica en base32", () => { expect(base32(Buffer.from("foobar"))).toBe("MZXW6YTBOI"); });
});
