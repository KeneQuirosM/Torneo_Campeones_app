# Fase 4 — Diseño técnico de Torneo de Campeones (borrador documental)

> **Estado: FASE 4 CERRADA DOCUMENTALMENTE CON CONDICIONES (2026-12-03; §16).** Este documento conserva su carácter de diseño técnico **propuesto**, salvo lo aprobado expresamente: **D4-01, D4-02, D4-04 y D4-10** (alcance limitado, §12.0) y las decisiones y excepciones del cierre (§16). **Las demás decisiones D4 siguen abiertas, sujetas a las puertas de sus módulos.** **Fase 5 autorizada exclusivamente para el módulo 5A** (opción A, §16). [Estado anterior, conservado como histórico: «BORRADOR EN DESARROLLO. NO APROBADO».] Fase 4 autorizada nominalmente el 2026-12-03 (mensaje «AUTORIZACIÓN NOMINAL DE FASE 4»; el registro en `aprobaciones.md` y `bitacora.md` está **pendiente de autorización**). Alcance: analizar, diseñar y documentar la implementación del MVP aprobado. **No autoriza la Fase 5, no crea código oficial, cuentas, bases de datos, despliegues, servicios ni gastos, y no usa datos personales reales.**
> **Base:** rama `claude/fase-2-arquitectura-amenazas`, HEAD `90c0285b680abd7bcd84a5b2350fbe79003e56a5`. Fases 0 a 3 cerradas documentalmente con sus condiciones. Este archivo **no modifica** `00`, `01`, `02`, `03`, `prototipo/` ni los wireframes.
> **Revisión 2026-12-03:** incorpora las correcciones de la revisión técnica focalizada (servidor mínimo, entorno de desarrollo sin Docker, reglas deportivas híbridas acotadas, separación de los cuatro mecanismos de autenticación, pruebas de seguridad y de dispositivos, D4-10 y D4-11). **Ninguna decisión D4 está aprobada.**
> **Qué NO es:** no es la aprobación definitiva de ADR-01, ADR-10 ni de ningún ADR; no selecciona proveedor ni región; no declara cumplido ningún requisito técnico (RNF-02, RF-PUB-09, RNF-12, P8…); no resuelve Q-20, PEND-JUR ni D3-10. Los diseños premium y los wireframes son **referencias**, no código.

## 0. Cómo leer este documento

| Etiqueta | Significado |
|---|---|
| **[CONF]** / **[DOC]** | Decisión confirmada o dato documentado en `01`, `02` o `aprobaciones.md` (se cita la fuente). |
| **[PROP]** | Propuesta de este borrador; **no es decisión** hasta que el responsable la apruebe (se numeran D4-xx, §12). |
| **[PEND]** | Pendiente de decisión, evidencia o verificación. Nada marcado [PEND] se da por cumplido. |
| **[VERIF]** | Se comprobará con pruebas durante la implementación; **ninguna prueba se ha ejecutado**. |

Los datos de proveedores (precios, límites, términos) provienen de `02` §25 (fuentes del 2026-11-22) y **deben reverificarse con fuentes oficiales antes de seleccionar** (P3-A, RNF-12).

---

## 1. Puertas heredadas que afectan las decisiones técnicas

| Puerta o condición | Efecto técnico en este diseño | Cuándo se resuelve |
|---|---|---|
| **Q-20** (campos públicos de jugador y edad de corte) [CONF: pendiente] | **No se diseñan ni aprueban** campos de jugador ni vistas públicas de jugador. Tabla `jugador` y proyecciones de goleadores/plantillas quedan **reservadas** (§6.4). Los menores siguen como «Jugador n.º» (PRV-02/04). | Antes de aprobar el modelo de datos de jugadores y las vistas públicas (condición de la aprobación de Fase 3) |
| **PEND-JUR**, PRV-13/15/17/18 | Ningún dato real; datos sintéticos; sin edad de corte, plazos ni ubicación definitiva de datos. | Antes de datos reales / contratar / lanzar |
| **P8** y **RNF-12** (simplificación del 2026-12-01) | Desarrollo **solo local, sintético, a costo $0**. Designación administrativa y confirmación del costo/límite de gasto son **puerta previa** a crear cuentas de la organización, contratar, comprar dominio o usar datos/usuarios reales. | Antes de cualquier cuenta o servicio |
| **ADR-01 / ADR-10** sin selección ni región | Se diseña **portable** (Postgres estándar + capa de identidad aislada). Ninguna decisión de este documento depende de un proveedor. | Antes de contratar o desplegar |
| **ADR-02.C y ADR-09.C** siguen como **propuesta** (BL4F-05) | El diseño de permisos y auditoría (§7) implementa las capacidades de `02` como **borrador**; no se vuelven definitivos aquí. | Antes del módulo 5C |
| **DR4F-3 a DR4F-7**, DR14-x (identidades de servicio, tareas, pipelines, restauraciones, custodia) | No se crean identidades de servicio, tareas programadas multitorneo ni pipelines en la nube. **P6-B**: identidades de servicio acotadas a un torneo; multitorneo solo con autorización controlada, temporal y auditada. | Antes de implementar tareas/pipelines (BL4F-11, BL4F-12) |
| **P5-A**: recuperación real solo en entorno nuevo y aislado, con acceso cerrado hasta validar integridad, permisos, revocaciones y anonimizaciones | El diseño de respaldos (§9.5) prevé reaplicar revocaciones/anonimizaciones (BK-13) antes de abrir el acceso. | Diseño de restauración, antes del piloto |
| **D-2 / RF-ACC-07** (revocación ≤ 60 s) con **excepción DR4F-8/A** | La evidencia empírica se obtiene **antes del piloto**; el diseño lee los permisos de la base en cada operación (§7.1, M4); que las **sesiones** dejen de aceptarse a tiempo **no está demostrado** y depende de un mecanismo a decidir (§7.4). | Antes del piloto con usuarios reales |
| **RNF-02, RF-PUB-09**, rendimiento, licencias tipográficas, dispositivos | Se verifican **durante la implementación** (§9). | Fase 5 y piloto |
| **D3-10** abierta | Logo y recursos de Stitch **provisionales**: no se incorporan a un entorno público ni a una publicación hasta acreditar titularidad/licencia. En desarrollo privado se usa un **marcador de posición** reemplazable (§4.3). | Antes de cualquier uso público |
| **Escudos de equipos fuera del MVP** (RF-EQP-04) | Sin subida ni almacenamiento de imágenes; avatar por iniciales y colores con espacio reservado. | — |
| Q-21, 22, 23, 26–31, 33, 40–43, Q-10, Q-13 (COND) | Se asumen los **valores por defecto recomendados en `01`** solo como hipótesis de diseño; ninguno se da por decidido (§12.2). | Según su plazo (`01` §13.8) |

---

## 2. Decisiones técnicas propuestas (resumen)

**D4-01, D4-02, D4-04 y D4-10 fueron aprobadas el 2026-12-03 con alcance limitado** (§12.0); las demás son **[PROP]** y requieren aprobación (detalle en §12.1).

| ID | Propuesta | Alternativas descartadas por ahora |
|---|---|---|
| D4-01 **(aprobada, §12.0)** | **Arquitectura candidata «Postgres primero con servidor mínimo»**: invariantes, permisos, transiciones y atomicidad en la base (funciones SQL + RLS + restricciones); cliente PWA estático; **servidor mínimo para operaciones privilegiadas** (credenciales de servicio) **sin reglas de permiso**. No se elige proveedor ni tecnología definitiva del servidor | Servidor de aplicación con reglas de negocio (más código y superficie); «sin servidor propio» (inexacto: las operaciones privilegiadas lo exigen) |
| D4-02 **(aprobada, §12.0)** | **Entorno de desarrollo en Claude Code Cloud, sin Docker**: PostgreSQL y pgTAP desde paquetes del entorno, **pasarela de desarrollo** y emisor de tokens solo de desarrollo, todo por scripts versionables (§10.1); nada en la computadora del responsable. **Solo documentado: no se ejecutó ninguna instalación ni se creó ningún script** | Contenedores (la sesión no tiene demonio de Docker); desarrollar contra servicios gestionados (exigiría cuentas, P8 y RNF-12) |
| D4-03 | **Reglas deportivas: híbrido acotado (alternativa preferida; D4-03 sigue pendiente)**: TypeScript para generar el calendario y calcular la clasificación; PostgreSQL para invariantes, permisos, transiciones y atomicidad; **una implementación autoritativa por algoritmo**; pruebas que detectan discrepancias entre cálculos y datos persistidos (§5.3) | Todo en SQL (A); doble implementación con prueba de equivalencia (C) |
| D4-04 **(aprobada, §12.0)** | **Frontend**: TypeScript + Vite + Preact, CSS propio con variables (tokens) y componentes propios; sin biblioteca visual pesada | Frameworks más grandes; Tailwind como dependencia obligatoria |
| D4-05 | **Sincronización**: envío por **lote contiguo por partido**, aplicado operación por operación con idempotencia en servidor (ADR-05 opción B) | Una petición por operación (A); sesión con manifiesto y cursor (C) |
| D4-06 | **Lectura pública**: proyecciones con lista blanca por torneo, caché de borde con TTL corto y **sondeo** del cliente (ADR-06 ALT-A, ADR-07 ALT-A); sin tiempo real | Suscripciones en tiempo real (fuera del MVP) |
| D4-07 | **Infraestructura**: no se selecciona; se mantiene como línea preliminar la configuración CFG-C3 (hosting estático + Postgres gestionado gratuito) y se evalúan alternativas (§10) | — |
| D4-10 **(aprobada solo para desarrollo, §12.0)** | **Contrato de autenticación**: separar cuatro mecanismos (autenticidad del token, vigencia de sesión, segundo factor, revocación) y exigir un **contrato del proveedor comprobado y documentado** antes de fijar la solución definitiva (§7.1) | Dar por supuestas capacidades del proveedor (descartado) |
| D4-11 | **Integración continua** en GitHub Actions: se propone como mejora, **sin bloquear 5A** si existen verificaciones equivalentes ejecutables en la sesión (§9.7) | Solo verificación manual por sesión |

---

## 3. Arquitectura propuesta

### 3.1 Vista general (zonas de `02` §5.1)

```
Z0 Dispositivo           Z1 Borde público        Z2 Aplicación                    Z3 Datos                  Z4 Auxiliares
┌───────────────┐        ┌──────────────┐       ┌───────────────────────────┐    ┌─────────────────────┐   ┌───────────────┐
│ PWA (Preact)  │─GET──▶ │ CDN + caché  │─────▶ │ Pasarela HTTP (valida     │    │ PostgreSQL          │   │ Correo SMTP   │
│  · shell SW   │        │ solo         │       │ el token y fija claims)   │──▶ │  · funciones (RPC)  │   │ (sin datos de │
│  · IndexedDB  │        │ proyecciones │       │  [candidata: ver §5.1]    │    │  · RLS + restricc.  │   │  jugadores)   │
│  · cola ops   │─RPC──────────────────────────▶│                           │    │  · auditoría        │   │ Monitoreo     │
└───────────────┘  (token con 2FA)              ├───────────────────────────┤    │    append-only      │   │ (sin datos    │
  solo credenciales PÚBLICAS                    │ Servidor mínimo           │──▶ │  · proyecciones     │   │  personales)  │
                                                │ (credenciales de SERVICIO)│    └──────────┬──────────┘   └───────────────┘
                                                │ cuentas · correo ·        │               └─ respaldos cifrados (fuera del proveedor de datos)
                                                │ proyecciones · tareas     │
                                                └───────────────────────────┘
```

**Servidor mínimo [PROP]:** única pieza que posee credenciales de servicio; ejecuta solo las operaciones que las exigen (crear cuenta al aceptar una invitación, enviar correo, regenerar proyecciones —incluido el cálculo de la clasificación—, caché de borde y tareas autorizadas). **No decide permisos**: invoca funciones de la base con un rol de base de datos limitado y acotado a un torneo (P6-B). **No se elige proveedor ni tecnología definitiva** (funciones de borde, proceso propio u otro).

Reglas [CONF de `02`]: la autorización definitiva se comprueba **en servidor y en base de datos** (RT-02, RT-13); **lo local nunca es público** (OFF-15); el cliente **no escribe directo en tablas** (NE-1); credenciales privilegiadas solo del lado servidor (RT-09).

### 3.2 Estructura del proyecto [PROP]

```
/                       (monorepo con pnpm workspaces; un solo repositorio)
├─ apps/web/            PWA pública + panel (rutas separadas; carga diferida del panel)
├─ packages/ui/         tokens + componentes del sistema visual premium (§4)
├─ packages/client/     tipos generados del esquema, cliente RPC, validación (zod), cola offline
├─ packages/domain/     TypeScript puro y sin dependencias: generación del calendario y clasificación (§5.3)
├─ apps/server-min/     servidor mínimo para operaciones privilegiadas (tecnología sin definir; §3.1)
├─ dev/                 [propuesto, no creado] pasarela y emisor de tokens de desarrollo, scripts de preparación del entorno (§10.1)
├─ db/
│  ├─ migrations/       SQL versionado (reversible según el caso, RNF-16)
│  ├─ policies/         RLS y permisos por rol (un archivo por tabla)
│  ├─ functions/        operaciones atómicas y reglas deportivas
│  ├─ seeds/            datos 100 % sintéticos (RNF: sin datos reales)
│  └─ tests/            pgTAP: matriz rol × tabla × operación, invariantes, reglas, fixtures
├─ e2e/                 Playwright (flujos, offline, accesibilidad, rendimiento)
├─ scripts/             utilidades locales (sin secretos)
└─ docs/                documentación existente (no se mueve)
```

Dependencias permitidas: `apps/web → packages/ui, packages/client, packages/domain` (solo para vistas previas); `apps/server-min → packages/domain`; `packages/client → (tipos del esquema)`; **`packages/ui` no depende de datos**; `packages/domain` no depende de nada; `db/` no depende de nada del cliente; **`dev/` no se incluye en ningún artefacto de producción**. Los **recursos de marca** (logo) viven en un único módulo reemplazable (§4.3). `prototipo/` **no** se reutiliza como código.

### 3.3 Módulos funcionales y dependencias

| Módulo (plan de `aprobaciones.md`) | Contenido | Depende de |
|---|---|---|
| **5A** Infraestructura local y autenticación privada | Repositorio, entorno de desarrollo, esquema base, identidad por invitación, 2FA, sesión | D4-01, 02, 04, 10 (acotada al contrato de desarrollo) |
| **5B** Torneos, equipos e inscripciones | Torneo (borrador→…), reglamento versionado, inscripciones, delegados | 5A |
| **5C** Roles/RLS y administración de accesos | Roles, invitaciones, asignaciones, revocación, auditoría | 5A, ADR-02.C/09.C |
| **5D** Calendario de liga y jornadas | Generación (círculo), vista previa, confirmación atómica, publicación por jornada | 5B, D4-03, Q-10 |
| **5E** Captura y corrección de resultados | Estados del partido, marcador, eventos, operaciones, sincronización | 5C, 5D, D4-05, Q-21/30/42/43, **Q-20 para eventos con jugador** |
| **5F** Tabla y calendario públicos | Clasificación, proyecciones, caché, vistas públicas | 5E, Q-22/27/28 |
| **5G** PWA, red débil, E2E y piloto | Instalación, offline, rendimiento, accesibilidad, piloto | todas |

---

## 4. Frontend y sistema visual

### 4.1 Estrategia

- **PWA estática** con rutas públicas (`/`, `/torneos`, `/torneo/:id/posiciones`, `/partido/:id`, `/instalar`) y panel (`/admin/*`) cargado de forma diferida; **ruta estable y compartible** (RF-PUB-05) y **404 idéntico** para recursos no visibles (RF-PUB-01/04).
- **Service worker (Workbox)**: precache del *shell*; caché de lectura de proyecciones públicas con **«Actualizado a las hh:mm»** tomado del propio documento; **no se depende de Background Sync** (iOS) (OFF-05).
- Estado: datos del servidor en cliente ligero (sin biblioteca global de estado); formularios con validación compartida (zod) **y** validación definitiva en la base.
- Localización **es-CR**, `America/Costa_Rica`, **dd/mm/aaaa** y 24 h, sin excepciones de año (D3-04); utilidades de fecha únicas.

