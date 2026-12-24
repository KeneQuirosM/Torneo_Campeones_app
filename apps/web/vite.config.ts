import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import preact from "@preact/preset-vite";
import { FORMATOS_COLA_COMPATIBLES } from "../../packages/domain/src/offline.ts";

/** Emite /sw.js con la lista exacta de archivos estáticos de esta compilación y una versión derivada de su contenido. */
function cascaron(): Plugin {
  const raiz = import.meta.dirname, publico = join(raiz, "public");
  return {
    name: "torneo-cascaron", apply: "build", enforce: "post",
    generateBundle: {
      order: "post",
      handler(_o, paquete) {
        const huella = createHash("sha256");
        const plantilla = readFileSync(join(raiz, "pwa", "sw.js"), "utf8");
        huella.update(plantilla);
        const archivos: string[] = [];
        for (const [nombre, s] of Object.entries(paquete).sort(([a], [b]) => a.localeCompare(b))) {
          archivos.push(nombre === "index.html" ? "/" : `/${nombre}`);
          huella.update(nombre).update(s.type === "chunk" ? s.code : s.source);
        }
        for (const f of (readdirSync(publico, { recursive: true, withFileTypes: true })).filter((x) => x.isFile()).map((x) => join(x.parentPath, x.name)).sort()) {
          archivos.push(f.slice(publico.length).replaceAll("\\", "/"));
          huella.update(readFileSync(f));
        }
        if (!archivos.includes("/")) this.error("El cascarón no incluye index.html");
        const fuente = plantilla.replace("__VERSION__", huella.digest("hex").slice(0, 16)).replace("__ARCHIVOS__", JSON.stringify(archivos)).replace("__FORMATOS_COLA__", JSON.stringify(FORMATOS_COLA_COMPATIBLES));
        this.emitFile({ type: "asset", fileName: "sw.js", source: fuente });
      },
    },
  };
}

export default defineConfig({
  plugins: [preact(), cascaron()],
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: { sourcemap: false, target: "es2022" },
});
