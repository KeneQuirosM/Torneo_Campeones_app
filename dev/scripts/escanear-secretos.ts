// Verifica (1) que no haya secretos en el repositorio ni en el bundle y (2) la frontera desarrollo/producción.
import { readFileSync, readdirSync, statSync, existsSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { RAIZ } from "./comun.ts";

const hallazgos: string[] = [];
const ignorarRuta = (r: string): boolean => /^(\.dev|node_modules|\.git)\//.test(r) || /(^|\/)node_modules\//.test(r) || r === "pnpm-lock.yaml";

function listarArchivos(): string[] {
  const r = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: RAIZ, encoding: "utf8" });
  return r.stdout.split("\n").filter((f) => f && !ignorarRuta(f) && existsSync(join(RAIZ, f)));
}
function recorrer(dir: string, salida: string[] = []): string[] {
  if (!existsSync(dir)) return salida;
  for (const e of readdirSync(dir)) { const p = join(dir, e); if (statSync(p).isDirectory()) recorrer(p, salida); else salida.push(p); }
  return salida;
}
const leer = (ruta: string): string | null => { try { const b = readFileSync(ruta); return b.includes(0) ? null : b.toString("utf8"); } catch { return null; } };

// ---- 1. Secretos ----
const PATRONES: [string, RegExp][] = [
  ["clave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["token tipo JWT", /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/],
  ["clave AWS", /AKIA[0-9A-Z]{16}/],
  ["token GitHub", /gh[pousr]_[A-Za-z0-9]{36,}/],
  ["cadena hexadecimal larga (posible clave)", /\b[0-9a-f]{48,}\b/i],
  ["asignación literal de secreto", /(password|passwd|secret|api[_-]?key|private[_-]?key)["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i],
];
const rutas = listarArchivos().map((f) => join(RAIZ, f));
const bundles = ["apps/web/dist", "apps/web/dist-verificacion"].flatMap((d) => recorrer(join(RAIZ, d)));
const aEscanear = [...new Set([...rutas, ...bundles])];
const exactos: string[] = [];
try {
  const env = JSON.parse(readFileSync(join(RAIZ, ".dev", "env.json"), "utf8")) as Record<string, string | number>;
  for (const v of Object.values(env)) if (typeof v === "string" && v.length >= 16) exactos.push(v);
  for (const f of readdirSync(join(RAIZ, ".dev")).filter((n) => n.startsWith("fixtures."))) {
    const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", f), "utf8")) as { usuarios: Record<string, { contrasena: string; secreto_base32: string | null; secreto_hex: string | null }> };
    for (const u of Object.values(fx.usuarios)) for (const v of [u.contrasena, u.secreto_base32, u.secreto_hex]) if (v) exactos.push(v);
  }
} catch { /* sin .dev: solo se aplican los patrones */ }

for (const ruta of aEscanear) {
  const t = leer(ruta); if (t === null) continue;
  const rel = relative(RAIZ, ruta);
  for (const [nombre, re] of PATRONES) {
    // Los documentos registran huellas SHA-256 públicas (64 hex): no son claves.
    if (nombre.startsWith("cadena hexadecimal") && rel.startsWith("docs/")) continue;
    if (re.test(t)) hallazgos.push(`${rel}: ${nombre}`);
  }
  for (const s of exactos) if (t.includes(s)) hallazgos.push(`${rel}: contiene un secreto generado del entorno de desarrollo`);
}
console.log(`Secretos: ${aEscanear.length} archivos revisados (${bundles.length} del bundle), ${exactos.length} valores exactos buscados.`);

// ---- 2. Frontera desarrollo / producción ----
const fuentes = ["apps", "packages"].flatMap((d) => recorrer(join(RAIZ, d))).filter((f) => /\.(ts|tsx|css|html)$/.test(f) && !/node_modules|\/dist/.test(f));
for (const f of fuentes) {
  const t = leer(f) ?? "";
  if (/from\s+["'][^"']*\/dev\//.test(t) || /@torneo\/dev/.test(t)) hallazgos.push(`${relative(RAIZ, f)}: importa código de dev/`);
}
for (const f of recorrer(join(RAIZ, "db", "migrations", "app"))) {
  const codigoSql = (leer(f) ?? "").replace(/--.*$/gm, "").replace(/'[^']*'/g, "''");
  if (/\bdev\.[a-z_]|\bdev_[a-z]/.test(codigoSql)) hallazgos.push(`${relative(RAIZ, f)}: una migración de app referencia dev`);
}
const salidaProd = join(RAIZ, "apps/web/dist-verificacion");
rmSync(salidaProd, { recursive: true, force: true });
const env2 = { ...process.env }; delete env2["VITE_MODO_DESARROLLO"]; delete env2["VITE_API_BASE"]; delete env2["VITE_AUTH_BASE"];
const b = spawnSync("pnpm", ["--filter", "@torneo/web", "exec", "vite", "build", "--outDir", "dist-verificacion", "--emptyOutDir"], { cwd: RAIZ, encoding: "utf8", env: env2 });
if (b.status !== 0) hallazgos.push("no se pudo compilar la web para verificar la frontera de producción");
const cod = recorrer(salidaProd).map((f) => leer(f) ?? "").join("\n");
for (const prohibido of ["dev-auth", "torneo-dev", "127.0.0.1:8787", "Entorno de desarrollo"]) {
  if (cod.includes(prohibido)) hallazgos.push(`la compilación de producción contiene «${prohibido}»`);
}
if (!cod.includes("Autenticación no configurada")) hallazgos.push("la compilación sin configuración no falla cerrado (falta el aviso de autenticación no configurada)");
const devBuild = recorrer(join(RAIZ, "apps/web/dist")).map((f) => leer(f) ?? "").join("\n");
console.log(`Frontera dev/producción: ${fuentes.length} fuentes de apps/packages revisadas; compilación sin configuración: ${cod.length > 0 ? "sin rastros de dev" : "vacía"}${devBuild.includes("dev-auth") ? "; la compilación de desarrollo sí incluye el emisor (esperado)" : ""}.`);
rmSync(salidaProd, { recursive: true, force: true });

if (hallazgos.length) { console.error("HALLAZGOS:\n" + hallazgos.map((h) => " - " + h).join("\n")); process.exit(1); }
console.log("OK: sin hallazgos.");