### 4.2 Componentes reutilizables (de `03` §3.7–§3.9) [PROP]

Todos accesibles por teclado, con foco visible, objetivos ≥ 44 px y **texto/ícono además del color**.

| Componente | Variantes / notas |
|---|---|
| `Tokens` (CSS) | Navy `#021943`, oro `#FFD701`, blanco `#FCFEFE`, violeta `#7C5CFF`, naranja `#FF8A3D`, verde `#7EE2A8`; radios, sombras discretas; **dos densidades**: *pública* (profundidad, degradados) y *administrativa* (superficies planas) |
| `Button`, `IconButton` | primaria (oro, una por vista), contorno, peligro |
| `Chip` de estado | En juego (naranja), Confirmado (verde), Programado, Finalizado, Borrador, Sin editor… |
| `OperationChip` | **cinco estados** pendiente / enviando / confirmada / en conflicto / rechazada + resumen por partido (OFF-04) |
| `Card` / `Panel` | vidrio (público) y sobria (admin) |
| `TeamAvatar` | **iniciales + colores**; ranura `escudo` reservada **sin lógica de carga** |
| `ScoreHero`, `MatchRow` | marcador protagonista; sin cronología ni tiempo real |
| `StandingsTable` | `scope`, `abbr`, orden dado por el servidor; líder con texto «Líder» |
| `Field` | editable / **bloqueado** (punteado + candado) / **fijo** (chip «Fijo»); error junto al campo; ayuda |
| `FormErrorSummary`, `Banner` | resumen «Revise n campos»; info/aviso/error con ícono |
| `NavBottom` (público y admin) | píldora flotante; **destinos según rol/permisos**; no oculta contenido ni foco |
| `AppBar`, `Segmented`, `Dialog`, `Skeleton`, `Toast` (región viva) | `Dialog` para revocaciones con efecto explicado |
| `OfflineBanner`, `UpdatedAt` | estados de §7 de `03` |
| `Icon` | **un único conjunto de íconos** con licencia verificada, sprite SVG local (sustituye los glifos provisionales) [PEND: elegir y verificar licencia] |

### 4.3 Marca provisional (D3-10)

Módulo `brand/` con **un marcador de posición** (iniciales «TC») y el logo provisional **solo en el entorno privado**; ningún build público lo incluye hasta acreditar derechos. Tipografías **autoalojadas** (subconjunto latino, `font-display: swap`) con **licencias verificadas antes de implementarlas** (D3-03).

---

## 5. Backend y API

### 5.1 Estrategia

- **Operaciones ordinarias sin lógica servidora propia:** el cliente llama a **funciones SQL (RPC)** a través de una **pasarela HTTP** que valida el token (§7.1); **cada operación que modifica** es una función que **autoriza y aplica en la misma transacción** (RT-13) y **registra la auditoría**. La pasarela puede ser un componente gestionado del proveedor o uno propio mínimo: **no se decide**.
- **Lecturas administrativas** vía vistas/funciones con RLS; **lecturas públicas** solo vía proyecciones de lista blanca (§5.4).
- **Servidor mínimo** (§3.1) únicamente para lo que exige **credenciales de servicio**: crear cuentas al aceptar invitaciones, enviar correo, regenerar proyecciones públicas y tareas autorizadas; **sin reglas de permiso ni de negocio propias**: llama a funciones de la base con un rol limitado.
- **Credenciales públicas frente a credenciales de servicio:** el cliente solo conoce la URL y la clave **pública**; las credenciales de servicio **nunca** llegan al navegador, a la cola local ni a un repositorio (RT-09) y se separan por entorno y por alcance (§7.6).
- Contrato de API **versionado** y probado **sin usar la interfaz** (RT-02). Los errores devuelven **códigos propios** (conflicto de aplicación, rechazo por permiso/asignación/validación), nunca detalles internos.

### 5.2 Catálogo mínimo de operaciones (RPC)

| Dominio | Operaciones (todas auditadas) |
|---|---|
| Acceso | `aceptar_invitacion`, `invitar`, `revocar`, `asignar_editor`, `designar_dueno` (autenticación reforzada) |
| Torneo | `crear_torneo` (asigna organizador en la misma tx, RF-ACC-12), `editar_torneo`, `cambiar_estado_torneo`, `editar_reglamento` (antes de iniciar) |
| Equipos | `inscribir_equipo`, `retirar_equipo`, `invitar_delegado` |
| Calendario | `previsualizar_calendario` (no persiste), `confirmar_calendario` (todo o nada), `ajustar_partido`, `publicar_jornada` |
| Partidos | `aplicar_operaciones(lote)` (captura), `corregir_partido`, `declarar_wo` (sujeto a Q-21) |
| Lectura | `publico_*` (proyecciones), `panel_*` (por rol) |

### 5.3 Reglas deportivas: híbrido acotado (alternativa preferida; D4-03 pendiente)

**Reparto [PROP]:**

| Responsabilidad | Dónde | Autoridad |
|---|---|---|
| **Generar el calendario** (método del círculo, descanso por impar, semilla, localías; RD-CAL-01/03/09) y **calcular la clasificación** con desempates (RD-TAB-02…08, incluido el enfrentamiento directo recalculado por subgrupos) | `packages/domain` (TypeScript puro). Se ejecuta en el cliente (solo vista previa) y en el servidor mínimo (cálculo que se persiste) | **Una implementación autoritativa por algoritmo**: la del paquete `domain` |
| **Invariantes**, permisos, **transiciones de estado**, atomicidad, validación estructural del calendario y del resultado, conflicto de interés (RT-14) | PostgreSQL | La base **rechaza** lo inválido; **no genera** el calendario ni ordena la tabla |

Flujo del calendario: `previsualizar` (cálculo en `domain`; no persiste) → `confirmar_calendario(filas, semilla, versión del algoritmo)`: la base **valida** cada propiedad estructural (cada pareja exactamente una vez por vuelta, un partido por equipo y jornada, n−1 o n jornadas según paridad, sin equipo contra sí mismo, todo del mismo torneo) y persiste **todo o nada** (RD-CAL-02).

**Pruebas que detectan discrepancias [VERIF; ninguna ejecutada]:**
1. Ejemplos de calendario para n = 2…16 y **propiedades** (generar → validar en la base: debe aceptar; mutar una fila → debe rechazar); misma semilla ⇒ mismo calendario.
2. **Recálculo independiente en SQL** de los totales simples (PJ, G, E, P, GF, GC, DG, Pts) desde los partidos persistidos, **comparado** con la proyección guardada; cualquier diferencia falla la prueba.
3. Ejemplos con empates múltiples, W.O. y enfrentamiento directo entre subgrupos para el **orden** (la base no lo recalcula: queda cubierto por los ejemplos; el orden ≠ integridad y los empates sin resolver se muestran como tales, RD-TAB-08).
4. La proyección guarda un identificador de los partidos de origen (versión): una prueba verifica que no se publica una clasificación calculada sobre datos distintos de los persistidos.

**Alternativas:** *(A)* todo en SQL (una sola capa, pero algoritmos difíciles de leer y probar en SQL); *(C)* doble implementación con prueba de equivalencia (mayor costo de mantenimiento). **Riesgo del híbrido:** parte del cálculo corre fuera de la base; se acota con la validación de la base y las pruebas anteriores. **ADR-08 no está seleccionado**; esta es una propuesta que requiere aprobación (D4-03, antes de 5D).

### 5.4 Proyecciones públicas y caché (D4-06)

- Esquema `publico` con **lista blanca de columnas** por torneo: torneo, jornadas **publicadas**, partidos visibles, resultados **confirmados**, tabla y reglamento (RF-PUB-04, RD-REG-05). **Goleadores, tarjetas y plantillas quedan fuera hasta resolver Q-20**; el detalle de partido mostraría solo marcador y estado hasta entonces.
- Un **documento por torneo** (coherencia: tabla y resultados del mismo instante), regenerado por el servidor mínimo cuando una operación confirma un cambio; sello `generado_en`.
- **Presupuesto de actualización** [PROP; RF-PUB-09 ≤ 60 s en p95 sin recargar más de una vez]: TTL de borde 20 s + sondeo del cliente 30 s con variación aleatoria, espera exponencial ante fallos y pausa con la pestaña oculta. **Sin Realtime** (500 lectores superan el límite gratuito y el tiempo real queda fuera del MVP). [VERIF en staging].
- Contenido sensible a privacidad **no se sirve obsoleto** (PU-16); el retiro de un dato por revocación/anonimización debe regenerar la proyección.

### 5.5 Correo y tareas

Correo transaccional solo para invitaciones y recuperación, **sin datos de jugadores** (Z4); proveedor SMTP **sin seleccionar** (ADR-15; Resend o Brevo siguen siendo candidatos). Tareas programadas mínimas: vencimiento de invitaciones, regeneración de proyecciones y respaldos; **no se crean** hasta resolver DR14-x/P6-B.

---

## 6. Modelo de datos preliminar

> **Preliminar y sin aprobar.** Los campos de **jugador** y todo lo que dependa de **Q-20** están **reservados** y **no se aprueban** (§6.4).

### 6.1 Entidades

**Globales:** `usuario` (perfil ligado a la identidad; estado), `rol_global` (dueño), `invitacion`, `auditoria_global`.
**Por torneo** (todas con `torneo_id`; RT-08, RF-TOR-04):

| Entidad | Campos principales (preliminares) | Relaciones / notas |
|---|---|---|
| `torneo` | id, nombre, temporada, descripcion?, estado (`borrador`·`publicado`·`en_curso`·`finalizado`·`archivado`), vueltas (1\|2), creado_por | `archivado` visible solo en consulta (Q-40 d) |
| `reglamento_version` | torneo_id, version, puntos (3/1/0), criterios[] (orden), wo_activo, wo_marcador, motivo, actor, creado_en, vigente | versionado; cambios con torneo iniciado: Q-23 |
| `inscripcion` (equipo en el torneo) | id, torneo_id, nombre, abreviatura, color_principal, color_secundario?, estado (`inscrito`·`retirado`) | **no existe equipo global en el MVP** (Q-37 B; vínculo diferido, RF-EQP-06); `(torneo_id, id)` único; abreviatura única por torneo; **sin imagen/escudo** |
| `jornada` | id, torneo_id, numero, vuelta, estado (`borrador`·`publicada`) | |
| `partido` | id, torneo_id, jornada_id, local_id, visita_id, fecha_hora?, sede?, estado (`programado`·`en_juego`·`finalizado`·`wo`·`suspendido`), marcador_local?, marcador_visita?, **version**, calendario_modificado | FKs **compuestas** `(torneo_id, …)`; marcador entero ≥ 0 (tope técnico propuesto 99); local ≠ visita |
| `asignacion_editor` | partido_id, usuario_id, asignado_por, desde, hasta? | solo anexado; el editor no se autoasigna; sin conflicto de interés (RT-05/14) |
| `rol_torneo` | usuario_id, torneo_id, rol (`organizador`·`editor`·`delegado`), inscripcion_id? (delegado), estado, origen | un delegado por equipo y torneo (RF-ACC-13); historial solo anexado |
| `invitacion` | id, correo, rol, ámbito, invitador, vence_en (propuesta 7 días), usada_en?, estado | un solo uso; el ámbito nunca excede al del invitador |
| `operacion_recibida` | **op_id (PK)**, torneo_id, partido_id, usuario_id, seq, tipo, estado (`aplicada`·`conflicto`·`rechazada`), motivo?, recibida_en | idempotencia (OFF-06) y metadatos mínimos (OFF-20); sin datos de jugadores |
| `evento_partido` | id, torneo_id, partido_id, tipo (`gol`·`autogol`·`amarilla`·`roja`), inscripcion_id, minuto?, anulado, op_id, **jugador_id [reservado: Q-20]** | anular, no borrar (RD-EVT-05); `wo` no admite eventos |
| `auditoria` | id, torneo_id?, actor, rol, accion, entidad, entidad_id, antes, despues, hora_servidor, origen | **solo anexado**; sin datos personales de menores (RF-AUD-04) |
| `proyeccion_publica` | torneo_id, tipo, contenido, version, generado_en | solo lista blanca |
| *(reservadas)* `jugador_inscripcion`, `autorizacion_publicacion` | ver §6.4 | **no se crean hasta resolver Q-20** |

### 6.2 Relaciones clave

`torneo 1—N reglamento_version, inscripcion, jornada, partido`; `jornada 1—N partido`; `partido N—1 inscripcion (local) y N—1 inscripcion (visita)`; `partido 1—N evento_partido, asignacion_editor`; `usuario 1—N rol_torneo`; todo `torneo_id` se **replica y se valida en cada clave foránea compuesta** para impedir referencias entre torneos (RT-08).

### 6.3 Invariantes que aplica la base (no solo la aplicación; RNF-06)

1. Toda referencia entre entidades de torneo resuelve al **mismo torneo**.
2. Transiciones de estado solo por la **tabla de transiciones** (RD-RES-01); `wo` sin eventos.
3. **Último dueño activo** protegido de forma atómica (RT-06); **nadie se concede roles a sí mismo** (RT-04).
4. Resultado confirmado **no se pierde** por concurrencia ni reintento: **versión** por partido y `op_id` único (RD-RES-04/05).
5. Auditoría y asignaciones de rol **solo se anexan** (RF-AUD-03, RF-ACC-11).
6. Calendario: ningún equipo dos veces en la misma jornada (RD-CAL-06); confirmación **todo o nada** (RD-CAL-02).
7. Los puntos 3/1/0 se leen del reglamento (única fuente; Q-33 A como hipótesis).

### 6.4 Reservado por Q-20 (no aprobado)

`jugador_inscripcion` (por inscripción; RD-JUG-01) y `autorizacion_publicacion` (metadatos; PRV-05) **no se diseñan en detalle**: no se fijan campos públicos nuevos ni edad de corte, y no hay proyecciones públicas de jugador. Se conservan los principios ya vigentes: sin fecha de nacimiento, documento, teléfono, correo, dirección ni foto; menores como «Jugador n.º»; el dato local **no** incluye nombres internos (PRV-11). **El módulo de plantillas, los eventos con jugador y los goleadores/tarjetas se difieren hasta resolver Q-20.** Mientras tanto 5B/5D/5E pueden avanzar sin jugadores (marcador, estados, calendario).

---

## 7. Autenticación, autorización y aislamiento

### 7.1 Identidad y los cuatro mecanismos de autenticación [D4-10 aprobada **solo** como contrato provisional de desarrollo (§12.0); la solución definitiva sigue pendiente]

Cuentas **solo por invitación** (autorregistro deshabilitado en el proveedor **y** rechazado en la base; RF-ACC-01). **2FA (TOTP)** obligatorio para dueño y organizador; opcional y recomendado para editor y delegado (RF-ACC-10, Q-39 B); la política efectiva considera **todos los roles de la cuenta**. Capa de identidad aislada (`app.identity`) para poder cambiar de proveedor.

**Cuatro mecanismos distintos, que no deben confundirse ni darse por supuestos:**

