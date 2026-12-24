-- pgTAP · 5B (hito 1) · Asignación de organizadores, autoasignación, fuente única de autorización y aislamiento entre torneos.
BEGIN;
SELECT no_plan();

-- Identidades sintéticas: dueño (D), organizadores O1/O2/O3, editor E, delegado L y usuario sin rol S.
INSERT INTO app.usuario (id, correo) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a3', 'org1@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'org2@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a8', 'org3@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a4', 'editor@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a2', 'organizador'), ('00000000-0000-4000-8000-0000000000a8', 'organizador'),
  ('00000000-0000-4000-8000-0000000000a4', 'editor'), ('00000000-0000-4000-8000-0000000000a5', 'delegado');
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000a4', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000a5', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', now(), 'aal2');   -- revocada
CREATE FUNCTION pg_temp.como(p_sub text, p_sid text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss','torneo-dev-emisor','aud','torneo-app','sub',p_sub,'sid',p_sid,'aal','aal2','amr','[]'::jsonb)::text, true)
$$;
CREATE FUNCTION pg_temp.torneo(p_id uuid, p_nombre text, p_creador uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES (p_id, p_nombre, '2026', 1, p_creador);
  INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente)
  VALUES (p_id, 1, ARRAY['puntos','resolucion_manual'], 'reglamento inicial', p_creador, true);
END $$;

-- Seis torneos. T1 lo crea O1 (asignación por creación); T2..T6 los crea el dueño.
SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000e1', 'Torneo 1', '00000000-0000-4000-8000-0000000000a3');
SELECT pg_temp.torneo(('00000000-0000-4000-8000-0000000000e' || g)::uuid, 'Torneo ' || g, '00000000-0000-4000-8000-0000000000a1') FROM generate_series(2, 6) g;

-- ===== Alta por creación (organizador que crea el torneo, en la misma transacción) =====
SELECT lives_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'creacion', '00000000-0000-4000-8000-0000000000a3', 'creación del torneo')$$, 'el organizador que crea el torneo queda asignado');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a2', 'organizador', 'creacion', '00000000-0000-4000-8000-0000000000a2', 'intento')$$, 'TC403', 'autoasignacion_no_permitida', 'otro organizador no puede asignarse a un torneo que no creó');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'creacion', '00000000-0000-4000-8000-0000000000a3', 'intento')$$, 'TC403', 'autoasignacion_no_permitida', 'el creador de T1 no puede asignarse a T2 (torneo ajeno)');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'creacion', '00000000-0000-4000-8000-0000000000a3', 'repetida')$$, 'TC403', 'autoasignacion_no_permitida', 'la asignación por creación no se repite');
-- Un torneo creado en otra transacción (txid distinto) ya no admite asignación «por creación», ni siquiera del propio creador.
INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por, txid_creacion) VALUES ('00000000-0000-4000-8000-0000000000e9', 'Torneo antiguo', '2026', 1, '00000000-0000-4000-8000-0000000000a3', '1'::xid8);
INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000e9', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a3', true);
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e9', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'creacion', '00000000-0000-4000-8000-0000000000a3', 'tardía')$$, 'TC403', 'autoasignacion_no_permitida', 'creado en otra transacción: ni el creador puede autoasignarse después (D-3)');

-- ===== Alta por el dueño =====
SELECT lives_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'designación del dueño')$$, 'el dueño asigna a O1 en T2');
SELECT lives_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000a2', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'designación del dueño')$$, 'el dueño asigna a O2 en T3');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000a8', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a3', 'un organizador designa')$$, 'TC403', 'concesion_sin_autoridad', 'un organizador no designa a otros organizadores (5C: solo editor/delegado en sus torneos)');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000a4', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'editor')$$, 'TC403', 'destino_sin_rol_organizador', 'el destino debe tener el rol organizador vigente (editor: no)');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000a6', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sin rol')$$, 'TC403', 'destino_sin_rol_organizador', 'usuario sin rol: no');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000a4', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a4', 'editor se asigna')$$, 'TC403', 'destino_sin_rol_organizador', 'un editor no se asigna organizador');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000a2', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'duplicada')$$, '23505', NULL, 'una sola asignación activa por usuario y torneo');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta, estado, hasta, revocado_por, motivo_revocacion)
                   VALUES ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000a8', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'x', 'revocada', now(), '00000000-0000-4000-8000-0000000000a1', 'y')$$, 'TC422', 'alta_debe_ser_activa', 'no se crean filas ya revocadas');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000a8', 'dueno', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'x')$$, '23514', NULL, 'rol_torneo solo admite organizador, editor y delegado (el dueño nunca tiene ámbito de torneo)');
SELECT throws_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-00000000dead', '00000000-0000-4000-8000-0000000000a8', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'x')$$, '23503', NULL, 'torneo inexistente');

