import { defineConfig } from "@playwright/test";

// Validación funcional del hito 2 contra el entorno de desarrollo real (base torneo_dev, pasarela y vista previa locales).
export default defineConfig({
  testDir: "demo",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "off",
    launchOptions: { executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] },
    locale: "es-CR",
    viewport: { width: 390, height: 844 },
  },
});