| Mecanismo | Pregunta que responde | Quién lo verifica (diseño propuesto) | Qué **no** se afirma |
|---|---|---|---|
| **M1. Autenticidad del token** | ¿Lo emitió el proveedor y no está alterado ni vencido? | La **pasarela/servidor** valida firma, emisor, audiencia y expiración con el material que el proveedor publique, y entrega a la base los *claims* ya validados mediante ajustes de sesión de una conexión de confianza | **PostgreSQL no valida firmas por sí mismo.** La base solo confía en claims que lleguen por esa conexión de confianza y nunca en datos del cliente |
| **M2. Vigencia de la sesión** | ¿La sesión sigue activa o fue cerrada? | Un mecanismo **a decidir**: token de vida corta, consulta del estado de la sesión al proveedor o lista local de sesiones revocadas | Que un token firmado siga siendo válido hasta su expiración **no implica** que la sesión esté vigente |
| **M3. Segundo factor** | ¿La autenticación incluyó 2FA y es reciente? | Nivel de garantía y método (con su hora) **si el contrato del proveedor los incluye en el token firmado**; para operaciones sensibles se exige un **segundo factor reciente** (ventana a decidir) o un paso de reautenticación; sin ello, la base responde «requiere reautenticación» | Que el proveedor ofrezca TOTP **no hace obligatorio** el segundo factor (RC-11): la obligatoriedad la imponen la pasarela y la base |
| **M4. Revocación** | ¿Perdió el usuario sus permisos? | **Permisos:** la base los lee de sus tablas (`rol_torneo`, estado de usuario) **en cada operación**, de modo que quitar un rol o asignación afecta de inmediato a toda operación **que pase por la base** (demostrable con pruebas pgTAP). **Sesiones/tokens:** depende de M2 | **No se afirma** que la revocación de sesiones sea inmediata ni que cumpla ≤ 60 s (D-2) sin un mecanismo demostrado; se mide **antes del piloto** (DR4F-8/A) |

Reglas comunes: **ninguna decisión usa afirmaciones del cliente** (cabeceras, cuerpo, indicadores de 2FA, roles); los roles no viajan en el token; el alta de dueño/organizador no es efectiva hasta enrolar el segundo factor; desactivar o cambiar el segundo factor es una operación sensible.

**Alcance de la aprobación de D4-10 (2026-12-03):** únicamente una interfaz de autenticación **para desarrollo, con datos y tokens sintéticos**; el emisor de tokens de desarrollo **no se usa jamás en entornos públicos ni de producción**. **Solución definitiva condicionada:** depende de un **contrato del proveedor de autenticación comprobado y documentado** (algoritmo y rotación de claves, *claims* de nivel de garantía y método con hora, comportamiento ante cierre de sesión y cambio de contraseña, duración de tokens, cómo consultar una sesión). Hasta entonces, el desarrollo usa un **contrato de desarrollo** definido por el proyecto con un emisor solo de desarrollo (§10.1); **el comportamiento real del proveedor se verifica antes de seleccionarlo y no se asume**.

### 7.2 Autorización (ADR-02.C como borrador)

- Permisos por **usuario × rol × torneo × equipo × partido** (RT-01), evaluados **por rol y en su ámbito** y unidos (RT-11); matriz de `01` §7 como fuente de pruebas.
- Una **función única de permiso** por acción (`app.puede(accion, ctx)`), usada **tanto en las funciones RPC como en las políticas RLS** (dos capas, NE-5); las operaciones privilegiadas **no saltan** la autorización.
- Conflicto de interés RT-05/RT-14 verificado al asignar, al otorgar rol de delegado y al ejecutar.
- **Sin permisos en el token:** los roles se leen de la base en cada operación; quitar un rol o asignación afecta a toda operación posterior que pase por la base (la vigencia de la **sesión** es otro mecanismo, M2/M4 en §7.1).

### 7.3 Aislamiento entre torneos

Reglas de `02` §6.1: todo dato de torneo pertenece a un torneo; **FKs compuestas**; políticas por `torneo_id`; proyecciones, caché y señales **por torneo**; metadatos y auditoría consultables **solo dentro del torneo**; identidades de servicio de operaciones ordinarias **limitadas a un torneo** (P6-B).

### 7.4 Sesión y revocación

Ver M2 y M4 (§7.1). Qué sí es demostrable en desarrollo: toda operación sin autorización vigente **en la base** se rechaza al instante [VERIF con pgTAP]. Qué **no** está demostrado: que las **sesiones/tokens** dejen de aceptarse en ≤ 60 s; requiere un mecanismo de M2 elegido y **medición antes del piloto** [VERIF; criterios de medición aún sin formalizar].

### 7.5 Seguridad transversal

CSP estricta y cabeceras de seguridad; validación en el límite; límites de intentos y de tasa; dependencias fijadas y revisadas; **sin datos personales en registros ni observabilidad** (PRV-12); correo sin datos de jugadores; exportación limitada de rechazos (OFF-24, sin eventos mientras Q-43 esté abierta). Pruebas en §9.2.

### 7.6 Credenciales públicas frente a credenciales de servicio

| Tipo | Ejemplos | Dónde puede estar | Dónde **nunca** |
|---|---|---|---|
| **Pública** | URL de la API, clave pública de cliente | Cliente, repositorio, caché | — (se asume conocida por cualquiera; no concede nada por sí sola) |
| **De servicio** | Clave de servicio del proveedor, contraseña de base de datos, claves de cifrado de respaldos, credenciales SMTP | Bóveda de secretos del servidor mínimo y de las tareas autorizadas | Navegador, cola local, bundle, repositorio, registros, correo |

Cada credencial de servicio tiene **alcance acotado** (rol de base limitado; por torneo para operaciones ordinarias, P6-B), **rotación** definida y custodio designado (BL4F-12, DR4F-3 a 7). Las operaciones privilegiadas **no saltan** la autorización y quedan auditadas.

## 8. Offline y sincronización

### 8.1 Preparación y almacenamiento local (OFF-02, OFF-12, OFF-17)

Con conexión se descargan los **partidos asignados de los próximos 7 días y los en juego**, con etiquetas de equipos y **sin datos internos de jugadores**. Almacén: **IndexedDB** con esquema versionado (`partidos_preparados`, `cola_operaciones`, `meta`). Se solicita **almacenamiento persistente** y se **advierte** que el navegador puede borrarlo (iOS especialmente). Cerrar sesión con pendientes exige confirmación; los datos se borran tras sincronizar.

### 8.2 Cola de operaciones (OFF-03, OFF-13)

Cada operación: `op_id` (UUID generado en el cliente), `partido_id`, **`seq` por partido**, `tipo`, `payload`, `version_base`, `dispositivo`, `usuario`, hora local (informativa). **El orden lo da la secuencia, no el reloj.** El formato de la cola está **versionado y se migra**; una actualización de la app **no descarta** la cola; si el formato no es compatible, se bloquea la actualización hasta sincronizar (OFF-16, RF-PWA-03).

### 8.3 Estados y protocolo

```
pendiente ──envío──▶ enviando ──┬─▶ confirmada
                                ├─▶ en_conflicto  (se conserva; reintentar/descartar con confirmación/exportar)
                                └─▶ rechazada     (motivo: permiso, asignación, validación, revocación)
```
- **Disparadores:** recuperar conexión, abrir/volver a la app, botón «Sincronizar ahora» y reintento con espera creciente (OFF-05).
- **Servidor (`aplicar_operaciones`)** por lote contiguo de un partido: valida **autorización vigente** (rol, asignación, sesión; OFF-11/22), aplica **en orden de secuencia** contra el estado resultante de las anteriores aceptadas (OFF-25), **idempotente por `op_id`** (el reenvío devuelve el resultado original sin repetir efectos ni auditoría; OFF-06) y **atómica por operación** (OFF-08). Si una falla, las siguientes **del mismo partido** quedan «bloqueadas por operación anterior».
- **Finalizar sin conexión** = «finalización pendiente»: solo es oficial y pública cuando el servidor confirma (OFF-21). **Sesión vencida** con pendientes: se sigue capturando localmente lo previamente autorizado; para sincronizar hay que iniciar sesión (OFF-23).

### 8.4 Conflictos (OFF-09/10, tabla §9.4 de `01`)

Regla general: **lo confirmado por el servidor nunca se sobrescribe en silencio** y **ninguna captura local se pierde en silencio**. Detección por **versión del partido** (`version_base` ≠ versión del servidor → código de conflicto de aplicación). La interfaz muestra la **comparación lado a lado** y las opciones; el marcador local se muestra junto al confirmado cuando difieren. Protección contra doble toque (≤ 500 ms), «Deshacer» 10 s y aviso de posible duplicado (OFF-14).

### 8.5 Lo público

El público solo ve operaciones **confirmadas** de partidos visibles; «En juego» muestra el último marcador confirmado **sin tiempo real** (RD-RES-08, OFF-15).

---

## 9. Pruebas, seguridad, rendimiento, accesibilidad y respaldos

> Todo lo siguiente es un **plan**; **ninguna prueba se ha ejecutado**.

### 9.1 Pruebas

| Nivel | Qué cubre | Herramienta propuesta |
|---|---|---|
| Base de datos | Invariantes, reglas deportivas con fixtures (ligas de 6 y 8 equipos, empates múltiples, W.O.), matriz **rol × tabla × operación** (anónimo, sin rol, delegado, editor, organizador, dueño), RT-04/06/08, auditoría append-only | pgTAP contra PostgreSQL real |
| API/contrato | Permisos y errores **sin usar la interfaz** (RT-02), acceso cruzado entre torneos, anti-escalada | Pruebas de contrato (Vitest) |
| Unidad cliente | Cola, migración de formato, utilidades de fecha, componentes | Vitest |
| E2E | Flujos por rol, offline de punta a punta (3 goles, 2 tarjetas, finalizar), reintentos, conflictos, actualización de la app con cola | Playwright |
| Concurrencia | Reenvío 1, 2 y 10 veces (secuencial y simultáneo) ⇒ 1 efecto y 1 auditoría | Scripts en BD |
| Discrepancias de reglas | Calendario generado vs. validación de la base; totales recalculados en SQL vs. proyección (§5.3) | pgTAP + Vitest |

### 9.2 Seguridad [VERIF; ninguna prueba ejecutada]

| Área | Pruebas propuestas |
|---|---|
| **Privilegios** | pgTAP: `authenticated` sin `INSERT/UPDATE/DELETE` directos en ninguna tabla; `anon` solo `SELECT` sobre el esquema público; **RLS habilitada en todas las tablas**; el rol del servidor mínimo no es superusuario ni omite RLS |
| **Funciones expuestas** | **Lista de referencia** de funciones con `EXECUTE` para cada rol: cualquier función nueva o permiso nuevo rompe la prueba hasta revisión; las funciones con privilegios elevados fijan `search_path`, no usan SQL dinámico con datos del cliente y se prueban contra escalada |
| **RLS y permisos** | Matriz **rol × tabla × operación** (anónimo, sin rol, delegado, editor, organizador, dueño) y variantes de nivel de garantía; prueba de **mutación**: quitar una política debe hacer fallar la matriz |
| **Aislamiento entre torneos** | Usuario del torneo A contra datos de B (lectura y escritura); referencias cruzadas por claves compuestas; proyecciones y metadatos por torneo; sin acceso por vínculo de equipo (RT-12) |
| **Operaciones offline manipuladas** | Carga con `torneo`, `usuario` o `rol` falsificados (se ignoran: se derivan del token y de la base); `op_id` repetido con **otra carga** (se rechaza por huella distinta); secuencia desordenada, duplicada o con huecos; `version_base` falsa; usuario revocado o desasignado; marcador fuera de rango; eventos en partido `wo`; lote que mezcla partidos o torneos |
| **Tokens** | Token alterado, vencido, con firma de otro emisor, con nivel de garantía rebajado, reutilizado tras cierre de sesión o cambio de contraseña, y ausencia de 2FA reciente en operaciones sensibles (M1–M4, §7.1) |
| **Secretos** | Revisión del *bundle* y de la cola local (sin credenciales de servicio), búsqueda de secretos en el repositorio, separación de credenciales públicas y de servicio (§7.6) |
| **Cabeceras y dependencias** | CSP y cabeceras de seguridad; escaneo de dependencias |

Modelo de amenazas de `02` §16/§24 como lista de verificación.

### 9.3 Rendimiento [VERIF; presupuestos propuestos, no aprobados]

RNF-01 (LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1 en 3G rápida, gama media); RNF-04 (500 lectores, errores ≤ 1 %, p95 ≤ 1 s); OFF-19 (50 operaciones en ≤ 15 s en 3G lenta). **Presupuestos propuestos:** JS inicial público ≤ 120 KB gzip, CSS ≤ 30 KB, fuentes subconjunto latino con una precarga. Efectos visuales: `backdrop-filter` **limitado a la barra flotante** con alternativa sin desenfoque (`@supports`), degradados en CSS (sin imágenes), pocas capas con sombra; medición en dispositivos reales (condición de la aprobación premium).

### 9.4 Accesibilidad [VERIF; RNF-02 sin acreditar]

axe en CI para cada ruta y estado; pruebas manuales de teclado, foco (incl. WCAG 2.4.11 con la barra flotante), lector de pantalla (TalkBack, VoiceOver), zoom 200 %, `prefers-reduced-motion` y tablas a 360 px; matriz de `03` §8 como lista.

### 9.5 Respaldos y recuperación (RNF-08, P5-A)

Volcado lógico diario **cifrado** a almacenamiento **externo al proveedor de datos y al de hosting** (BK-xx de `02` §25.7), retención acotada, restauración **en un entorno nuevo, aislado y con acceso cerrado** hasta validar integridad, permisos, revocaciones y anonimizaciones (BK-13); **RPO 24 h y RTO propuestos en `01` RNF-08 siguen sin confirmar** (DR12-1). **Restauración probada antes del piloto** [VERIF]. Hasta resolver DR14-x no se crean pipelines en la nube: en desarrollo, scripts locales.

### 9.6 Pruebas en dispositivos reales

RNF-07 exige comprobar **al menos un Android con Chrome y un iPhone con Safari reales** (y RF-PWA-01, instalación). La sesión de desarrollo en la nube **no puede** hacerlo: solo emula con navegador sin interfaz, **lo que no sustituye** las pruebas reales. Estas requieren un **entorno accesible desde los dispositivos** (una URL de vista previa o staging). **Cualquier staging o vista previa compartida permanece sujeta a las autorizaciones y puertas correspondientes** (P8, RNF-12, PEND-JUR, ADR-01/ADR-10, D3-10, cuentas y servicios) y **no se crea** con este documento. Hasta entonces, RNF-07, RF-PWA-01, rendimiento en gama media y accesibilidad con lectores de pantalla reales permanecen **sin verificar**.

### 9.7 Verificación continua (D4-11, propuesta)

Se propone integración continua en GitHub Actions (pgTAP, pruebas unitarias, E2E, axe). **D4-11 no bloquea 5A:** para el alcance autorizado bastan **verificaciones equivalentes ejecutables en la sesión de desarrollo** (los mismos comandos del repositorio contra Postgres y navegador sin interfaz), con su resultado registrado en el mensaje del cambio. Un *pipeline* en la nube cuenta como pipeline (BL4F-11): requiere su decisión previa y no maneja secretos ni datos reales.

---

## 10. Opciones de infraestructura con costo mensual inicial $0

> **No se selecciona proveedor ni región.** Datos de `02` §25 (2026-11-22): **reverificar** con fuentes oficiales y condiciones comerciales antes de decidir. **El costo de $0 no está demostrado** en ninguna opción; ningún gasto está autorizado.

| Opción | Composición | Fortalezas | Riesgos / condiciones |
|---|---|---|---|
| **A. CFG-C3 (preliminar)** | Hosting estático y borde gratuitos (Cloudflare) + Postgres gestionado con plan gratuito (Supabase) + respaldos propios | Mejor puntaje de `02` (4,30); estáticos ilimitados; contenido del cliente bajo su control; Postgres estándar | Plan gratuito de datos **se pausa tras 7 días de baja actividad**, **sin respaldos gestionados**, 500 MB, términos terminables; Realtime gratuito (200 conexiones) **no usar**; dominio y almacenamiento de respaldos sin costo verificado |
| **B. CFG-C1** | Vercel Hobby + Supabase | Integración sencilla | Hobby: «uso personal/no comercial» e **inscripción por defecto a entrenamiento de IA** (exclusión autogestionada); depende de elegibilidad |
| **C. CFG-C2** | Neon Free + autenticación propia (p. ej. Better Auth) | Postgres con restauración de hasta 6 h en gratuito; identidad portable | **Autenticación propia** (más código y riesgo: sesiones, CSRF, 2FA); suspensión a los 5 min |
| **D. Desarrollo reproducible en Claude Code Cloud (sin Docker)** | PostgreSQL y pgTAP por paquetes del entorno + pasarela y emisor de tokens de desarrollo (§10.1) | **$0, sin cuentas, sin datos reales**; no depende de instalaciones en la computadora del responsable | No es producción ni piloto; la pasarela de desarrollo puede diferir del proveedor real |

