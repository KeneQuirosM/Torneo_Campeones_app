-- pgTAP · 5A · Rechazo del autorregistro y eventos mínimos de seguridad sin secretos.
BEGIN;
SELECT no_plan();

SELECT is((SELECT count(*)::int FROM app.usuario), 0, 'base sin usuarios al inicio de la prueba');

-- Autorregistro: SIEMPRE rechazado, como anónimo y como autenticado; no crea cuentas.
SET LOCAL ROLE anon;
SELECT is((app.registrar_cuenta('nueva.persona@ejemplo.invalid', 'una-contrasena-ficticia') ->> 'codigo'), 'registro_no_permitido', 'anon: registrar_cuenta rechaza');
SELECT is((app.registrar_cuenta('otra@ejemplo.invalid', 'x') ->> 'rechazado'), 'true', 'anon: rechazado = true');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.usuario), 0, 'el autorregistro no crea usuarios');
SELECT is((SELECT count(*)::int FROM app.rol_usuario), 0, 'ni roles');

INSERT INTO app.usuario (id, correo) VALUES ('00000000-0000-4000-8000-0000000000c1', 'autenticado@ejemplo.invalid');
INSERT INTO dev.sesion (sid, usuario_id, expira_en, aal) VALUES ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000c1', now() + interval '1 hour', 'aal1');
SELECT set_config('app.claims', jsonb_build_object('sub', '00000000-0000-4000-8000-0000000000c1', 'sid', '00000000-0000-4000-8000-0000000000d1', 'aal', 'aal1', 'amr', '[]'::jsonb)::text, true);
SET LOCAL ROLE authenticated;
SELECT is((app.registrar_cuenta('x@ejemplo.invalid', 'y') ->> 'codigo'), 'registro_no_permitido', 'authenticated: registrar_cuenta rechaza');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.usuario), 1, 'sigue habiendo un solo usuario (el sembrado por la prueba)');

-- Eventos de seguridad.
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'registro.rechazado'), 3, 'cada intento de autorregistro deja un evento');
SELECT is((SELECT count(DISTINCT detalle::text)::int FROM app.evento_seguridad WHERE tipo = 'registro.rechazado'), 1, 'el detalle es siempre el mismo');
SELECT is((SELECT detalle::text FROM app.evento_seguridad WHERE tipo = 'registro.rechazado' LIMIT 1), '{"motivo": "registro_cerrado"}', 'sin correo ni contraseña en el evento');
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'registro.rechazado' AND (usuario_id IS NOT NULL OR sid IS NOT NULL)), 0, 'el evento de registro no asocia identidad');

-- Lista blanca de detalle: no se pueden registrar secretos.
SELECT throws_ok($$SELECT app.registrar_evento('autenticacion.fallida', NULL, NULL, 'fallo', '{"contrasena":"x"}')$$, 'TC422', 'detalle_clave_no_permitida', 'clave «contrasena» rechazada');
SELECT throws_ok($$SELECT app.registrar_evento('autenticacion.fallida', NULL, NULL, 'fallo', '{"token":"abc"}')$$, 'TC422', 'detalle_clave_no_permitida', 'clave «token» rechazada');
SELECT throws_ok($$SELECT app.registrar_evento('mfa.fallido', NULL, NULL, 'fallo', '{"codigo":"123456"}')$$, 'TC422', 'detalle_clave_no_permitida', 'clave «codigo» rechazada');
SELECT throws_ok($$SELECT app.registrar_evento('mfa.fallido', NULL, NULL, 'fallo', '{"motivo":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}')$$, 'TC422', 'detalle_valor_no_permitido', 'valor largo (posible token) rechazado');
SELECT throws_ok($$SELECT app.registrar_evento('mfa.fallido', NULL, NULL, 'fallo', '{"motivo":123456}')$$, 'TC422', 'detalle_valor_no_permitido', 'valor no textual rechazado');
SELECT throws_ok($$SELECT app.registrar_evento('mfa.fallido', NULL, NULL, 'fallo', '[]')$$, 'TC422', 'detalle_invalido', 'detalle no objeto rechazado');
SELECT throws_ok($$SELECT app.registrar_evento('inventado', NULL, NULL, 'fallo', '{}')$$, 'TC422', 'tipo_evento_no_activo', 'tipo inexistente rechazado');
SELECT lives_ok($$SELECT app.registrar_evento('mfa.fallido', NULL, NULL, 'fallo', '{"motivo":"codigo_invalido"}')$$, 'evento válido aceptado');

-- Todas las claves almacenadas pertenecen a la lista blanca.
SELECT is((SELECT count(*)::int FROM app.evento_seguridad e, jsonb_object_keys(e.detalle) k WHERE k NOT IN ('motivo', 'metodo', 'origen', 'codigo_error')), 0, 'solo claves de la lista blanca');
-- anon/authenticated no pueden registrar eventos directamente.
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.registrar_evento('acceso.denegado', NULL, NULL, 'denegado', '{}')$$, '42501', NULL, 'authenticated no ejecuta registrar_evento');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT app.registrar_evento('acceso.denegado', NULL, NULL, 'denegado', '{}')$$, '42501', NULL, 'anon no ejecuta registrar_evento');
RESET ROLE;
-- La pasarela sí puede registrar (único camino).
SET LOCAL ROLE app_gateway;
SELECT lives_ok($$SELECT app.registrar_evento('sesion.rechazada', NULL, NULL, 'denegado', '{"motivo":"firma"}')$$, 'app_gateway registra eventos de rechazo de token');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
