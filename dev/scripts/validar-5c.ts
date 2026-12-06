// SOLO DESARROLLO. Validación funcional de 5C (roles, permisos e invitaciones): recrea torneo_dev, levanta pasarela y vista previa locales y ejecuta
// el recorrido de e2e/demo con la interfaz real. Uso: pnpm dev:validar5c
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { RAIZ, cargarOCrearEnv, exigirEntornoDesarrollo } from "./comun.ts";
import { aplicarMigraciones, asegurarBase, asegurarPaquetesYServidor, prepararRoles, recrearBase } from "./preparar-entorno.ts";
import { sembrar } from "./sembrar.ts";

exigirEntornoDesarrollo();
const env = cargarOCrearEnv();
asegurarPaquetesYServidor(); prepararRoles(env);
await recrearBase(env, "torneo_dev"); await asegurarBase(env, "torneo_dev"); await aplicarMigraciones(env, "torneo_dev", true); await sembrar(env, "torneo_dev");
const API = "8789";
const b = spawnSync("pnpm", ["--filter", "@torneo/web", "build"], { cwd: RAIZ, stdio: "inherit", env: { ...process.env, VITE_API_BASE: `http://127.0.0.1:${API}`, VITE_MODO_DESARROLLO: "1" } });
if (b.status !== 0) process.exit(b.status ?? 1);
const hijos: ChildProcess[] = [];
const matar = (): void => { for (const h of hijos) h.kill("SIGTERM"); };
process.on("exit", matar);
hijos.push(spawn("node", ["dev/gateway/src/server.ts"], { cwd: RAIZ, stdio: "inherit", env: { ...process.env, DEV_DB: "torneo_dev", GATEWAY_PORT: API, WEB_ORIGINS: "http://127.0.0.1:4173" } }));
hijos.push(spawn("pnpm", ["--filter", "@torneo/web", "exec", "vite", "preview"], { cwd: RAIZ, stdio: "ignore" }));
for (const u of [`http://127.0.0.1:${API}/salud`, "http://127.0.0.1:4173/"]) {
  let listo = false;
  for (let i = 0; i < 60 && !listo; i++) { listo = await fetch(u).then((r) => r.ok).catch(() => false); if (!listo) await new Promise((o) => setTimeout(o, 500)); }
  if (!listo) { console.error(`No respondió ${u}`); matar(); process.exit(1); }
}
const r = spawnSync("pnpm", ["--filter", "@torneo/e2e", "exec", "playwright", "test", "-c", "playwright.demo.config.ts", "validacion5c.spec.ts", ...process.argv.slice(2)], { cwd: RAIZ, stdio: "inherit", env: process.env });
matar();
process.exit(r.status ?? 1);
