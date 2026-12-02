# Fase 3 — Diseño UX/UI de Torneo de Campeones (borrador documental)

> **Estado: FASE 3 CERRADA DOCUMENTALMENTE CON CONDICIONES (aprobación formal del responsable, 2026-12-02; §13.2).** Incluye una **excepción expresa a Q-14**: **D3-10 permanece abierta** y el logo y los recursos de Stitch siguen siendo **provisionales**. Es un cierre **documental**: no acredita RNF-02, no acredita derechos sobre el logo ni los recursos, y **no autoriza la Fase 4 ni la 5** (la Fase 4 requiere **autorización nominal separada**). Fase 3 autorizada el 2026-12-02 (ver `aprobaciones.md`, «Registro de autorización de la Fase 3 (UX/UI)» y «Registro de cierre documental condicionado de la Fase 3»). [Estado anterior, conservado como histórico: «BORRADOR EN DESARROLLO. NO APROBADO».]
> **Base:** rama `claude/fase-2-arquitectura-amenazas`, HEAD `4f0e3f1108caf425c9c88301840e9eb8c55a7511`. Documentos vinculantes: `00-descubrimiento.md`, `01-requisitos.md` (v1.3.1 con notas posteriores) y `02-arquitectura-adr.md` (Fase 2 aprobada documentalmente de forma condicionada). **Este archivo no modifica ninguno de ellos.**
> **Qué NO es:** no es implementación, no convierte `prototipo/` en código del MVP, no selecciona proveedores, infraestructura ni región, no declara cumplidos controles técnicos ni RNF-02, y no incorpora datos personales reales.

## 0. Cómo leer este documento

| Etiqueta | Significado |
|---|---|
| **[CONF]** / **[DOC]** | Decisión confirmada por el responsable / dato documentado en un archivo del proyecto (se cita la fuente). |
| **[PROP]** | Propuesta de diseño de este borrador; **no es decisión** hasta que el responsable la apruebe. |
| **[CONF-EST]** | Dirección estética aprobada expresamente por el responsable (2026-12-02, §3.8); alcance exclusivamente visual. |
| **[INF]** | Inferencia del autor. |
| **[V-CALC]** | Verificado por cálculo (p. ej. contraste de color). |
| **[V-AUT]** | Verificado por herramienta automática sobre el prototipo V2 (evidencia parcial: ninguna herramienta sola demuestra cumplimiento, RNF-02). |
| **[P-IMPL]** | Pendiente: requiere implementación oficial (Fases 4–5). |
| **[P-DISP]** | Pendiente: requiere dispositivos reales, lectores de pantalla o pruebas manuales. |

**Estado de los materiales.** El prototipo V2 (`prototipo/`, commit `d498d7f`) es un prototipo aislado con datos sintéticos, validado visualmente por el responsable. Aquí se usa **solo como referencia**; sus carencias frente a los requisitos se listan en §10.

---

## 1. Materiales de referencia y limitaciones

**Autorizados por el responsable para la Fase 3** (Q-14, formalizada en `aprobaciones.md`, «Registro de formalización de Q-14 y Q-40 (d)»): (1) los **13 mockups de Google Stitch** (`code.html`), (2) el **logo entregado**, (3) el **sistema de diseño de Stitch** (`torneo_de_campeones_design_system.md`) y (4) el **prototipo V2**. Paquete entregado: `e09ee4ee-stitch_torneo_de_campeones_pwa_1.zip`, SHA-256 `14d9523544e57238d293ee8ab2e9f47dd2e1d6dd7fde1ef752a722fd18f43085` (carga de la sesión; **no está en el repositorio**; los hashes de cada archivo constan en `aprobaciones.md`). Son **referencias candidatas**, no aprobación del diseño definitivo.

**Fuente del inventario original.** *Informe de investigación* §8 (PDF del repositorio, pp. 16–18): «el mockup interactivo tiene 13 pantallas: 7 de la app pública, 2 de acceso móvil (login y captura de resultados) y 4 del panel de escritorio».

**Limitaciones registradas (sin inventar evidencia):**

| # | Limitación |
|---|---|
| L1 | Los mockups de Stitch son solo `code.html` (HTML + Tailwind). No hay exportaciones de imagen ni archivo de diseño editable; se inspeccionaron **renderizándolos localmente** (el logo y las fotos de los mockups dependen de servicios externos y no cargaron). |
| L2 | El **mockup interactivo original de 13 pantallas del Informe no está adjunto** (`00`, «Alcance y límites de la revisión»). Los 13 archivos de Stitch **no son esa pieza**: son otro conjunto (ver §2). |
| L3 | El logo entregado es una imagen **raster** de 1600 × 1600; **no hay original vectorial**. |
| L4 | Los tokens del Informe (§8.3) y los del sistema de diseño de Stitch **difieren** (§3.1); se documenta sin resolver. |
| L5 | Los mockups de Stitch contienen **nombres de personas y de equipos con apariencia real**: se usan **solo como patrón visual**, nunca como contenido (PRV-02, PRV-17). |
| L6 | El paquete incluye un **collage de terceros** con clubes y personas reales: **excluido** (no es material autorizado). |
| L7 | La accesibilidad real del producto final no puede verificarse sin implementación y dispositivos (ver §8). |

---

## 2. Inventario de las 13 pantallas de referencia y su relación con los mockups

### 2.1 Inventario (Informe §8.5) y cobertura

Alcance MVP según `01` §3: **liga**; copa, eliminatorias y **llaves quedan fuera** (CONF Q-18); marcadores en vivo en tiempo real y cronología son **posteriores**.

| ID | Pantalla (Informe §8.5) | Zona / actor | MVP | Mockup Stitch | Prototipo V2 | Brecha |
|---|---|---|---|---|---|---|
| PA-01 | Inicio | Pública | Sí | `01_inicio_público` (escritorio, móvil); `redesign_vista_pública` (escritorio) | `#/` | Falta la invitación a instalar la app |
| PA-02 | Tabla de posiciones | Pública | Sí | `06_tabla_de_posiciones` (e/m); `redesign_posiciones` (m) | `#/posiciones` | El Informe menciona una «zona de clasificación marcada»; `01` no define zonas para la liga del MVP [INF]: sin decisión no se diseña |
| PA-03 | Calendario y resultados | Pública | Sí | `redesign_marcadores` (m): por **día**, no por jornada | `#/partidos` (por día) | Falta vista **por jornada** (RF-PUB-02) |
| PA-04 | Llaves de eliminatoria | Pública | **No** (Q-18) | — | — | Fuera del MVP; no se diseña ahora |
| PA-05 | Detalle de partido | Pública | Parcial (goleadores y tarjetas sí; cronología y vivo no) | — | — | **Sin mockup**; la captura (PA-09) es del editor |
| PA-06 | Perfil de equipo | Pública | Sí | `redesign_equipos` (m) | `#/equipo/:id` | El mockup usa nombres de personas (ver L5) |
| PA-07 | Instalar la app | Pública | Sí (RF-PWA-01) | — | — | **Sin mockup** |
| PA-08 | Login | Acceso | Sí (RF-ACC) | — | `#/acceso` (**simulado**, sin credenciales) | **Sin mockup**; el prototipo no es un login |
| PA-09 | Registrar resultado | Editor (móvil) | Sí | `12_captura_de_partido` (e/m) | `#/admin/captura` (simulada) | Falta «enviando» y «rechazada» (OFF-04); ver §7 |
| PA-10 | Panel | Admin | Sí | `10_panel_del_dueño` (e/m) | `#/admin` | Solo vista de dueño; faltan vistas por rol (RF-ADM-01) |
| PA-11 | Nuevo torneo (asistente de 5 pasos) | Admin | Sí | — | Diálogo simple (simulado) | **Sin mockup** |
| PA-12 | Equipos y plantillas | Admin | Sí | — | — | **Sin mockup** |
| PA-13 | Usuarios y roles (matriz de permisos) | Admin | Sí | — | `#/admin/organizadores` (lista simple) | **Sin mockup** |

**Resumen de cobertura:** 6 de las 13 pantallas tienen mockup (PA-01, 02, 03 parcial, 06, 09, 10). De las **12 dentro del MVP** (todas menos PA-04), **6 no tienen mockup**: PA-05, PA-07, PA-08, PA-11, PA-12 y PA-13. Los **13 archivos de Stitch** (01 e/m, 06 e/m, 10 e/m, 12 e/m, equipos m, marcadores m, posiciones m, torneos activos m, vista pública e) cubren estas pantallas y una más (PD-01); **13 mockups ≠ 13 pantallas**.

### 2.2 Pantallas derivadas (navegación y requisitos; `00` C-10) — [PROP]

El Informe menciona en la navegación pantallas sin entrada propia en el inventario (`00` C-10). Se propone incorporarlas al inventario consolidado (decisión D3-07):

| ID | Pantalla | Zona / actor | Origen | Mockup / prototipo |
|---|---|---|---|---|
| PD-01 | Torneos (lista) | Pública | RF-PUB-01 | Stitch `redesign_torneos_activos` (m); `#/torneos` |
| PD-02 | Goleadores y tarjetas | Pública | RF-PUB-02; HU-PUB-03 | — |
| PD-03 | Historial de cambios (auditoría) | Admin | RF-ADM-03; HU-DUE-03, HU-ORG-12 | — |
| PD-04 | Mis partidos (editor) | Editor | RF-ADM-02; HU-EDI-01 | — |
| PD-05 | Aceptar invitación | Acceso | RF-ACC-02; HU-DEL-05 | — |
| PD-06 | Aviso de privacidad | Pública (pie) | RF-PUB-08; PRV-07 | — (texto pendiente de asesoría jurídica) |