**Recomendación técnica [PROP]:** desarrollar íntegramente sobre **D** (§10.1) durante la Fase 5; mantener **A** como línea preliminar para staging/piloto y **B/C** como alternativas; decidir con **ADR-01/ADR-10**, P8, RNF-12 y PEND-JUR **antes** de crear cuentas. **Criterios de pausa y límites** de P3-A (integridad, vigencia de permisos, captura offline y sincronización segura, consulta con fecha de actualización, errores y recuperación) se evalúan **antes de seleccionar**; las pausas se mitigan primero con medidas gratuitas documentadas.

### 10.1 Entorno de desarrollo (D4-02 aprobada con alcance limitado, §12.0; **solo documentado: no se ha ejecutado ninguna instalación ni creado ningún script**)

**Comprobado en la sesión del 2026-12-03 (solo lectura):** Ubuntu 24.04; Node 22, pnpm, bun, Python y `psql` (cliente) disponibles; **Docker sin demonio** (contenedores no viables); **Postgres 16 y pgTAP 1.3.2 disponibles en el repositorio de paquetes** y accesibles; registros de npm y PyPI accesibles; **descargas desde las páginas de lanzamientos de GitHub bloqueadas (403)**, por lo que no se puede contar con binarios publicados allí (p. ej. herramientas locales de proveedores); Chromium y Playwright preinstalados. El contenedor es **efímero**: todo debe reconstruirse desde el repositorio.

**Propuesta:**
- **Scripts versionables** en `dev/` (no creados): instalar PostgreSQL y pgTAP con los paquetes del entorno, crear el clúster, los roles y el esquema desde `db/migrations`, cargar `db/seeds` **sintéticos** y ejecutar las pruebas; idempotentes, sin secretos.
- **Pasarela de desarrollo** que imita el **contrato de la API** (valida el token, fija los *claims*, ejecuta la función con el rol correspondiente) y **emisor de tokens solo de desarrollo** (incluido TOTP simulado); **jamás** se incluyen en un artefacto de producción.
- Preparar cada sesión con esos scripts, o —si el responsable lo aprueba— con un **script de preparación del entorno** (requiere autorización expresa para editar el entorno; **no se ha solicitado**).
- GitHub se usa para el repositorio y las ramas; el CI es D4-11 (§9.7).
- **Nada se instala ni configura en la computadora del responsable.**

**Riesgos:** la pasarela y el emisor de desarrollo **no demuestran** el comportamiento del proveedor real (M1–M4): se verifica con el contrato documentado y en staging **cuando exista y esté autorizado**; ver RT4-11 y RT4-12.

---

## 11. Riesgos principales

| ID | Riesgo | Mitigación propuesta |
|---|---|---|
| RT4-01 | Pausa/limitaciones del plan gratuito de datos durante el piloto | Evaluar P3-A antes de elegir; actividad programada documentada; respaldo externo; decisión expresa si hiciera falta gasto |
| RT4-02 | Lógica de reglas e invariantes en SQL difícil de mantener | Archivos pequeños por tabla/función, fixtures, pruebas pgTAP desde 5A; opción B documentada como respaldo |
| RT4-03 | Acoplamiento a un proveedor de identidad | Capa `app.identity`, contrato de desarrollo propio y pruebas de contrato independientes |
| RT4-04 | iOS borra el almacenamiento local o no ofrece Background Sync | Sin dependencia de Background Sync; advertencia OFF-17; exportación limitada |
| RT4-05 | Rendimiento de degradados/`backdrop-filter` en gama baja | Presupuestos, alternativa sin desenfoque, medición en dispositivos reales |
| RT4-06 | Identificación indirecta de menores (equipo + dorsal + eventos) | Q-20/PEND-JUR/PRV-18 antes de goleadores y plantillas públicas; sin eventos en exportaciones |
| RT4-07 | Autorización inconsistente entre RPC y RLS | Función única de permiso y matriz de pruebas rol × tabla × operación |
| RT4-08 | Retraso por decisiones COND acumuladas | Calendarizar decisiones por módulo (§12.2) |
| RT4-09 | Uso accidental de logo o recursos con derechos no acreditados | Módulo de marca aislado y sin recursos provisionales en builds públicos |
| RT4-10 | Costo oculto (dominio, almacenamiento de respaldos, correo) | Puerta RNF-12/P8 antes de cuentas; verificar con fuentes oficiales |
| RT4-11 | Contrato del proveedor de autenticación **no comprobado** (firma, nivel de garantía, sesión, revocación) | D4-10: no fijar la solución definitiva sin contrato documentado; pruebas de tokens (§9.2) |
| RT4-12 | La pasarela y el emisor de desarrollo difieren del proveedor real | Contrato de desarrollo explícito; verificación en staging cuando esté autorizado; no declarar demostrado nada antes |
| RT4-13 | Mezcla de credenciales públicas y de servicio, o servidor mínimo con demasiado alcance | §7.6: separación, alcance acotado, rotación y pruebas de secretos |
| RT4-14 | Sin dispositivos reales hasta que exista un entorno accesible y autorizado | §9.6: RNF-07 y RF-PWA-01 siguen sin verificar |
| RT4-15 | Parte del cálculo deportivo corre fuera de la base | §5.3: validación en la base y pruebas de discrepancia |

---

## 12. Decisiones pendientes

### 12.0 Aprobaciones del 2026-12-03 (alcance limitado a la preparación técnica del módulo 5A) [CONF]

**Fuente.** Mensaje «APROBACIÓN DE DECISIONES TÉCNICAS MÍNIMAS» (consta en la conversación, no en archivos del repositorio): el responsable aprueba expresamente cuatro decisiones de la Fase 4, **limitadas a la preparación técnica del primer módulo 5A**. **No autorizan iniciar 5A, la Fase 5 ni código oficial.**

| ID | Aprobado (texto del responsable, resumido) | Límites expresos |
|---|---|---|
| **D4-01** Arquitectura base | La arquitectura propuesta, con **PostgreSQL como autoridad de persistencia, invariantes y permisos** y una **capa servidora mínima** para operaciones privilegiadas | **No se selecciona** proveedor de infraestructura ni tecnología definitiva de esa capa. La estructura del repositorio (§3.2) es andamiaje de preparación; el reparto de las reglas deportivas (`packages/domain`) depende de **D4-03, que sigue pendiente** |
| **D4-02** Entorno de desarrollo | Desarrollo **reproducible en Claude Code Cloud y GitHub**, **sin depender de Docker ni de instalaciones en la computadora del responsable**; **PostgreSQL 16 y pgTAP cuando estén disponibles en el entorno**, con scripts reproducibles y herramientas de desarrollo locales a la sesión | **No se autorizan** cuentas, servicios externos ni gastos. Hasta ahora **no se ejecutó ninguna instalación ni se creó ningún script**. La pasarela de desarrollo se entiende como herramienta de desarrollo local a la sesión [INF; a confirmar al autorizar 5A]. El CI (D4-11), el staging y las pruebas en dispositivos reales siguen pendientes |
| **D4-04** Frontend | **TypeScript, Vite y Preact**, con componentes accesibles y estilos propios basados en la dirección visual premium de la Fase 3 | **No** cambia requisitos funcionales ni incorpora características fuera del MVP; la marca provisional sigue aislada (D3-10); los escudos siguen fuera del MVP |
| **D4-10** Contrato de autenticación | **Exclusivamente** una interfaz de autenticación **para desarrollo, con datos y tokens sintéticos** | La **autenticación real, la vigencia de sesiones, el segundo factor y la revocación siguen pendientes de validación con el proveedor definitivo**. **Prohibido** usar el emisor de tokens de desarrollo en entornos públicos o de producción. **No se declara verificada la seguridad real del sistema** |

**Condiciones vigentes.** Q-20, PEND-JUR, D3-10, P8 y RNF-12 **mantienen su estado actual**; **no se aprueban las demás decisiones D4** (**D4-03, D4-05, D4-06, D4-07, D4-08, D4-09 y D4-11 siguen abiertas**); no se seleccionan proveedores; no se crean servicios ni gastos; no se usan datos personales reales.

### 12.1 Técnicas (**D4-01, D4-02, D4-04 y D4-10 aprobadas con alcance limitado el 2026-12-03; las demás, propuestas**)

| ID | Decisión | Necesaria antes de | Recomendación [PROP] |
|---|---|---|---|
| D4-01 | Arquitectura candidata «Postgres primero con servidor mínimo» y estructura del repositorio (§3) | **5A** | **APROBADA (alcance limitado; §12.0)** |
| D4-02 | Entorno de desarrollo en Claude Code Cloud sin Docker, con PostgreSQL y pgTAP por paquetes y pasarela de desarrollo (§10.1) | **5A** | **APROBADA (alcance limitado; §12.0)** |
| D4-04 | Stack de frontend (TypeScript + Vite + Preact + CSS con tokens) | **5A** | **APROBADA (alcance limitado; §12.0)** |
| D4-10 | Contrato de autenticación: M1–M4 separados y contrato del proveedor comprobado (§7.1). **Para 5A basta el contrato de desarrollo**; la solución definitiva se decide con el proveedor | **5A** (alcance de desarrollo); definitiva antes de seleccionar proveedor | **APROBADA solo para desarrollo (§12.0)** |
| D4-03 | Reglas deportivas: híbrido acotado (§5.3) frente a SQL o doble implementación | **5D** | Híbrido acotado |
| D4-05 | Estrategia de sincronización (ADR-05): lote contiguo por partido | **5E** | Lote contiguo con idempotencia |
| D4-06 | Lectura pública: caché + sondeo, sin tiempo real (ADR-06/07) | **5F** | Aprobar; fijar TTL y sondeo tras medir |
| D4-08 | Aprobar o ajustar ADR-02.C y ADR-09.C (BL4F-05) | **5C** | Revisar y aprobar |
| D4-09 | DR4F-3 a DR4F-7 y DR14-x: responsables, custodia de secretos, identidades de servicio | Antes de tareas, pipelines o cuentas | Designar |
| D4-11 | Integración continua en GitHub Actions (§9.7) | **No bloquea 5A** | Decidir cuando convenga; mientras tanto, verificaciones equivalentes en la sesión |

### 12.2 De negocio (COND de `01`), según su plazo

| Antes de | Decisiones (hipótesis recomendada por `01`) |
|---|---|
| **5B** | Q-26 equipo que se retira (**D**: configurable por torneo antes de iniciar) · Q-31 plantillas (fecha de cierre; sin mínimos/máximos) · Q-41 sin traspasos |
| **5C** | Q-42 facultades del organizador (marcador/estados; anonimizar/exportar) |
| **5D** | Q-10 alerta de partido sin editor (**A**: indicador en el panel) |
| **5E** | Q-21 W.O. (**A**, sin sanciones automáticas) · Q-30 marcador–eventos (**B**: finalizar con aviso) · Q-42 · Q-43 (sin eventos en el resumen exportable) |
| **5F** | Q-22 resolución manual · Q-27 enfrentamiento directo (**A**) · Q-28 catálogo de criterios · Q-29 efecto de suspendido/aplazado/cancelado |
| **Antes de cerrar la Fase 4** | Q-23 cambios de reglamento (**solo dueño**) · Q-33 puntos fijos (**A**) · Q-40 (a)(b)(c) archivar/reabrir |
| **Antes de aprobar jugadores y vistas públicas de jugador** | **Q-20** (campos públicos y edad de corte) · PEND-JUR |
| Antes de datos reales/uso público | PEND-JUR, PRV-13/15/17/18, D3-10, P8, RNF-12 |

---

## 13. Plan de implementación por módulos (para la Fase 5, **no iniciada**)

Cada módulo requiere su **autorización específica** (plan vigente); orden propuesto igual al de `aprobaciones.md`.

| Módulo | Entregables | Pruebas de salida | Puertas |
|---|---|---|---|
| **5A** | Repositorio, entorno local, CI local, esquema base, identidad por invitación, 2FA, sesión, tokens y componentes base, marca provisional aislada | pgTAP del esquema base; RF-ACC-01 (0 cuentas sin invitación); axe de componentes | D4-01/02/04 |
| **5B** | Torneo y reglamento versionado, inscripciones (iniciales y colores), invitar delegado, formulario «Crear torneo en borrador» | RT-08 (cruce entre torneos), RF-ACC-12 atómico, validaciones RD-REG-04 | Q-26, Q-31, Q-41; **sin jugadores (Q-20)** |
| **5C** | Roles, RLS, invitaciones, asignaciones, revocación, auditoría append-only, navegación administrativa por rol | Matriz rol × tabla × operación; RT-04/06; efecto de quitar un rol sobre las operaciones siguientes (pgTAP) | D4-08, D4-09, Q-42 |
| **5D** | Calendario (círculo), vista previa, confirmación atómica, ajustes, publicación por jornada, alertas | Fixtures n = 2…16; RD-CAL-02/05/06/07 | D4-03, Q-10 |
| **5E** | Estados del partido, marcador, operaciones, cola offline y sincronización, conflictos, corrección; **eventos con jugador cuando Q-20 se resuelva** | OFF-06/07/08/11/21/22/25; offline de punta a punta; concurrencia | D4-05, Q-21/30/42/43 |
| **5F** | Proyecciones públicas, tabla y calendario públicos, caché y sondeo | RD-TAB (fixtures), RF-PUB-04/09 (staging), RNF-01/04 | D4-06, Q-22/27/28/29; **sin goleadores/plantillas hasta Q-20** |
| **5G** | PWA instalable, red débil, E2E, accesibilidad, rendimiento, piloto | RNF-02/07/15, RF-PWA-01…03, restauración probada, D-2 medido | P8, RNF-12, PEND-JUR, D3-10, datos reales |

---

## 14. Bloqueadores verdaderos para la Fase 5

**[Actualización 2026-12-03: los requisitos formales de esta sección se atendieron con la autorización de §16; el texto siguiente se conserva como histórico.]**

**Decisiones técnicas para 5A: aprobadas con alcance limitado el 2026-12-03 (D4-01, D4-02, D4-04 y D4-10; §12.0).** Siguen abiertas, y **no bloquean 5A**, las demás D4.

**Requisitos formales que faltan para autorizar el inicio de 5A (desarrollo en Claude Code Cloud, sintético, costo $0):**
1. **Autorización nominal del módulo 5A** (y de la Fase 5), con su alcance exacto; el plan vigente exige una autorización propia por módulo.
2. **Levantamiento expreso de la restricción del «Alcance general»** de `aprobaciones.md` («sin código, sin migraciones, sin instalación de dependencias») para el alcance de 5A, como se hizo de forma acotada con el prototipo.
3. **Decisión del responsable sobre el estado de la Fase 4:** su **cierre documental condicionado** (acto separado) o una decisión expresa que permita iniciar 5A con la Fase 4 en desarrollo.
4. **Autorización expresa de las instalaciones del entorno** (paquetes del sistema y dependencias de npm) y de la creación de los scripts de `dev/`, solo en la sesión y sin cuentas ni servicios; confirmar que la pasarela de desarrollo queda comprendida.
5. **Lugar del código oficial** (rama y ruta en el repositorio) y norma de versionado de 5A: cada commit o push requiere su autorización.
6. **Alcance y salida de 5A:** qué incluye (repositorio, entorno, esquema base, identidad por invitación, 2FA y sesión **con la interfaz de desarrollo**), qué excluye (jugadores por Q-20, reglas deportivas por D4-03, proveedores, datos reales) y las pruebas de salida (§13).

