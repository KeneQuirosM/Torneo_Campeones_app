// SOLO DESARROLLO. Crea (de forma idempotente) un torneo de demostración con equipos FICTICIOS en la base torneo_dev,
// usando exclusivamente las operaciones públicas de 5B a través de la pasarela (nada se escribe por SQL directo).
// Uso: pnpm dev:demo5b   (requiere haber ejecutado antes «pnpm dev:preparar»).
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RAIZ, exigirEntornoDesarrollo } from "./comun.ts";
import type { Fixtures } from "./sembrar.ts";
import { codigo, paso } from "../gateway/src/totp.ts";

exigirEntornoDesarrollo();
const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", "fixtures.torneo_dev.json"), "utf8")) as Fixtures;
const PUERTO = "8791";
const base = `http://127.0.0.1:${PUERTO}`;
const hijo = spawn("node", ["dev/gateway/src/server.ts"], { cwd: RAIZ, stdio: "ignore", env: { ...process.env, DEV_DB: "torneo_dev", GATEWAY_PORT: PUERTO } });
const salir = (c: number): never => { hijo.kill("SIGTERM"); process.exit(c); };

const post = async (ruta: string, token: string | undefined, cuerpo: unknown) => {
  const r = await fetch(base + ruta, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const t = await r.text();
  return { estado: r.status, json: (t ? JSON.parse(t) : null) as Record<string, any> | null };
};
try {
  let listo = false;
  for (let i = 0; i < 60 && !listo; i++) { listo = await fetch(`${base}/salud`).then((r) => r.ok).catch(() => false); if (!listo) await new Promise((ok) => setTimeout(ok, 500)); }
  if (!listo) throw new Error("La pasarela no respondió.");
  const u = fx.usuarios["dueno_5b"]!;
  const ini = await post("/dev-auth/iniciar-sesion", undefined, { correo: u.correo, contrasena: u.contrasena });
  if (ini.estado !== 200) throw new Error(`Inicio de sesión de demostración rechazado (${ini.estado}).`);
  const verificar = () => post("/dev-auth/mfa/verificar", ini.json!["token"], { codigo: codigo(Buffer.from(u.secreto_hex!, "hex"), paso(Date.now(), 30), 6) });
  let v = await verificar();
  if (v.estado === 401) {   // un código TOTP no se puede repetir: si se acaba de usar, se espera a la ventana siguiente
    await new Promise((ok) => setTimeout(ok, 31_000));
    v = await verificar();
  }
  if (v.estado !== 200) throw new Error(`Segundo factor de demostración rechazado (${v.estado}).`);
  const token = v.json!["token"] as string;

  // Clave de idempotencia FIJA: repetir el script no crea un segundo torneo.
  const t = await post("/rpc/crear_torneo", token, {
    clave_idempotencia: "5b5b5b5b-0000-4000-8000-000000000001", nombre: "Liga Nacional de Demostración",
    temporada: "2026-2027", descripcion: "Torneo ficticio para probar el flujo completo.", vueltas: 2,
  });
  if (![200, 201].includes(t.estado)) throw new Error(`No se pudo crear el torneo (${t.estado}).`);
  const torneoId = (t.json!["resultado"]?.["torneo"]?.["id"] ?? t.json!["resultado"]?.["id"]) as string;
  console.log(`Torneo ${t.estado === 201 ? "creado" : "ya existía"}: ${torneoId}`);

  const equipos: [string, string, string, string][] = [
    ["Real Alajuela", "RAL", "#C8102E", "#000000"], ["Peña FC", "PEN", "#0A2358", "#FFFFFF"], ["Pena FC", "PNA", "#B3001B", "#FFD701"],
    ["Club Cartaginés", "CAR", "#0057B8", "#FFFFFF"], ["Atlético Herediano", "HER", "#F2A900", "#C8102E"], ["Deportivo Limón", "LIM", "#00843D", "#FFFFFF"],
  ];
  for (const [nombre, abreviatura, p, s] of equipos) {
    const e = await post("/rpc/inscribir_equipo", token, { torneo_id: torneoId, nombre, abreviatura, color_principal: p, color_secundario: s });
    console.log(`  ${nombre}: ${e.estado === 200 || e.estado === 201 ? "inscrito" : e.estado === 409 ? "ya inscrito" : `rechazado (${e.estado})`}`);
  }
  console.log("Listo. Ingrese a la aplicación como dueño (dueno.con.mfa@ejemplo.invalid) para ver el torneo.");
  salir(0);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  salir(1);
}
