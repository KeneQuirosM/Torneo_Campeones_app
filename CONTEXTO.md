# CONTEXTO — Torneo de Campeones

> Archivo de arranque rápido. Resume el estado actual y enlaza a la documentación; no la duplica. **Actualizarlo cuando cambie el estado del producto.**
> Última actualización: 2026-12-24.

## 1. Objetivo y alcance del MVP
PWA en español (Costa Rica) para gestionar torneos de fútbol de liga: torneos y reglamento, equipos/inscripciones, calendario, resultados y eventos, tabla y vistas públicas, uso con red débil. Hoy **solo desarrollo con datos sintéticos** (`*@ejemplo.invalid`); sin usuarios reales ni producción.
Detalle: [`docs/torneo-campeones/01-requisitos.md`](docs/torneo-campeones/01-requisitos.md) · [`00-descubrimiento.md`](docs/torneo-campeones/00-descubrimiento.md) · [`03-ux-ui.md`](docs/torneo-campeones/03-ux-ui.md).

## 2. Arquitectura actual
- Monorepo pnpm, TypeScript: `apps/web` (Vite + Preact), `packages/{client,domain,ui}`, `dev/gateway` (pasarela HTTP de desarrollo), `db/` (migraciones y pgTAP), `e2e/` (Playwright). `prototipo/` es histórico: no tocar.
- Acceso a datos **solo por la pasarela** (`app_gateway`, claims en `app.claims`, `SET LOCAL ROLE authenticated`). La autorización vive en PostgreSQL: funciones `SECURITY DEFINER` (`search_path=pg_catalog`), RLS forzada, lista de EXECUTE explícita, historiales solo anexados.
- Errores `TC401/403/409/422/501`; 409 por versión devuelve `version_vigente`. Escrituras con versión + idempotencia (usuario, clave) y bloqueo por partido.
- Operaciones sensibles (RT-14): auditoría independiente de intentos P-A (`iniciar_intento` → operación → `cerrar_intento` en la pasarela).
- Autenticación/segundo factor/correo **simulados** (adaptador de desarrollo). Diseño: [`02-arquitectura-adr.md`](docs/torneo-campeones/02-arquitectura-adr.md), [`04-diseno-tecnico.md`](docs/torneo-campeones/04-diseno-tecnico.md) (§17–22 = 5A–5E).

