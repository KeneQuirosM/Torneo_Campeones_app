-- pgTAP · 5D · Calendario: confirmación atómica, revalidación estructural en la base, ajustes, publicación, editores, RT-14,
-- auditoría y aislamiento entre torneos. Datos sintéticos (@ejemplo.invalid).
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a2', 'dueno2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador1@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a8', 'organizador2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a2', 'dueno'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a8', 'organizador');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a2', '\x0102030405', true),
  ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a8', '\x0102030405', true);
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2');   -- segunda sesión del mismo usuario

CREATE FUNCTION pg_temp.como(p_sub text, p_sid text, p_aal text DEFAULT 'aal2', p_totp_hace integer DEFAULT 10) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 600),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - p_totp_hace))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text, true)
$$;


INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a9', 'editor.uno@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000aa', 'editor.dos@ejemplo.invalid', 'activo');
INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 'Liga A', '2026', 1, '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000e2', 'Liga B', '2026', 2, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a1', true),
  ('00000000-0000-4000-8000-0000000000e2', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a1', true);
INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'Equipo Uno', 'UNO', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'Equipo Dos', 'DOS', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e1', 'Equipo Tres', 'TRE', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e1', 'Equipo Cuatro', 'CUA', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000e2', 'Otro Torneo', 'OTR', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1');
-- El dueño a2 (sin conflictos) gestiona Liga A. O1 (a3) es organizador de Liga A y delegado de UNO (conflicto RT-14).
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'delegado', '00000000-0000-4000-8000-0000000000f1', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a9', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000aa', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');

-- ===== Estructura y privilegios =====
SELECT ok(to_regclass('app.calendario') IS NOT NULL AND to_regclass('app.jornada') IS NOT NULL AND to_regclass('app.partido') IS NOT NULL AND to_regclass('app.asignacion_editor_partido') IS NOT NULL, 'existen las tablas del calendario');
SELECT ok((SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('app.calendario'::regclass,'app.jornada'::regclass,'app.partido'::regclass,'app.asignacion_editor_partido'::regclass)), 'RLS forzado en las cuatro tablas');
SELECT ok(NOT has_table_privilege('authenticated', 'app.partido', 'SELECT') AND NOT has_table_privilege('anon', 'app.calendario', 'SELECT') AND NOT has_table_privilege('app_gateway', 'app.jornada', 'INSERT'), 'sin acceso directo a las tablas desde roles de API');
SELECT ok(NOT has_function_privilege('anon', 'app.confirmar_calendario(uuid, uuid, boolean, text, bigint, uuid[], text, integer, jsonb, boolean, text)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'app.confirmar_calendario(uuid, uuid, boolean, text, bigint, uuid[], text, integer, jsonb, boolean, text)', 'EXECUTE'), 'confirmar_calendario: solo authenticated');

-- ===== Sin permiso: denegación sin efectos (autenticación sin rol sobre el torneo; usuario sin rol) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is(app.contexto_calendario('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'usuario sin rol: contexto denegado como valor');
SELECT is(app.obtener_calendario('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'usuario sin rol: obtener denegado como valor');
RESET ROLE;

-- ===== Dueño sin conflicto: contexto y vista previa (no persisten) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.contexto_calendario('00000000-0000-4000-8000-0000000000e1') -> 'equipos'), 4, 'contexto: 4 equipos');
SELECT is((app.contexto_calendario('00000000-0000-4000-8000-0000000000e1') -> 'conflicto' ->> 'puede_ejecutar')::boolean, true, 'contexto: el dueño no tiene conflicto');
SELECT is(app.obtener_calendario('00000000-0000-4000-8000-0000000000e1') ->> 'sin_editor', '0', 'sin calendario: nada sin editor');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.calendario), 0, 'consultar no persiste nada');

-- ===== Entradas inválidas: sin cambios parciales =====
SET LOCAL ROLE authenticated;
SELECT set_config('t.c1', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c1'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c1')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 2, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC422', 'entrada_invalida', 'vueltas distintas del torneo se rechazan');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.calendario), 0, 'rechazo: no se creó calendario');
SET LOCAL ROLE authenticated;
SELECT set_config('t.c2', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c2'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c2')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC422', 'calendario_invalido', 'faltan partidos: la base revalida la estructura');
SELECT set_config('t.c3', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c3'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c3')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"}]'::jsonb, false, NULL)$$, 'TC422', 'calendario_invalido', 'pareja repetida: rechazado');
SELECT set_config('t.c4', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c4'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c4')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC422', 'calendario_invalido', 'equipo dos veces en la misma jornada: rechazado');
SELECT set_config('t.c5', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c5'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c5')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC409', 'equipos_no_coinciden', 'orden con equipos que no son los inscritos');
SELECT set_config('t.c6', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c6'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c6')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f5']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC409', 'equipos_no_coinciden', 'equipo de otro torneo: rechazado');
SELECT set_config('t.c7', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c7'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c7')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'sorteo', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC422', 'entrada_invalida', 'sorteo exige semilla');
SELECT set_config('t.c8', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c8'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.c8')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'otro-v9', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC422', 'entrada_invalida', 'algoritmo desconocido');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.calendario), 0, 'ninguna entrada inválida dejó datos');

-- ===== Confirmación atómica =====
SET LOCAL ROLE authenticated;
SELECT set_config('t.c9', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('c9'))::text, true);

