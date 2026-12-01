// Prueba de humo del prototipo (requiere Playwright instalado y `npm run build && npm run preview`).
// Verifica: navegación sin recargar, aviso de prototipo visible, ausencia de peticiones externas,
// ausencia de errores de consola, tabla coherente y flujo simulado de captura.
import { chromium } from "playwright";

const BASE = process.env.PROTO_URL ?? "http://127.0.0.1:4173/";
const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

const browser = await chromium.launch();
const viewports = [
  ["escritorio", { width: 1280, height: 800 }],
  ["móvil", { width: 390, height: 844 }],
];

for (const [label, viewport] of viewports) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const external = [];
  const errors = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!["127.0.0.1", "localhost"].includes(u.hostname) && u.protocol.startsWith("http")) external.push(r.url());
  });
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(BASE);
  await page.waitForSelector("main h1");
  check(`[${label}] aviso de prototipo visible`, await page.locator("[data-proto-notice]").isVisible());
  check(`[${label}] texto exacto del aviso`, (await page.locator("[data-proto-notice]").innerText()).includes("PROTOTIPO DESECHABLE — NO ES LA IMPLEMENTACIÓN DEL MVP"));

  // Teclado: el primer Tab llega al enlace «Saltar al contenido» y activa el contenido principal
  await page.keyboard.press("Tab");
  check(`[${label}] primer Tab = enlace de salto`, (await page.evaluate(() => document.activeElement?.textContent?.trim())) === "Saltar al contenido");

  // Navegación sin recargar la página
  await page.evaluate(() => (window.__marca = "sin-recarga"));
  const navLabel = label === "móvil" ? 'nav[aria-label="Principal (móvil)"]' : 'nav[aria-label="Principal"]';
  for (const [text, h1] of [["Torneos", "Torneos"], ["Posiciones", "Tabla de posiciones"], ["Partidos", "Partidos"], ["Inicio", null]]) {
    await page.locator(`${navLabel} >> text=${text}`).first().click();
    if (h1) await page.waitForSelector(`main h1:has-text("${h1}")`);
    else await page.waitForSelector("#hero-title");
  }
  check(`[${label}] navegación sin recargar`, (await page.evaluate(() => window.__marca)) === "sin-recarga");

  // Tabla de posiciones coherente
  await page.goto(BASE + "#/posiciones/t1");
  await page.waitForSelector("table");
  const pts = await page.$$eval("tbody tr", (rows) => rows.map((r) => Number(r.querySelector("td:last-child").textContent)));
  check(`[${label}] tabla ordenada por puntos`, pts.every((v, i) => i === 0 || pts[i - 1] >= v), pts.join(","));
  check(`[${label}] tabla sin desbordar horizontalmente la página`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // Acceso simulado + panel + captura
  await page.goto(BASE + "#/admin");
  await page.waitForSelector('main h1, h1#view-title');
  check(`[${label}] panel protegido redirige al acceso simulado`, page.url().endsWith("#/acceso"));
  await page.locator('[data-action="login"][data-role="dueno"]').click();
  await page.waitForSelector('h1#view-title:has-text("Panel de administración")');
  check(`[${label}] panel de administración simulado`, (await page.locator("h1#view-title").innerText()).includes("Panel de administración"));
  await page.goto(BASE + "#/admin/captura");
  await page.waitForSelector('[data-action="gol-local"]');
  const before = await page.locator('[aria-live="polite"][aria-label^="Marcador "]').getAttribute("aria-label");
  await page.locator('[data-action="toggle-conexion"]').click();
  await page.locator('[data-action="gol-local"]').click();
  const pendBefore = await page.locator("text=Pendiente").count();
  await page.locator('[data-action="toggle-conexion"]').click();
  await page.locator('[data-action="reintentar"]').click();
  const after = await page.locator('[aria-live="polite"][aria-label^="Marcador "]').getAttribute("aria-label");
  check(`[${label}] captura simulada actualiza marcador`, before !== after, `${before} → ${after}`);
  check(`[${label}] estados pendiente → confirmado`, pendBefore > 0 && (await page.locator("li:has-text('Pendiente')").count()) === 0);

  // Filtros, equipo con pestañas por teclado y alta simulada de un torneo
  await page.goto(BASE + "#/torneos");
  await page.waitForSelector('[data-action="filter-torneos"]');
  await page.locator('[data-action="filter-torneos"][data-value="archivado"]').click();
  check(`[${label}] filtro de archivados muestra solo consulta`, (await page.locator("ul li").count()) === 1 && (await page.locator("text=Solo consulta").count()) >= 1);
  await page.goto(BASE + "#/equipo/t1-e1");
  await page.waitForSelector('[role="tab"]');
  await page.locator('#tab-resumen').focus();
  await page.keyboard.press("ArrowRight");
  check(`[${label}] pestañas del equipo operables con teclado`, (await page.locator('#tab-plantilla').getAttribute("aria-selected")) === "true" && (await page.locator("text=Jugador n.º").count()) > 0);
  await page.goto(BASE + "#/admin/torneos");
  await page.waitForSelector('[data-action="abrir-dialogo"]');
  const antes = await page.locator("tbody tr").count();
  await page.locator('[data-action="abrir-dialogo"]').first().click();
  await page.fill("#f-nombre", "Copa de prueba ficticia");
  await page.locator('dialog[open] button[type="submit"]').click();
  await page.waitForFunction((n) => document.querySelectorAll("tbody tr").length === n + 1, antes);
  check(`[${label}] alta simulada de torneo`, (await page.locator("tbody tr").count()) === antes + 1);

  check(`[${label}] cero peticiones a servicios externos`, external.length === 0, external.slice(0, 3).join(" "));
  check(`[${label}] sin errores de consola`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await ctx.close();
}

await browser.close();

// ---------- Matriz de desbordamiento horizontal: todas las rutas × 5 anchos ----------
const ROUTES = [
  "#/", "#/torneos", "#/posiciones/t1", "#/posiciones/t2", "#/partidos", "#/equipo/t1-e1", "#/acceso",
  "#/admin", "#/admin/torneos", "#/admin/organizadores", "#/admin/avisos", "#/admin/captura",
];
const WIDTHS = [360, 390, 768, 1280, 1440];
let overflowFails = 0;
const b2 = await chromium.launch();
for (const w of WIDTHS) {
  const ctx = await b2.newContext({ viewport: { width: w, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.evaluate(() => sessionStorage.setItem("tdc-proto-rol", "dueno"));
  await page.reload();
  const bad = [];
  for (const r of ROUTES) {
    await page.goto(BASE + r);
    await page.waitForSelector("h1");
    if (r === "#/equipo/t1-e1") {
      for (const tab of ["plantilla", "partidos", "tabla"]) {
        await page.locator(`#tab-${tab}`).click();
        const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (o > 1) bad.push(`${r}[${tab}] +${o}px`);
      }
      await page.locator("#tab-resumen").click();
    }
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) bad.push(`${r} +${over}px`);
    // Cabecera fija anclada justo debajo del aviso, sin solaparse
    const gap = await page.evaluate(() => {
      const bar = document.querySelector("[data-proto-notice]").getBoundingClientRect();
      const header = document.querySelector("header").getBoundingClientRect();
      return Math.round(header.top - bar.bottom);
    });
    if (Math.abs(gap) > 1) bad.push(`${r} cabecera/aviso desfasados ${gap}px`);
  }
  check(`[${w}px] sin desbordamiento horizontal en ${ROUTES.length} rutas`, bad.length === 0, bad.join(" | "));
  if (bad.length) overflowFails++;
  await ctx.close();
}
await b2.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones superadas`);
process.exit(failed.length ? 1 : 0);
