import { defineConfig } from "vite";

// Prototipo local: sin despliegue, sin servicios externos. `base` relativo para abrir `dist/` desde disco.
export default defineConfig({
  base: "./",
  server: { host: "127.0.0.1", port: 5173, strictPort: false },
  preview: { host: "127.0.0.1", port: 4173 },
  build: { target: "es2020" },
});