### 2.3 Especificación por pantalla (propósito · actor · acción primaria · datos · estados · criterios de diseño · evidencia)

Criterio común a toda pantalla [PROP]: una acción primaria visible; estados de carga, vacío y error alcanzables (RF-PUB-07); sin datos de PRV-03; textos en español de Costa Rica (RNF-10).

- **PA-01 Inicio.** Propósito: mostrar lo que pasa ahora y hoy antes que el menú (Informe §8.1.2). Actor: público. Acción primaria: «Explorar torneos». Datos: torneos publicados; partidos del día **publicados y confirmados por el servidor** (RF-PUB-04). Estados: sin torneos, carga, error, sin conexión con sello «Actualizado a las hh:mm» (RF-PUB-06). Criterios: la lista de partidos del día es lo primero en móvil; sin encabezados publicitarios en pantallas operativas. Evidencia: Stitch 01 e/m; prototipo `#/`.
- **PA-02 Tabla de posiciones.** Propósito: clasificación con criterios de desempate visibles (HU-PUB-08). Datos: partidos finalizados confirmados. Acción primaria: elegir torneo. Estados: torneo sin resultados, carga, error, archivado (solo consulta). Criterios: en móvil columnas Pos, Equipo, PJ, DG, PTS; en escritorio desglose completo; fila líder diferenciada sin depender solo del color. Evidencia: Stitch 06 e/m, `redesign_posiciones`; prototipo `#/posiciones`.
- **PA-03 Calendario y resultados.** Propósito: jornadas y estado de cada partido (final, en juego, programado). Datos: jornadas **publicadas** (RF-PUB-04). Estados: jornada sin partidos, sin conexión. Criterios: agrupar **por jornada** (RF-PUB-02), con salto por fecha como apoyo. Evidencia: Stitch `redesign_marcadores`; prototipo `#/partidos`.
- **PA-04 Llaves.** Fuera del MVP (Q-18); el modelo no debe impedirlas (`01` §3). Sin diseño en esta fase.
- **PA-05 Detalle de partido.** Propósito: marcador, goleadores y tarjetas del partido; compartir (RF-PUB-05, S). Datos: eventos **confirmados** (§9.6). Estados: partido no visible → 404 indistinguible de inexistente (RF-PUB-01, RF-PUB-04), carga, error. Criterios: sin cronología ni tiempo real en el MVP; sin identidad del editor (RF-PUB-03). **Sin mockup**; wireframe **W-01** (§2.4; decisión D3-07).
- **PA-06 Perfil de equipo.** Propósito: próximo partido, resultados, plantilla. Datos: plantilla con **nombre público según PRV-02**. Criterios: menores como «Jugador n.º {dorsal} ({equipo})» mientras no conste autorización vigente; **sin campos nuevos ni edad de corte** (Q-20 pendiente). Evidencia: Stitch `redesign_equipos`; prototipo `#/equipo/:id`.
- **PA-07 Instalar la app.** Propósito: guía por plataforma (Android/Chrome; iPhone/Safari «Añadir a pantalla de inicio»; RF-PWA-01). Acción primaria: instalar / ver pasos. Criterios: instrucciones con capturas o ilustraciones propias; sin solicitar permiso de notificaciones (RF-PWA-04). **Sin mockup**; wireframe **W-02** (§2.4).
- **PA-08 Login.** Propósito: acceso de organizadores y usuarios invitados. Criterios [P-IMPL]: autenticación accesible (permitir pegar y gestores de contraseñas; código de segundo factor sin pruebas cognitivas; WCAG 3.3.8); el estado de cuenta/sesión no revela información a terceros. **Sin mockup**; wireframe **W-03** (§2.4); el prototipo **no** es un login (solo selector simulado de rol).
- **PA-09 Registrar resultado (captura).** Propósito: capturar marcador y eventos en cancha, con o sin conexión. Actor: editor asignado. Acción primaria: registrar un evento (≤ 3 toques por gol, RNF-13). Datos: partidos preparados (OFF-02). Estados: los **5 de §9.2** (pendiente, enviando, confirmada, en conflicto, rechazada), sin conexión, sesión vencida, finalización pendiente (OFF-21), «Deshacer» 10 s (OFF-14), advertencia de almacenamiento (OFF-17). Evidencia: Stitch 12 e/m; prototipo `#/admin/captura` (3 de los 5 estados).
- **PA-10 Panel.** Propósito: inicio adaptado por rol (RF-ADM-01): dueño, organizador, editor, delegado. Acción primaria: «Crear torneo» (dueño/organizador). Estados: sin torneos, sin alertas, alerta de conflicto. Evidencia: Stitch 10 e/m (solo dueño); prototipo `#/admin`.
- **PA-11 Nuevo torneo (asistente).** Propósito: crear un torneo de liga en 5 pasos (Informe §8.2), con vuelta(s), desempates y W.O. configurables **antes de iniciar** (HU-ORG-01, 02). Criterios: guardar progreso, validación por paso, sin reingreso de datos (WCAG 3.3.7). **Sin mockup**; wireframe **W-04** (§2.4; los 5 pasos son una propuesta).
- **PA-12 Equipos y plantillas.** Propósito: inscripción, plantillas, dorsales, verificación de duplicados (HU-ORG-03, 14; HU-DEL-01, 02, 04). Criterios: autorización de publicación de nombre solo como **metadato** (PRV-05); indicador de menor sin fecha de nacimiento (PRV-04). **Sin mockup**; wireframe **W-05** (§2.4).
- **PA-13 Usuarios y roles.** Propósito: invitar, reenviar, revocar, asignar editores (RF-ADM-05; matriz de `01` §7). Criterios: las acciones visibles coinciden con la matriz; la revocación comunica su efecto. **Sin mockup**; wireframe **W-06** (§2.4).
- **PD-01 Torneos.** Lista con filtros por estado; los `archivado` se muestran **solo en modo de consulta** (Q-40 (d) opción B, sujeta a PRV-02, PRV-04, ADR-17, revocación, anonimización, retención y PEND-JUR). Evidencia: Stitch `redesign_torneos_activos`; prototipo `#/torneos`.
- **PD-02 Goleadores y tarjetas.** Tablas públicas (HU-PUB-03); respeta PRV-02. **Sin mockup.**
- **PD-03 Historial de cambios.** Filtros (torneo, entidad, actor, fecha); visibilidad por rol (RF-ADM-03); sin datos personales de menores (RF-AUD-04). **Sin mockup.**
- **PD-04 Mis partidos.** Lista del editor con estado de preparación y de sincronización (RF-ADM-02). **Sin mockup.**
- **PD-05 Aceptar invitación.** Flujo de alta con rol y ámbito fijados por la invitación (RF-ACC-02). **Sin mockup.**
- **PD-06 Aviso de privacidad.** Enlace en el pie de toda vista pública (RF-PUB-08); texto con asesoría jurídica (PRV-07, PEND-JUR).

### 2.4 Wireframes de las 6 pantallas sin mockup (borrador para revisión) — [PROP]

Preparados bajo la autorización del 2026-12-02 («Completar diseño de Fase 3»). Están en `wireframes/` (SVG de baja fidelidad con datos ficticios) y sus notas numeradas, estados y criterios de teclado y privacidad están en `wireframes/README.md`.

| Lámina | Pantalla | Archivo |
|---|---|---|
| W-01 | PA-05 Detalle de partido | `wireframes/W-01-detalle-de-partido.svg` |
| W-02 | PA-07 Instalar la aplicación | `wireframes/W-02-instalar-la-app.svg` |
| W-03 | PA-08 Inicio de sesión | `wireframes/W-03-inicio-de-sesion.svg` |
| W-04 | PA-11 Creación de torneo (5 pasos propuestos) | `wireframes/W-04-creacion-de-torneo.svg` |
| W-05 | PA-12 Equipos y plantillas | `wireframes/W-05-equipos-y-plantillas.svg` |
| W-06 | PA-13 Usuarios y roles | `wireframes/W-06-usuarios-y-roles.svg` |

- Aplican criterios **candidatos** (azul/oro/blanco, tipografías de Stitch, naranja «En juego», verde «Confirmado», fecha `dd/mm/aaaa`, navegación móvil del prototipo, sin tiempo real, ayuda integrada; el criterio «sin modo oscuro» de la autorización de los wireframes quedó **superado por D3-08**, §3.8). **No** se registran como decisiones D3-01 a D3-10, que siguen pendientes.
- No añaden campos públicos ni funcionalidad; Q-20 sigue pendiente. El extracto de la matriz de permisos de W-06 es ilustrativo (la vigente es `01` §7).
- **Aprobados como referencias estructurales** por D3-07 (2026-12-02, §12.2); su apariencia debe adaptarse al tema oscuro (D3-08); no acreditan RNF-02.

---

## 3. Sistema visual consolidado

### 3.1 Divergencia entre el Informe y el sistema de diseño de Stitch (decisión D3-01)

El Informe §8.3 fija tokens y la guía visual del proyecto indica que **respetarlos; los cambios requieren propuesta y aprobación**. El responsable autorizó los materiales de Stitch como referencia, **no** los cambios de token:

