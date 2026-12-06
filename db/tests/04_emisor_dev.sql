-- pgTAP · 5A · Emisor de desarrollo: credenciales, bloqueo, sesión, segundo factor. TODOS los parámetros son de desarrollo.
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo) VALUES ('00000000-0000-4000-8000-0000000000e1', 'prueba.emisor@ejemplo.invalid');
INSERT INTO dev.credencial (usuario_id, hash) VALUES ('00000000-0000-4000-8000-0000000000e1', extensions.crypt('clave-ficticia-1', extensions.gen_salt('bf', 4)));

SET LOCAL ROLE app_gateway;
SELECT is((dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'clave-ficticia-1') ->> 'ok'), 'true', 'credenciales válidas');
SELECT is((dev.verificar_credenciales('PRUEBA.EMISOR@ejemplo.invalid', 'clave-ficticia-1') ->> 'ok'), 'true', 'el correo no distingue mayúsculas');
SELECT is((dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'otra') ->> 'motivo'), 'credenciales_invalidas', 'contraseña errónea');
SELECT is((dev.verificar_credenciales('nadie@ejemplo.invalid', 'clave-ficticia-1') ->> 'motivo'), 'credenciales_invalidas', 'usuario inexistente: misma respuesta');
RESET ROLE;

-- Bloqueo por intentos (parámetro configurable de desarrollo).
UPDATE dev.configuracion SET valor = '2' WHERE clave = 'intentos_max';
DELETE FROM dev.intento_login;
SET LOCAL ROLE app_gateway;
SELECT dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'mal1');
SELECT dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'mal2');
SELECT is((dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'clave-ficticia-1') ->> 'motivo'), 'intentos_excedidos', 'con intentos_max = 2 el tercer intento queda bloqueado aun con clave correcta');
RESET ROLE;
UPDATE dev.configuracion SET valor = '3' WHERE clave = 'intentos_max';
DELETE FROM dev.intento_login;
SET LOCAL ROLE app_gateway;
SELECT dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'mal1');
SELECT dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'mal2');
SELECT is((dev.verificar_credenciales('prueba.emisor@ejemplo.invalid', 'clave-ficticia-1') ->> 'ok'), 'true', 'con intentos_max = 3 la clave correcta aún entra (el límite es configurable)');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM dev.intento_login), 0, 'un acceso correcto limpia los intentos fallidos');

-- Sesiones (la pasarela no lee tablas: usa solo las funciones del emisor y del adaptador).
SET LOCAL ROLE app_gateway;
SELECT set_config('t.sid1', (dev.crear_sesion('00000000-0000-4000-8000-0000000000e1', 'aal1') ->> 'sid'), true);
SELECT is((dev.crear_sesion('00000000-0000-4000-8000-0000000000e1', 'aal1') ->> 'token_ttl_segundos')::int, 900, 'TTL de token por defecto de desarrollo = 900 s');
SELECT ok((SELECT vigente FROM app_adapter.sesion_info(current_setting('t.sid1')::uuid)), 'sesión recién creada vigente');
SELECT ok(dev.revocar_sesion(current_setting('t.sid1')::uuid), 'revocar sesión');
SELECT ok(NOT (SELECT vigente FROM app_adapter.sesion_info(current_setting('t.sid1')::uuid)), 'sesión revocada: no vigente');
SELECT ok(NOT dev.revocar_sesion(current_setting('t.sid1')::uuid), 'revocar de nuevo no hace nada');
RESET ROLE;
UPDATE dev.configuracion SET valor = '0' WHERE clave = 'sesion_ttl_segundos';
SET LOCAL ROLE app_gateway;
SELECT set_config('t.sid2', (dev.crear_sesion('00000000-0000-4000-8000-0000000000e1', 'aal1') ->> 'sid'), true);
SELECT ok(NOT (SELECT vigente FROM app_adapter.sesion_info(current_setting('t.sid2')::uuid)), 'con sesion_ttl_segundos = 0 la sesión nace vencida');
RESET ROLE;

-- Segundo factor de desarrollo (la pasarela solo ejecuta las funciones del emisor; el adaptador se consulta aparte).
SET LOCAL ROLE app_gateway;
SELECT ok(dev.iniciar_enrolamiento_totp('00000000-0000-4000-8000-0000000000e1', '\xaabbccdd'), 'iniciar enrolamiento');
RESET ROLE;
SELECT ok(NOT app_adapter.mfa_enrolado('00000000-0000-4000-8000-0000000000e1'), 'factor pendiente no cuenta como enrolado');
SET LOCAL ROLE app_gateway;
SELECT ok(NOT dev.consumir_paso_totp('00000000-0000-4000-8000-0000000000e1', 10, false), 'no se verifica un factor sin confirmar');
SELECT ok(dev.consumir_paso_totp('00000000-0000-4000-8000-0000000000e1', 10, true), 'confirmar el enrolamiento con un paso válido');
RESET ROLE;
SELECT ok(app_adapter.mfa_enrolado('00000000-0000-4000-8000-0000000000e1'), 'factor enrolado');
SET LOCAL ROLE app_gateway;
SELECT ok(NOT dev.consumir_paso_totp('00000000-0000-4000-8000-0000000000e1', 10, false), 'repetir el mismo paso se rechaza (anti-repetición)');
SELECT ok(NOT dev.consumir_paso_totp('00000000-0000-4000-8000-0000000000e1', 9, false), 'un paso anterior se rechaza');
SELECT ok(dev.consumir_paso_totp('00000000-0000-4000-8000-0000000000e1', 11, false), 'un paso posterior se acepta');
SELECT ok(NOT dev.iniciar_enrolamiento_totp('00000000-0000-4000-8000-0000000000e1', '\x11223344'), 'un factor ya enrolado no se reemplaza');
RESET ROLE;

-- Parámetros provisionales: presentes, configurables y marcados como de desarrollo.
SELECT is((SELECT count(*)::int FROM dev.configuracion WHERE clave IN ('token_ttl_segundos', 'sesion_ttl_segundos', 'intentos_max', 'bloqueo_segundos', 'totp_periodo_segundos', 'totp_digitos', 'totp_tolerancia_pasos', 'mfa_reciente_segundos')), 8, 'ocho parámetros de desarrollo configurables');
SELECT ok(NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.prosrc ~ '(900|28800|intentos_max)'), 'ninguna función de app fija valores de sesión ni de intentos');

SELECT * FROM finish();
ROLLBACK;
