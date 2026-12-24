// Service worker de la PWA (RF-PWA-02, RF-PWA-03/OFF-16). Guarda SOLO el cascarón estático de esta versión: nunca respuestas de la API, sesiones ni datos
// de torneos. La cola sin conexión vive en IndexedDB y aquí no se toca. La versión nueva espera a que la persona la acepte (sin skipWaiting automático).
// El complemento de vite.config.ts reemplaza los tres marcadores al compilar.
const VERSION = "__VERSION__";
const ARCHIVOS = __ARCHIVOS__;
const FORMATOS_COLA = __FORMATOS_COLA__;
const PREFIJO = "torneo-cascaron-";
const CACHE = PREFIJO + VERSION;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIJO) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (e) => {
  if (e.data === "formatos") e.ports[0]?.postMessage(FORMATOS_COLA);
  if (e.data === "activar") void self.skipWaiting();
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;   // la API y cualquier otro origen pasan directo a la red
  const ruta = e.request.mode === "navigate" && (u.pathname === "/" || u.pathname === "/index.html") ? "/" : u.pathname;
  if (!ARCHIVOS.includes(ruta)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(ruta)).then((r) => r ?? fetch(e.request)));
});