| Elemento | Informe §8.3 | Stitch / prototipo V2 | Observación |
|---|---|---|---|
| Azul marino | `#021943` | `#021943` | Igual |
| Oro | `#FBD804` | `#FFD701` | Difiere levemente |
| Superficie oscura | `#0B2A63` | `#1C2F59` (primary-20) | Difiere |
| Texto secundario sobre oscuro | `#AFC0E3` | `#D9E2FF` (primary-90) | Difiere |
| «En vivo» | **Naranja** `#FF8A3D`, solo para partidos en juego | **Verde** (chip de éxito) | Difiere; el verde también significa «confirmado»/éxito → riesgo de confusión semántica |
| Forma reciente (V/E/D) | Verde `#3DDBB0` + letra | No presente | — |
| Fondo del panel | `#F3F5FA` | `#FBF8FD` | Difiere |
| Tipografía | Bebas Neue + Inter | Red Hat Display + Instrument Sans + Red Hat Mono | Difiere (todas con licencia OFL, autoalojables) |

**Propuesta [PROP]:** adoptar el sistema de Stitch como base (por haber sido validado visualmente) **y** reservar el naranja del Informe para «en juego», evitando que el verde signifique dos cosas. **No es decisión.** Orientación posterior: la dirección premium de §3.8 adopta la base de Stitch con naranja para «En juego» (equivale a la opción C) sin cerrar D3-01 (ver §12.1).

### 3.2 Color y roles (Stitch; tokens completos en `prototipo/tailwind.config.cjs`)

- **Marca:** azul marino `#021943` (navegación, encabezados, botón primario), oro `#FFD701` (acento: acción primaria real, líder, foco sobre oscuro; texto siempre `#021943` encima), blanco `#FCFEFE`.
- **Superficies (claro):** `#FBF8FD` base, `#FFFFFF` tarjetas, `#F5F3F7` bloques secundarios, `#C5C6D0` bordes.
- **Semánticos:** éxito `#006D30`, advertencia `#9B4500`, error `#BA1A1A` y sus contenedores; **solo para estados del sistema**, nunca decorativos.
- **Reglas [PROP]:** el color **nunca es el único portador de significado** (estado = texto + ícono + color); el oro **no** se usa como texto sobre fondo claro; un solo botón dorado de énfasis por vista (Informe §8.1.3).
- **Tema oscuro [CONF]:** **D3-08 aprobada (2026-12-02)**: el MVP tiene un **único tema visual oscuro**, sin selector claro/oscuro (§3.8). Sustituye a la recomendación anterior de diferir el modo oscuro.

### 3.3 Contraste de las combinaciones reales [V-CALC]

Fórmula WCAG 2.x; umbral: texto normal ≥ 4,5:1; texto grande y no texto ≥ 3:1.

| Combinación | Relación |
|---|---|
| Blanco `#FCFEFE` sobre azul marino `#021943` | 16,97:1 |
| Oro `#FFD701` sobre azul marino / azul marino sobre oro | 12,25:1 |
| Texto principal `#1B1B1F` sobre `#FBF8FD` | 16,31:1 |
| Texto secundario `#44464F` sobre `#FBF8FD` / `#FFFFFF` / `#F5F3F7` | 8,93 / 9,40 / 8,52:1 |
| Azul marino sobre `#D9E2FF` (chip informativo) | 13,31:1 |
| Éxito `#006D30` sobre `#FFFFFF` / fila líder `#FFF0C2` | 6,50 / 5,73:1 |
| Error `#BA1A1A` sobre `#FFFFFF` / fila líder `#FFF0C2` | 6,46 / 5,69:1 |
| Chips: `#00210A` sobre `#95F8A7` · `#331200` sobre `#FFDBCA` · `#930009` sobre `#FFDAD5` · `#44464F` sobre `#E9E7EC` | 13,31 · 13,23 · 7,24 · 7,65:1 |
| Blanco sobre error `#BA1A1A` (botón peligro) | 6,38:1 |
| Oro sobre `#1C2F59` (pestaña activa) / blanco sobre `#1C2F59` | 9,36 / 12,96:1 |
| Oro secundario `#705D00` sobre blanco (oro como texto en claro) | 6,45:1 |
| **Oro `#FFD701` sobre blanco** | **1,40:1 — no usar como texto** |
| No texto: contorno de campo `#757780` sobre blanco | 4,46:1 (≥ 3:1) |
| No texto: anillo de foco azul marino sobre blanco / oro sobre azul marino | 17,18 / 12,25:1 |
| Referencia del Informe: oro `#FBD804` sobre marino; `#AFC0E3` sobre marino; marino sobre naranja `#FF8A3D` | 12,21 · 9,38 · 7,32:1 |

**Alcance:** esto acredita el contraste **de los tokens**, no el de cada pantalla final ni de imágenes/estados intermedios (RNF-02 sigue pendiente).

### 3.4 Tipografía [DOC: sistema de Stitch]

Titulares Red Hat Display (700/800: 40/46 escritorio, 28/34 móvil); cuerpo e interfaz Instrument Sans (14–18 px); **datos y marcadores Red Hat Mono con cifras tabulares**; tamaño mínimo 12 px; autoalojada (sin llamadas a servicios externos; Informe §8.4).

### 3.5 Espaciado, forma, elevación y movimiento

- Escala base 4/8 px; márgenes de página 16 px; ancho máximo de contenido 1280 px; objetivos táctiles **≥ 44 × 44 px** (WCAG 2.2 exige ≥ 24 × 24 px, 2.5.8).
- Radios 4 / 8 / 12 / 16 / 20 px; elevación por capas tonales y bordes finos, **sin sombras pesadas ni efectos de vidrio**.
- Movimiento solo funcional (100 ms cambio de estado; 220 ms entrada de superficie); **se respeta `prefers-reduced-motion`**.

### 3.6 Iconografía y voz

Íconos Material Symbols Outlined (conjunto único, local); **sin emojis como íconos**. Terminología oficial: Jornada, Tabla de posiciones, Goleadores, Tarjetas, Delegado, Organizador, Editor, Dueño, Sin conexión, Pendiente de sincronización. Verbos de acción: «Registrar gol», «Guardar resultado», «Reintentar sincronización».
**Fechas y horas:** `01` RNF-10 exige **dd/mm/aaaa y 24 h** (zona `America/Costa_Rica`); Stitch y el prototipo usan «Sáb 28 nov · 15:00» → desajuste **resuelto por D3-04** (2026-12-02, §12.2): `dd/mm/aaaa` y 24 h, sin excepciones de año.

### 3.7 Catálogo de componentes

| Componente | Variantes / estados | Origen |
|---|---|---|
| Cabecera pública y navegación (superior en escritorio, inferior en móvil) | activo, foco | Stitch / V2 |
| Barra lateral de administración (escritorio) y navegación inferior (móvil) | activo, foco, por rol | Stitch / V2 |
| Tarjeta de torneo; tarjeta de métrica | normal, enfocada | Stitch / V2 |
| **Fila de marcador** | en juego, final, programado; **compacta en una línea o de dos líneas según el ancho del contenedor** | Stitch / V2 |
| Tabla de posiciones | líder, empate, columnas esenciales en móvil | Stitch / V2 |
| Chip de estado | en curso, próximo, archivado; pendiente, confirmado, conflicto | Stitch / V2 |
| Insignia de equipo (iniciales) | tonos; sin escudos en el MVP | Stitch / V2 |
| Botones | primario, dorado (acción primaria), contorno, fantasma oscuro, peligro; 44–56 px | Stitch / V2 |
| Alertas | información, advertencia, error | Stitch / V2 |
| Pestañas, diálogo modal, campos de formulario, aviso de estado (toast) | foco, error, deshabilitado | V2 |
| **Por definir [PROP]** | esqueleto de carga; estado vacío; banner «Actualizado a las hh:mm»; indicador de sincronización por operación (5 estados); comparador lado a lado de conflicto; asistente por pasos; matriz de permisos; lista de auditoría con filtros; guía de instalación | — |

### 3.8 Dirección visual premium (aprobación estética del 2026-12-02) — [CONF-EST]

**Decisión del responsable (2026-12-02).** Aprueba la dirección visual premium presentada en las propuestas de **Inicio, Partidos, Posiciones y Detalle de partido** como **base visual de referencia** para completar la Fase 3. Es una aprobación **exclusivamente estética y de experiencia visual**: no aprueba los entregables de la Fase 3, no cierra D3-01 a D3-10 ni declara cumplido RNF-02. Los wireframes W-01 a W-06 se **conservan como referencias estructurales**; la dirección premium es su **evolución estética** (los wireframes siguen en baja fidelidad con superficies claras; su traducción al estilo premium está pendiente). Las imágenes de exploración **no se incorporan al repositorio** (sin autorización específica); existieron como archivos temporales de la sesión.

**Elementos adoptados:** azul marino `#021943` (identidad), oro `#FFD701` (acciones y elementos destacados), blanco `#FCFEFE` (contenido principal), violeta `#7C5CFF` (acento secundario), naranja `#FF8A3D` («En juego»), verde `#7EE2A8` («Confirmado»); tipografías de Stitch como referencia (Red Hat Display, Instrument Sans, Red Hat Mono); tarjetas con profundidad, degradados y bordes luminosos discretos; navegación móvil flotante **siempre que respete accesibilidad y destinos obligatorios**.

**Tokens que introduce la exploración** (valores de la propuesta, a consolidar al implementar; no son decisión de tokens definitivos):

