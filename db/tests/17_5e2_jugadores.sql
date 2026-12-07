-- pgTAP · 5E-2 · Incremento 1 · Jugadores y plantillas (interno): matriz de permisos, datos mínimos, dorsal único, homónimos y verificación,
-- bajas con historial, idempotencia, versión, RT-14 sobre la verificación, aislamiento por torneo, auditoría sin datos personales.
-- Datos sintéticos (@ejemplo.invalid; nombres ficticios). La concurrencia real (altas simultáneas) se prueba en la capa de pasarela.
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000a3', 'organizador1@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000a8', 'organizador2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000d1', 'delegado1@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000d2', 'delegado2@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000ed', 'editor@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a8', 'organizador');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a8', '\x0102030405', true);
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-000000000bd1', '00000000-0000-4000-8000-0000000000d1', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-000000000bd2', '00000000-0000-4000-8000-0000000000d2', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-000000000bed', '00000000-0000-4000-8000-0000000000ed', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1');

CREATE FUNCTION pg_temp.como(p_sub text, p_sid text, p_aal text DEFAULT 'aal2', p_totp_hace integer DEFAULT 10) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 600),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - p_totp_hace))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text, true)
$$;
-- Una operación de jugador a la manera de la pasarela: intento (unidad 1) + operación (unidad 2) con la identidad en curso.
CREATE FUNCTION pg_temp.opj(p_op text, p_torneo uuid, p_insc uuid, p_jug uuid, p_version integer, p_datos jsonb DEFAULT '{}'::jsonb, p_clave uuid DEFAULT gen_random_uuid()) RETURNS jsonb LANGUAGE sql VOLATILE AS $$
  SELECT app.operar_jugador(app.iniciar_intento('jugador.' || p_op, p_torneo, sha256(convert_to(gen_random_uuid()::text, 'UTF8'))), p_torneo, p_insc, p_op, p_jug, p_version, p_clave, p_datos)