SELECT is(app.confirmar_calendario(current_setting('t.c9')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL) ->> 'ok', 'true', 'confirmar calendario válido (manual)');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.partido WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'), 6, '6 partidos persistidos');
SELECT is((SELECT count(*)::int FROM app.jornada WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'), 3, '3 jornadas persistidas');
SELECT is((SELECT estado || '/' || version FROM app.calendario WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'), 'vigente/1', 'calendario vigente v1');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'calendario.generado' AND torneo_id = '00000000-0000-4000-8000-0000000000e1'), 1, 'auditoría de la generación');
SELECT is((SELECT count(*)::int FROM app.resultado_intento WHERE intento_id = current_setting('t.c9')::uuid AND resultado = 'ejecutada'), 1, 'intento marcado como ejecutado');
SET LOCAL ROLE authenticated;
SELECT set_config('t.d1', app.iniciar_intento('calendario.confirmar', '00000000-0000-4000-8000-0000000000e1', sha256('d1'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.d1')::uuid, '00000000-0000-4000-8000-0000000000e1', false, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, NULL)$$, 'TC409', 'calendario_existente', 'no se puede confirmar dos veces: usar regenerar');
SELECT is(app.obtener_calendario('00000000-0000-4000-8000-0000000000e1') ->> 'partidos', '6', 'obtener: 6 partidos');
SELECT is(app.obtener_calendario('00000000-0000-4000-8000-0000000000e1') ->> 'sin_editor', '6', 'obtener: los 6 partidos sin editor');
RESET ROLE;
-- 5E-1 amplía el CHECK y la guarda; los estados fuera del catálogo y las transiciones no habilitadas siguen rechazados.
SELECT throws_ok($$UPDATE app.partido SET estado = 'jugado', version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'$$, 'TC409', 'transicion_no_permitida', 'un estado fuera del catálogo se rechaza por UPDATE directo (guarda de transiciones)');
SELECT ok(EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.partido'::regclass AND conname = 'partido_estado_5e' AND pg_get_constraintdef(oid) LIKE '%suspendido%'), 'el CHECK de estado de partido es el de 5E (cinco estados)');
SELECT throws_ok($$INSERT INTO app.partido (torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id) SELECT torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id FROM app.partido LIMIT 1$$, 'TC409', 'equipo_repetido_en_jornada', 'un equipo no juega dos veces en la misma jornada (disparador)');
SELECT ok(to_regclass('app.partido_pareja_vuelta_uq') IS NOT NULL, 'unicidad de pareja por vuelta declarada en la base');
SELECT ok(EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.partido'::regclass AND contype = 'f' AND confrelid = 'app.inscripcion'::regclass AND array_length(conkey, 1) = 2), 'integridad: los equipos del partido se validan por (torneo, inscripción)');

-- ===== RD-REG-02: guardas =====
SELECT is(app.calendario_generado('00000000-0000-4000-8000-0000000000e1'), true, 'calendario_generado: verdadero con calendario vigente');
SELECT is(app.torneo_iniciado('00000000-0000-4000-8000-0000000000e1'), false, 'torneo_iniciado: falso con calendario generado, jornadas publicadas y todos los partidos programados (calendario generado ≠ publicado ≠ iniciado)');
SELECT is(app.torneo_iniciado('00000000-0000-4000-8000-0000000000e2'), false, 'torneo_iniciado: falso sin calendario');

-- ===== Ajustes manuales =====
SELECT set_config('t.p1', (SELECT id::text FROM app.partido WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND local_id = '00000000-0000-4000-8000-0000000000f2' AND visitante_id = '00000000-0000-4000-8000-0000000000f4'), true);
SELECT set_config('t.p2', (SELECT id::text FROM app.partido WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND local_id = '00000000-0000-4000-8000-0000000000f3' AND visitante_id = '00000000-0000-4000-8000-0000000000f4'), true);
SET LOCAL ROLE authenticated;
SELECT set_config('t.a1', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('a1'))::text, true);

SELECT is(app.ajustar_partido(current_setting('t.a1')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, 1, '{"fecha":"2026-03-01","hora":"15:00","sede":"Estadio Uno"}'::jsonb, false) ->> 'ok', 'true', 'ajuste de fecha, hora y sede');
SELECT set_config('t.a2', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('a2'))::text, true);

SELECT throws_ok($$SELECT app.ajustar_partido(current_setting('t.a2')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p2')::uuid, 1, '{"fecha":"2026-03-01","hora":"15:00","sede":"Estadio Uno"}'::jsonb, false)$$, 'TC409', 'advertencias_sin_confirmar', 'misma sede y hora que otro partido: advertencia exige confirmar');
SELECT set_config('t.a3', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('a3'))::text, true);

SELECT is(app.ajustar_partido(current_setting('t.a3')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p2')::uuid, 1, '{"fecha":"2026-03-01","hora":"15:00","sede":"Estadio Uno"}'::jsonb, true) ->> 'ok', 'true', 'con confirmación se aplica');
SELECT set_config('t.a4', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('a4'))::text, true);

SELECT throws_ok($$SELECT app.ajustar_partido(current_setting('t.a4')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, 1, '{"sede":"X"}'::jsonb, false)$$, 'TC409', 'version_desactualizada', 'control de versión optimista');
SELECT set_config('t.a5', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('a5'))::text, true);

SELECT throws_ok($$SELECT app.ajustar_partido(current_setting('t.a5')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, 2, '{"jornada":99}'::jsonb, false)$$, 'TC409', 'jornada_inexistente', 'jornada inexistente');
SELECT set_config('t.a6', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('a6'))::text, true);

SELECT throws_ok($$SELECT app.ajustar_partido(current_setting('t.a6')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, 2, '{"estado":"jugado"}'::jsonb, false)$$, 'TC422', 'entrada_invalida', 'claves no permitidas se rechazan');
SELECT set_config('t.a7', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('a7'))::text, true);

SELECT is(app.ajustar_partido(current_setting('t.a7')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, 2, '{"intercambiar_localia":true}'::jsonb, true) ->> 'ok', 'true', 'intercambio de localía');
RESET ROLE;
SELECT is((SELECT modificado_manualmente FROM app.calendario WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND estado = 'vigente'), true, 'el calendario queda marcado como modificado manualmente');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'partido.ajustado' AND torneo_id = '00000000-0000-4000-8000-0000000000e1'), 3, 'cada ajuste quedó auditado (3)');
SELECT is((SELECT (antes -> 'local' ->> 'id') = '00000000-0000-4000-8000-0000000000f2' AND (despues -> 'local' ->> 'id') = '00000000-0000-4000-8000-0000000000f4' FROM app.auditoria WHERE accion = 'partido.ajustado' ORDER BY id DESC LIMIT 1), true, 'auditoría con valores antes y después');

-- ===== Publicación por jornada =====
SELECT set_config('t.j1', (SELECT id::text FROM app.jornada WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND numero = 1), true);
SET LOCAL ROLE authenticated;
SELECT is(app.publicar_jornada(current_setting('t.j1')::uuid, true, NULL) -> 'jornada' ->> 'estado', 'publicada', 'publicar jornada 1');
SELECT throws_ok($$SELECT app.publicar_jornada(current_setting('t.j1')::uuid, true, NULL)$$, 'TC409', 'estado_sin_cambio', 'publicar dos veces: sin cambio');
SELECT throws_ok($$SELECT app.publicar_jornada(current_setting('t.j1')::uuid, false, NULL)$$, 'TC422', 'entrada_invalida', 'despublicar exige motivo');
SELECT is(app.publicar_jornada(current_setting('t.j1')::uuid, false, 'corrección de sede') -> 'jornada' ->> 'estado', 'borrador', 'despublicar con motivo');
SELECT is(app.publicar_jornada('00000000-0000-4000-8000-00000000dead', true, NULL) ->> 'ok', 'false', 'jornada inexistente: denegación genérica como valor');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion IN ('jornada.publicada','jornada.despublicada') AND torneo_id = '00000000-0000-4000-8000-0000000000e1'), 2, 'publicación y despublicación auditadas');

-- ===== Editores =====
SET LOCAL ROLE authenticated;
SELECT set_config('t.e1', app.iniciar_intento('editor.asignar', '00000000-0000-4000-8000-0000000000e1', sha256('e1'))::text, true);

SELECT is(app.asignar_editor(current_setting('t.e1')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, '00000000-0000-4000-8000-0000000000a9') -> 'asignacion' ->> 'reasignada', 'false', 'asignar editor');
SELECT set_config('t.e2', app.iniciar_intento('editor.asignar', '00000000-0000-4000-8000-0000000000e1', sha256('e2'))::text, true);

SELECT is(app.asignar_editor(current_setting('t.e2')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, '00000000-0000-4000-8000-0000000000aa') -> 'asignacion' ->> 'reasignada', 'true', 'reasignación atómica');
SELECT set_config('t.e3', app.iniciar_intento('editor.asignar', '00000000-0000-4000-8000-0000000000e1', sha256('e3'))::text, true);

SELECT throws_ok($$SELECT app.asignar_editor(current_setting('t.e3')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, '00000000-0000-4000-8000-0000000000a1')$$, 'TC409', 'editor_invalido', 'solo editores vigentes del torneo');
SELECT set_config('t.e4', app.iniciar_intento('editor.asignar', '00000000-0000-4000-8000-0000000000e1', sha256('e4'))::text, true);

SELECT throws_ok($$SELECT app.asignar_editor(current_setting('t.e4')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, '00000000-0000-4000-8000-0000000000a2')$$, 'TC409', 'autoasignacion_no_permitida', 'el actor no se asigna a sí mismo');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.asignacion_editor_partido WHERE partido_id = current_setting('t.p1')::uuid AND estado = 'activa'), 1, 'exactamente un editor activo por partido');
SELECT is((SELECT count(*)::int FROM app.asignacion_editor_partido WHERE partido_id = current_setting('t.p1')::uuid), 2, 'el historial conserva la asignación retirada');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_calendario('00000000-0000-4000-8000-0000000000e1') ->> 'sin_editor', '5', 'indicador: 5 partidos sin editor');
SELECT set_config('t.e5', app.iniciar_intento('editor.quitar', '00000000-0000-4000-8000-0000000000e1', sha256('e5'))::text, true);