| Token | Valor de exploración | Uso |
|---|---|---|
| `--vio` / `--vio2` | `#7C5CFF` / `#B5A4FF` | Borde y halo / texto y enlaces sobre azul (7,95:1 [V-CALC]) |
| `--ok` | `#7EE2A8` | «Confirmado» (texto + ícono + contorno) |
| `--orange` | `#FF8A3D` | «En juego» (texto azul marino 7,32:1) |
| `--glass` | blanco 6–9 % sobre azul marino | Fondo de tarjetas |
| `--edge` / `--glow` | violeta 28 % / violeta 35 % | Borde y resplandor discretos |
| Héroe | degradado `#4A44D9` → `#141B6B` | Marcador protagonista |
| Radios | 14 / 18 / 22 px; 32 px (navegación) | Controles, tarjetas, héroe, píldora |
| Navegación | píldora flotante con borde violeta y subrayado dorado | Inicio · Torneos · Posiciones · Partidos · Más |

**Contraste calculado [V-CALC]** (de los tokens de la exploración): blanco sobre azul base 16,97:1; `#AFC0E3` sobre tarjeta 8,06:1; azul marino sobre oro 12,25:1; verde `#7EE2A8` sobre su chip 6,08:1; oro sobre la parte clara del degradado del héroe 4,80:1 (cumple AA con margen escaso); borde violeta frente a azul base 3,95:1 (no textual, ≥ 3:1). Es el contraste de combinaciones, **no** el de cada pantalla final (RNF-02 pendiente).

**Condiciones de la aprobación (todas vigentes):**
1. Mantener la legibilidad de tablas desde **360 px** [P-DISP].
2. Sustituir los glifos provisionales por **iconografía consistente** [PROP].
3. Validar contraste, foco de teclado, lectores de pantalla y movimiento reducido [P-DISP].
4. Medir el rendimiento de degradados y `backdrop-filter` en **dispositivos reales** [P-DISP].
5. Conservar las reglas de privacidad y protección de menores (PRV-02/PRV-04; «Jugador n.º»).
6. No introducir funciones de tiempo real inexistentes ni modificar reglas deportivas (el orden y los datos de ejemplo de la tabla son ilustrativos).
7. No dar por cerradas D3-01 a D3-10 (§12.1) [condición vigente en esa fecha; D3-01 a D3-09 se cerraron después por §12.2; **D3-10 sigue abierta**].

**Comprobaciones técnicas pendientes [P-DISP / P-IMPL]:** tabla de posiciones a 360 px (columnas PJ, G, E, P, DG, Pts sin desbordamiento ni recortes del nombre del equipo) y a 200 % de zoom; textos de 12–13 px; anillo de foco visible sobre fondos oscuros y degradados; contraste del texto y del oro sobre **todos** los puntos del degradado y bajo resplandores; abreviaturas de columnas expuestas a lectores de pantalla (`abbr`/`title`); estados con texto e ícono (no solo color); `prefers-reduced-motion` (pulso de «En juego» y esqueletos); costo de varios degradados y de `backdrop-filter` en gama baja y alternativa sin desenfoque (`@supports`); áreas táctiles ≥ 44 px (incl. la píldora flotante) y que la barra no tape contenido ni el foco (WCAG 2.4.11).

**Decisión D3-08 (aprobada expresamente el 2026-12-02) [CONF].** El MVP inicial tiene un **único tema visual oscuro**, basado en la dirección premium. **No** se desarrolla un selector de tema claro/oscuro durante el MVP; el tema claro queda como **posible mejora futura, sin compromiso de desarrollo**. Alcance:
1. Azul marino `#021943` como base; oro `#FFD701` y violeta `#7C5CFF` conservan sus funciones (acciones/elementos destacados y acento secundario).
2. El tema oscuro se aplica a **pantallas públicas, administrativas y formularios**.
3. Las superficies **administrativas** (paneles, tablas densas y formularios) usan una versión **más sobria** (menos degradado y resplandor) cuando mejore la lectura; los **efectos luminosos se reservan para componentes destacados** (marcador, tarjeta destacada, acción principal, navegación).
4. Se mantienen foco visible, contraste adecuado, compatibilidad con `prefers-reduced-motion`, rendimiento, legibilidad y adaptación responsive: **la decisión no elimina ningún requisito de accesibilidad** (WCAG 2.2 AA, §8) **ni acredita RNF-02**.
5. **Precedencia:** D3-08 prevalece sobre la recomendación anterior de §12 («diferir»), sobre el criterio «sin modo oscuro» de la autorización de los wireframes y sobre las superficies claras de W-01 a W-06 y de `wireframes/README.md` (que no se modifican y se leen como referencia **estructural**; su traducción al tema oscuro está pendiente). Las superficies claras del prototipo V2 tampoco son referencia visual del MVP.
6. Los tokens y el contraste de §3.3 para superficies claras siguen siendo válidos como cálculo, pero ya no son el tema del MVP; el contraste del tema oscuro de formularios y panel administrativo **debe calcularse y verificarse** [P-DISP].

### 3.9 Dirección visual administrativa premium (aprobación visual del 2026-12-02) — [CONF-EST]

**Decisión del responsable (2026-12-02).** Aprueba la dirección visual administrativa premium, presentada en dos diseños de alta fidelidad (**Panel del organizador** y **Creación de torneo**, en móvil de 360/390 px y escritorio), como **referencia visual de la Fase 3**. Debe mantener el tema oscuro único (D3-08) con **superficies sobrias** para tablas y formularios. Es una aprobación **visual**: **no cierra la Fase 3**, no aprueba los cinco pasos de W-04 (el formulario explorado es una sola pantalla con secciones y los pasos siguen siendo una propuesta), no declara RNF-02 y no convierte nada en requisito nuevo. Las imágenes de exploración **no se incorporan al repositorio** (sin autorización específica).

**Criterios aprobados:**
1. Mantener **coherencia entre escritorio y móvil** (mismos componentes, estados y etiquetas).
2. Usar **«Crear torneo en borrador»** como etiqueta de la acción principal **en todas las resoluciones**. (La exploración móvil mostró «Crear torneo»: debe corregirse en el diseño definitivo.)
3. **Diferenciar visualmente** los **campos bloqueados** (borde punteado, ícono de candado y fondo atenuado; p. ej., formato «Liga»), los **valores fijos** (chip con candado y etiqueta «Fijo»; p. ej., puntos 3/1/0, primer y último criterio de desempate) y los **controles editables** (borde sólido, fondo de campo y foco dorado visible).
4. **Mensajes de validación junto al campo afectado** (texto + ícono, no solo color) y **resumen de error** cuando corresponda (alerta «Revise n campo(s)»).
5. **Equipos con iniciales y colores**, reservando espacio para escudos futuros **sin implementar su carga** (RF-EQP-04; D3-07).
6. **Mostrar solo las acciones autorizadas para el rol** (p. ej., el organizador no ve acciones de dueño ni las acciones sujetas a decisión pendiente en `01` §7).
7. Mantener los **resultados confirmados separados** de los partidos **en juego, programados o pendientes de validación** (estados distintos con texto e ícono).
8. Conservar el **tema oscuro único** y **limitar los efectos luminosos** en las pantallas administrativas (superficies planas; brillo solo en el foco, la acción principal y los estados).

**Qué mostraron las exploraciones (referencia, no requisitos):** Panel del organizador con resumen del torneo (jornada y resultados confirmados), equipos inscritos, partidos de la jornada, avisos («sin editor asignado», «pendiente de verificación», «jornada en borrador») y acciones autorizadas (inscribir equipo, invitar delegado y editor, asignar editores, ajustar fecha/hora/sede de partidos programados, publicar jornada, historial); reglamento de **solo lectura** con el torneo iniciado (cambiarlo es PEND Q-23 para el organizador). Creación de torneo con los campos de RF-TOR-01 y RD-REG (nombre, temporada, descripción opcional, formato bloqueado, vueltas 1 o 2, puntos fijos, orden de criterios, W.O. y marcador), validaciones de RD-REG-04 y panel lateral «Así se verá en la página pública» (RD-REG-05).

**Contraste calculado [V-CALC]** (tokens de las exploraciones sobre la superficie `#0A2358`): blanco 14,9:1; `#AFC0E3` 8,2:1; enlace `#B5A4FF` 7,0:1; error `#FF9B9B` 7,5:1; aviso `#FFB27A` 7,2:1; verde `#7EE2A8` sobre su chip 6,6:1; azul marino sobre oro 12,3:1; borde de campo 5,2:1; foco dorado 10,7:1. No hubo desbordamiento horizontal a 360, 390 y 1280 px en las exploraciones. **Es evidencia de exploración**, no de producto (RNF-02 pendiente).

**Pendiente de verificación [P-DISP / P-IMPL]:** foco, lectores de pantalla, teclado (incluido el reordenamiento de criterios), movimiento reducido y rendimiento en dispositivos reales; iconografía definitiva (los íconos de las exploraciones son un conjunto provisional coherente, a validar); tablas administrativas a 360 px y a 200 % de zoom.

---

## 4. Navegación

| Zona | Estructura | Fuente |
|---|---|---|
| Pública (móvil) | Barra inferior. **Informe:** Inicio, Torneos, Calendario, Equipos, Más (instalar app, acceso de organizadores). **Stitch/V2:** Inicio, Torneos, Posiciones, Partidos → desajuste **resuelto por D3-05** (2026-12-02, §12.2): Inicio, Torneos, Posiciones, Partidos y Más | Informe §8.2; Stitch; V2 |
| Pública (escritorio) | Barra superior con las mismas secciones; botón «Acceso» | Stitch; V2 |
| Torneo | Tabla · Calendario · Goleadores/Tarjetas · Plantillas · Reglamento (RF-PUB-02) → Partido → Equipo | `01` RF-PUB-02 |
| Editor (móvil) | Mis partidos → Registrar resultado (estado, marcador, eventos, guardar) | Informe §8.2; RF-ADM-02 |
| Administración (escritorio) | Panel · Torneos (asistente de 5 pasos) · Equipos y plantillas · Partidos · Usuarios y roles · Historial de cambios; **adaptado por rol** (RF-ADM-01) | Informe §8.2; `01` §7 |

