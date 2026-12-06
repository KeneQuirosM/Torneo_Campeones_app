# `dev/` — SOLO DESARROLLO

Contiene lo que **no debe existir fuera de un entorno de desarrollo local**: la pasarela, el emisor de tokens sintéticos y los scripts del entorno.
Nada de `apps/` ni de `packages/` importa este directorio (lo verifica `pnpm escanear:secretos`).

## Preparar el entorno (Claude Code Cloud, sin Docker)
```bash
pnpm install
pnpm dev:preparar        # PostgreSQL 16 + pgTAP por paquetes de la sesión, roles, base torneo_dev, migraciones y semillas sintéticas
```
Los secretos del entorno (contraseñas de los roles locales, clave de tokens, contraseñas y secretos TOTP **ficticios**) se generan al azar en `.dev/` (ignorado por Git) y nunca se versionan.

## Pruebas
```bash
pnpm typecheck && pnpm build
pnpm test:bd             # pgTAP (esquema, privilegios, RLS, identidad, eventos, falla cerrada sin dev)
pnpm test:gateway        # Vitest: tokens, sesión, segundo factor, autorregistro, eventos, guardas de entorno
pnpm test:e2e            # Playwright + axe-core sobre las vistas de 5A
pnpm escanear:secretos   # secretos en el árbol y en el bundle + frontera desarrollo/producción
```

## Fronteras
- Esquema `app`: contrato permanente. Esquema `app_adapter`: único punto donde entra la identidad (los stubs fallan cerrados). Esquema `dev`: simulación.
- Las migraciones de desarrollo viven en `db/migrations/dev` y solo las aplica `dev/scripts` con `TORNEO_ENTORNO=desarrollo`, base `torneo_dev*`/`torneo_test*` y servidor local.
- La pasarela se niega a arrancar sin `TORNEO_ENTORNO=desarrollo`, en una interfaz no local, con una base no permitida o sin la marca `dev.marca_entorno`.
- Los parámetros de sesión, intentos y segundo factor (`dev.configuracion`) son **valores de desarrollo**, configurables y sin validez en producción.
