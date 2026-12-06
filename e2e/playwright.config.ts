import { defineConfig } from "@playwright/test";

// El navegador preinstalado de la sesión se usa tal cual (no se instala nada). Sin trazas por defecto.
export default defineConfig({
  testDir: "tests",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: [["list"], ["json", { outputFile: "../.dev/e2e-resultados.json" }]],
  use: {
    baseURL: process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:4173",
    trace: "off",
    launchOptions: { executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] },
    locale: "es-CR",
    viewport: { width: 390, height: 844 },
  },
});