Reglas [PROP]: ruta estable y compartible por torneo/tabla/partido (RF-PUB-05); el foco pasa al título al cambiar de pantalla; enlace «Saltar al contenido»; un `404` idéntico para recursos no visibles o inexistentes.

### 4.1 Navegación administrativa (aprobada el 2026-12-02) — [CONF]

**Aprobada expresamente** (2026-12-02; §13.2). Barra inferior flotante para móvil en administración: **Panel · Equipos · Partidos · Usuarios · Más**. **No modifica** la navegación pública aprobada por D3-05. La navegación administrativa **se adapta por rol** (RF-ADM-01) y **solo muestra destinos autorizados**:

| Rol (matriz `01` §7) | Barra candidata | «Más» | Verificación |
|---|---|---|---|
| Dueño | Panel · Equipos · Partidos · Usuarios · Más | Torneos (lista y «Crear torneo en borrador»), Historial de cambios (todo), Organizadores/roles, Ayuda, Aviso de privacidad, Cerrar sesión | Ve todo (matriz filas 1–38) |
| Organizador | Panel · Equipos · Partidos · Usuarios · Más | Torneos (los suyos y crear), Historial (sus torneos, RF-ADM-03), Ayuda, Aviso de privacidad, Cerrar sesión | «Usuarios» muestra los de sus torneos (fila 8); no ofrece invitar organizadores (fila 1) |
| Editor | Mis partidos · Más (sin Equipos, Usuarios ni Historial) | Mi cola de operaciones, Ayuda, Aviso de privacidad, Cerrar sesión | RF-ADM-02 y RF-ADM-03: el editor ve solo sus partidos y su cola |
| Delegado | Mi equipo (plantilla y calendario) · Más | Ayuda, Aviso de privacidad, Cerrar sesión | RF-ADM-01: delegado ve su equipo y su plantilla (filas 18–20) |

**Destinos administrativos obligatorios** (§4: Panel, Torneos, Equipos y plantillas, Partidos, Usuarios y roles, Historial de cambios): todos son alcanzables —cinco desde la barra o «Más»; Torneos e Historial desde «Más»—, y para el editor «Mis partidos» sustituye a Partidos. **Aprobada** por el responsable (dueño y organizador: Panel, Equipos, Partidos, Usuarios y Más, con opciones ajustadas a sus permisos; editor: Mis partidos y Más; delegado: Mi equipo y Más; destinos secundarios según los permisos de la Fase 1). **Pendiente de verificación en implementación:** teclado, foco y que la barra no oculte contenido.

---

## 5. Recorridos principales

Cada recorrido enumera pantallas y estados; el permiso real depende siempre del servidor (OFF-22; `01` §7). Referencias: historias de `01` §5.

**5.1 Público (aficionado)** — HU-PUB-01…08
1. Abre un enlace (WhatsApp/Facebook) → **PA-01 Inicio** o la tabla compartida.
2. Ve partidos del día y torneo → **PA-02/03**; entiende el desempate (HU-PUB-08).
3. Consulta goleadores/tarjetas (PD-02) y plantillas (PA-06, con PRV-02).
4. Comparte enlace/QR (RF-PUB-05) o instala la app (**PA-07**).
5. Sin señal: ve la última versión con «Actualizado a las hh:mm» y aviso (RF-PUB-06).
- Fallos: torneo no visible → 404 neutro; error del servidor/red lenta → mensaje con reintento.

**5.2 Organizador** — HU-ORG-01…17
1. Acepta invitación (**PD-05**) → inicia sesión (**PA-08**) → **PA-10 Panel**.
2. Crea el torneo (**PA-11**, 5 pasos) → inscribe equipos (**PA-12**) → invita delegados y editores (**PA-13**).
3. Genera el calendario con vista previa y ajusta con rastro; publica **jornada por jornada**.
4. Asigna editores a partidos; revisa alertas (partidos sin editor, conflictos; RF-ADM-04).
5. Corrige resultados con motivo; resuelve empates; consulta el historial (**PD-03**).
- Fallos: operación rechazada o en conflicto de sus editores (metadatos, HU-ORG-13); acción no permitida por conflicto de interés (RT-14) con motivo visible.

**5.3 Delegado** — HU-DEL-01…05
1. Acepta invitación y ve **solo su equipo**.
2. Mantiene la plantilla (altas, bajas, dorsales); marca si el jugador es menor (PRV-04) y registra **solo el metadato** de autorización (PRV-05).
3. Si el alta tiene posible duplicado, queda **pendiente de verificación** sin ver datos de otros equipos (HU-DEL-04).
4. Consulta calendario y resultados de su equipo.

**5.4 Dueño** — HU-DUE-01…09
1. Panel global: torneos, organizadores, alertas (**PA-10**).
2. Invita/designa organizadores; **revoca** con efecto inmediato en el servidor sin dejar la plataforma sin dueño; designa segundo dueño.
3. Historial completo; atiende solicitudes de acceso o anonimización (PRV-06, PRV-08); corrige resultados, incluso en `archivado`.
4. Autoriza cambios de reglamento viendo su impacto.

