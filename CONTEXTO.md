# CONTEXTO — Torneo de Campeones

> Archivo de arranque rápido. Resume el estado actual y enlaza a la documentación; no la duplica. **Actualizarlo cuando cambie el estado del producto.**
> Última actualización: 2026-12-12.

## 1. Objetivo y alcance del MVP
PWA en español (Costa Rica) para gestionar torneos de fútbol de liga: torneos y reglamento, equipos/inscripciones, calendario, resultados y eventos, tabla y vistas públicas, uso con red débil. Hoy **solo desarrollo con datos sintéticos** (`*@ejemplo.invalid`); sin usuarios reales ni producción.
Detalle: [`docs/torneo-campeones/01-requisitos.md`](docs/torneo-campeones/01-requisitos.md) · [`00-descubrimiento.md`](docs/torneo-campeones/00-descubrimiento.md) · [`03-ux-ui.md`](docs/torneo-campeones/03-ux-ui.md).

## 2. Arquitectura actual
- Monorepo pnpm, TypeScript: `apps/web` (Vite + Preact), `packages/{client,domain,ui}`, `dev/gateway` (pasarela HTTP de desarrollo), `db/` (migraciones y pgTAP), `e2e/` (Playwright). `prototipo/` es histórico: no tocar.
- Acceso a datos **solo por la pasarela** (`app_gateway`, claims en `app.claims`, `SET LOCAL ROLE authenticated`). La autorización vive en PostgreSQL: funciones `SECURITY DEFINER` (`search_path=pg_catalog`), RLS forzada, lista de EXECUTE explícita, historiales solo anexados.
- Errores `TC401/403/409/422/501`; 409 por versión devuelve `version_vigente`. Escrituras con versión + idempotencia (usuario, clave) y bloqueo por partido.
- Operaciones sensibles (RT-14): auditoría independiente de intentos P-A (`iniciar_intento` → operación → `cerrar_intento` en la pasarela).
- Autenticación/segundo factor/correo **simulados** (adaptador de desarrollo). Diseño: [`02-arquitectura-adr.md`](docs/torneo-campeones/02-arquitectura-adr.md), [`04-diseno-tecnico.md`](docs/torneo-campeones/04-diseno-tecnico.md) (§17–22 = 5A–5E).

