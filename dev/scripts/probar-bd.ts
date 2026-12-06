// SOLO DESARROLLO. Ejecuta las pruebas pgTAP: (1) base completa (app + dev) y (2) base solo-app (falla cerrado).
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { RAIZ, cargarOCrearEnv, exigirEntornoDesarrollo } from "./comun.ts";
import { adminClient, aplicarMigraciones, asegurarBase, asegurarPaquetesYServidor, prepararRoles, recrearBase } from "./preparar-entorno.ts";

interface Resumen { archivo: string; tests: number; fallidos: number; salida: string }

function prove(env: ReturnType<typeof cargarOCrearEnv>, base: string, archivos: string[]): Resumen[] {
  const out: Resumen[] = [];
  for (const a of archivos) {
    const r = spawnSync("pg_prove", ["-h", env.host, "-p", String(env.port), "-U", "torneo_dev_admin", "-d", base, "-v", a], {
      encoding: "utf8", env: { ...process.env, PGPASSWORD: env.admin_password },
    });
    const salida = (r.stdout ?? "") + (r.stderr ?? "");
    const ok = (salida.match(/^ok \d+/gm) ?? []).length;
    const no = (salida.match(/^not ok \d+/gm) ?? []).length;
    out.push({ archivo: a.replace(RAIZ + "/", ""), tests: ok + no, fallidos: no + (r.status === 0 ? 0 : (no === 0 ? 1 : 0)), salida });
  }
  return out;
}

async function principal(): Promise<void> {
  exigirEntornoDesarrollo();
  const env = cargarOCrearEnv();
  asegurarPaquetesYServidor();
  prepararRoles(env);
  const tests = readdirSync(join(RAIZ, "db", "tests")).filter((f) => f.endsWith(".sql")).sort().map((f) => join(RAIZ, "db", "tests", f));
  const filtro = process.env["PGTAP_FILTRO"];   // opcional: ejecuta solo los archivos cuyo nombre contenga este texto
  const completas = tests.filter((t) => !t.includes("_solo_app") && (!filtro || t.includes(filtro)));
  const soloApp = tests.filter((t) => t.includes("_solo_app") && !filtro);

  await recrearBase(env, "torneo_test_bd");
  await asegurarBase(env, "torneo_test_bd");
  await aplicarMigraciones(env, "torneo_test_bd", true);
  const c = adminClient(env, "torneo_test_bd"); await c.connect(); await c.query("CREATE EXTENSION pgtap"); await c.end();

  await recrearBase(env, "torneo_test_soloapp");
  await asegurarBase(env, "torneo_test_soloapp");
  await aplicarMigraciones(env, "torneo_test_soloapp", false);
  const d = adminClient(env, "torneo_test_soloapp"); await d.connect(); await d.query("CREATE EXTENSION pgtap"); await d.end();

  const res = [...prove(env, "torneo_test_bd", completas), ...prove(env, "torneo_test_soloapp", soloApp)];
  let total = 0, fall = 0;
  for (const r of res) {
    total += r.tests; fall += r.fallidos;
    console.log(`${r.fallidos === 0 ? "OK " : "FALLA"} ${r.archivo}: ${r.tests - r.fallidos} aprobadas, ${r.fallidos} fallidas`);
    if (r.fallidos > 0) console.log(r.salida.split("\n").filter((l) => /^not ok|^# |Failed|Parse errors|ERROR/.test(l)).slice(0, 30).join("\n"));
  }
  console.log(`TOTAL pgTAP: ${total - fall} aprobadas, ${fall} fallidas, ${total} casos`);
  const e = adminClient(env); await e.connect();
  await e.query("DROP DATABASE IF EXISTS torneo_test_bd WITH (FORCE)"); await e.query("DROP DATABASE IF EXISTS torneo_test_soloapp WITH (FORCE)"); await e.end();
  process.exit(fall === 0 && total > 0 ? 0 : 1);
}

principal().catch((e) => { console.error(String((e as Error).message)); process.exit(1); });