**No bloquean 5A:** D4-11 (hay verificaciones equivalentes en la sesión, §9.7); D4-03, D4-05, D4-06, D4-07, D4-08 y D4-09; un script de preparación del entorno (requiere autorización; puede hacerse por sesión); D3-10 (desarrollo privado); RNF-02, RF-PUB-09, rendimiento y licencias tipográficas (se verifican en la implementación).

**Para módulos posteriores:** D4-08, D4-09 y Q-42 → 5C; D4-03 y Q-10 → 5D; D4-05 y Q-21/30/42/43 → 5E; D4-06 y Q-22/27/28/29 → 5F; **Q-20 → jugadores, plantillas, eventos con jugador y vistas públicas de jugador**.

**Para cualquier cuenta, servicio, dominio, gasto, dato real, vista previa compartida, staging, pruebas en dispositivos reales, piloto o uso público:** P8 (designación), RNF-12 (costo y límite), PEND-JUR/PRV-13/15/17/18, ADR-01/ADR-10 (selección y región), **D3-10**, DR4F-3 a DR4F-7, contrato del proveedor de autenticación comprobado (D4-10 definitiva), medición de D-2 y restauración probada antes del piloto.

## 15. Qué no hace este borrador

*(Texto anterior al cierre de la Fase 4: la Fase 4 se cerró documentalmente con condiciones y la Fase 5 se autorizó solo para 5A el 2026-12-03, §16. Lo siguiente se conserva como histórico y sigue vigente salvo lo autorizado expresamente en §16.)*

No cierra la Fase 4; no inicia la Fase 5; no escribe código de la aplicación oficial; no crea cuentas, bases de datos, despliegues, servicios ni gastos; no selecciona proveedor, región ni plataforma; no aprueba campos de jugador ni resuelve Q-20; no declara cumplidos RNF-02, RF-PUB-09, RNF-12, P8, D-2 ni los respaldos; no modifica los documentos aprobados de las Fases 0 a 3 ni `prototipo/`.

---

## 16. Cierre documental condicionado de la Fase 4 y autorización nominal de la Fase 5 (solo 5A) — 2026-12-03 [CONF]

**Fuente.** Mensaje «CIERRE DE FASE 4 E INICIO CONTROLADO DE 5A» (consta en la conversación, no en archivos del repositorio). El responsable **aprueba las decisiones siguientes, autoriza el cierre documental condicionado de la Fase 4 y el inicio nominal de la Fase 5 exclusivamente para el módulo 5A**. **No permite iniciar otros módulos.**

**Decisiones de la Fase 4.**

| Decisión | Resolución |
|---|---|
| **Q-23** | **Aprobada** la recomendación de `01` (RD-REG-03): cambios de reglamento con el torneo iniciado, facultad **exclusiva del dueño**, con motivo, vista previa, notificación y las restricciones deportivas documentadas (puntos 3/1/0 y vueltas no cambian; criterios recalculados; W.O. solo hacia adelante). El mecanismo de notificación se define en su módulo |
| **Q-29** | **Diferida expresamente.** Hasta resolverla rigen las restricciones provisionales de `01`: se **rechazan** `cancelado` y `aplazado` y se **excluyen** los `suspendido` de la tabla. **No se implementan** transiciones pendientes de Q-42 o Q-46 |
| **Q-33** | **Opción A**: puntuación 3/1/0 **leída del reglamento y sin edición** |
| **Q-40 (a)(b)(c)** | **Diferida expresamente.** **No se construyen** funcionalidades de archivado ni desarchivado hasta resolverla (Q-40 (d) opción B sigue vigente) |
| **H-08** | **Opción 1**: **RF-AUD-05 se eleva a prioridad M**, incluido el registro de seguridad de intentos denegados en el MVP, **conservando** controles de acceso, minimización y retención conforme a las decisiones de privacidad aplicables. `01` **no se modifica**: el cambio consta en este registro y su actualización en `01` requiere autorización aparte |

**Excepción limitada a `01` §7.3.** Se traslada a **antes de 5C**: la matriz CRUD completa de las operaciones restantes, sus contratos y el catálogo de auditoría RF-AUD-02. Los **contratos, permisos y pruebas específicos de las operaciones de 5A deben definirse y revisarse antes de implementarlas**. La excepción **no elimina ningún control de seguridad ni modifica la matriz aprobada de la Fase 1**.

**Alcance autorizado de 5A — opción A (alcance del plan original).** Infraestructura de desarrollo reproducible; base inicial del proyecto oficial; autenticación privada con identidades y datos sintéticos; interfaces de sesión y segundo factor **simuladas exclusivamente para desarrollo**; componentes y tokens base del diseño premium; pruebas de esquema, permisos, autenticación y accesibilidad aplicables a 5A. **No se adelanta** la administración completa de invitaciones, la revocación de roles ni la auditoría de 5C. **La creación del primer dueño real y los mecanismos reales del proveedor siguen pendientes**; se permite una identidad de dueño **sintética exclusivamente en pruebas**.

**Restricciones levantadas exclusivamente para 5A.** Código oficial, migraciones de desarrollo, pruebas y scripts reproducibles; dependencias de desarrollo con versiones fijadas; PostgreSQL 16 y pgTAP por paquetes disponibles en la sesión de Claude Code Cloud; pasarela y emisor de tokens sintéticos **locales al entorno de desarrollo**, **sin secretos reales** y **sin uso fuera de ese entorno**.

**Rama de programación oficial.** `claude/fase-5a-base-oficial`, a partir del HEAD verificado de la rama de documentación (`ed70704b74ec13e7186aae8039998b38552f7a5a`); **no se modifica `main` ni `prototipo/`**.

**Ejecución.** Antes de implementar operaciones de autenticación se **presentan y validan** los contratos y permisos específicos de 5A; solo se implementa lo ya aprobado; se mantienen **separadas** las simulaciones de desarrollo y los mecanismos reales; **no se afirma** demostrado el segundo factor real, la revocación de sesiones ni la seguridad de producción.

**Condiciones y pendientes que se conservan.** D4-03, D4-05, D4-06, D4-07, D4-08, D4-09 y D4-11 siguen abiertas con las puertas de sus módulos (D4-03 → 5D; D4-05 → 5E; D4-06 → 5F; D4-08 → 5C; D4-09 → antes de tareas, pipelines o cuentas); Q-20 (antes de aprobar el modelo de datos de jugadores y las vistas públicas), PEND-JUR, D3-10, P8 y RNF-12 en sus estados; Q-10, Q-21, Q-22, Q-26, Q-27, Q-28, Q-30, Q-31, Q-41, Q-42 y Q-43 según sus plazos por módulo; autenticación real, vigencia de sesiones, segundo factor y revocación pendientes del proveedor definitivo; ADR-01/ADR-10 sin selección.

**Estados.** **Fase 4: CERRADA DOCUMENTALMENTE CON CONDICIONES.** **Fase 5: autorizada exclusivamente para 5A** (en desarrollo, sin aprobación); **5B a 5G: NO INICIADOS**.

**Prohibiciones vigentes.** No iniciar 5B a 5G; no crear cuentas externas, proveedores, servicios ni despliegues públicos; no generar gastos; no usar datos personales reales; no resolver automáticamente Q-20, PEND-JUR, D3-10, P8 ni RNF-12; **ningún commit, push, PR ni merge sin autorización específica posterior**.

---

## 17. Contratos mínimos de desarrollo de 5A — aprobación limitada (2026-12-03) [CONF]

**Fuente.** Mensajes «VALIDACIÓN DE CONTRATOS 5A Y PREPARACIÓN DE RAMA OFICIAL» e «INICIO EFECTIVO DE PROGRAMACIÓN OFICIAL 5A» (constan en la conversación, no en archivos del repositorio): el responsable **aprueba expresamente los contratos mínimos de desarrollo del módulo 5A** con las condiciones de seguridad siguientes y autoriza registrarlos e iniciar su implementación. **5A sigue en desarrollo: no está aprobado ni cerrado.** Los contratos valen **solo para desarrollo** y **no resuelven ADR-03.I ni D4-10 definitivo**.

| N.º | Contrato aprobado | Alcance y condiciones |
|---|---|---|
| 1 | **Separación `app` y `dev`** | `app` contiene contratos permanentes **independientes del proveedor**; `dev` contiene **exclusivamente** simulaciones locales, credenciales ficticias, sesiones sintéticas y autenticación de desarrollo. Las dependencias de `dev` **no pueden incorporarse accidentalmente a producción**; el adaptador tiene una **frontera de confianza explícita y verificable** |
| 2 | **Interfaz de tokens sintéticos** | Reclamos `iss`, `aud`, `sub`, `sid`, `iat`, `exp`, `aal` y `amr` (aprobación **provisional**). La pasarela de desarrollo verifica **autenticidad, audiencia, emisor, expiración y vigencia de sesión** antes de transmitir una identidad confiable a la aplicación. **Ningún dato de identidad, rol o segundo factor enviado directamente por el cliente es confiable.** El contrato definitivo del proveedor sigue pendiente |
| 3 | **Autenticación sintética** | Iniciar sesión; enrolar y verificar segundo factor **de desarrollo**; cerrar sesión; consultar `perfil_actual`. Dueño y organizador requieren **segundo factor enrolado y nivel de garantía suficiente**; editor y delegado **no tienen panel administrativo** implementado en 5A |
| 4 | **Autorregistro** | `registrar_cuenta` **rechaza siempre** (RF-ACC-01); no existe interfaz de registro |
| 5 | **Roles de desarrollo** | Limitados al alcance aprobado; la relación de roles con torneos y equipos queda **reservada** para los módulos correspondientes; **los roles sintéticos no conceden permisos sobre torneos inexistentes** |
| 6 | **Primer dueño** | **Exclusivamente una identidad sintética** en datos de prueba; **no se aprueba** el mecanismo para crear al primer dueño real |
| 7 | **Eventos de seguridad (H-08)** | Se **reservan** los tipos de eventos de seguridad y se registran los **eventos mínimos de autenticación y acceso denegado** de 5A. El módulo completo de auditoría, la administración de invitaciones y las revocaciones administrativas **permanecen en 5C**. **No se registran** contraseñas, tokens completos, códigos de segundo factor ni otros secretos |
| 8 | **Valores provisionales** | Tiempos de sesión, límites de intentos y parámetros de segundo factor pueden usar valores **explícitamente identificados como exclusivos de desarrollo**, **configurables y con pruebas**; **no se aprueba su uso en producción** |

**Seguridad obligatoria de 5A.** Validar firma, emisor, audiencia y vencimiento de los tokens; verificar la vigencia de la sesión; no confiar en identidad, rol, ámbito o nivel de segundo factor enviados por el cliente; impedir que el emisor de desarrollo pueda habilitarse accidentalmente en producción; denegar escritura directa a roles públicos y autenticados; aplicar RLS y privilegios mínimos; no incluir credenciales reales en el código ni en el *bundle*.

**Funciones autorizadas de 5A.** Inicio de sesión sintético; segundo factor sintético; cierre de sesión; consulta `perfil_actual`; rechazo de autorregistro; restricciones de acceso por rol aplicables a 5A; estados de carga, error, sin conexión y acceso denegado; eventos mínimos de seguridad vinculados a esas operaciones. **No** invitaciones administrativas, revocación de roles ni auditoría completa de 5C.

**Pruebas exigidas.** Compilación de TypeScript; *build* de Vite; pruebas de PostgreSQL y pgTAP; tokens alterados, vencidos o inválidos; sesión revocada; segundo factor ausente o insuficiente; denegación de autorregistro; aislamiento entre roles; accesibilidad automatizada de las vistas implementadas; verificación de que no se incluyeron secretos. Solo identidades y datos ficticios.

**No implica:** aprobación o cierre de 5A; autenticación real, proveedores ni seguridad de producción verificadas; cierre de ADR-03.I ni de D4-10 definitivo; resolución de RNF-02, D3-10, Q-20 ni PEND-JUR; inicio de 5B a 5G; cuentas, servicios, despliegues, gastos ni datos reales.

### 17.1 Operación adicional `acceso_panel` y resultados de pruebas de la primera implementación de 5A (2026-12-06) [CONF]

**Aprobación.** El responsable **aprueba expresamente la operación adicional `acceso_panel`** dentro de 5A (mensaje «VALIDACIÓN Y VERSIONADO DE LA PRIMERA IMPLEMENTACIÓN 5A», en la conversación, no en archivos del repositorio). Función: verificar el acceso administrativo conforme a la matriz de permisos de Fase 1 y a los contratos de §17. **No** autoriza otras operaciones funcionales fuera de 5A.

**Controles comprobados.** (1) La decisión se toma en la frontera confiable (pasarela + función `app.acceso_panel` en PostgreSQL), no en el frontend. (2) Los roles se leen de la base en cada operación. (3) Dueño y organizador requieren sesión vigente, segundo factor enrolado y `aal2`. (4) Ningún parámetro del cliente (consulta, cuerpo, cabeceras) eleva identidad, rol ni nivel. (5) Las denegaciones generan el evento `acceso.denegado` con solo `motivo`, sin secretos. (6) Editor, delegado y usuario sin rol no obtienen acceso al panel.

**Resultados comprobados (solo desarrollo, datos ficticios).** Compilación TypeScript: 5 de 5 espacios de trabajo sin errores. *Build* de Vite: correcto. pgTAP: 129 aprobadas, 0 fallidas (5 archivos). Vitest (pasarela y tokens): 44 aprobadas, 0 fallidas. Playwright (flujos, teclado y axe-core): 17 aprobadas, 0 fallidas. Escáner de secretos y frontera desarrollo/producción: sin hallazgos. Estas pruebas **no** demuestran seguridad de producción, autenticación real, revocación real de sesiones ni cumplimiento de RNF-02.

**Estado.** 5A: **en desarrollo, pendiente de aceptación**; 5B a 5G: no iniciados.

---

## 18. Contratos mínimos de 5B (torneos, reglamento, inscripciones, organizadores y auditoría) — aprobación contractual (2026-12-06) [CONF]

**Fuente.** Mensajes «AUTORIZACIÓN LIMITADA DE 5B», «REVISIÓN DE CONTRATOS 5B V2» y «CIERRE CONTRACTUAL 5B V3» (constan en la conversación, no en archivos del repositorio). El responsable **aprueba los contratos v3 para iniciar la implementación controlada de 5B** y autoriza el primer hito: registro documental, esquema de base de datos, restricciones de integridad y seguridad, y pruebas de estructura, privilegios, aislamiento y compatibilidad con 5A. **5B sigue en desarrollo: no está aprobado ni cerrado; esta aprobación no autoriza su despliegue.** Rama `claude/fase-5b-torneos-inscripciones`, desde `f473b6a2db2c03fe7afa46f16e2962faabce635c`.

**Principios (heredados de 5A, sin modificar sus contratos).** Solo la pasarela se conecta a la base; la identidad sale únicamente de los reclamos validados; roles y asignaciones se leen de la base en cada operación; funciones `SECURITY DEFINER` con `search_path` fijo; RLS forzado con política solo para el propietario; sin privilegios de tabla para `anon`, `authenticated` ni `app_gateway`; lista blanca de EXECUTE. La precondición de acceso es `motivo_denegacion_panel()` (sesión válida, segundo factor enrolado, `aal2`). Códigos: `TC401`, `TC422` y `TC409` (conflicto). **Las denegaciones no lanzan excepción: se registran (`acceso.denegado`, motivos nuevos permitidos por la lista blanca de 5A) y se devuelven como valor, para que el evento no se revierta; se autoriza antes de escribir.** Un torneo inexistente y uno ajeno responden igual.