-- ===== Fuente única de autorización: matriz de aislamiento (6 torneos) =====
-- O1: T1 (creación) y T2 (dueño). O2: T3. O3: ninguno.
CREATE FUNCTION pg_temp.matriz() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(COALESCE(app.rol_efectivo_en_torneo(('00000000-0000-4000-8000-0000000000e' || g)::uuid), '-'), ',' ORDER BY g) FROM generate_series(1, 6) g
$$;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SELECT is(pg_temp.matriz(), 'dueno,dueno,dueno,dueno,dueno,dueno', 'el dueño administra todos los torneos');
SELECT is(app.rol_efectivo_en_torneo('00000000-0000-4000-8000-00000000dead'), NULL, 'torneo inexistente: sin autoridad (también para el dueño)');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SELECT is(pg_temp.matriz(), 'organizador,organizador,-,-,-,-', 'O1 solo ve T1 y T2');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SELECT is(pg_temp.matriz(), '-,-,organizador,-,-,-', 'O2 solo ve T3');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'O3 (organizador sin asignación) no ve ninguno');
SELECT is(app.rol_efectivo_en_torneo('00000000-0000-4000-8000-0000000000e4'), app.rol_efectivo_en_torneo('00000000-0000-4000-8000-00000000dead'), 'torneo ajeno e inexistente son indistinguibles');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4');
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'el editor no tiene autoridad por torneo en 5B');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000b5');
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'el delegado no tiene autoridad por torneo en 5B');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6');
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'el usuario sin rol no tiene autoridad');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b7');
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'sesión revocada: sin autoridad');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b2');
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'sesión de otro usuario: sin autoridad');
SELECT set_config('app.claims', '', true);
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'sin reclamos: sin autoridad');
SELECT is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.prosrc ~* '(from|join|into|update)\s+app\.rol_torneo'),
          'administra_torneo_5c,asignar_editor,autorizar_jugador,cerrar_intento,conceder_por_invitacion_5c,equipos_en_conflicto_rt14,es_editor_asignado_5e,escribir_asignacion_5b,invitador_con_autoridad_5c,invitar,levantar_conflicto,listar_accesos,listar_asignaciones,listar_candidatos_organizador,listar_conflictos,listar_editores_torneo,mis_accesos,mis_partidos,mis_plantillas,revocar_acceso,rol_efectivo_en_torneo,rol_torneo_antes_actualizar,rol_torneo_antes_insertar',
          'lista cerrada de funciones que tocan rol_torneo (autoridad, escritores de 5B/5C, disparadores y listados)');
SELECT is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.prosrc ~* '(insert into|update) app\.rol_torneo'),
          'conceder_por_invitacion_5c,escribir_asignacion_5b,revocar_acceso', 'lista cerrada de escritores de rol_torneo (los disparadores solo validan)');
SELECT is((SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('rol_efectivo_en_torneo','motivo_denegacion_panel','puede_acceder_panel','usuario_actual') AND p.prosrc LIKE '%creado_por%'), 0, 'creado_por nunca concede autoridad');

-- ===== Revocación: efecto inmediato, solo por el dueño, historial conservado =====
SELECT throws_ok($$UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = '00000000-0000-4000-8000-0000000000a3', motivo_revocacion = 'auto'
                   WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2' AND usuario_id = '00000000-0000-4000-8000-0000000000a3'$$, 'TC403', 'revocacion_sin_autoridad', 'un organizador no revoca a otro organizador');
SELECT throws_ok($$UPDATE app.rol_torneo SET motivo_alta = 'reescrito' WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2'$$, 'TC403', 'registro_solo_anexado', 'la asignación no se reescribe');
SELECT throws_ok($$UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = '00000000-0000-4000-8000-0000000000a1' WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2'$$, '23514', NULL, 'la revocación exige motivo');
SELECT lives_ok($$UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = '00000000-0000-4000-8000-0000000000a1', motivo_revocacion = 'fin de la designación'
                   WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2' AND usuario_id = '00000000-0000-4000-8000-0000000000a3'$$, 'el dueño revoca la asignación de O1 en T2');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SELECT is(pg_temp.matriz(), 'organizador,-,-,-,-,-', 'efecto inmediato: O1 pierde T2 y conserva T1');
SELECT throws_ok($$UPDATE app.rol_torneo SET estado = 'activa', hasta = NULL, revocado_por = NULL, motivo_revocacion = NULL WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2'$$, 'TC403', 'registro_solo_anexado', 'una revocada no se reactiva');
SELECT throws_ok($$DELETE FROM app.rol_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2'$$, 'TC403', 'registro_solo_anexado', 'no se eliminan asignaciones');
SELECT throws_ok($$TRUNCATE app.rol_torneo CASCADE$$, 'TC403', 'registro_solo_anexado', 'no se truncan');
SELECT lives_ok($$INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
                   VALUES ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'reasignación')$$, 'reasignar crea una fila nueva');
SELECT is((SELECT count(*)::int FROM app.rol_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2' AND usuario_id = '00000000-0000-4000-8000-0000000000a3'), 2, 'el historial conserva ambas filas');
SELECT is(pg_temp.matriz(), 'organizador,organizador,-,-,-,-', 'tras reasignar, O1 vuelve a ver T2');
SELECT throws_ok($$UPDATE app.rol_torneo SET estado = 'revocada', hasta = now() - interval '1 day', revocado_por = '00000000-0000-4000-8000-0000000000a1', motivo_revocacion = 'x' WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2' AND estado = 'activa'$$, '23514', NULL, 'hasta no puede ser anterior a desde');
-- Sin autoridad residual: si se revoca el rol global de organizador, la asignación activa deja de valer.
UPDATE app.rol_usuario SET estado = 'revocado' WHERE usuario_id = '00000000-0000-4000-8000-0000000000a2' AND rol = 'organizador';
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SELECT is(pg_temp.matriz(), '-,-,-,-,-,-', 'sin rol global vigente no hay autoridad aunque la asignación siga activa');
SELECT is((SELECT estado FROM app.rol_torneo WHERE usuario_id = '00000000-0000-4000-8000-0000000000a2'), 'activa', '(la asignación sigue activa: la autoridad se evalúa en cada operación)');

-- ===== Integridad de la auditoría de asignaciones y estructura =====
SELECT is((SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'app' AND indexname = 'rol_torneo_activa_uq'), 1, 'índice parcial único de asignaciones activas');
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'app.rol_torneo'::regclass AND contype = 'f'), 6, 'claves foráneas: torneo, usuario, asignado_por, revocado_por, inscripción e invitación');

SELECT * FROM finish();
ROLLBACK;