SELECT is(app.quitar_editor(current_setting('t.e5')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, 'cambio de plan') ->> 'ok', 'true', 'quitar editor con motivo');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion IN ('editor.asignado','editor.desasignado') AND torneo_id = '00000000-0000-4000-8000-0000000000e1'), 3, 'asignaciones auditadas');

-- ===== RT-14: O1 (delegado de UNO) =====
SELECT set_config('t.p3', (SELECT id::text FROM app.partido WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND local_id = '00000000-0000-4000-8000-0000000000f1' AND visitante_id = '00000000-0000-4000-8000-0000000000f2'), true);
SELECT set_config('t.p4', (SELECT id::text FROM app.partido WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND local_id = '00000000-0000-4000-8000-0000000000f3' AND visitante_id = '00000000-0000-4000-8000-0000000000f4'), true);
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT is((app.obtener_calendario('00000000-0000-4000-8000-0000000000e1') -> 'conflicto' ->> 'puede_ejecutar')::boolean, false, 'O1 consulta: ve que no puede ejecutar');
SELECT is(jsonb_array_length(app.previsualizar_ajuste('00000000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, '{"sede":"Z"}'::jsonb) -> 'advertencias') >= 0, true, 'O1 puede previsualizar un ajuste (no restringido)');
SELECT is(app.publicar_jornada(current_setting('t.j1')::uuid, true, NULL) -> 'jornada' ->> 'estado', 'publicada', 'O1 puede publicar (A-8: la publicación no se restringe)');
SELECT set_config('t.r1', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('r1'))::text, true);

SELECT throws_ok($$SELECT app.ajustar_partido(current_setting('t.r1')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p3')::uuid, 1, '{"sede":"Sede R"}'::jsonb, false)$$, 'TC403', 'conflicto_interes', 'O1 no ajusta un partido de UNO (RT-14)');
SELECT set_config('t.r2', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('r2'))::text, true);

SELECT is(app.ajustar_partido(current_setting('t.r2')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p4')::uuid, 2, '{"sede":"Sede R"}'::jsonb, true) ->> 'ok', 'true', 'O1 sí ajusta un partido sin su equipo (alcance por efecto)');
SELECT set_config('t.r3', app.iniciar_intento('calendario.regenerar', '00000000-0000-4000-8000-0000000000e1', sha256('r3'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.r3')::uuid, '00000000-0000-4000-8000-0000000000e1', true, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, true, 'prueba')$$, 'TC403', 'conflicto_interes', 'O1 no regenera: afecta a todos los equipos');
SELECT set_config('t.r4', app.iniciar_intento('editor.asignar', '00000000-0000-4000-8000-0000000000e1', sha256('r4'))::text, true);

SELECT throws_ok($$SELECT app.asignar_editor(current_setting('t.r4')::uuid, '00000000-0000-4000-8000-0000000000e1', current_setting('t.p3')::uuid, '00000000-0000-4000-8000-0000000000a9')$$, 'TC403', 'conflicto_interes', 'O1 no asigna editor en un partido de UNO');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.partido WHERE id = current_setting('t.p3')::uuid AND sede IS NULL AND version = 1), 1, 'denegación RT-14: el partido no cambió');
SELECT is((SELECT count(*)::int FROM app.calendario WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'), 1, 'denegación RT-14: sin calendario nuevo ni archivado');

-- ===== Regeneración con consecuencias =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT set_config('t.g1', app.iniciar_intento('calendario.regenerar', '00000000-0000-4000-8000-0000000000e1', sha256('g1'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.g1')::uuid, '00000000-0000-4000-8000-0000000000e1', true, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, false, 'rehacer')$$, 'TC409', 'consecuencias_sin_aceptar', 'regenerar con consecuencias exige aceptarlas');
SELECT set_config('t.g2', app.iniciar_intento('calendario.regenerar', '00000000-0000-4000-8000-0000000000e1', sha256('g2'))::text, true);

SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.g2')::uuid, '00000000-0000-4000-8000-0000000000e1', true, 'manual', NULL, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, true, NULL)$$, 'TC422', 'entrada_invalida', 'regenerar exige motivo');
SELECT set_config('t.g3', app.iniciar_intento('calendario.regenerar', '00000000-0000-4000-8000-0000000000e1', sha256('g3'))::text, true);

SELECT is(app.confirmar_calendario(current_setting('t.g3')::uuid, '00000000-0000-4000-8000-0000000000e1', true, 'sorteo', 4242, ARRAY['00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f4']::uuid[], 'circulo-v1', 1, '[{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f2"},{"jornada":1,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f1"},{"jornada":2,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f2","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f1","visitante":"00000000-0000-4000-8000-0000000000f4"},{"jornada":3,"vuelta":1,"local":"00000000-0000-4000-8000-0000000000f3","visitante":"00000000-0000-4000-8000-0000000000f2"}]'::jsonb, true, 'rehacer') ->> 'ok', 'true', 'regenerar aceptando las consecuencias');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.calendario WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND estado = 'vigente'), 1, 'un solo calendario vigente');
SELECT is((SELECT count(*)::int FROM app.calendario WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND estado = 'archivado'), 1, 'el anterior quedó archivado');
SELECT is((SELECT semilla FROM app.calendario WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND estado = 'vigente'), 4242::bigint, 'la semilla del sorteo quedó registrada');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'calendario.regenerado' AND torneo_id = '00000000-0000-4000-8000-0000000000e1'), 1, 'regeneración auditada');
SELECT is((SELECT count(*)::int FROM app.asignacion_editor_partido a JOIN app.partido p ON p.id = a.partido_id JOIN app.calendario c ON c.id = p.calendario_id WHERE c.estado = 'vigente'), 0, 'el calendario nuevo no hereda editores');

-- ===== Aislamiento entre torneos y rol sin permiso sobre otro torneo =====
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_calendario('00000000-0000-4000-8000-0000000000e2') ->> 'calendario', NULL, 'el dueño ve el torneo B sin calendario (sin fuga de datos de A)');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_calendario('00000000-0000-4000-8000-0000000000e2') ->> 'ok', 'false', 'O1 (organizador solo de A) no accede a B');
RESET ROLE;

-- ===== RD-REG-02 confirmada: el inicio es un hecho histórico IRREVERSIBLE (simulación de la transición que activará 5E) =====
SELECT ok(to_regclass('app.inicio_torneo') IS NOT NULL AND (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'app.inicio_torneo'::regclass), 'existe app.inicio_torneo con RLS forzado');
SELECT ok(NOT has_table_privilege('authenticated', 'app.inicio_torneo', 'SELECT') AND NOT has_table_privilege('app_gateway', 'app.inicio_torneo', 'INSERT'), 'ningún rol de API accede directamente a inicio_torneo');
SELECT is(app.torneo_iniciado('00000000-0000-4000-8000-0000000000e1'), false, 'antes de la transición: torneo no iniciado');
-- 5D no permite transiciones (CHECK y guarda de columnas); aquí, solo dentro de esta transacción, se levantan para probar el registro que usará 5E.
ALTER TABLE app.partido DROP CONSTRAINT partido_estado_5e, DROP CONSTRAINT partido_resultado_5e;
ALTER TABLE app.partido DISABLE TRIGGER partido_antes_actualizar;
SELECT set_config('t.pi', (SELECT p.id::text FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id WHERE c.torneo_id = '00000000-0000-4000-8000-0000000000e1' AND c.estado = 'vigente' ORDER BY p.id LIMIT 1), true);
UPDATE app.partido SET estado = 'en_juego' WHERE id = current_setting('t.pi')::uuid;
SELECT is((SELECT count(*)::int FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND partido_id = current_setting('t.pi')::uuid AND estado_nuevo = 'en_juego'), 1, 'la primera salida de «programado» registra el inicio');
SELECT is(app.torneo_iniciado('00000000-0000-4000-8000-0000000000e1'), true, 'torneo iniciado tras la transición');
-- Corrección posterior del estado del partido: el inicio NO se revierte.
UPDATE app.partido SET estado = 'programado' WHERE id = current_setting('t.pi')::uuid;
SELECT is(app.torneo_iniciado('00000000-0000-4000-8000-0000000000e1'), true, 'tras volver el partido a «programado» el torneo sigue iniciado (irreversible)');
UPDATE app.partido SET estado = 'wo' WHERE id = (SELECT id FROM app.partido WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND id <> current_setting('t.pi')::uuid AND calendario_id = (SELECT calendario_id FROM app.partido WHERE id = current_setting('t.pi')::uuid) LIMIT 1);
SELECT is((SELECT count(*)::int FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'), 1, 'un segundo partido no crea otro inicio: el primero es el hecho histórico');
SELECT is((SELECT partido_id::text FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'), current_setting('t.pi'), 'se conserva el primer partido que inició el torneo');
UPDATE app.partido SET estado = 'programado' WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1';
SELECT throws_ok($$UPDATE app.inicio_torneo SET iniciado_en = now()$$, 'TC403', NULL, 'inicio_torneo: sin UPDATE');
SELECT throws_ok($$DELETE FROM app.inicio_torneo$$, 'TC403', NULL, 'inicio_torneo: sin DELETE');
SELECT throws_ok($$TRUNCATE app.inicio_torneo$$, 'TC403', NULL, 'inicio_torneo: sin TRUNCATE');
SELECT is((SELECT (app.consecuencias_regeneracion_5d('00000000-0000-4000-8000-0000000000e1') ->> 'todos_programados')::boolean), false, 'con inicio histórico no se considera «todos programados» aunque los estados se hayan corregido');
SELECT set_config('t.pj', (SELECT jsonb_agg(jsonb_build_object('jornada', j.numero, 'vuelta', p.vuelta, 'local', p.local_id, 'visitante', p.visitante_id))::text FROM app.partido p JOIN app.jornada j ON j.id = p.jornada_id JOIN app.calendario c ON c.id = p.calendario_id WHERE c.torneo_id = '00000000-0000-4000-8000-0000000000e1' AND c.estado = 'vigente'), true);
SELECT set_config('t.po', (SELECT array_to_string(orden, ',') FROM app.calendario WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND estado = 'vigente'), true);
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT set_config('t.rz', app.iniciar_intento('calendario.regenerar', '00000000-0000-4000-8000-0000000000e1', sha256('rz'))::text, true);
SELECT throws_ok($$SELECT app.confirmar_calendario(current_setting('t.rz')::uuid, '00000000-0000-4000-8000-0000000000e1', true, 'manual', NULL, string_to_array(current_setting('t.po'), ',')::uuid[], 'circulo-v1', 1, current_setting('t.pj')::jsonb, true, 'rehacer')$$, 'TC409', 'regeneracion_bloqueada', 'tras el inicio la regeneración queda bloqueada aunque los estados vuelvan a «programado»');
RESET ROLE;
ALTER TABLE app.partido ENABLE TRIGGER partido_antes_actualizar;

SELECT * FROM finish();
ROLLBACK;