| Contrato | Resumen aprobado |
|---|---|
| **Torneos** | `crear_torneo(clave_idempotencia, nombre, temporada, descripcion?, vueltas)`. **Dueño y organizador designado** (RF-ACC-12, D-1, HU-ORG-01) crean torneos de tipo `liga` en `borrador`. El dueño **no** recibe asignación ni rol de organizador; si la persona es dueño y organizador, **prevalece el dueño** (sin asignación). El organizador queda **asignado de forma atómica** en la misma transacción; si falla la asignación, el reglamento inicial, la auditoría o la idempotencia, se revierte toda la creación. Temporada `AAAA` o `AAAA-AAAA` con años consecutivos (2000–2100); nombre único por temporada (normalizado). Sin transiciones, archivado, reapertura ni eliminación. **Estados:** en 5B solo existe `borrador` (restricción nombrada `torneo_estado_5b`; `torneo_tipo_5b` para `liga`; `inscripcion_estado_5b` para `inscrito`). Los módulos posteriores amplían el conjunto mediante una migración controlada nueva, en una transacción (`DROP CONSTRAINT` de la restricción vigente y `ADD CONSTRAINT` con el conjunto ampliado) que solo agrega valores permitidos, sin reescribir datos existentes; 5B no implementa ningún estado adicional. `creado_por` es informativo y **nunca** concede autoridad. No hay `organizador_inicial`. |
| **Reglamento** | Versionado solo anexado (`UNIQUE (torneo_id, version)`, una vigente, versiones consecutivas, siempre una vigente); edición **solo antes del inicio**, con control de versión (`TC409`). Puntos 3/1/0 fijos (Q-33); criterios del catálogo, «resolución manual» siempre última (RD-REG-04). **Cambios posteriores al inicio: contrato sin implementar** (solo dueño, motivo y vista previa de la tabla, Q-23; puntos y vueltas inmutables; W.O. futuro; notificación a organizadores). |
| **Inicio del torneo** | Fuente de verdad **RD-REG-02** («por confirmar»); **no** se basa en el estado. `torneo_iniciado` y `calendario_generado` son **guardas centinela que fallan cerrado** (`contrato_pendiente`) si aparecen `app.partido` o `app.jornada` sin reemplazarlas (5D/5E). |
| **Inscripciones** | Dueño y organizador asignado; los delegados no inscriben en 5B (RT-14 solo documentado). Nombre único por torneo con `normalizar_texto` (**`Peña` y `Pena` son distintos**), abreviatura de 3–4 caracteres en mayúsculas única, dos colores `#RRGGBB`; sin escudos, bajas ni retiros (Q-26), sin jugadores (Q-20, Q-31, Q-41). Cupo de `max_equipos_por_torneo` bajo bloqueo del torneo. Correcciones solo antes de generar el calendario, con versión y auditoría; **las posteriores quedan pendientes de 5D**. Los colores oficiales se aceptan siempre; la accesibilidad se garantiza al presentarlos (texto negro o blanco calculado, ≥ 4,58:1, y anillo claro); el color nunca es el único canal. RNF-02 sigue sin acreditarse. |
| **Organizadores** | Tabla `asignacion_organizador` **separada** de `app.rol_usuario` (su CHECK no se modifica). Una activa por usuario y torneo; solo anexado con cierre `activa → revocada`. `asignar/revocar_organizador`: **solo el dueño**, con `aal2` y **segundo factor reciente**, motivo obligatorio; efecto inmediato en la base. **Única vía de escritura** (función interna) y disparadores que imponen que la asignación por creación solo la hace el creador, en la misma transacción y como primera asignación (D-3). Autoridad = rol global vigente + asignación activa, leída por un **único lector** `rol_efectivo_en_torneo`. |
| **Compatibilidad con `rol_torneo` (5C)** | 5C cambia solo el cuerpo del lector y de la función interna de escritura; migración en una transacción con conteo y suma de control; la tabla antigua pasa a solo lectura; prueba centinela contra dos fuentes escribibles; la revocación del rol global anula la autoridad aunque la asignación siga activa. |
| **Auditoría** | `app.auditoria` general y extensible con catálogo `tipo_auditoria`; seis acciones activas de 5B (`torneo.creado`, `torneo.organizador_asignado`, `torneo.organizador_revocado`, `reglamento.version_creada`, `inscripcion.creada`, `inscripcion.modificada`); solo anexado; sin secretos ni datos personales. **No sustituye ni completa RF-AUD-02 (5C).** Las denegaciones usan `evento_seguridad` (sin `torneo_id`: lo impide la lista blanca de 5A, que no se modifica). |
| **Idempotencia** | Clave de idempotencia por usuario y operación; huella `sha256` de la solicitud canónica. Respuesta `{resultado, meta}`: `resultado` es una **instantánea inmutable** (**literalmente idéntica** en reintentos); `meta` y el código HTTP (201 → 200) pueden variar (**equivalente**). Misma clave con otra huella: `TC409`. Concurrencia serializada por candado de transacción. Retención de **90 días** configurable; la limpieza (`purgar_solicitudes_idempotentes`) usa `SKIP LOCKED`, no toca torneos ni auditoría y **no se programa ninguna tarea automática** (depende de D4-09). |
| **Parámetros** | `app.parametro_plataforma` (sin interfaz de administración en 5B; cambios por migración autorizada): `max_equipos_por_torneo` = 20, `idempotencia_retencion_dias` = 90 y `mfa_reciente_segundos` = 300, **todos provisionales**; no son decisiones de producto y **no acreditan la integración real con el proveedor**. |

**Matriz de permisos de 5B** (sesión válida, `aal2` y segundo factor enrolado; roles leídos de la base). `crear_torneo`: dueño **Sí** (sin asignación); organizador designado **Sí** (queda asignado al torneo nuevo, solo a ese); editor, delegado y sin rol **No**. Lecturas, reglamento e inscripciones: dueño en todos los torneos; organizador solo en los asignados. `asignar/revocar_organizador`: solo el dueño. Estados, archivado, bajas y eliminación: no existen. Ningún organizador designa a otros ni eleva privilegios.

**Primer hito (esquema y pruebas).** Migraciones `005` a `009` de `db/migrations/app/` y pruebas pgTAP `06` a `10`, más pruebas de concurrencia en Vitest. La lista blanca de EXECUTE de la prueba `db/tests/01_esquema_y_privilegios.sql` (D-1) **no necesitó cambios en este hito** porque no se publica ninguna función; se actualizará, sin relajar controles, cuando el hito siguiente publique las funciones. **No se implementa todavía la API, los formularios ni las funciones públicas.**

**Segundo hito (funciones públicas, API de pasarela e interfaz) — contratos implementados (desarrollo, datos sintéticos).**
- **Funciones públicas** (migración `010`, `SECURITY DEFINER`, `search_path = pg_catalog`, EXECUTE solo para `authenticated`): `crear_torneo`, `listar_torneos`, `obtener_torneo`, `listar_reglamentos`, `crear_version_reglamento`, `inscribir_equipo`, `listar_equipos`, `obtener_equipo`, `corregir_equipo`, `listar_asignaciones`, `listar_candidatos_organizador` (lectura de apoyo para designar), `asignar_organizador`, `revocar_organizador` y `consultar_permisos`. Todas pasan por el ayudante común `app.autorizar_5b`; las denegaciones se devuelven como valor `{ok:false, codigo:'acceso_denegado', motivo}` con motivo genérico (`sin_permiso`, `mfa_no_reciente` o los de 5A) y evento `acceso.denegado` sin `torneo_id`, de modo que no revelan la existencia de torneos ajenos. El dueño puede leer las asignaciones de organizadores.
- **Pasarela.** Solo `POST /rpc/<operacion>` con **esquemas cerrados** (`dev/gateway/src/rutas5b.ts`; campo desconocido, tipo o rango inválidos → 422 `entrada_invalida`). Identidad, rol, ámbito y nivel de segundo factor salen exclusivamente de los reclamos validados. Mapeo de errores: denegación → 403 `{codigo, motivo}`; `TC409` → 409 `{codigo}` sin detalle SQL (`clave_idempotencia_reutilizada`, `torneo_duplicado`, `equipo_nombre_duplicado`, `equipo_abreviatura_duplicada`, `asignacion_duplicada`, conflictos de versión y de cupo); `TC401` → 401; `TC422` → 422; **`TC501` (contrato pendiente) y cualquier otro error → 500 `error_interno` controlado**, sin detalle ni evento de seguridad. `crear_torneo`: 201 en la primera creación y 200 en el reintento idempotente.
- **Paginación por cursor** (`listar_*`): 20 por defecto, 1 a 100 (si no, `TC422 limite_invalido`); cursor opaco (`creado_en|id`; entero en versiones de reglamento); cursor inválido → `TC422 cursor_invalido`.
- **Reglamento inicial (v1).** Criterios de desempate por defecto: `puntos`, `diferencia_goles`, `goles_favor`, `enfrentamiento_directo`, `resolucion_manual`; la abreviatura y los colores se normalizan a mayúsculas en el servidor.
- **Interfaz** (`apps/web/src/torneos/`): listado, creación (clave de idempotencia estable por formulario), ficha, reglamento con historial, equipos, organizadores (con confirmación de revocación). Estados de carga, vacío y error; mensajes en español sin detalles internos; reverificación del segundo factor con retorno a la pantalla de origen. Evidencia: `docs/torneo-campeones/evidencia-5b-hito2/`.
- **Pruebas del hito:** pgTAP 497/0, Vitest 70/0, Playwright 26/26 con axe-core y recorrido por teclado; TypeScript, *build* y escáner de secretos sin hallazgos. La accesibilidad manual (RNF-02), la autenticación real, la revocación real de sesiones y los límites de frecuencia **no** se declaran acreditados.

**Condiciones y pendientes que se conservan.** Las 8 condiciones de la aceptación de 5A; Q-26, Q-20, Q-31 y Q-41; RD-REG-02 por confirmar; correcciones de inscripciones posteriores al calendario (5D); mecanismo de limpieza en producción (D4-09); segundo factor reciente real y revocación de sesiones pendientes del proveedor; RNF-02, D3-10, PEND-JUR, P8 y RNF-12 sin resolver; sin límites de frecuencia de creación ni de inscripción.

**No implica:** aprobación o cierre de 5B, despliegue, seguridad de producción ni autenticación real demostradas, cumplimiento de RNF-02, inicio de 5C a 5G ni modificación de requisitos de producto aprobados.

## 19. Contrato mínimo de 5C (roles, permisos e invitaciones) — **APROBADO PARA DESARROLLO** (D-C1…D-C4, 2026-12-06)

**Estado.** Aprobado por la persona responsable el 2026-12-06 («Aprobación contractual e implementación funcional de 5C») **solo para implementar en desarrollo**, sin integración en `main` ni despliegue. La implementación está en la rama `claude/fase-5c-roles-invitaciones` (desde `9d68e3f`; cadena 5A → 5B → 5C, ninguna integrada en `main`). Solo desarrollo y datos sintéticos; las invitaciones son **simuladas**. Nada de esto resuelve condiciones diferidas. La §19.8 registra las decisiones aprobadas y las diferencias entre esta propuesta y lo implementado.

### 19.1 Conformidad con ADR-02.C y ADR-09.C (D4-08)
Verificados contra `02-arquitectura-adr.md` (§16.7, §17, §18): **ambos siguen como PROPUESTA con formulaciones sin elegir**; adoptarlos es elegir formulación. No hay contradicción sustancial con las decisiones de 5A/5B, pero sí **tres puntos que se señalan y no se resuelven en silencio**:

| ADR | Formulación propuesta para 5C | Conformidad y consecuencia técnica |
|---|---|---|
| **02.C** (D, IN-02-01…29) | **CAP-02-A interpretada:** una sola definición de la decisión (funciones `SECURITY DEFINER` de la base, ejecutadas **dentro de la unidad** que aplica la operación) y un **piso independiente** en la capa de datos (RLS forzado, restricciones, disparadores) que reimpone las invariantes sin confiar en la función. La pasarela hace el rechazo temprano de **identidad, nivel y esquema cerrado**; **no decide permisos de negocio**. | **Punto 1 (interpretación):** CAP-02-A literal pide que el servidor ejecute además la decisión completa. Nuestra arquitectura aprobada de 5A (solo la pasarela se conecta; la base decide) la cumple si «servidor» = pasarela + funciones de la base. Requiere su aprobación expresa. |
| **09.C** D9-1 (rechazos) | **CAP-09-P-B en 5C:** la denegación decidida por el evaluador se **devuelve como valor y confirma** la unidad con su evento (ya así en 5A/5B). Los rechazos que abortan la transacción se evitan con comprobación previa bajo bloqueo (`pg_advisory_xact_lock`); los disparadores quedan como respaldo. | **Punto 2:** ADR-09.C dice que P-B **no es literalmente conforme** y solo P-A lo es. En 5C no hay rechazos RT-14, así que P-B basta; **P-A (unidad independiente) queda como condición previa a 5D/5E**, donde sí hay RT-14 (IN-09-05). |
| **09.C** D9-2 (integridad) | **CAP-09-M1:** solo anexado por permisos y disparadores; el límite frente a quien administra la base se **documenta** (IN-09-03). M2/M3 (sellado, copia externa) diferidos. | Conforme; no reduce el límite del administrador. |

**Punto 3.** IN-09-07/12 (sin datos personales de menores, sin secretos): la auditoría de 5C **no guarda correos ni tokens**; usa solo identificadores internos (tampoco registra el *hash* del token de invitación).

### 19.2 Matriz de permisos de 5C y relación con las 41 acciones de `01` §7.1
**En alcance (sesión válida, `aal2` y segundo factor enrolado para dueño y organizador; roles y asignaciones leídos de la base en cada operación):**

| Acción (`01` §7.1) | Dueño | Organizador | Editor | Delegado | Operación 5C |
|---|---|---|---|---|---|
| 1 Invitar/designar organizador | Sí | No | No | No | `invitar` (rol organizador, torneo opcional) |
| 2 Invitar editor | Sí | Sí, solo sus torneos | No | No | `invitar` (rol editor) |
| 3 Invitar delegado a un equipo inscrito | Sí | Sí, solo sus torneos | No | No | `invitar` (rol delegado + inscripción) |
| 4 Otorgar dueño (solo a un segundo dueño) | Sí, con 2FA reciente, motivo y auditoría | No | No | No | `invitar` (rol dueño) |
| 5 Revocar organizador | Sí | No | No | No | `revocar_acceso` (sobre `rol_usuario`/asignaciones) |
| 6 Revocar editor/delegado | Sí | Sí, solo sus torneos; de otro organizador solo el rol adicional, en torneos comunes | No | No | `revocar_acceso` |
| 8 Ver usuarios y roles | Todos | Los de sus torneos | No | No | `listar_accesos` |
| 9 Ver historial | Todo | Sus torneos | No | No | `listar_auditoria` |
| 35 Revocar o degradar a un dueño | Sí, a otro dueño, con 2FA reciente y motivo; **último dueño activo protegido** | No | No | No | `revocar_acceso` |
| (invitaciones) | ver, revocar | las de sus torneos | No | No | `listar_invitaciones`, `revocar_invitacion`, `aceptar_invitacion` |

Ya cubiertas por 5B y sin cambio: 10 (crear torneo), 11 (reglamento), 16–17 (inscripciones), asignar/revocar organizador por torneo (CAND-11). **Diferidas, denegadas por defecto:** 7 y 39 (asignación de editores a partidos: no existen partidos), 40 (levantar restricción RT-14: prioridad S), 12–15, 18–29, 31–34, 36–38, 41 (módulos posteriores; Q-42 sigue abierta). **Un permiso no listado se deniega** (IN-02-14).