**5.5 Editor (captura)** — HU-EDI-01…12
1. **PD-04 Mis partidos** → prepara el dispositivo con conexión (OFF-02).
2. En cancha: **PA-09** registra goles/tarjetas (≤ 3 toques), con «Deshacer» 10 s (OFF-14).
3. Distingue pendiente / enviando / confirmada / en conflicto / rechazada (OFF-04); sincroniza al recuperar señal (OFF-05).
4. Conflicto: ve versión local y del servidor lado a lado y elige (OFF-09, §9.4 #2); rechazo: ve el motivo y exporta el resumen mínimo (OFF-24).
5. Finaliza con resumen de confirmación; sin conexión queda como «finalización pendiente» (OFF-21).
- Fallos: sesión vencida (continúa la captura local, exige sesión para sincronizar; OFF-23), almacenamiento no garantizado (OFF-17).

---

## 6. Comportamiento responsive

Diseño base móvil (Informe: 390 px). Anchos de referencia [PROP]: **360, 390, 768, 1024, 1280 y 1440 px**.

| Patrón | Móvil (< 768 px) | Escritorio (≥ 768 / 1024 px) |
|---|---|---|
| Navegación pública | Barra inferior fija (4–5 entradas, ≥ 56 px de alto) | Barra superior |
| Administración | Navegación inferior por rol | Barra lateral fija |
| Inicio | Una columna: torneos → jornada → clasificación (3 filas) | Dos columnas: torneos y partidos / clasificación (5 filas) |
| Fila de marcador | Dos líneas (equipos en columna, marcador a la derecha, estado y cancha arriba) | Una línea cuando el **contenedor** supera ~660 px |
| Tabla de posiciones | Pos, Equipo, PJ, DG, PTS; sin desplazamiento horizontal de la página | Desglose completo (G, E, P, GF, GC) |
| Tablas administrativas | Lista de tarjetas | Tabla con encabezados |
| Captura | Una columna; botones ≥ 56 px | Dos columnas: marcador y acciones / bitácora |
| Diálogos | Ancho 92 % | Ancho máximo 480 px |

Reglas [PROP]: **ninguna página debe desbordarse horizontalmente**; una tabla ancha se contiene en su propio recipiente; cabeceras fijas no cubren el foco (WCAG 2.4.11); sin diseños de escritorio reducidos a escala. **Evidencia:** el prototipo V2 se verificó sin desbordamiento en 12 rutas a 360, 390, 768, 1280 y 1440 px [V-AUT]; no se probó a 320 px, con zoom 200–400 % ni en dispositivos reales [P-DISP].

---

## 7. Estados: vacío, carga, error, sin conexión y conflicto

Textos [PROP] en español de Costa Rica; el sello «Actualizado a las hh:mm» usa 24 h.

| Estado | Cuándo | Qué muestra | Acción | Fuente |
|---|---|---|---|---|
| Vacío: sin torneos | Ningún torneo visible | «Todavía no hay torneos publicados.» | Volver / instalar | RF-PUB-07 |
| Vacío: jornada sin partidos | Jornada seleccionada sin partidos | «No hay partidos en esta jornada.» | Cambiar jornada | RF-PUB-07 |
| Vacío: tabla sin resultados | Torneo que no empieza | «La tabla se llenará con los primeros resultados.» | — | V2 / RF-PUB-07 |
| Vacío: editor sin partidos | Sin asignaciones | «No tienes partidos asignados.» | Contactar al organizador | RF-ADM-02 |
| Carga | Petición en curso | Esqueleto de la zona; **nunca bloquea la captura** | — | RF-PUB-07; RNF-15 |
| Error de servidor | Falla inesperada | Mensaje breve + «Reintentar»; sin detalles técnicos | Reintentar | RF-PUB-07 |
| Red lenta | Petición larga | Aviso «La conexión está lenta»; la captura sigue | — | RNF-15 |
| Recurso no visible | Torneo en `borrador`, jornada no publicada | **404 idéntico** al de recurso inexistente | Volver | RF-PUB-01, RF-PUB-04 |
| Sin conexión (público) | Sin red | Última versión guardada con «Actualizado a las hh:mm» y aviso de posible desactualización | — | RF-PUB-06; OFF-18 |
| Sin conexión (editor) | Sin red | Banner persistente, resumen de pendientes por partido | «Sincronizar ahora» al volver | OFF-04, OFF-05 |
| **Pendiente** | Capturada, no enviada | Chip «Pendiente» + «Guardado en este dispositivo» | — | §9.2 |
| **Enviando** | En tránsito | Chip «Enviando» | — | §9.2; **falta en V2** |
| **Confirmada** | El servidor la aceptó | Chip «Confirmada» (único estado visible al público) | — | §9.2; OFF-15 |
| **En conflicto** | Versión local y servidor distintas | Chip «Conflicto» + comparación lado a lado + opciones de OFF-10 | Reintentar / descartar / corregir | §9.2; §9.4 |
| **Rechazada** | Permiso, asignación o validación | Chip «Rechazada» + motivo + exportar resumen | Según el motivo | §9.2; OFF-11; **falta en V2** |
| Finalización pendiente | Finalizó sin conexión | Marca «Finalización pendiente» | Sincronizar | OFF-21 |
| Sesión vencida | Sesión expirada con pendientes | Continuar la captura local; iniciar sesión para sincronizar | Iniciar sesión | OFF-23 |
| Almacenamiento no garantizado | Preparación del dispositivo | Advertencia junto al indicador de pendientes | Sincronizar con frecuencia | OFF-17 |
| Acceso denegado | Intento fuera de permisos | Mensaje neutro sin revelar existencia de datos | Volver | OFF-22; RF-AUD-05 |
| Torneo archivado | `archivado` visible | Insignia «Archivado · solo consulta»; **sin controles de edición** | — | Q-40 (d) |
| Jugador menor | Plantilla/estadísticas públicas | «Jugador n.º {dorsal} ({equipo})» mientras no conste autorización vigente | — | PRV-02 |

---

## 8. Accesibilidad (WCAG 2.2 AA) — verificación y pendientes

**RNF-02** (`01` §11): WCAG 2.2 AA en todas las pantallas del MVP; objetivos ≥ 44 px; foco visible; teclado completo; contraste verificado; **ninguna herramienta sola demuestra cumplimiento**. **Este borrador no declara cumplimiento.**

| Criterio / tema | Evidencia disponible | Estado |
|---|---|---|
| 1.1.1 Contenido no textual (íconos decorativos ocultos; logo con alternativa) | Revisión del prototipo + axe | [V-AUT] parcial |
| 1.3.1 Información y relaciones (encabezados, encabezados de tabla con alcance, regiones) | axe: 0 violaciones en 12 rutas × 2 anchos | [V-AUT] |
| 1.4.1 Uso del color | Regla de diseño: estado = texto + ícono + color | [PROP] |
| 1.4.3 Contraste de texto | §3.3 | [V-CALC] (tokens) |
| 1.4.10 Reflow | Sin desbordamiento a 360–1440 px; 320 px y zoom 400 % sin probar | [V-AUT] parcial · [P-DISP] |
| 1.4.11 Contraste no textual (contornos, foco) | §3.3 | [V-CALC] |
| 1.4.12 Espaciado de texto | — | [P-DISP] |
| 2.1.1 Teclado | Prueba de humo: Tab → «Saltar al contenido»; pestañas con flechas | [V-AUT] parcial · [P-IMPL] |
| 2.4.1 Saltar bloques | Enlace «Saltar al contenido» | [V-AUT] |
| 2.4.7 Foco visible | Anillo con halo claro/oscuro según fondo | [PROP] · [P-DISP] |
| **2.4.11 Foco no oculto (mín.)** | Riesgo: cabeceras fijas + navegación inferior; regla de margen de desplazamiento | [P-IMPL] · [P-DISP] |
| **2.5.7 Movimientos de arrastre** | Ninguna función depende de arrastrar | [PROP] |
| **2.5.8 Tamaño del objetivo (mín.)** | Diseño ≥ 44 px (supera 24 px) | [PROP] · [P-DISP] |
| 3.2.3 / 3.2.4 Navegación e identificación coherentes | Componentes compartidos | [PROP] |
| **3.2.6 Ayuda coherente** | **D3-09 aprobada (§12.2)**: Ayuda y Aviso de privacidad en el pie de las vistas públicas y en «Más», en ubicación relativa coherente. El canal concreto de contacto y los textos jurídicos siguen pendientes | **[PEND]** (verificación en implementación) |
| 3.3.1 / 3.3.2 Errores y etiquetas | Campos con etiqueta visible; mensajes por campo | [P-IMPL] |
| **3.3.7 Entrada redundante** | Asistente de 5 pasos sin reintroducir datos | [P-IMPL] |
| **3.3.8 Autenticación accesible (mín.)** | Login y segundo factor deben admitir pegar y gestores de contraseñas | [P-IMPL] |
| 4.1.2 / 4.1.3 Nombre, rol, valor y mensajes de estado | Regiones de aviso y avisos de cambio de pantalla en el prototipo | [V-AUT] parcial · [P-IMPL] |
| Movimiento reducido | `prefers-reduced-motion` respetado | [V-AUT] parcial |
| Lectores de pantalla (VoiceOver, TalkBack) | — | **[P-DISP]** |
| Dispositivos reales (RNF-07: 1 Android de gama baja, 1 de gama media y 1 iPhone; matriz prevista en la Fase 7) | — | **[P-DISP]** |
| Rendimiento (LCP, INP, CLS; 3G lento; RNF-01, RNF-15) | — | **[P-IMPL]** |

Pruebas que requieren implementación oficial o dispositivos reales quedan **pendientes** y **no se declaran cumplidas**.

---

## 9. Privacidad y protección de menores en la interfaz

- **Sin campos nuevos.** No se definen campos públicos adicionales ni **edad de corte**; **Q-20 permanece pendiente** (orientación registrada: información deportiva mínima y protección especial de menores; PEND-JUR).
- **PRV-02:** menores como «Jugador n.º {dorsal} ({equipo})» sin autorización vigente; **nunca públicos** (PRV-03): fecha de nacimiento o edad exacta, documento, teléfono, correo, dirección, fotos, evidencia de consentimiento, identidad del editor.
- **Minimización en dispositivo y editor** (PRV-11): el editor ve etiqueta/nombre público y dorsal.
- **Archivados (Q-40 (d) opción B):** visibles al público **solo en consulta**, sin edición y **sin datos personales reales**; se mantienen PRV-02, PRV-04, ADR-17, revocación, anonimización, retención y PEND-JUR. **Distinto** de importar temporadas históricas (Q-11: «Sin histórico»).
- **Contenido de ejemplo:** todo mockup, captura o texto de demostración usa **datos sintéticos** (PRV-17); los nombres de personas de los mockups de Stitch **no se reutilizan**.
- **Identificación indirecta** (equipo + dorsal + estadísticas, PRV-18): sin evaluación jurídica no se decide ninguna combinación pública adicional.

---

## 10. Brechas del prototipo V2 frente a requisitos de UI (no son entregables)

| Requisito | Estado en V2 |
|---|---|
| RF-PUB-05 Compartir (enlace, QR, botón nativo) | **No implementado** |
| RF-PUB-06 «Actualizado a las hh:mm» y aviso sin conexión | **No implementado** |
| RF-PUB-07 Estados de carga, vacío y error | Solo vacíos parciales (filtro de torneos, torneo sin iniciar); sin estados de carga ni de error |
| RF-PUB-08 Aviso de privacidad en el pie | **No implementado** (texto pendiente de asesoría jurídica) |
| RF-PWA-01 Guía de instalación (PA-07) | **No implementado** |
| OFF-04 Cinco estados de operación | Tres de cinco (faltan «Enviando» y «Rechazada») |
| OFF-14 «Deshacer» 10 s y protección de doble toque | **No implementado** |
| OFF-17 Advertencia de almacenamiento no garantizado | **No implementado** |
| RNF-10 Fechas dd/mm/aaaa | Usa «Sáb 28 nov» |
| Informe §8.1.3 Un botón dorado de énfasis por vista | Varios usos del oro (p. ej. captura) |
| Login real (PA-08), asistente (PA-11), equipos (PA-12), matriz de roles (PA-13) | Solo simulaciones o ausentes |

Estas brechas **no invalidan** el prototipo como referencia visual; documentan lo que el diseño oficial debe resolver.

---

## 11. Ajustes estrictamente necesarios antes de la Fase 4 [PROP]

1. **Decidir el inventario consolidado** (PA + PD) y confirmar que PA-04 queda fuera (D3-07, aprobada: §12.2): de él depende qué pantallas necesitan datos y API.
2. **Resolver las divergencias de tokens** que tocan datos o semántica: estado «en vivo» vs «en juego» (D3-02, D3-06) y formato de fechas (D3-04), **resueltos en §12.2**.
3. **Definir la interfaz de los 5 estados de operación** (incluidos «Enviando» y «Rechazada»), pues condicionan el modelo de la cola (OFF-03/04) en el diseño técnico.
4. **Acordar el alcance de las 6 pantallas sin mockup** (PA-05, 07, 08, 11, 12, 13; wireframes en §2.4): al menos su especificación funcional (§2.3) debe estar aprobada para no diseñar la base de datos a ciegas.
5. **Q-20 (campos públicos y edad de corte):** `01` la ubica «F3/F4»; sin decisión **no se añaden** campos y el diseño técnico parte de la minimización actual.
6. **Alinear la navegación pública** (D3-05, aprobada: §12.2) para fijar las rutas.
7. **Confirmar la evidencia de Q-14** pendiente (§12) antes de cerrar el sistema visual.

**No se modificó `01` ni `02`**: los ajustes que requieran cambiar requisitos o ADR se solicitarán por separado.

---

## 12. Decisiones del responsable (D3-01 a D3-09 cerradas; D3-10 abierta)

> La tabla conserva las opciones y recomendaciones originales; la columna de recomendación indica la aprobación posterior (alcance exacto en §12.2).

| ID | Decisión | Opciones | Recomendación [PROP] |
|---|---|---|---|
| D3-01 | Base de tokens | A) Stitch (V2) · B) Informe · C) Stitch + naranja de «en juego» | **C** — **APROBADA (opción C)** el 2026-12-02 (§12.2) |
| D3-02 | Color de «en vivo/en juego» | Naranja `#FF8A3D` (Informe) · verde (Stitch) | **Naranja**, para no solapar con «confirmado» — **APROBADA** el 2026-12-02 (§12.2) |
| D3-03 | Tipografía | Bebas Neue + Inter (Informe) · Red Hat Display + Instrument Sans + Red Hat Mono (Stitch) | Mantener Stitch si D3-01 = A o C — **APROBADA** el 2026-12-02 (§12.2) |
| D3-04 | Formato de fechas | dd/mm/aaaa (RNF-10) · «Sáb 28 nov» (Stitch) | **Cumplir RNF-10** (se admite día abreviado + dd/mm) — **APROBADA** el 2026-12-02 (§12.2) |
| D3-05 | Navegación inferior pública | Informe (Inicio, Torneos, Calendario, Equipos, Más) · Stitch (Inicio, Torneos, Posiciones, Partidos) | Definir con el resto de pantallas — **APROBADA** (cinco destinos) el 2026-12-02 (§12.2) |
| D3-06 | Semántica «en vivo» | «En vivo» (tiempo real, posterior) · «En juego» (estado con ≤ 60 s, RF-PUB-09) | **«En juego»** — **APROBADA** el 2026-12-02 (§12.2) |
| D3-07 | Inventario y wireframes | 13 + 6 derivadas · solo las 13; ¿generar wireframes de las 6 sin mockup? | Aprobar inventario consolidado; los wireframes de PA-05, 07, 08, 11, 12, 13 ya están preparados en borrador (§2.4) y **pendientes de revisión** — **APROBADA** el 2026-12-02 como referencias estructurales (§12.2) |
| D3-08 | Modo oscuro | MVP · diferido · tema oscuro único | **CERRADA (2026-12-02): tema oscuro único, sin selector; tema claro como posible mejora futura** (§3.8). La recomendación original («diferir») queda superada |
| D3-09 | Ayuda/contacto coherente (WCAG 3.2.6) | Pie de página · menú «Más» | Pie + menú — **APROBADA** el 2026-12-02 (§12.2) |
| D3-10 | Confirmación de Q-14 pendiente | Aportar vectorial del logo, titularidad/licencia de lo generado con Stitch, confirmación de colores oficiales | Antes de cerrar el sistema visual — **ABIERTA**: pendiente de evidencia (§12.2) |