## 3. Estado de módulos (migraciones 001–024)
| Módulo | Estado | Contenido |
|---|---|---|
| 5A | Aceptado en desarrollo | Base, sesión, perfil, `acceso_panel` |
| 5B | Aceptado en desarrollo | Torneos, reglamento, equipos/inscripciones, organizadores |
| 5C | Aceptado en desarrollo | Roles, invitaciones, accesos |
| 5D | Aceptado en desarrollo | Calendario de liga, inicio irreversible del torneo |
| 5E-1 | Aceptado en desarrollo | Resultados en línea: iniciar/marcador/suspender/finalizar/W.O./corregir, historial |
| 5F público mínimo | **Aceptado en desarrollo con condiciones pendientes** (2026-12-12) — 5F completo NO cerrado | Publicar/despublicar torneo (migración 019; solo `borrador`↔`publicado`), consulta pública SIN sesión de lista, torneo, calendario/resultados y clasificación (solo jornadas publicadas y resultados oficiales; lista blanca; `anon`); enlace `#/publico/<id>` |
| 5F-lite | Integrado en `main` en desarrollo (código funcional `895316e`, 2026-12-12) | Clasificación calculada en BD desde marcadores oficiales (migración 018): PJ/G/E/P/GF/GC/DG/Pts, desempates configurables, W.O. simple y doble, avance por jornada, filtro «hasta jornada»; vista «Clasificación» (solo dueño/organizador) |
| 5E-2 | Aceptado en desarrollo | Jugadores y plantillas (homónimos, dorsales, bajas), eventos (gol, autogol, tarjetas), conciliación, corrección atómica |
| 5E-3 | **ACEPTADO EN ENTORNO DE DESARROLLO, CON CONDICIONES PENDIENTES** (integrado en `main`, `c7179fc`) | Captura y sincronización sin conexión de las operaciones deportivas aprobadas (OFF-01): iniciar, marcador, evento (registrar), suspender, reanudar, finalizar. Cola local persistente (IndexedDB) por usuario; endpoint `/rpc/sincronizar_lote` (lote contiguo ≤50 por partido; reutiliza `operar_partido`/`operar_evento`; migración 020 persiste la secuencia por usuario/partido/serie); estados pendiente/enviando/confirmada/en conflicto/rechazada; ruta `#/captura` |
| 5G (parcial) | Integrado en `main` (`c1cd1ce`), en desarrollo | PWA: manifiesto, guía `#/instalar`, `pwa/sw.js` (guarda solo el cascarón; nunca respuestas de la API), última versión pública visitada en IndexedDB (7 días, se borra al despublicar), actualización a petición que conserva la cola (`FORMATO_COLA`/`FORMATOS_COLA_COMPATIBLES`). OFF-20: migración 021 e incidencias en «Resultados», junto a la alerta de partidos sin editor en 48 h (RF-ADM-04 a). Pendiente: dispositivos reales (iOS/Android), piloto |
| Inicio por rol | Integrado en `main` (`00d7df8`), en desarrollo | RF-ADM-01/02 (alertas y próximos partidos por rol, estado de preparación), QR del torneo (RF-TOR-06), enlace de privacidad (RF-PUB-08; texto legal pendiente) |
| Historial con filtros | Integrado en `main` (`0b67471`), en desarrollo | RF-ADM-03: migración 022; filtros por torneo, tipo, autor y días de Costa Rica; «Ver cambios» sin identificadores internos |
| Reenviar invitaciones | Integrado en `main` (`359b5fa`), en desarrollo | RF-ADM-05: migración 023; crea un enlace nuevo con el mismo destinatario, rol y ámbito e invalida el anterior; auditado como `invitacion.reenviada` |
| Levantar conflicto histórico | Integrado en `main` (`26a6522`), en desarrollo | RF-ACC-17 (Q-45 C): migración 024; otro dueño sin conflicto levanta, con motivo, la restricción RT-14 de un ex-delegado sobre un equipo y torneo; se anula si vuelve a ser delegado; auditado como `conflicto.levantado` |
| Sesión refleja revocación | Integrado en `main` (`b4f3402`), en desarrollo | RF-ACC-07: con la sesión abierta, visible y en línea, consulta `mis_accesos` cada 24–36 s; avisa lo perdido y vuelve a consultar solo la pantalla afectada; nunca interrumpe la captura. RD-JUG-09: ayuda sobre límites de identificar por nombre. No acredita la revocación de sesiones de un proveedor real (D-2, antes del piloto) |
| Capturas rechazadas | Integrado en `main` (`97c9872`), en desarrollo | OFF-10/11/24: fecha límite por operación, resumen exportable con el marcador capturado (también rechazado o sin asignación; solo partido, abreviaturas y marcador), constancia de lo vencido. **OFF-11:** el borrado local al desactivar la cuenta NO está autorizado (2026-12-24); se conserva todo hasta definir la política |
| Conflictos lado a lado | Integrado en `main` (`e3f9a13`), en desarrollo | OFF-09: captura y versión oficial juntas antes de decidir; no se ofrece aplicar si el partido ya no lo admite. Un evento aceptado sobre un cambio ajeno ya no arrastra al marcador siguiente (antes lo sobrescribía) |
| Reenvíos sin duplicados | Rama `claude/reenvio-sin-duplicados`, sin integrar | OFF-06 (migración 025, sin permisos nuevos): una operación propia ya aplicada se reconoce al reenviarla aunque se cortara la respuesta, hubiera envíos simultáneos o se perdiera la asignación. «Deshacer» solo si nunca se envió. OFF-09 fila 6: jugador de baja → elegir otro del mismo equipo |
| 5F completo | Pendiente | Ver §8 |
Registros: [`aprobaciones.md`](docs/torneo-campeones/aprobaciones.md) · [`bitacora.md`](docs/torneo-campeones/bitacora.md). Capturas: `docs/torneo-campeones/evidencia-*`.

## 4. Decisiones aprobadas que afectan el desarrollo
- **Marcador oficial manda** (Q-30 B / RD-EVT-04, opción B): `sin_autor = max(0, marcador − goles_atribuidos)`, `exceso_eventos = max(0, goles_atribuidos − marcador)`; ambos se permiten y se advierten; **no bloquean** finalizar ni corregir. Autogol cuenta al rival. Marcador 0–99. Nunca jugadores ni eventos ficticios.
- Gol/autogol exigen modo (`nuevo` suma; `atribuir` no suma y requiere sin autor ≥ 1). Anular exige **motivo (≥10)**; en goles, efecto `restar` (no deja negativo) o `conservar`.
- Eventos ordinarios solo con el partido `en_juego`; finalizados solo por corrección atómica (motivo + historial); editor excluido de corregir.
- Jugadores: sin datos personales extra (sin documento, contacto, foto ni nacimiento); **sin vistas públicas**; editor ve solo etiqueta y dorsal (PRV-11); homónimos requieren verificación del organizador, auditada.
- W.O.: exento de eventos y de conciliación (RD-WO-06/07). Inicio del torneo irreversible (RD-REG-02).

