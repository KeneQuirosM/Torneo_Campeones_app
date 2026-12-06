// SOLO DESARROLLO. Prepara torneo_test_e2e, compila la web, levanta pasarela y vista previa locales y ejecuta Playwright.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { RAIZ, cargarOCrearEnv, exigirEntornoDesarrollo } from "./comun.ts";
import { aplicarMigraciones, asegurarBase, asegurarPaquetesYServidor, prepararRoles, recrearBase } from "./preparar-entorno.ts";
import { sembrar } from "./sembrar.ts";

exigirEntornoDesarrollo();
const env = cargarOCrearEnv();
asegurarPaquetesYServidor();
prepararRoles(env);
await recrearBase(env, "torneo_test_e2e");
await asegurarBase(env, "torneo_test_e2e");
await aplicarMigraciones(env, "torneo_test_e2e", true);
await sembrar(env, "torneo_test_e2e");

const PUERTO_API = "8788";
const build = spawnSync("pnpm", ["--filter", "@torneo/web", "build"], {
  cwd: RAIZ, stdio: "inherit", env: { ...process.env, VITE_API_BASE: `http://127.0.0.1:${PUERTO_API}`, VITE_MODO_DESARROLLO: "1" },
});
if (build.status !== 0) process.exit(build.status ?? 1);

const hijos: ChildProcess[] = [];
const matar = (): void => { for (const h of hijos) h.kill("SIGTERM"); };
process.on("exit", matar);
hijos.push(spawn("node", ["dev/gateway/src/server.ts"], { cwd: RAIZ, stdio: "inherit", env: { ...process.env, DEV_DB: "torneo_test_e2e", GATEWAY_PORT: PUERTO_API, WEB_ORIGINS: "http://127.0.0.1:4173" } }));
hijos.push(spawn("pnpm", ["--filter", "@torneo/web", "exec", "vite", "preview"], { cwd: RAIZ, stdio: "ignore" }));
for (const url of [`http://127.0.0.1:${PUERTO_API}/salud`, "http://127.0.0.1:4173/"]) {
  let listo = false;
  for (let i = 0; i < 60 && !listo; i++) { listo = await fetch(url).then((r) => r.ok).catch(() => false); if (!listo) await new Promise((ok) => setTimeout(ok, 500)); }
  if (!listo) { console.error(`No respondió ${url}`); matar(); process.exit(1); }
}
const r = spawnSync("pnpm", ["--filter", "@torneo/e2e", "exec", "playwright", "test", "--trace", "off", ...process.argv.slice(2)], { cwd: RAIZ, stdio: "inherit", env: process.env });
matar();
process.exit(r.status ?? 1);