### 12.1 Orientación de la dirección premium sobre D3-01 a D3-10 (2026-12-02)

La aprobación estética de §3.8 **no cierra** por sí sola ninguna decisión; indica cuáles quedan orientadas y cuáles requieren aprobación adicional. **D3-08 sí está cerrada** por decisión expresa posterior del mismo día; las demás se resolvieron después por §12.2 (tabla conservada como registro histórico de la orientación del momento):

| ID | Efecto de la aprobación estética | Falta |
|---|---|---|
| D3-01 Base de tokens | **Orientada** a la opción C (Stitch + naranja de «En juego»), con oro `#FFD701`, violeta `#7C5CFF` y verde `#7EE2A8` | Aprobación expresa de los tokens definitivos (el Informe usa oro `#FBD804` y superficie `#0B2A63`; los tokens nuevos de §3.8) |
| D3-02 Color de «en juego» | **Orientada**: naranja `#FF8A3D` | Aprobación formal |
| D3-03 Tipografía | **Orientada**: tipografías de Stitch «como referencia» | Aprobación formal y licencias/autoalojamiento |
| D3-04 Formato de fechas | No resuelta (las exploraciones usan `dd/mm/aaaa` y día abreviado) | Aprobación |
| D3-05 Navegación inferior pública | **Parcialmente orientada**: navegación flotante de cinco destinos, sujeta a accesibilidad y destinos obligatorios | Aprobar destinos y el resto de pantallas |
| D3-06 Semántica «en vivo» | **Orientada**: «En juego» sin tiempo real (condición 6) | Aprobación formal |
| D3-07 Inventario y wireframes | No resuelta; los wireframes se conservan como referencia estructural | Revisión y aprobación del inventario y de W-01 a W-06 |
| D3-08 Modo oscuro | **CERRADA (aprobada expresamente el 2026-12-02)**: tema oscuro único del MVP, sin selector; aplica a pantallas públicas, administrativas y formularios; tema claro como posible mejora futura | Nada de decisión; faltan el diseño de panel y formularios sobrios y la verificación de su contraste [P-DISP] |
| D3-09 Ayuda coherente (WCAG 3.2.6) | No resuelta (las exploraciones incluyen ayuda y aviso de privacidad) | Aprobación |
| D3-10 Evidencia de Q-14 | No resuelta | Vectorial del logo, titularidad/licencia de lo generado con Stitch y confirmación de colores oficiales |


### 12.2 Aprobación agrupada de D3-01 a D3-07 y D3-09 (2026-12-02) [CONF]

Decisión expresa del responsable («APROBACIÓN AGRUPADA DE DECISIONES UX/UI»). **D3-08** permanece aprobada. **D3-10 continúa abierta y no se declara cumplida.** Alcance exacto:

| ID | Decisión aprobada | Condiciones y pendientes |
|---|---|---|
| D3-01 Tokens | **Opción C**: Stitch como base, complementado con los tokens de la dirección premium (§3.8). El oro `#FFD701` **sustituye** al `#FBD804` del Informe como referencia visual del MVP | Los ajustes finales deben conservar accesibilidad y coherencia |
| D3-02 Estados de color | Naranja `#FF8A3D` para «En juego»; verde `#7EE2A8` para «Confirmado» | Todo estado se acompaña de texto o ícono, sin depender solo del color |
| D3-03 Tipografía | Red Hat Display, Instrument Sans y Red Hat Mono, **autoalojadas** | Verificar sus licencias **antes de implementarlas** |
| D3-04 Fechas | `dd/mm/aaaa` y horario de 24 h (RNF-10) | **Sin excepciones para omitir el año** en componentes de fecha (los selectores de día de las exploraciones, que mostraban `dd/mm`, deben incluir el año) |
| D3-05 Navegación pública | Barra inferior flotante con cinco destinos: Inicio, Torneos, Posiciones, Partidos y Más. «Más» incluye Instalar la app, Acceso de organizadores, Ayuda y Aviso de privacidad. **Calendario y Equipos** se acceden desde el contexto del torneo | La barra no debe ocultar contenido ni impedir la navegación por teclado (verificar en implementación) |
| D3-06 «En juego» | Denominación «En juego», **sin cronología ni transmisión en tiempo real**. Se conserva RF-PUB-09 (actualización dentro de 60 s) | **Pendiente de demostración técnica** en implementación |
| D3-07 Inventario y wireframes | Inventario de **13 pantallas** y wireframes **W-01 a W-06** como **referencias estructurales**, con apariencia adaptada al tema oscuro (D3-08). Los **cinco pasos de W-04** y el **vencimiento de invitaciones de siete días de W-06 permanecen como propuestas**. **Avatares de equipo:** en el MVP muestran iniciales y colores; el diseño reserva espacio para escudos futuros | **No** se autoriza la carga ni el almacenamiento de escudos como funcionalidad nueva del MVP (RF-EQP-04 sigue vigente) |
| D3-09 Ayuda | Ayuda y Aviso de privacidad en el pie de las vistas públicas y dentro de «Más», con ubicación relativa coherente (WCAG 3.2.6) | El canal concreto de contacto y los textos jurídicos quedan pendientes de sus decisiones (PEND-JUR) |
| D3-10 Q-14 | **ABIERTA**: logo vectorial, titularidad/licencia de lo generado con Stitch y confirmación de colores oficiales | Sin evidencia, el logo y los recursos de Stitch son provisionales |

**Sin cambios:** Q-20 y PEND-JUR siguen abiertos; RNF-02 no se declara cumplido; no se modifica ningún requisito deportivo; no se aprueba ninguna capacidad técnica no demostrada; la Fase 3 **no** se cierra. Las dos decisiones que difieren de propuestas anteriores son el oro (`#FFD701` sobre `#FBD804`) y la navegación (cinco destinos del prototipo/Stitch sobre los del Informe).

---

## 13. Paquete de cierre de la Fase 3 (**aprobado como cierre documental condicionado el 2026-12-02**; ver §13.2)