## 5. Restricciones de seguridad y producción
- Sin despliegues, proveedores reales, servicios pagos ni bases reales. Sin credenciales en el repositorio (el escáner lo verifica). No leer ni imprimir credenciales del entorno.
- **No acreditado:** autenticación/MFA/correo reales, revocación de sesiones, límites de frecuencia, RNF-02 (accesibilidad manual), cabeceras/CSP. Condiciones de producción de 5A–5D siguen pendientes.
- No publicar goleadores desde eventos excedentes hasta aprobar el contrato de estadísticas. Q-29 y Q-40(b) no habilitados.
- Migraciones aceptadas no se editan; las nuevas se numeran 018+. Cambios sustanciales de negocio, seguridad, arquitectura, costos o producción requieren aprobación expresa.

## 6. Comandos de validación
```bash
pnpm typecheck && pnpm build
pnpm test:bd                 # pgTAP (recrea la base y aplica 001→024)
pnpm test:gateway            # Vitest (filtro opcional: pnpm test:gateway <nombre>)
pnpm test:e2e                # Playwright (E2E_CAPTURAS=1 regenera capturas; restaurar las ajenas con git checkout)
pnpm escanear:secretos
git diff --check
```
Referencia estable (`claude/reenvio-sin-duplicados`): pgTAP 1370/0 · Vitest 244/244 · Playwright 103/103. Comprobar el código de salida: `pnpm -s typecheck` oculta los errores. Las pruebas solo pueden borrar y recrear las seis bases de `BASES_DE_PRUEBA` (lista cerrada, autorizada 2026-12-24); no ampliarla sin autorización. Un inicio de sesión TOTP por usuario cada 30 s: usar usuarios distintos por archivo de prueba (`sembrar.ts`).

## 7. Trabajo pendiente priorizado
1. **Completar el circuito deportivo del MVP** (bloque siguiente, ver §8).
2. Tabla de posiciones y calendario/resultados públicos (5F), respetando Q-20/PRV-02..06.
3. Estadísticas (goleadores, tarjetas): requiere aprobar el contrato de estadísticas.
4. 5E-3 (sin conexión) y PWA/red débil (5G).
5. Contratos de clasificación (revisados contra `01-requisitos.md`): **aprobados** puntos 3/1/0, W.O. 3-0 y doble W.O. 0 pts, orden por defecto, posición compartida (RD-TAB-02/04/08/10/11); **provisionales** (no son reglas definitivas): Q-27 (directo = mini-tabla pts/DG/GF recalculada, opción A recomendada, a confirmar con el reglamento real), Q-29 (`suspendido` no cuenta; suspendido→finalizado no habilitado), permisos de lectura (solo dueño y organizador asignado; editor/delegado no ven la tabla interna: matriz §fila 31; la lectura de tablas publicadas por todos los roles pertenece a 5F público). Pendientes de producto (clasificación): Q-22/RD-TAB-09 resolución manual (no habilitada), Q-27 enfrentamiento directo (provisional), Q-29 efecto de «suspendido», contrato de cierre de jornada/torneo (sin contrato aprobado: no implementado), zonas/indicadores, exposición pública (5F; Q-20/PRV), contrato de estadísticas/goleadores. Otros:  Q-31 (cierre de plantilla), Q-41, Q-42/anonimización.
6. Puerta de producción: autenticación real, accesibilidad manual, seguridad de despliegue.

## 8. Bloque actual y siguiente acción
- **Bloque actual:** 5F público mínimo integrado en `main` (aceptado en desarrollo). Decisiones: flujo `borrador↔publicado` provisional (Q-40 pendiente para el ciclo completo); despublicar exige motivo y auditoría, y solo afecta la visibilidad; solo resultados oficiales (sin marcador de `en_juego`); sin jugadores, eventos ni datos personales; ampliar lo público exige contrato aprobado (Q-20/PRV pendientes). Q-27 y Q-29 provisionales. Pendientes de 5F: plantillas/goleadores/tarjetas públicas, texto legal de privacidad, vista previa para mensajería. Siguiente recomendado: decidir Q-20/PRV-02 y Q-40, o 5E-3.
- **Siguiente acción recomendada:** *completar el circuito deportivo del MVP*: tabla de posiciones calculada desde marcadores oficiales (criterios de desempate del reglamento, W.O. incluido), cierre de jornada/torneo y vistas de consulta por rol, con pruebas y capturas. Decidir autónomamente lo rutinario; consultar solo lo sustancial (p. ej. exposición pública).

