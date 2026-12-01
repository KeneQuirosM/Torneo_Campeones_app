# PROTOTIPO DESECHABLE — NO ES LA IMPLEMENTACIÓN DEL MVP

Prototipo visual y funcional **aislado** de «Torneo de Campeones». Existe solo para visualizar el producto y
validar navegación, interfaz responsive y flujos simulados. **No es** un entregable de las Fases 3, 4 ni 5, no
acredita ningún requisito del proyecto oficial y su código no se reutiliza en el MVP salvo decisión expresa posterior.

## Base de autorización

Excepción temporal y acotada del responsable a RC-22 y a las restricciones de código e instalación de dependencias
del «Alcance general» de `docs/torneo-campeones/aprobaciones.md`. **No modifica** esas reglas ni ninguna otra: las
puertas R1–R4, las Fases 2–5, Q-14, Q-40(d), Q-20, PEND-JUR, RNF-12, P8 y P7 siguen vigentes y abiertas.

## Qué contiene

- Página de inicio pública, listado de torneos, tabla de posiciones, partidos del día y detalle de equipo.
- Acceso **simulado** (sin credenciales) y panel de administración simulado: resumen, torneos, organizadores y avisos.
- Captura de partido en cancha simulada (con estados «sin conexión», pendiente, confirmado y conflicto).
- Navegación por hash, sin recargar la página; navegación inferior en móvil y barra superior o lateral en escritorio.

## Qué NO hace (restricciones vigentes)

- Sin datos personales reales: **todo es sintético**. Los jugadores se muestran como «Jugador n.º N» (no hay nombres de personas).
- Sin autenticación productiva, sin Supabase, Cloudflare, Brevo ni ningún servicio externo; sin cuentas, secretos, telemetría ni analítica.
- Sin despliegues ni publicación en internet. Todo corre en `127.0.0.1`.
- El estado vive en memoria (y el rol simulado en `sessionStorage`); no hay base de datos.
- Las tecnologías elegidas (Vite, Tailwind, JavaScript sin framework) son **solo del prototipo** y no seleccionan ADR-01, ADR-10 ni la pila de la aplicación oficial.

## Cómo ejecutarlo

```bash
cd prototipo
npm install          # dependencias gratuitas de registros públicos; archivo de bloqueo: package-lock.json
npm run dev          # http://127.0.0.1:5173
npm run build && npm run preview   # http://127.0.0.1:4173
npm test             # prueba de humo + matriz de desbordamiento en 12 rutas × 5 anchos (360, 390, 768, 1280, 1440 px);
                     # requiere Playwright instalado y `npm run preview` en marcha
```

## Referencias visuales (candidatas)

El diseño reutiliza los mockups de Google Stitch entregados por el responsable como **referencia visual candidata**
(Q-14 sigue abierta): paleta azul marino `#021943`, oro `#FFD701` y blanco `#FCFEFE`; tipografías Red Hat Display,
Instrument Sans y Red Hat Mono (paquetes locales `@fontsource`, sin llamadas a Google Fonts); íconos Material Symbols
(local); patrones de cabecera, navegación, tarjetas, tablas, estados y captura en cancha de las pantallas de inicio
público, tabla de posiciones, panel del dueño, captura de partido, marcadores, equipos y torneos activos.

- Se adaptaron para accesibilidad (foco visible, contraste, áreas táctiles de 44 px, tablas con encabezados, pestañas por
  teclado, aviso del cambio de pantalla) y para no usar servicios externos.
- Los colores y el logo **no** se declaran oficiales ni conformes con RNF-02 mientras Q-14 siga abierta.
- Los recursos de `src/assets/` (logotipo recortado y reducido) provienen del archivo que entregó el responsable.
- No se incorporó la imagen de inspiración de terceros incluida en el paquete (contiene marcas y personas reales).

## Estructura

```
prototipo/
  index.html            · punto de entrada
  src/main.js           · enrutador por hash, acciones y eventos
  src/shell.js          · cabeceras, navegación y aviso de prototipo (público y administración)
  src/components.js     · tarjetas, chips, filas de marcador y tabla de posiciones
  src/state.js          · estado local en memoria
  src/data/synthetic.js · datos ficticios deterministas (equipos, calendario, resultados)
  src/views/            · pantallas (public, admin, captura)
  tests/smoke.mjs       · prueba de humo con Playwright
```