## 3. Estado de módulos (migraciones 001–017)
| Módulo | Estado | Contenido |
|---|---|---|
| 5A | Aceptado en desarrollo | Base, sesión, perfil, `acceso_panel` |
| 5B | Aceptado en desarrollo | Torneos, reglamento, equipos/inscripciones, organizadores |
| 5C | Aceptado en desarrollo | Roles, invitaciones, accesos |
| 5D | Aceptado en desarrollo | Calendario de liga, inicio irreversible del torneo |
| 5E-1 | Aceptado en desarrollo | Resultados en línea: iniciar/marcador/suspender/finalizar/W.O./corregir, historial |
| 5F público mínimo | En desarrollo (rama `claude/5f-publico-minimo`, sin integrar) | Publicar/despublicar torneo (migración 019; solo `borrador`↔`publicado`), consulta pública SIN sesión de lista, torneo, calendario/resultados y clasificación (solo jornadas publicadas y resultados oficiales; lista blanca; `anon`); enlace `#/publico/<id>` |
| 5F-lite | Integrado en `main` en desarrollo (código funcional `895316e`, 2026-12-12) | Clasificación calculada en BD desde marcadores oficiales (migración 018): PJ/G/E/P/GF/GC/DG/Pts, desempates configurables, W.O. simple y doble, avance por jornada, filtro «hasta jornada»; vista «Clasificación» (solo dueño/organizador) |
| 5E-2 | Aceptado en desarrollo | Jugadores y plantillas (homónimos, dorsales, bajas), eventos (gol, autogol, tarjetas), conciliación, corrección atómica |
| 5E-3 | **No iniciado** | Sincronización sin conexión |
| 5F / 5G | No iniciados | Tabla y calendario públicos / PWA, red débil, piloto |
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
pnpm test:bd                 # pgTAP (recrea la base y aplica 001→019)
pnpm test:gateway            # Vitest (filtro opcional: pnpm test:gateway <nombre>)
pnpm test:e2e                # Playwright (E2E_CAPTURAS=1 regenera capturas; restaurar las ajenas con git checkout)
pnpm escanear:secretos
git diff --check
```
Referencia estable (con 5F público): pgTAP 1225/0 · Vitest 194/194 · Playwright 72/72. Un inicio de sesión TOTP por usuario cada 30 s: usar usuarios distintos por archivo de prueba (`sembrar.ts`).

## 7. Trabajo pendiente priorizado
1. **Completar el circuito deportivo del MVP** (bloque siguiente, ver §8).
2. Tabla de posiciones y calendario/resultados públicos (5F), respetando Q-20/PRV-02..06.
3. Estadísticas (goleadores, tarjetas): requiere aprobar el contrato de estadísticas.
4. 5E-3 (sin conexión) y PWA/red débil (5G).
5. Contratos de clasificación (revisados contra `01-requisitos.md`): **aprobados** puntos 3/1/0, W.O. 3-0 y doble W.O. 0 pts, orden por defecto, posición compartida (RD-TAB-02/04/08/10/11); **provisionales** (no son reglas definitivas): Q-27 (directo = mini-tabla pts/DG/GF recalculada, opción A recomendada, a confirmar con el reglamento real), Q-29 (`suspendido` no cuenta; suspendido→finalizado no habilitado), permisos de lectura (solo dueño y organizador asignado; editor/delegado no ven la tabla interna: matriz §fila 31; la lectura de tablas publicadas por todos los roles pertenece a 5F público). Pendientes de producto (clasificación): Q-22/RD-TAB-09 resolución manual (no habilitada), Q-27 enfrentamiento directo (provisional), Q-29 efecto de «suspendido», contrato de cierre de jornada/torneo (sin contrato aprobado: no implementado), zonas/indicadores, exposición pública (5F; Q-20/PRV), contrato de estadísticas/goleadores. Otros:  Q-31 (cierre de plantilla), Q-41, Q-42/anonimización, RF-ACC-17.
6. Puerta de producción: autenticación real, accesibilidad manual, seguridad de despliegue.

## 8. Bloque actual y siguiente acción
- **Bloque actual:** 5F público mínimo implementado en la rama `claude/5f-publico-minimo` (desde `main` `0fcd77b`), pendiente de aprobación e integración. Visibilidad §9.6: torneo `publicado` + jornada `publicada` + resultado oficial; borrador e inexistente dan el mismo 404; el marcador de un partido en juego no se publica. Q-27 y Q-29 siguen provisionales y se avisan en la vista pública. Sin estados `en curso`/`finalizado`/`archivado` (Q-40), sin goleadores/tarjetas/plantillas públicas (Q-20/PRV), sin QR, sin «última versión sin conexión» (RF-PUB-06), sin aviso de privacidad (RF-PUB-08, texto jurídico pendiente). Siguiente recomendado: decidir Q-20/PRV-02 (plantillas y goleadores públicos) y Q-40, o 5E-3.
- **Siguiente acción recomendada:** *completar el circuito deportivo del MVP*: tabla de posiciones calculada desde marcadores oficiales (criterios de desempate del reglamento, W.O. incluido), cierre de jornada/torneo y vistas de consulta por rol, con pruebas y capturas. Decidir autónomamente lo rutinario; consultar solo lo sustancial (p. ej. exposición pública).

## 9. Metodología de trabajo (permanente)
Reutilizar lo existente · entregas funcionales y demostrables · agrupar tareas relacionadas · sin auditorías repetitivas · decisiones técnicas rutinarias autónomas dentro del alcance · aprobación solo para negocio, seguridad, arquitectura, costos o producción · pruebas y regresión siempre, sin debilitarlas · documentación mínima suficiente · backlog para lo no indispensable · sin nuevas fases extensas de planificación.
**Informes breves:** (1) qué funciona, (2) qué cambió, (3) pruebas, (4) commit y rama, (5) bloqueos y siguiente bloque.