## 9. Metodología de trabajo (permanente)
Reutilizar lo existente · entregas funcionales y demostrables · agrupar tareas relacionadas · sin auditorías repetitivas · decisiones técnicas rutinarias autónomas dentro del alcance · aprobación solo para negocio, seguridad, arquitectura, costos o producción · pruebas y regresión siempre, sin debilitarlas · documentación mínima suficiente · backlog para lo no indispensable · sin nuevas fases extensas de planificación.
**Informes breves:** (1) qué funciona, (2) qué cambió, (3) pruebas, (4) commit y rama, (5) bloqueos y siguiente bloque.

## 5E-3 sin conexión (en `main`, desarrollo)

- **Disponible sin conexión** (solo editor asignado, partidos preparados): iniciar, marcador, registrar evento (gol/autogol/amarilla/roja), suspender, reanudar, finalizar (queda «finalización pendiente»). **Solo en línea**: W.O., revertir W.O., corregir, anular eventos y toda operación administrativa.
- **Autoridad**: PostgreSQL. Cada operación del lote la vuelve a autorizar con la sesión, el rol y la asignación vigentes al sincronizar (OFF-22); un dato local es siempre «Local, sin confirmar». Idempotencia por id de cliente; reenvíos devuelven `repetida`.
- **Conflictos (solo política aprobada §9.4)**: evento con versión vieja se acepta una vez con la versión vigente (fila 1); marcador/estado con versión vieja o estado cambiado → «en conflicto» y decide la persona (aplicar sobre la versión actual, o descartar con confirmación); sin permiso/sesión → «rechazada». Tras el primer fallo del partido el resto queda «bloqueada por operación anterior»; otros partidos continúan. Nunca se descarta en silencio; retención 30 días con avisos a 7 y 1 día.
- **Secuencia (OFF-25, cierre)**: migración 020 (`app.secuencia_sin_conexion` + `app.serie_sin_conexion`, anexado, RLS forzada) registra por usuario/partido/serie qué secuencias se aplicaron o rechazaron. El servidor rechaza huecos y lotes fuera de orden, una secuencia o clave reutilizada con otra, y lo posterior a una rechazada; una rechazada nunca vuelve a ser válida al reenviarla (D-11). `descartar` abre una serie nueva desde 1. La idempotencia de OFF-06 sigue siendo de `operar_*`.
- **Qué se recupera tras cerrar/recargar**: con la pestaña cerrada o recargada la cola local (IndexedDB) se conserva —incluidas operaciones pendientes, en conflicto y rechazadas, y la preparación del dispositivo— pero **la sesión no** (token solo en memoria): hay que volver a iniciar sesión **con conexión**; entonces se revalidan permisos (OFF-22/23) y se sincroniza solo. **Recargar sin conexión** abre la aplicación (5G) en «Acceso», sin mostrar la cola, y no se pierde nada. Sin sesión no se puede preparar el dispositivo ni sincronizar. Si el almacenamiento falla o se llena (tope 500 operaciones), la captura se rechaza con aviso y la cola queda consistente. Dos pestañas del **mismo** usuario sobre la misma cola no están coordinadas (usar una); usuarios distintos sí quedan aislados.
- **Límites conocidos (pendientes)**: captura tras recargar sin red **bloqueada por decisión del propietario (2026-12-24)**: exige iniciar sesión con conexión; preparación solo para editor asignado (no dueño/organizador); sin anular eventos confirmados offline; datos locales sin cifrar (no se promete); exportación solo id de partido, abreviaturas y marcador (Q-43 pendiente: sin eventos); las filas de `secuencia_sin_conexion` e `incidencia_sin_conexion` no tienen política de purga (decisión de retención del servidor pendiente).
- **Incidencia a vigilar (no resuelta)**: fallo intermitente por timeout de 30 s en `resultados5e.spec.ts:211` («el editor ve solo su partido…») observado una vez en una corrida completa; pasa aislado y en corridas repetidas (72/72, 81/81). No se alteró el límite de tiempo; revisar si reaparece.