### 19.3 `rol_torneo` e integración con 5A y 5B
- **Estructura (nueva, solo anexado salvo el cierre de una concesión):** `rol_torneo(id, usuario_id, torneo_id, rol ∈ {organizador, editor, delegado}, inscripcion_id (obligatoria solo si delegado y del mismo torneo), estado ∈ {activa, revocada}, origen ∈ {creacion, designacion, invitacion}, invitacion_id, creado_por, desde, revocado_por, revocado_en, motivo_revocacion)`. Únicos: una activa por (usuario, torneo, rol); **un delegado activo por torneo y persona** (RF-ACC-13, también con altas simultáneas). Sin `DELETE`; la única actualización permitida es `activa → revocada`.
- **Decisión sobre `rol_ambito_reservado_5a`:** **recomendación A:** los ámbitos de torneo/equipo viven **solo** en `rol_torneo`; `rol_usuario` conserva únicamente roles **globales** y la restricción se sustituye en una migración nueva por `rol_usuario_sin_ambito` (mismo efecto, nombre y comentario definitivos). Así **ninguna consulta de 5A puede confundir un rol con ámbito con un rol global** (sin escalada) y las pruebas de 5A pasan sin cambios. Los roles globales `editor`/`delegado` sembrados por 5A quedan **inertes** (no conceden nada). *Alternativa B (relajar la restricción en `rol_usuario`) no se recomienda.*
- **5B → 5C:** se sustituye solo el cuerpo de `app.rol_efectivo_en_torneo` (lee `rol_torneo`) y de `app.escribir_asignacion_5b`. Migración de `asignacion_organizador` en **una transacción** con conteo y suma de control; la tabla antigua pasa a **solo lectura**; **prueba centinela** de que no existen dos fuentes escribibles. La revocación del rol global anula la autoridad aunque la fila de torneo siga activa. Se amplía el CHECK `auditoria.rol_actor` (migración 009, artefacto de 5B) a `editor`, `delegado` y `sistema`: **requiere autorización** (D-C4).
- **Lista blanca de EXECUTE:** se actualiza explícitamente (prueba 01) con las nuevas funciones públicas; funciones internas sin EXECUTE para roles de API.

### 19.4 Invitaciones simuladas y aceptación
`invitacion(id, token_hash, correo, rol ∈ {dueno, organizador, editor, delegado}, torneo_id?, inscripcion_id?, invitado_por, creada_en, vence_en, estado ∈ {pendiente, aceptada, revocada}, aceptada_por, aceptada_en)`; **el vencimiento se evalúa al leer** (`vence_en < now()` ⇒ vencida). Token de 256 bits aleatorios generado por la **pasarela**, que guarda y envía a la base **solo `sha256(token)`**; el token se entrega **una sola vez** al invitante como enlace y **no** se escribe en registros, auditoría, capturas ni respuestas posteriores. Vigencia: parámetro `invitacion_vigencia_dias` (7; mínimo 1, máximo 30). Una pendiente por (correo, rol, ámbito); autoinvitación (correo propio) rechazada (D-3). Indicador permanente «invitación simulada, solo desarrollo».
**Aceptación atómica** (alta de cuenta + credencial de desarrollo + concesión + cierre de la invitación + auditoría, **todo o nada**): sin cuenta, la pasarela canjea el token y crea la cuenta con el correo de la invitación (único camino de alta, RF-ACC-01; `registrar_cuenta` sigue rechazando el autorregistro); con cuenta existente, el correo de la sesión debe coincidir con el invitado. Vencida, usada o revocada ⇒ denegada con motivo genérico, sin distinguir (IN-02-27). Dueño u organizador deben **enrolar el 2FA antes de usar el rol** (RF-ACC-10).

### 19.5 Revocación, último dueño y delegados
- **Efecto inmediato en el servidor:** la autoridad se lee en cada operación; toda operación posterior sin concesión vigente se rechaza. **No** se acredita la invalidación real de sesiones (≤ 60 s es objetivo del proveedor real).
- **Dueño revoca a otro dueño:** 2FA reciente + motivo obligatorio + auditoría; **último dueño activo protegido** bajo `pg_advisory_xact_lock` y disparador de respaldo, también con operaciones simultáneas; sin jerarquía entre dueños; «activo» = rol vigente en cuenta activa (OC-15, valor provisional).
- **Delegados:** vinculados a una inscripción del mismo torneo; no editan la inscripción ni invitan; un delegado de otro equipo del mismo torneo es rechazado (Q-38 b). La restricción histórica RT-14 (Q-45) **no se aplica todavía**, pero `rol_torneo` conserva el historial necesario (sin borrar ni alterar).

### 19.6 Catálogo de auditoría RF-AUD-02 (5C) — `tipo_auditoria` y eventos de seguridad
- **Auditoría (negocio, solo anexado, dentro de la unidad):** `invitacion.creada`, `invitacion.aceptada`, `invitacion.revocada`, `rol.concedido`, `rol.revocado`, `dueno.designado`, `dueno.revocado`, más los de 5B (`torneo.organizador_asignado`/`_revocado`). Contenido mínimo IN-09-06: actor, rol, hora del servidor, torneo, entidad, motivo; **sin correos, tokens ni secretos**.
- **Seguridad (activar los reservados de 5A):** `escalada.denegada` (acceso cruzado o intento de conceder sin facultad) e `invitacion.rechazada` (vencida, usada, revocada o con correo distinto). Visibilidad: dueño todo; organizador solo sus torneos; editor y delegado ninguna (IN-09-08).

### 19.7 Decisiones (aprobadas; ver §19.8)
**Bloqueantes (requieren aprobación):** **D-C1** interpretación CAP-02-A (punto 1); **D-C2** P-B en 5C y P-A como condición de 5D/5E, M1 para integridad (punto 2); **D-C3** ámbitos solo en `rol_torneo` con `rol_usuario_sin_ambito` (alternativa A); **D-C4** autorización para ampliar `auditoria.rol_actor` (migración 009 de 5B).
**Con valor por defecto, ajustables sin bloquear:** invitaciones a rol `dueno` permitidas solo a un dueño con 2FA reciente; invitación de organizador con torneo opcional; un delegado activo por equipo; vigencia de 7 días; «activo» del último dueño (OC-15).
**Diferidas:** proveedor real, sesiones reales y límites de frecuencia; asignación de editores a partidos; RT-14 y su levantamiento; Q-42; Q-20, PEND-JUR, D3-10, P8, RNF-12, D4-09; P-A y M2/M3 de ADR-09.C.

### 19.8 Decisiones aprobadas y estado de la implementación (2026-12-06)
**D-C1 · ADR-02.C (CAP-02-A) — interpretación aprobada de «servidor».** En 5C, *servidor* = **pasarela + funciones de PostgreSQL**. La **decisión de autorización de negocio** la toman, de forma definitiva, las funciones `SECURITY DEFINER` de la base **dentro de la misma transacción** que aplica la operación. La pasarela valida identidad, sesión vigente, nivel de garantía y esquemas cerrados de entrada, y **no sustituye** la autorización de negocio. RLS forzado, restricciones y disparadores permanecen como defensas independientes (piso de integridad). Esta interpretación **no** equivale a declarar definitivo ADR-02.C.

**D-C2 · ADR-09.C — excepción temporal.** Para 5C se adoptan **CAP-09-P-B** (la denegación se devuelve como valor y confirma la unidad con su evento; los rechazos que abortarían la transacción se evitan con comprobación previa bajo bloqueo) y **CAP-09-M1** (solo anexado por permisos y disparadores). **Se registra expresamente que P-B es una excepción temporal respecto de la lectura literal del ADR** (que solo considera conforme P-A) y que **P-A es condición obligatoria antes de implementar cualquier operación deportiva que dependa de RT-14 en 5D/5E**. **Límite de M1:** protege contra los roles de aplicación (`authenticated`, `anon`, `app_gateway`) y contra errores de código, **no** contra quien administra la base (superusuario o propietario con `ALTER TABLE … DISABLE TRIGGER`, como hacen las propias pruebas de vencimiento); no hay sellado ni copia externa (M2/M3 diferidos). **No se declara conformidad plena con ADR-09.C mientras la excepción exista.**

**D-C3 · Ámbitos solo en `rol_torneo`.** `editor` y `delegado` tienen ámbito **exclusivamente** en `rol_torneo` (los organizadores también tienen su asignación por torneo allí). La migración `011` sustituye `rol_ambito_reservado_5a` por `rol_usuario_sin_ambito` (mismo efecto; `rol_usuario` solo aloja roles **globales** y nunca admite ámbito); **no se tocan las migraciones históricas de 5A/5B**. Los roles globales `editor`/`delegado` sembrados por 5A quedan **inertes** (verificado: no conceden panel, accesos ni operaciones). Ningún rol concede permisos globales por una asignación errónea. La regresión completa de 5A/5B se ejecutó con las adaptaciones mínimas y documentadas de §19.9.

**D-C4 · Actor de auditoría.** `auditoria.rol_actor` se amplía a `dueno, organizador, editor, delegado, sistema` **solo** con la migración `011` (la `009` no se modifica); se conservan historial, solo anexado y trazabilidad del actor original (el actor es siempre quien origina la acción; `sistema` solo el *origen* de las concesiones por invitación).

**Invitaciones (implementado, solo desarrollo, simuladas).** Token de 256 bits aleatorios (base64url, 43 caracteres) generado por la pasarela; la base guarda **solo `sha256(token)`** en `bytea` (único, 32 bytes); el token se devuelve **una sola vez** en la respuesta de `invitar` y no existe en registros, auditoría ni eventos (verificado por pruebas que buscan el token en las tres tablas y en la salida de la pasarela). Vigencia configurable `invitacion_vigencia_dias` (7; 1–30; provisional); **un solo uso** y aceptación **atómica** (bloqueo de la fila, serializa aceptaciones simultáneas); revocación; una pendiente por (correo, rol, ámbito); autoinvitación rechazada; el invitador debe **conservar su autoridad al aceptar** (una invitación huérfana no concede nada). Las respuestas de rechazo son **genéricas** (`invitacion_no_valida`); el motivo real queda solo en el evento interno. **No hay correo ni proveedores reales.** **Poseer el enlace no demuestra la identidad del destinatario**: con cuenta existente se exige coincidencia del correo de la sesión; el canje de cuenta nueva (`/dev-auth/invitaciones/canjear`) crea la cuenta con el correo de la invitación y su contraseña de desarrollo en una sola transacción, y por eso **es solo de desarrollo** y no apto para producción (en producción el correo real sería el canal de verificación, aún no acreditado).

**Diferencias entre la propuesta (§19.3–19.5) y lo implementado.** (1) `rol_torneo.origen` ∈ `creacion | dueno | invitacion` (conserva los valores de 5B en lugar de `designacion`). (2) El vencimiento no se persiste: se evalúa al leer; una pendiente vencida de la misma clave se marca `vencida` al crear una nueva. (3) `rol_usuario` gana `hasta, concedido_por, revocado_por, motivo_revocacion` y su única actualización permitida es `vigente → revocado` (solo anexado); una revocación **nunca se reabre** (se concede de nuevo con una fila nueva). (4) La revocación de un organizador cierra sus asignaciones por torneo. (5) Las funciones `listar_asignaciones` y `listar_candidatos_organizador` de 5B se redefinen para leer `rol_torneo`; los dos disparadores de la tabla antigua se retiran porque la tabla `asignacion_organizador` queda **congelada y de solo lectura** (los datos se migraron en la misma transacción con conteo y suma de control; sentinela en pgTAP).

### 19.9 Regresión de 5A/5B: adaptaciones por el contrato aprobado
No se cambió ninguna prueba para ocultar un fallo; se adaptaron, con motivo, las afirmaciones que describían la estructura que D-C3/D-C4 cambian: listas blancas de `EXECUTE` (01, 06, 11), constraints y columnas de `rol_usuario` (06), tipos de evento y acciones de auditoría activos (01, 06, 09), parámetros de plataforma (06), `TRUNCATE` de `inscripcion` ahora impedido primero por la FK de 5C (07, con prueba en cascada que conserva la garantía), tabla `asignacion_organizador` → `rol_torneo` (08, 11, concurrencia), motivos de denegación del disparador de concesión (el organizador ahora puede conceder editor y delegado en sus torneos), y la prueba de la pasarela que afirmaba que ningún evento de 5C estaba activo. Detalle en `bitacora.md`.



**No implica:** aprobación de ADR-02.C o ADR-09.C como definitivos (solo su adopción para 5C en desarrollo, si se aprueba esta propuesta), autenticación real, revocación real de sesiones, accesibilidad manual, uso con personas reales, producción ni inicio de 5D a 5G.

## 20. Módulo 5D — calendario de liga (implementado en desarrollo, 2026-12-06)

- **D4-03 (híbrido acotado):** el algoritmo `circulo-v1` (paquete `packages/domain`) se ejecuta en la pasarela a partir de **parámetros** (modo, orden o semilla, vueltas); el cliente nunca envía emparejamientos (esquema cerrado, 422). PostgreSQL (`confirmar_calendario`) **revalida** conteos, cada pareja una vez por vuelta, un partido por equipo y jornada, `⌊n/2⌋` partidos por jornada y el espejo de la vuelta 2, y confirma todo o nada con el torneo bloqueado `FOR UPDATE`. Sorteo con `mulberry32` sobre base canónica ordenada por id: misma semilla ⇒ mismo calendario; la semilla y la huella quedan auditadas.
- **P-A (migración 012):** intento confirmado primero (`iniciar_intento`), operación todo-o-nada que lo consume (`autorizar_5d` lanza ante cualquier denegación; en éxito `registrar_ejecucion`), y registro del rechazo en **transacción nueva** solo de la pasarela (`cerrar_intento`: resultado, evento y auditoría `conflicto.rechazado`). Intentos de 5 min atados a usuario, sesión, operación y torneo; `intentos_sin_resultado` detecta huérfanos. Sin permisos temporales ni controles omitidos.
- **RT-14:** conflicto = inscripciones donde el actor tiene (o tuvo, Q-45 C) `rol_torneo` delegado; se evalúa por efecto (equipos afectados ∩ conflicto). Generar/regenerar afectan a todos; ajustar y asignar/quitar editor, a los dos equipos del partido. Consultar, previsualizar y publicar no se restringen (A-8). Sin mecanismo de levantamiento (RF-ACC-17 diferido): falla cerrado.
- **RD-REG-02 (lectura literal, provisional hasta su confirmación; corregida en la revisión, migración 014):** `calendario generado` (existe calendario vigente), `jornada publicada` (RD-CAL-08), `primer partido sale de «programado»` y `torneo iniciado` **no son equivalentes**. `torneo_iniciado` es verdadero solo si algún partido del calendario vigente ya no está «programado»; con calendario generado y/o jornadas publicadas pero todos los partidos «programado» es **falso** y el reglamento sigue editable (matriz fila 11, confirmada; `RD-REG-02`: «antes, libremente editable»). La versión inicial (013) fallaba cerrada en ese caso y bloqueaba una operación confirmada; se reemplazó. **Confirmada por el responsable (2026-12-06):** el torneo está iniciado cuando el primer partido del calendario vigente sale de «programado» mediante una transición deportiva válida; generar o publicar no lo inicia. **Irreversible (migración 015):** `app.inicio_torneo` (solo anexado, RLS forzado, sin acceso de API) registra el primer partido que sale de «programado» mediante el disparador `partido_registra_inicio`; `torneo_iniciado` lo consulta, de modo que corregir después el estado de un partido no devuelve el torneo a «no iniciado», y la regeneración queda bloqueada tras un inicio real. En 5D el disparador no puede activarse (el CHECK de estado y `partido_antes_actualizar` impiden toda transición); **dependencia de 5E:** ampliar el CHECK de `estado` y la guarda de columnas, sin tocar `inicio_torneo`. Q-23/RD-REG-03 siguen abiertos y compatibles: con el torneo iniciado la guarda continúa bloqueando el cambio libre. No hay transición de estado en 5D (en 5E el primer partido que salga de «programado» iniciará el torneo); `calendario_generado` solo bloquea corregir equipos y las vueltas.
- **Alcance:** vuelta 1 o 2, orden manual o sorteo, vista previa sin persistencia, confirmación atómica, regeneración con consecuencias (publicadas, ajustadas, editores; exige aceptar y motivo; archiva el anterior), ajustes de fecha/hora/sede/jornada (misma vuelta)/localía con advertencias RD-CAL-05 y versión optimista, publicación por jornada (despublicar con motivo), asignación de editores (rol de editor del torneo, no autoasignación, no delegado de un equipo del partido, reasignación atómica), informe de localías y descansos e indicador de partidos sin editor. **Fuera de alcance:** resultados, goleadores, tarjetas y estadísticas (5E+).
- **Adaptaciones de regresión (por contrato):** listas blancas de `EXECUTE` en pgTAP 01/06/08/09/11 (nuevas funciones 5D y `cerrar_intento`), centinelas de `calendario_generado`/`torneo_iniciado` sustituidas por las reales, ayudante `calendario_minimo` en 07/12, `corregir_equipo` bloqueado con calendario (`inscripcion_bloqueada_por_calendario`), prueba 5B de TC501 reescrita con un calendario real (409 `decision_pendiente`) y eliminación del `DROP TABLE app.partido` de preparación. Ninguna prueba se debilitó.
- **Pruebas (2026-12-06, tras la revisión):** pgTAP 754/0 (14: P-A/RT-14 68; 15: calendario 94); Vitest 142/0; Playwright 41/41 ×2 (algoritmo n=2…16 con 1 y 2 vueltas, determinismo, P-A con transacciones reales, concurrencia, RT-14, rollback, aislamiento); Playwright 40/40 ×2; typecheck, *build* y escáner de secretos sin hallazgos. Dos intermitencias de la prueba e2e nueva se diagnosticaron y corrigieron en la prueba (orden inicial dependiente de UUID aleatorios; la sección 5D creaba un torneo visible al dueño antes de «lista vacía» de 5B, ahora corre después).
- **No acreditado / pendiente para producción:** autenticación, MFA y correo reales, revocación real de sesiones, límites de frecuencia, accesibilidad manual (RNF-02), RD-REG-02, mecanismo de levantamiento RT-14 (RF-ACC-17), Q-26, Q-20, Q-31, Q-41, D4-09, D3-10, PEND-JUR, P8, RNF-12, despliegue y datos reales.
- **Revisión final (2026-12-06).** (1) RD-REG-02 corregida a su lectura literal (arriba). (2) RT-14 verificado contra RT-14, Q-44, Q-45 y RD-CAL-07: sin cambios de lógica; se añadieron pruebas de ámbito por torneo, dueño-delegado y persistencia tras perder el rol. (3) Playwright: el estado vacío de 5B usa una identidad que ninguna prueba asigna (`organizador_vacio_e2e`), de modo que ya no depende del orden de los archivos. (4) P-A: evidencia en `14_5d_pa_rt14.sql`, `intentos5d.test.ts` y la prueba de concurrencia de rechazos de `calendario5d.test.ts`.