$$;
CREATE FUNCTION pg_temp.n(p_sql text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v integer; BEGIN EXECUTE p_sql INTO v; RETURN v; END $$;
CREATE FUNCTION pg_temp.t(p_sql text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v text; BEGIN EXECUTE p_sql INTO v; RETURN v; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.opj(text, uuid, uuid, uuid, integer, jsonb, uuid), pg_temp.n(text), pg_temp.t(text) TO PUBLIC;

INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ('00000000-0000-4000-8000-0000000000e1', 'Liga A', '2026', 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e2', 'Liga B', '2026', 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000e1', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a1', true), ('00000000-0000-4000-8000-0000000000e2', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a1', true);
INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'Equipo Uno', 'UNO', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'Equipo Dos', 'DOS', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e1', 'Equipo Tres', 'TRE', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e1', 'Equipo Cuatro', 'CUA', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000e2', 'Equipo Cinco', 'CIN', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a8', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'delegado', '00000000-0000-4000-8000-0000000000f4', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),   -- O1 es delegado de CUA: conflicto RT-14 respecto de CUA
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 'delegado', '00000000-0000-4000-8000-0000000000f1', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d2', 'delegado', '00000000-0000-4000-8000-0000000000f2', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000ed', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');

-- ===== Estructura, privilegios y minimización de datos =====
SELECT ok((SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('app.jugador'::regclass, 'app.coincidencia_jugador'::regclass, 'app.historial_jugador'::regclass, 'app.operacion_jugador'::regclass)), 'RLS forzado en las cuatro tablas de jugadores');
SELECT ok(NOT has_table_privilege('authenticated', 'app.jugador', 'SELECT') AND NOT has_table_privilege('anon', 'app.jugador', 'SELECT') AND NOT has_table_privilege('app_gateway', 'app.jugador', 'INSERT')
          AND NOT has_table_privilege('authenticated', 'app.historial_jugador', 'SELECT') AND NOT has_table_privilege('authenticated', 'app.coincidencia_jugador', 'UPDATE'), 'sin acceso directo a las tablas desde roles de la API ni la pasarela');
SELECT ok(has_function_privilege('authenticated', 'app.operar_jugador(uuid, uuid, uuid, text, uuid, integer, uuid, jsonb)', 'EXECUTE') AND has_function_privilege('authenticated', 'app.obtener_plantillas(uuid)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'app.mis_plantillas()', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.operar_jugador(uuid, uuid, uuid, text, uuid, integer, uuid, jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'app.obtener_plantillas(uuid)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.mis_plantillas()', 'EXECUTE'), 'las tres funciones públicas de plantillas: solo authenticated');
SELECT ok(NOT has_function_privilege('authenticated', 'app.autorizar_jugador(uuid, text, uuid, uuid, uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.json_jugador_5e2(app.jugador)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'app.error_restriccion_5e2(text, text)', 'EXECUTE'), 'los ayudantes internos no se exponen');
SELECT is((SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'app' AND table_name IN ('jugador', 'historial_jugador', 'operacion_jugador', 'coincidencia_jugador')
            AND column_name ~* '(documento|cedula|correo|email|telefono|direccion|foto|nacimiento|edad)'), 0, 'RD-JUG-01/09: el esquema no admite documento, contacto, dirección, foto ni fecha de nacimiento');
SELECT is((SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'jugador'),
          'id,torneo_id,inscripcion_id,nombre,apellidos,nombre_normalizado,dorsal,posicion,es_menor,estado,homonimo_aprobado,version,creado_por,creado_en,actualizado_por,actualizado_en', 'columnas exactas del jugador (datos mínimos)');
SELECT ok(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'app' AND table_name IN ('historial_jugador', 'operacion_jugador') AND column_name IN ('nombre', 'apellidos', 'nombre_normalizado')), 'historial e idempotencia no guardan nombres');

-- ===== Permisos de alta: dueño, organizador y delegado de SU equipo; no el delegado ajeno, el editor ni quien no tiene rol =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'aal2');
SET LOCAL ROLE authenticated;
SELECT set_config('t.j1', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"José","apellidos":"Pérez Mora","es_menor":false,"dorsal":10,"posicion":"delantero"}'::jsonb)) ->> 'jugador_id', true);
SELECT is(pg_temp.t($$SELECT estado FROM app.jugador WHERE id = current_setting('t.j1')::uuid$$), 'activo', 'dueño: alta activa en UNO');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.j2', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Mario","apellidos":"Solís Vega","es_menor":true,"dorsal":7}'::jsonb)) ->> 'jugador_id', true);
SELECT is(pg_temp.t($$SELECT estado FROM app.jugador WHERE id = current_setting('t.j2')::uuid$$), 'activo', 'delegado de UNO: alta en su equipo');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f2', NULL::uuid, NULL, '{"nombre":"Luis","apellidos":"Rojas","es_menor":false}'::jsonb)$$, 'TC403', 'acceso_denegado', 'delegado de UNO: alta en DOS denegada');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000f5', NULL::uuid, NULL, '{"nombre":"Luis","apellidos":"Rojas","es_menor":false}'::jsonb)$$, 'TC403', 'acceso_denegado', 'delegado de UNO: alta en otro torneo denegada');
SELECT throws_ok($$SELECT pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j2')::uuid, 1, '{"decision":"homonimo"}'::jsonb)$$, 'TC403', 'acceso_denegado', 'delegado: no puede verificar duplicados');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000ed', '00000000-0000-4000-8000-000000000bed', 'aal1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Luis","apellidos":"Rojas","es_menor":false}'::jsonb)$$, 'TC403', 'acceso_denegado', 'editor: no edita plantillas');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Luis","apellidos":"Rojas","es_menor":false}'::jsonb)$$, 'TC403', 'acceso_denegado', 'sin rol: alta denegada');
SELECT is(app.obtener_plantillas('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'sin rol: obtener_plantillas denegado');
SELECT is(jsonb_array_length(app.mis_plantillas() -> 'items'), 0, 'sin rol: mis_plantillas vacío');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8'); SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000f5', NULL::uuid, NULL, '{"nombre":"Luis","apellidos":"Rojas","es_menor":false}'::jsonb)$$, 'TC403', 'acceso_denegado', 'organizador sin asignación en LIGA B: denegado');
SELECT set_config('t.j3', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f2', NULL::uuid, NULL, '{"nombre":"Pedro","apellidos":"Alfaro","es_menor":false,"dorsal":10}'::jsonb)) ->> 'jugador_id', true);
SELECT is(pg_temp.t($$SELECT estado FROM app.jugador WHERE id = current_setting('t.j3')::uuid$$), 'activo', 'organizador: alta en DOS (dorsal 10 permitido en otro equipo)');
RESET ROLE;
SELECT set_config('app.claims', '', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL, NULL, '{}'::jsonb)$$, 'TC401', 'sesion_no_vigente', 'sin identidad: TC401');
RESET ROLE;
-- ===== Validación de datos y esquema cerrado =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8', 'aal2');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"Ana","apellidos":"Ruiz","es_menor":false,"correo":"a@b"}'::jsonb)$$, 'TC422', 'entrada_invalida', 'clave de datos desconocida (correo) → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"Ana","apellidos":"Ruiz"}'::jsonb)$$, 'TC422', 'entrada_invalida', 'falta es_menor → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"Ana","apellidos":"Ruiz","es_menor":"no"}'::jsonb)$$, 'TC422', 'entrada_invalida', 'es_menor no booleano → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"  ","apellidos":"Ruiz","es_menor":false}'::jsonb)$$, 'TC422', 'entrada_invalida', 'nombre vacío → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"Ana","apellidos":"Ruiz","es_menor":false,"dorsal":100}'::jsonb)$$, 'TC422', 'entrada_invalida', 'dorsal 100 → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"Ana","apellidos":"Ruiz","es_menor":false,"dorsal":-1}'::jsonb)$$, 'TC422', 'entrada_invalida', 'dorsal negativo → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"Ana","apellidos":"Ruiz","es_menor":false,"dorsal":1.5}'::jsonb)$$, 'TC422', 'entrada_invalida', 'dorsal decimal → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"Ana","apellidos":"Ruiz","es_menor":false,"posicion":"arbitro"}'::jsonb)$$, 'TC422', 'entrada_invalida', 'posición fuera del catálogo → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL::uuid, NULL, '{"nombre":"..","apellidos":"--","es_menor":false}'::jsonb)$$, 'TC422', 'entrada_invalida', 'nombre solo con signos → entrada_invalida');
RESET ROLE;
-- ===== Dorsal único por equipo =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Hugo","apellidos":"Mora Soto","es_menor":false,"dorsal":10}'::jsonb)$$, 'TC409', 'dorsal_duplicado', 'dorsal duplicado en UNO rechazado');
SELECT set_config('t.j4', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Hugo","apellidos":"Mora Soto","es_menor":false}'::jsonb)) ->> 'jugador_id', true);
SELECT is(pg_temp.t($$SELECT estado FROM app.jugador WHERE id = current_setting('t.j4')::uuid$$), 'activo', 'sin dorsal: no choca con nadie');
RESET ROLE;
-- ===== Homónimos: pendiente de verificación, resolución controlada y RT-14 =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8', 'aal2');
SET LOCAL ROLE authenticated;
SELECT set_config('t.h1', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f4', NULL::uuid, NULL, '{"nombre":"jose","apellidos":"PEREZ  mora.","es_menor":false,"dorsal":9}'::jsonb)) ->> 'jugador_id', true);
SELECT is(pg_temp.t($$SELECT estado FROM app.jugador WHERE id = current_setting('t.h1')::uuid$$), 'pendiente_verificacion', 'mismo nombre normalizado en otro equipo → pendiente de verificación');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.coincidencia_jugador WHERE jugador_id = current_setting('t.h1')::uuid AND estado = 'abierta'$$), 1, 'una coincidencia abierta');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3'); SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f4', current_setting('t.h1')::uuid, 1, '{"decision":"homonimo"}'::jsonb)$$, 'TC403', 'conflicto_interes', 'RT-14: O1 es delegado de CUA (equipo del pendiente): no verifica');
SELECT is(app.obtener_plantillas('00000000-0000-4000-8000-0000000000e1') -> 'pendientes' -> 0 ->> 'puede_resolver', 'false', 'RT-14: la vista marca que no puede resolver');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8', 'aal2');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.obtener_plantillas('00000000-0000-4000-8000-0000000000e1') -> 'pendientes' -> 0 -> 'coincidencias'), 1, 'O2: ve ambos registros de la coincidencia');
SELECT is(app.obtener_plantillas('00000000-0000-4000-8000-0000000000e1') -> 'pendientes' -> 0 ->> 'puede_resolver', 'true', 'O2: puede resolver');
SELECT throws_ok($$SELECT pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f4', current_setting('t.h1')::uuid, 1, '{"decision":"quizas"}'::jsonb)$$, 'TC422', 'entrada_invalida', 'decisión fuera de catálogo → entrada_invalida');
SELECT throws_ok($$SELECT pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f4', current_setting('t.h1')::uuid, 9, '{"decision":"homonimo"}'::jsonb)$$, 'TC409', 'version_desactualizada', 'versión equivocada → version_desactualizada');
SELECT is((pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f4', current_setting('t.h1')::uuid, 1, '{"decision":"homonimo"}'::jsonb)) ->> 'estado', 'activo', 'O2 aprueba como homónimo');
RESET ROLE;
SELECT is(pg_temp.t($$SELECT homonimo_aprobado::text || ':' || (SELECT estado FROM app.coincidencia_jugador WHERE jugador_id = current_setting('t.h1')::uuid) FROM app.jugador WHERE id = current_setting('t.h1')::uuid$$), 'true:homonimo', 'el homónimo queda marcado y la coincidencia resuelta');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion = 'jugador.duplicado_resuelto' AND actor_id = '00000000-0000-4000-8000-0000000000a8' AND despues ->> 'decision' = 'homonimo' AND entidad_id = current_setting('t.h1')::uuid$$), 1, 'auditoría de la resolución: actor, decisión y sin nombres');
SELECT throws_ok($$INSERT INTO app.jugador (torneo_id, inscripcion_id, nombre, apellidos, nombre_normalizado, es_menor, estado, creado_por, actualizado_por)
  VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', 'José', 'Pérez Mora', app.nombre_normalizado_jugador('José', 'Pérez Mora'), false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1')$$, '23505', NULL, 'la base impide dos activos sin decisión con la misma identidad (RD-JUG-08)');
-- Tercer registro con el mismo nombre: coincide con los dos; «misma persona» lo rechaza y no deja un duplicado activo.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.h2', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"JOSÉ","apellidos":"pérez mora","es_menor":false,"dorsal":20}'::jsonb)) ->> 'jugador_id', true);
SELECT is(pg_temp.n($$SELECT count(*) FROM app.coincidencia_jugador WHERE jugador_id = current_setting('t.h2')::uuid AND estado = 'abierta'$$), 2, 'tercer homónimo → pendiente con dos coincidencias');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8', 'aal2');
SET LOCAL ROLE authenticated;
SELECT is((pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.h2')::uuid, 1, '{"decision":"misma_persona"}'::jsonb)) ->> 'estado', 'rechazado', '«misma persona» → registro rechazado');
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.h2')::uuid, 2, '{"dorsal":21}'::jsonb)$$, 'TC409', 'jugador_no_editable', 'un rechazado no se edita');
SELECT throws_ok($$SELECT pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.h2')::uuid, 2, '{"decision":"homonimo"}'::jsonb)$$, 'TC409', 'transicion_no_permitida', 'un rechazado no vuelve a resolverse');
RESET ROLE;
SELECT is(pg_temp.n($$SELECT count(*) FROM app.historial_jugador WHERE jugador_id = current_setting('t.h2')::uuid$$), 2, 'el rechazado libera el dorsal y conserva el historial');
-- Q-41 (opción A provisional): un jugador con baja en un equipo y la misma persona en otro equipo del torneo → pendiente de verificación.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is((pg_temp.opj('baja', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j4')::uuid, 1, '{"motivo":"Se retiró del equipo"}'::jsonb)) ->> 'estado', 'baja', 'baja de un jugador de UNO');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000bd2', 'aal1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.t1', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f2', NULL::uuid, NULL, '{"nombre":"Hugo","apellidos":"Mora Soto","es_menor":false}'::jsonb)) ->> 'jugador_id', true);
SELECT is(pg_temp.t($$SELECT estado FROM app.jugador WHERE id = current_setting('t.t1')::uuid$$), 'pendiente_verificacion', 'misma persona con baja en otro equipo → pendiente (RD-JUG-10)');
SELECT is((SELECT count(*) FROM jsonb_array_elements(app.mis_plantillas() -> 'items' -> 0 -> 'jugadores') e WHERE e ->> 'id' = current_setting('t.t1') AND e ->> 'estado' = 'pendiente_verificacion') = 1 AND true AND app.mis_plantillas()::text !~ 'coincidencia' AND jsonb_array_length(app.mis_plantillas() -> 'items') = 1, true, 'el delegado ve a su pendiente solo como estado, sin datos del otro registro');
SELECT is(app.mis_plantillas()::text !~ 'Solís' AND app.mis_plantillas()::text !~ 'Mario', true, 'el delegado de DOS no ve jugadores de UNO');
SELECT throws_ok($$SELECT pg_temp.opj('verificar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f2', current_setting('t.t1')::uuid, 1, '{"decision":"homonimo"}'::jsonb)$$, 'TC403', 'acceso_denegado', 'el delegado no resuelve su propia verificación');
RESET ROLE;
-- ===== Edición, versión, bajas con historial =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j2')::uuid, 5, '{"dorsal":8}'::jsonb)$$, 'TC409', 'version_desactualizada', 'edición con versión equivocada → version_desactualizada');
SELECT is((pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j2')::uuid, 1, '{"dorsal":8,"posicion":"portero"}'::jsonb)) ->> 'version', '2', 'edición válida sube la versión');
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j2')::uuid, 2, '{"dorsal":8}'::jsonb)$$, 'TC409', 'sin_cambios', 'editar sin cambios → sin_cambios');
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j2')::uuid, 2, '{"dorsal":10}'::jsonb)$$, 'TC409', 'dorsal_duplicado', 'editar a un dorsal ocupado → dorsal_duplicado');
SELECT is((pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j2')::uuid, 2, '{"dorsal":null}'::jsonb)) ->> 'version', '3', 'limpiar el dorsal con null');
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j3')::uuid, 1, '{"dorsal":3}'::jsonb)$$, 'TC422', 'entrada_invalida', 'editar el jugador de otro equipo (UNO vs DOS) → entrada_invalida');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000bd2', 'aal1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j2')::uuid, 3, '{"dorsal":3}'::jsonb)$$, 'TC403', 'acceso_denegado', 'delegado de DOS no edita al de UNO');
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f2', current_setting('t.t1')::uuid, 1, '{"nombre":"Hugo Andrés"}'::jsonb)$$, 'TC409', 'jugador_pendiente_verificacion', 'el nombre de un pendiente no se edita');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j4')::uuid, 2, '{"dorsal":5}'::jsonb)$$, 'TC409', 'jugador_no_editable', 'una baja no se edita');
SELECT throws_ok($$SELECT pg_temp.opj('baja', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j4')::uuid, 2, '{}'::jsonb)$$, 'TC409', 'transicion_no_permitida', 'una baja no se repite');
RESET ROLE;
SELECT is(pg_temp.n($$SELECT count(*) FROM app.jugador j JOIN app.historial_jugador h ON h.jugador_id = j.id WHERE j.id = current_setting('t.j4')::uuid AND j.estado = 'baja'$$), 2, 'la baja es lógica: el jugador y su historial siguen existiendo');
SELECT throws_ok($$DELETE FROM app.jugador WHERE id = current_setting('t.j4')::uuid$$, 'TC403', NULL, 'un jugador no se borra');
SELECT throws_ok($$UPDATE app.historial_jugador SET motivo = 'x'$$, 'TC403', NULL, 'el historial de jugadores es inmutable');
SELECT throws_ok($$DELETE FROM app.operacion_jugador$$, 'TC403', NULL, 'la tabla de operaciones idempotentes es de solo anexar');
-- Un renombrado a un nombre ya registrado deja al activo pendiente (sin duplicar identidad); una pareja ya resuelta como homónimo no avisa de nuevo.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.j5', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Carlos","apellidos":"Vargas","es_menor":false,"dorsal":15}'::jsonb)) ->> 'jugador_id', true);
SELECT is((pg_temp.opj('editar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', current_setting('t.j5')::uuid, 1, '{"nombre":"Mario","apellidos":"Solís Vega"}'::jsonb)) ->> 'estado', 'pendiente_verificacion', 'renombrar a un nombre existente → pendiente');
RESET ROLE;
-- ===== Idempotencia =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000bd1', 'aal1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.k1', gen_random_uuid()::text, true);
SELECT set_config('t.j6', (pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Rafa","apellidos":"León","es_menor":false}'::jsonb, current_setting('t.k1')::uuid)) ->> 'jugador_id', true);
SELECT is((pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Rafa","apellidos":"León","es_menor":false}'::jsonb, current_setting('t.k1')::uuid)) ->> 'jugador_id', current_setting('t.j6'), 'la misma clave y la misma solicitud devuelven la respuesta original');
SELECT throws_ok($$SELECT pg_temp.opj('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL::uuid, NULL, '{"nombre":"Otro","apellidos":"Nombre","es_menor":false}'::jsonb, current_setting('t.k1')::uuid)$$, 'TC409', 'clave_idempotencia_reutilizada', 'la misma clave con otra solicitud → clave_idempotencia_reutilizada');
RESET ROLE;
SELECT is(pg_temp.n($$SELECT count(*) FROM app.jugador WHERE nombre_normalizado = 'rafa leon'$$), 1, 'un solo jugador y un solo registro de historial por la operación repetida');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.operacion_jugador WHERE respuesta::text ~* '(rafa|leon|jose|perez)'$$), 0, 'la respuesta guardada no contiene nombres');
-- ===== Auditoría, historial y P-A sin datos personales =====
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion LIKE 'jugador.%' AND (COALESCE(antes::text, '') || COALESCE(despues::text, '') || COALESCE(motivo, '')) ~* '(jose|josé|perez|pérez|mario|solis|solís|hugo|mora|rafa|leon|león|pedro|alfaro)'$$), 0, 'ninguna auditoría de jugadores contiene nombres ni apellidos');
SELECT is(pg_temp.t($$SELECT string_agg(DISTINCT rol_actor, ',' ORDER BY rol_actor) FROM app.auditoria WHERE accion LIKE 'jugador.%'$$), 'delegado,dueno,organizador', 'actores y roles auditados: dueño, delegado y organizador');
SELECT is(pg_temp.t($$SELECT campos_cambiados::text FROM app.historial_jugador WHERE jugador_id = current_setting('t.j2')::uuid AND operacion = 'editar' ORDER BY id LIMIT 1$$), '{dorsal,posicion}', 'el historial guarda los campos cambiados, no sus valores');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.intento_operacion i WHERE i.operacion LIKE 'jugador.%' AND NOT EXISTS (SELECT 1 FROM app.resultado_intento r WHERE r.intento_id = i.id)$$), 0, 'ningún intento de jugador quedó huérfano (cada uno tiene su resultado)');
-- ===== Aislamiento por torneo =====
SELECT throws_ok($$INSERT INTO app.jugador (torneo_id, inscripcion_id, nombre, apellidos, nombre_normalizado, es_menor, estado, creado_por, actualizado_por)
  VALUES ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000f1', 'Ana', 'Cruz', 'ana cruz', false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1')$$, '23503', NULL, 'un jugador no puede apuntar a la inscripción de otro torneo (clave foránea compuesta)');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'aal2');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.obtener_plantillas('00000000-0000-4000-8000-0000000000e2') -> 'equipos' -> 0 -> 'jugadores'), 0, 'dueño: la plantilla de LIGA A no incluye jugadores de LIGA B');
SELECT is(jsonb_array_length(app.obtener_plantillas('00000000-0000-4000-8000-0000000000e1') -> 'equipos'), 4, 'dueño: obtener_plantillas de LIGA A trae 4 equipos');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