- **Entregables (este documento):** inventario y cobertura (§2), sistema visual (§3), navegación (§4), recorridos (§5), responsive (§6), estados (§7), verificación de accesibilidad (§8), privacidad en la UI (§9), brechas (§10), ajustes previos a la Fase 4 (§11) y decisiones pendientes (§12).
- **Decisiones:** **D3-01 a D3-09 están cerradas** (D3-08 el 2026-12-02 por separado; D3-01 a D3-07 y D3-09 por aprobación agrupada, §12.2). **D3-10 permanece abierta** (evidencia de Q-14). Se conservan Q-14 (referencias autorizadas), Q-40 (d) (opción B), Q-20 (pendiente) y PEND-JUR.
- **Evidencia disponible:** paquete de Stitch inspeccionado; contraste de tokens calculado; prototipo V2 (35/35 pruebas de humo y 0 violaciones axe en 12 rutas × 2 anchos, **parcial**).
- **Pendientes** (detalle en §13.1): aprobación expresa de la navegación administrativa (§4.1); D3-10 (evidencia de Q-14); comprobaciones técnicas de §3.8 y §12.2 (360 px, íconos, accesibilidad, demostración de RF-PUB-09, rendimiento en dispositivos, licencias tipográficas); traducción de los wireframes al tema oscuro; canal de contacto y textos jurídicos (PEND-JUR); diseño y verificación de contraste de panel y formularios; pruebas manuales y con dispositivos (§8); RNF-02 sin acreditar.
- **Qué habilita la aprobación (§13.2):** solicitar la Fase 4 (diseño técnico), que requiere **autorización nominal separada**. **No habilitaría:** iniciar la Fase 4 ni la 5, implementar el MVP, usar `prototipo/` como código oficial, seleccionar infraestructura/proveedor/región, crear cuentas ni gastos, ni usar datos reales.
- **Pregunta de aprobación:** formulada y **aprobada** por el responsable el 2026-12-02 como cierre documental condicionado (§13.2).

### 13.1 Resumen de cierre condicionado (preparado el 2026-12-02; **registro histórico, superado por §13.2**)

Resumen preparado **antes** de la aprobación del cierre; se conserva como registro histórico. El cierre condicionado, la excepción a Q-14 y las condiciones trasladadas constan en §13.2. Este resumen no inicia la Fase 4 ni cierra pendientes sin evidencia.

**A. Entregables terminados (documentales; el conjunto aún no está aprobado):** inventario de 13 pantallas y derivadas (§2; D3-07); seis wireframes estructurales W-01 a W-06 (versionados; apariencia clara por traducir al tema oscuro); sistema visual: tokens, tipografías, componentes y tema oscuro único (§3, §3.8, §3.9; D3-01, 02, 03 y 08); navegación pública (§4; D3-05); recorridos (§5); responsive (§6); estados (§7); matriz WCAG 2.2 AA con pendientes (§8); privacidad en la UI (§9); brechas del prototipo (§10); ajustes previos a la Fase 4 (§11); decisiones D3-01 a D3-09 (§12.2); dirección visual premium y administrativa como referencia visual (§3.8, §3.9).

**B. Evidencias que faltan:**
- **D3-10 / Q-14:** logo vectorial, titularidad o licencia de lo generado con Stitch y confirmación de colores oficiales.
- **Evidencia visual versionable:** los mockups de alta fidelidad (premium y administrativos) **no están en el repositorio**; solo constan su descripción y cálculos. Incorporarlos requiere autorización específica.
- **Cobertura de alta fidelidad:** no existen mockups premium de Instalar la app, Inicio de sesión, Equipos y plantillas ni Usuarios y roles (solo wireframes claros): el responsable debe decidir si se exigen antes del cierre o si bastan los wireframes traducidos.
- **Navegación administrativa (§4.1):** candidata, sin aprobación expresa.
- **Textos:** canal concreto de contacto (D3-09) y textos jurídicos (PEND-JUR).
- **Interfaz de los 5 estados de operación** (OFF-03/04: pendiente, enviando, confirmada, en conflicto, rechazada) en el estilo premium (§11 punto 3; el prototipo V2 muestra 3 de 5).
- **Q-20** (campos públicos y edad de corte): sigue pendiente; no se añaden campos.

**C. Verificaciones que corresponden a implementación (no son evidencia de Fase 3):** WCAG 2.2 AA y RNF-02 con herramientas, teclado, lectores de pantalla y dispositivos; foco visible y que la barra flotante no oculte el foco (2.4.11); movimiento reducido; rendimiento de degradados y `backdrop-filter` en dispositivos reales; demostración de RF-PUB-09 (60 s); verificación de licencias y autoalojamiento de las tipografías; iconografía definitiva; tablas a 360 px y 200 % de zoom; textos de 12–13 px.

**D. Bloqueadores reales para comenzar la Fase 4:**
1. **Aprobación del cierre de la Fase 3 por el responsable** (puerta formal; hoy no solicitada).
2. **Decisión sobre D3-10**: aportar la evidencia de Q-14 o aceptar expresamente que el sistema visual se cierre con logo y recursos provisionales.
3. **§11 punto 3** (estados de operación) y **punto 4** (confirmar que la especificación funcional de §2.3 de las seis pantallas sin mockup queda aprobada): condicionan el modelo de la cola y la base de datos; pueden resolverse por decisión sin nuevos mockups.
4. **Q-20**: sin decisión, el diseño técnico parte de la minimización actual (no bloquea, pero debe asumirse expresamente).
5. No se identifican otros bloqueadores de UX; las **condiciones heredadas de la Fase 2** (R1–R4, PEND-JUR, ADR-01/ADR-10, RNF-12 y P8) permanecen como constan en `aprobaciones.md` y no se alteran aquí.

### 13.2 Aprobación formal del cierre documental condicionado de la Fase 3 (2026-12-02) — [CONF]

**Decisión expresa del responsable (2026-12-02).** «APRUEBO EXPRESAMENTE el cierre documental condicionado de la Fase 3 — UX/UI.» Reconoce como **suficientes para este cierre**: `03-ux-ui.md`; los seis wireframes estructurales W-01 a W-06; el inventario y la especificación funcional de pantallas; las decisiones D3-01 a D3-09; la dirección visual premium pública y administrativa; y el tema oscuro único del MVP.

**Excepción expresa a Q-14.** Se autoriza **excepcionalmente** cerrar la Fase 3 sin contar todavía con toda la evidencia de Q-14. La excepción **modifica únicamente el plazo de cierre documental de la Fase 3**; **no acredita derechos ni elimina el requisito de evidencia**. **D3-10 permanece abierta.** El logo y los recursos de Stitch **siguen siendo provisionales** y **no podrán utilizarse públicamente** hasta acreditar titularidad, licencia o autorización suficiente; podrán usarse referencias o elementos provisionales durante el **desarrollo privado**, sujetos a los derechos aplicables. (Lo que `01` Q-14 y el registro de Q-14 decían sobre «cerrar el sistema visual» queda así **exceptuado** por decisión del responsable; esos textos se conservan como históricos.)

**Navegación administrativa (§4.1): aprobada.** Dueño y organizador: Panel, Equipos, Partidos, Usuarios y Más, con opciones ajustadas a sus permisos; editor: Mis partidos y Más; delegado: Mi equipo y Más; destinos secundarios según los permisos de la Fase 1.

**Pantallas.** Se aprueba la **suficiencia funcional de las seis pantallas especificadas en §2.3** (PA-05, 07, 08, 11, 12 y 13). Los wireframes claros se conservan como **referencia estructural**; **prevalece el tema oscuro D3-08**. Las pantallas **PD-02 a PD-05 deberán detallarse antes de implementar sus módulos**. **Los cinco pasos de W-04 y el vencimiento de siete días de W-06 siguen siendo propuestas**, no requisitos aprobados.

**Condiciones trasladadas (vigentes):**
1. Resolver **Q-20** antes de aprobar, en la Fase 4, el modelo de datos de jugadores y las vistas públicas que usen esos datos; nunca usar datos personales reales antes de resolverla y de cumplir los requisitos jurídicos aplicables.
2. Mantener **PEND-JUR** pendiente hasta obtener las definiciones legales correspondientes.
3. Definir las **variantes visuales premium de los cinco estados de operación** en implementación, según la especificación existente (§7; OFF-04).
4. Verificar **RNF-02, RF-PUB-09, accesibilidad, rendimiento, foco, movimiento reducido, licencias tipográficas y dispositivos** durante la implementación.
5. Conservar los **hallazgos y condiciones heredados de las Fases 1 y 2**, con sus responsables y puertas de verificación.
6. Mantener los **escudos de equipos fuera del MVP** (RF-EQP-04): iniciales y colores, con espacio reservado para una futura incorporación.

**Pendientes heredados (no resueltos por este cierre):** las 18 preguntas abiertas de `01` (Q-10, 13, 14, 20, 21, 22, 23, 26 a 31, 33, 41, 42 y 43; Q-14 bajo la excepción anterior) y los 23 requisitos `COND`; las 14 ambigüedades abiertas; los hallazgos diferidos H-07, H-08 y H-09 (F4); las puertas jurídicas, de proveedores y de datos sintéticos (PRV-15, 17 y 18) previas a cualquier dato personal real; PEND-JUR; RK-15 como único riesgo expresamente aceptado; las condiciones y bloqueos de la Fase 2 (R1 a R4, ADR-01 y ADR-10, RNF-12 y P8 como constan en `aprobaciones.md`); RNF-02 sin acreditar.

**Estado resultante.** **Fase 3: CERRADA DOCUMENTALMENTE CON CONDICIONES.** **Fase 4: NO INICIADA; requiere autorización nominal separada** (este cierre no la concede). Fase 5: NO INICIADA.

**No implica:** autorización de la Fase 4 o 5; implementación oficial; que `prototipo/` sea código del MVP; RNF-02 cumplido; D3-10 cumplida; acreditación de titularidad o licencia del logo o de Stitch; selección de proveedores, infraestructura o región; cuentas, servicios o gastos; uso de datos personales reales; resolución de Q-20 o PEND-JUR; cambios en reglas deportivas; cambios a `00`, `01` o `02`.
