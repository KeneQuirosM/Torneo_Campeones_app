// SOLO DESARROLLO. Prepara la base torneo_test_gw (migraciones + semillas sintéticas) y ejecuta las pruebas de la pasarela.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { RAIZ, cargarOCrearEnv, exigirEntornoDesarrollo } from "./comun.ts";
import { aplicarMigraciones, asegurarBase, asegurarPaquetesYServidor, prepararRoles, recrearBase } from "./preparar-entorno.ts";
import { sembrar } from "./sembrar.ts";

exigirEntornoDesarrollo();
const env = cargarOCrearEnv();
asegurarPaquetesYServidor();
prepararRoles(env);
await recrearBase(env, "torneo_test_gw");
await asegurarBase(env, "torneo_test_gw");
await aplicarMigraciones(env, "torneo_test_gw", true);
await sembrar(env, "torneo_test_gw");
const r = spawnSync("pnpm", ["--filter", "@torneo/dev", "exec", "vitest", "run", ...process.argv.slice(2)], { cwd: RAIZ, stdio: "inherit", env: { ...process.env, DEV_DB: "torneo_test_gw" } });
process.exit(r.status ?? 1);