## 21. Módulo 5E-1 — captura y corrección de resultados en línea (implementado en desarrollo, 2026-12-06)

Estado: **en desarrollo, sin aprobación**. Alcance exclusivo de 5E-1. **Fuera de alcance:** eventos de jugadores (5E-2, pendiente Q-20) y sincronización sin conexión (5E-3). Migración aditiva `016_resultados_5e1.sql`; no modifica migraciones históricas.

**Datos.** `app.partido` añade `goles_local`, `goles_visitante` (0–99) y `wo_tipo`; el estado admite `programado | en_juego | suspendido | finalizado | wo`. Invariantes por CHECK: marcador nulo si y solo si `programado`; `wo_tipo` si y solo si `wo`. Historial inmutable `app.historial_resultado` (versión resultante, estados, marcador antes/después, motivo, actor, rol, clave, origen `en_linea`) e idempotencia `app.operacion_partido` (usuario + clave, huella sha-256, respuesta almacenada). Ambas son append-only con RLS forzado.

**Transiciones habilitadas (guarda en el disparador, última defensa):** programado→en_juego | finalizado | wo; en_juego→finalizado | suspendido; suspendido→en_juego; wo→programado (solo autorizados, con motivo). **No habilitadas:** suspendido→finalizado (Q-29) y finalizado→en_juego/reabrir (Q-40b). La corrección de un finalizado cambia el marcador sin cambiar el estado.

**Operación única** `app.operar_partido(intento, torneo, partido, operacion, version, clave, datos)` con operaciones `iniciar, marcador, suspender, reanudar, finalizar, wo, revertir_wo, corregir`; lecturas `obtener_resultados`, `mis_partidos`, `historial_partido`. Pasarela: `/rpc/…` con esquemas cerrados (`rutas5e.ts`); la decisión final es de PostgreSQL.

**Reglas.** Marcador entero 0–99; `finalizar` exige `confirma:true`; `wo`, `revertir_wo` y `corregir` exigen motivo ≥10 caracteres; control de versión obligatorio (`version_desactualizada`, sin sobrescritura silenciosa); idempotencia por (usuario, clave) evaluada antes de la versión (la misma clave con otra solicitud → `clave_idempotencia_reutilizada`); bloqueos `FOR SHARE` torneo / `FOR UPDATE` partido. **W.O. (Q-21):** individual con el marcador configurable del reglamento vigente (por defecto 3-0 a favor del presente); doble con 0-0 y 0 puntos para ambos; sin sanciones automáticas; `wo_activo=false` → `wo_no_habilitado`. El rechazo por eventos incompatibles (RD-WO-06) queda como punto de enganche para 5E-2 (aún no hay eventos).

**Autorización (Q-42a).** Dueño y organizador autorizado operan según la matriz; el editor asignado opera solo sus partidos y no declara/revierte W.O. ni corrige. RT-14 y P-A se reutilizan: cada operación pasa por `iniciar_intento` → operación → `cerrar_intento`; el rechazo se persiste (resultado del intento, evento de seguridad y auditoría `conflicto.rechazado`, también para el editor). Sin elevación de privilegios; lista blanca de EXECUTE ampliada con las 4 funciones públicas.

**Inicio irreversible (RD-REG-02).** El primer partido del calendario vigente que sale de `programado` registra `app.inicio_torneo` (migración 015) y audita `torneo.iniciado` una sola vez. Generar o publicar no inicia. Ninguna corrección ni reversión borra el hecho. `torneo.estado` **no** cambia en 5E-1. La regeneración queda bloqueada desde ese momento.

**Interfaz.** Pestaña «Resultados» (por jornada: marcador, estado, iniciar/suspender/reanudar/finalizar con resumen de confirmación, W.O. individual y doble, corrección con motivo, historial) y `#/mis-partidos` para el editor. Una clave de idempotencia por intención.

**Conflicto de versión (RD-RES-04).** `operar_partido` evalúa la autorización y la idempotencia ANTES de la versión; si la versión base no es la vigente, lanza `TC409 version_desactualizada` con `DETAIL` = JSON del partido vigente (el mismo que usan las lecturas, sin correo del editor). La pasarela responde HTTP 409 `{codigo, version_vigente, partido}` reconstruyendo el partido campo a campo desde una lista blanca (nunca texto libre de la base). Un actor no autorizado, o de un torneo ajeno, recibe 403/422 sin ningún dato del partido. No se sobrescribe nada; el rechazo queda como intento `fallida` (P-A). La interfaz muestra «Versión vigente: N · estado · marcador» y ofrece «Ver el estado vigente». El `version_desactualizada` del disparador (escrituras directas) no adjunta partido.

**Limitaciones conocidas.** Sin consistencia marcador–eventos (Q-30, 5E-2). Sin reabrir (Q-40b).

## 22. Módulo 5E-2 — jugadores, plantillas y eventos (implementado en desarrollo, 2026-12-07; **aceptado en entorno de desarrollo con condiciones pendientes, 2026-12-08**)

Migración `017_jugadores_eventos_5e2.sql` (única nueva). Datos sintéticos (`*@ejemplo.invalid`). Decisiones B1–B4 del responsable.

**Alcance interno (B1).** Sin vistas públicas de jugadores, goleadores ni tarjetas. Sin documento, correo, teléfono, dirección, foto ni fecha de nacimiento. `es_menor` es interno y no autoriza publicación. El editor ve solo etiqueta y dorsal de los equipos de sus partidos asignados (PRV-11: «Jugador n.º 9 (ABV)»); el administrador ve además nombres. Homónimos (nombre normalizado igual): se levanta una verificación; el organizador puede aceptar que son personas distintas (auditado). `normalizar_texto` no pliega Ñ.

**Jugadores.** `app.jugador` (baja lógica, versión, idempotencia por usuario+clave), `coincidencia_jugador`, `historial_jugador` y `operacion_jugador` (solo anexado). Funciones `autorizar_jugador`, `operar_jugador`, `obtener_plantillas`, `mis_plantillas`. Dorsal único por equipo entre activos. Delegado: solo su equipo (RT-14 sobre su conjunto de equipos).

**Eventos y marcador (B2–B4).** Tipos: gol, autogol, tarjeta amarilla, tarjeta roja. **El marcador oficial es la referencia del resultado** (decisión del responsable, 2026-12-08: opción B de RD-EVT-04, que confirma Q-30 B y retira la restricción de implementación no aprobada `eventos ≤ marcador`). Por equipo T: `eventos_T` = goles activos de jugadores de T + autogoles activos de jugadores del rival; `sin_autor_T = max(0, marcador_T − eventos_T)`; `exceso_eventos_T = max(0, eventos_T − marcador_T)`; `consistente` solo si no hay sin autor ni exceso en ningún equipo. Ambas diferencias son valores derivados (nunca jugadores ficticios ni eventos automáticos), se permiten y se advierten, y no bloquean la finalización ni la corrección. La única invariante de base de datos sobre el marcador es `0 ≤ marcador ≤ 99` (CHECK); `partido_eventos_guarda` conserva solo la protección `wo_con_eventos`.
- Registrar gol/autogol exige `modo`: `nuevo` (suma 1, máx. 99) o `atribuir` (requiere `sin_autor ≥ 1`, es decir, un gol del marcador aún sin autor; con exceso se rechaza; el marcador no cambia). El autogol acredita al rival. Tarjetas no llevan modo ni efecto.
- Anular un evento exige `motivo` (≥10 caracteres, queda en historial y auditoría). Anular un gol o autogol exige además `efecto`: `restar` (se rechaza con `marcador_negativo` si dejaría el marcador por debajo de 0) o `conservar` (queda como gol sin autor).
- Registro y anulación ordinarios solo con el partido `en_juego`. Los finalizados usan únicamente `operar_evento('corregir')`: atómica (anular → marcador final → nuevos), con motivo ≥ 10 y historial; excluye al editor. El marcador final explícito puede quedar por debajo de los eventos restantes: se permite y se advierte.
- Concurrencia: `FOR SHARE` torneo + `FOR UPDATE` partido; cada operación incrementa `partido.version` (409 `version_desactualizada` con versión vigente); idempotencia por (usuario, clave) antes de la versión. P-A con auditoría de rechazos y RT-14 vía `autorizar_5e`. Advertencias no bloqueantes: `segunda_amarilla_sugerir_roja`, `jugador_expulsado`.
- RD-WO-06: estructuralmente inviolable (los eventos solo existen desde `en_juego`; `wo` solo parte de `programado`). La prueba pgTAP directa confirma que un partido con eventos no pasa a W.O. (`transicion_no_permitida`); el disparador `wo_con_eventos` queda como red defensiva adicional.

**RD-EVT-04 resuelta (opción B, 2026-12-08).** Los fixtures «suma igual / menor / mayor / `wo`» son todos alcanzables con estado real y se cubren con pruebas. La interfaz muestra «Eventos de gol que exceden el marcador» junto a «Goles sin autor» en el resumen, al finalizar y al corregir. **Condición para estadísticas futuras (pendiente, no bloquea 5E-2):** no implementar ni publicar goleadores basándose directamente en eventos excedentes hasta aprobar el contrato de estadísticas.

**Pruebas.** pgTAP 1133/0 (17: 78 casos; 18: 148), Vitest 179/179, Playwright 59/59 (`plantillas5e2`, `eventos5e2`), escáner de secretos sin hallazgos. Evidencia: `evidencia-5e/20–23` (plantillas) y `30–37` (eventos; 35–37 = caso de exceso), escritorio y móvil.

**Pendientes.** Q-31 (cierre de plantilla), Q-41 (provisional), Q-20/PRV-02..06 (exposición pública), anonimización/Q-42, goleadores para la fase de estadísticas, Q-29, Q-40(b), 5E-3.

## 23. Clasificación (5F-lite, implementada en desarrollo, 2026-12-12; sin aceptación ni integración)

- Migración `018_clasificacion_5f.sql`. Se **calcula al leer** desde el marcador oficial de los partidos `finalizado`/`wo` del calendario vigente (RD-TAB-10/11): una corrección o reversión se refleja de inmediato; no hay tablas nuevas. `programado`, `en_juego` y `suspendido` no cuentan (Q-29 provisional). Puntos 3/1/0; W.O. individual 3–0; doble W.O.: 0 pts, sin GF/GC, suma PJ y contador de W.O.
- Desempates por el catálogo del reglamento (`puntos`, `diferencia_goles`, `goles_favor`, `enfrentamiento_directo`), con algoritmo recursivo determinista y terminante (RD-TAB-06; enfrentamiento directo = mini-tabla entre los empatados, Q-27 provisional). Empates sin resolver: posición compartida, bandera y orden alfabético sin ventaja (RD-TAB-08). La resolución manual (Q-22) **no está habilitada**: la API informa `resolucion_manual: "no_habilitada"`.
- `app.obtener_clasificacion(p_torneo, p_hasta_jornada)` (autoriza con `autorizar_5b`: dueño y organizador asignado) devuelve filas, avance por jornada, criterios y total de pendientes/suspendidos. Ruta `/rpc/obtener_clasificacion` con esquema cerrado; UI en la pestaña «Clasificación».
- Sin implementar por falta de contrato aprobado: cierre de jornada/torneo, zonas de clasificación, exposición pública y goleadores.

## 24. 5F público mínimo (implementado en desarrollo, 2026-12-12; sin aceptación ni integración)

- Migración `019_publico_5f.sql`. Se amplía el CHECK de estado de torneo con `publicado` (RF-TOR-02; procedimiento previsto en 006; columna `publicado_en`). `en curso`, `finalizado` y `archivado` **no** se habilitan (sin contrato; Q-40). `app.publicar_torneo(torneo, publicar, motivo)`: dueño y organizador asignado (matriz fila 13), auditado; despublicar exige motivo (decisión técnica análoga a RD-CAL-08, no contrato).
- Lectura pública solo por tres funciones `SECURITY DEFINER` ejecutables por `anon` (`publico_listar_torneos`, `publico_obtener_torneo`, `publico_clasificacion`), con lista blanca de campos: sin identificadores de equipo ni de partido, sin versión, editores, correos, jugadores, eventos ni auditoría. Un torneo en borrador o inexistente produce el mismo `no_encontrado` (404). Un partido se ve solo si el torneo está publicado y su jornada publicada; el marcador solo si el partido es `finalizado` o `wo`.
- La clasificación pública reutiliza el cálculo de 018 con un interruptor local de transacción (`app.clasif_solo_publicas`) que limita partidos y avance a jornadas publicadas; la vista administrativa lo desactiva siempre. Pasarela: `/publico/{torneos,torneo,clasificacion}` (POST, esquema cerrado, sin token). Q-27 y Q-29 se devuelven como `reglas_provisionales`.
- Pendiente (sin contrato): plantillas y goleadores públicos (Q-20/PRV-02), QR, última versión sin conexión (RF-PUB-06), aviso de privacidad (RF-PUB-08), vista previa para mensajería (RF-PUB-05), visibilidad de `archivado`.
