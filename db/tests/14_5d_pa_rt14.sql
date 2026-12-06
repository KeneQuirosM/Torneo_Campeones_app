-- pgTAP · 5D · Bloque 1 · P-A y RT-14: intentos confirmados antes de evaluar, denegación sin cambios parciales, rastro verificable,
-- persistencia histórica del conflicto, alcance por efecto y estructura (solo anexado, privilegios). Datos sintéticos (@ejemplo.invalid).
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

INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 'Liga A', '2026', 1, '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000e2', 'Liga B', '2026', 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a1', true),
  ('00000000-0000-4000-8000-0000000000e2', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a1', true);
INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'Equipo Uno', 'UNO', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'Equipo Dos', 'DOS', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e1', 'Equipo Tres', 'TRE', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e1', 'Equipo Cuatro', 'CUA', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000e2', 'Otro Torneo', 'OTR', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1');
-- Organizadores de Liga A: O1 (a3) y O2 (a8). Conflictos: O1 delegado de UNO (vigente); dueño a1 delegado de DOS (vigente);
-- O2 fue delegado de CUA y perdió el rol (el conflicto PERSISTE, Q-45 C). El dueño a2 no tiene ningún conflicto.
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a8', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'delegado', '00000000-0000-4000-8000-0000000000f1', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a1', 'delegado', '00000000-0000-4000-8000-0000000000f2', 'dueno', '00000000-0000-4000-8000-0000000000a2', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a8', 'delegado', '00000000-0000-4000-8000-0000000000f4', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = '00000000-0000-4000-8000-0000000000a1', motivo_revocacion = 'sintético'
 WHERE usuario_id = '00000000-0000-4000-8000-0000000000a8' AND rol = 'delegado';

-- Operación de prueba (solo existe en esta transacción): cambia datos ANTES de autorizar, para probar que una denegación no deja nada.
CREATE TABLE app.prueba_pa (n integer);
CREATE FUNCTION app.prueba_pa_op(p_intento uuid, p_torneo uuid, p_equipos uuid[]) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO app.prueba_pa VALUES (1);
  PERFORM app.autorizar_5d(p_intento, 'partido.ajustar', p_torneo, p_equipos);
  PERFORM app.registrar_ejecucion(p_intento);
  RETURN jsonb_build_object('ok', true);
END $$;
GRANT EXECUTE ON FUNCTION app.prueba_pa_op(uuid, uuid, uuid[]) TO authenticated;

-- ===== Estructura y privilegios =====
SELECT ok(to_regclass('app.intento_operacion') IS NOT NULL AND to_regclass('app.resultado_intento') IS NOT NULL AND to_regclass('app.operacion_sujeta_rt14') IS NOT NULL, 'existen las tablas de P-A');
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'app.intento_operacion'::regclass), 'intento_operacion: RLS forzado');
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'app.resultado_intento'::regclass), 'resultado_intento: RLS forzado');
SELECT ok(NOT has_table_privilege('authenticated', 'app.intento_operacion', 'SELECT') AND NOT has_table_privilege('anon', 'app.resultado_intento', 'SELECT')
          AND NOT has_table_privilege('app_gateway', 'app.intento_operacion', 'INSERT'), 'ningún rol de API accede directamente a las tablas de P-A');
SELECT ok(has_function_privilege('authenticated', 'app.iniciar_intento(text, uuid, bytea)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'app.iniciar_intento(text, uuid, bytea)', 'EXECUTE'), 'iniciar_intento: solo authenticated');
SELECT ok(has_function_privilege('app_gateway', 'app.cerrar_intento(uuid, text, text, text)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'app.cerrar_intento(uuid, text, text, text)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'app.cerrar_intento(uuid, text, text, text)', 'EXECUTE'), 'cerrar_intento: solo la pasarela');
SELECT ok(NOT has_function_privilege('authenticated', 'app.autorizar_5d(uuid, text, uuid, uuid[])', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'app.consumir_intento(uuid, text, uuid)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'app.registrar_ejecucion(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'app.equipos_en_conflicto_rt14(uuid, uuid)', 'EXECUTE')
          AND NOT has_function_privilege('app_gateway', 'app.autorizar_5d(uuid, text, uuid, uuid[])', 'EXECUTE'), 'las funciones internas de P-A no son ejecutables por los roles de API');
SELECT is((SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('iniciar_intento','consumir_intento','registrar_ejecucion','equipos_en_conflicto_rt14','autorizar_5d','cerrar_intento','intentos_sin_resultado')
           AND prosecdef AND proconfig @> ARRAY['search_path=pg_catalog']), 7, 'todas son SECURITY DEFINER con search_path fijo');
SELECT throws_ok($$INSERT INTO app.intento_operacion (usuario_id, operacion, huella) VALUES ('00000000-0000-4000-8000-0000000000a1', 'operacion.inexistente', sha256('x'))$$, '23503', NULL, 'solo operaciones del catálogo RT-14');

-- ===== Unidad 1: el intento se registra con identidad confiable =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT set_config('t.i1', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-1'))::text, true);
SELECT throws_ok($$SELECT app.iniciar_intento('operacion.inexistente', '00000000-0000-4000-8000-0000000000e1', sha256('x'))$$, 'TC422', 'entrada_invalida', 'operación fuera del catálogo');
SELECT throws_ok($$SELECT app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', '\x0102'::bytea)$$, 'TC422', 'entrada_invalida', 'la huella debe ser sha256');
RESET ROLE;
SELECT is((SELECT usuario_id::text || '/' || sid::text FROM app.intento_operacion WHERE id = current_setting('t.i1')::uuid),
          '00000000-0000-4000-8000-0000000000a3/00000000-0000-4000-8000-0000000000b3', 'usuario y sesión salen de los reclamos, no de argumentos');
SELECT set_config('app.claims', '', true);
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT app.iniciar_intento('partido.ajustar', NULL, sha256('x'))$$, '42501', NULL, 'anon no puede ni ejecutar iniciar_intento');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.iniciar_intento('partido.ajustar', NULL, sha256('x'))$$, 'TC401', 'sesion_no_vigente', 'sin sesión vigente no hay intento');
RESET ROLE;

-- ===== Unidad 2: éxito atómico y denegación sin cambios parciales =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT is(app.prueba_pa_op(current_setting('t.i1')::uuid, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[]) ->> 'ok', 'true',
          'O1 (conflicto solo con UNO) opera sobre TRES: permitido (alcance por efecto)');
RESET ROLE;
SELECT is((SELECT resultado FROM app.resultado_intento WHERE intento_id = current_setting('t.i1')::uuid), 'ejecutada', 'el resultado ejecutada se confirmó con los cambios');
SELECT is((SELECT count(*)::int FROM app.prueba_pa), 1, 'el cambio de la operación exitosa existe');
SELECT set_config('t.n0', (SELECT count(*)::text FROM app.prueba_pa), true);

-- Reutilizar un intento ya resuelto: denegado y sin cambios.
SET LOCAL ROLE authenticated;
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[])$$, current_setting('t.i1')),
                 'TC403', 'intento_invalido', 'un intento no se ejecuta dos veces');
-- Conflicto: O1 es delegado de UNO.
SELECT set_config('t.i2', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-2'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f1']::uuid[])$$, current_setting('t.i2')),
                 'TC403', 'conflicto_interes', 'RT-14: O1 sobre el equipo del que es delegado → conflicto_interes');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.prueba_pa), current_setting('t.n0')::int, 'la denegación no deja cambios parciales (el INSERT previo a autorizar se deshizo)');
SELECT is((SELECT count(*)::int FROM app.resultado_intento WHERE intento_id = current_setting('t.i2')::uuid), 0, 'ni la operación ni la pasarela escribieron un resultado aún');
SELECT ok(EXISTS (SELECT 1 FROM app.intento_operacion WHERE id = current_setting('t.i2')::uuid), 'el intento denegado SÍ existe (confirmado antes de evaluar)');

-- Multipartido: un solo partido propio rechaza la operación completa.
SET LOCAL ROLE authenticated;
SELECT set_config('t.i3', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-3'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f1']::uuid[])$$, current_setting('t.i3')),
                 'TC403', 'conflicto_interes', 'multipartido con un partido propio: se rechaza por completo');
SELECT set_config('t.i4', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-4'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', NULL)$$, current_setting('t.i4')),
                 'TC403', 'conflicto_interes', 'operación sobre todos los equipos (generar/regenerar): O1 en conflicto con UNO → denegada');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.prueba_pa), current_setting('t.n0')::int, 'sin cambios parciales tras las denegaciones multipartido');

-- Dueño con rol de delegado: tampoco está exento.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.i5', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-5'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f2']::uuid[])$$, current_setting('t.i5')),
                 'TC403', 'conflicto_interes', 'dueño + delegado de DOS: sujeto a RT-14 sobre DOS');
SELECT set_config('t.i6', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-6'))::text, true);
SELECT is(app.prueba_pa_op(current_setting('t.i6')::uuid, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[]) ->> 'ok', 'true',
          'el mismo dueño sí opera sobre un equipo sin conflicto');
RESET ROLE;
SELECT set_config('t.n0', (SELECT count(*)::text FROM app.prueba_pa), true);

-- Persistencia histórica: O2 dejó de ser delegado de CUA; la restricción permanece.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT set_config('t.i7', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-7'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f4']::uuid[])$$, current_setting('t.i7')),
                 'TC403', 'conflicto_interes', 'conflicto persistente: el ex-delegado de CUA sigue restringido sobre CUA');
SELECT set_config('t.i8', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-8'))::text, true);
SELECT is(app.prueba_pa_op(current_setting('t.i8')::uuid, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f1']::uuid[]) ->> 'ok', 'true',
          'O2 sí opera sobre UNO (no es su equipo)');
RESET ROLE;
SELECT set_config('t.n0', (SELECT count(*)::text FROM app.prueba_pa), true);

-- Otro actor sin conflicto (dueño 2) puede ejecutar sobre todos los equipos.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT set_config('t.i9', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-9'))::text, true);
SELECT is(app.prueba_pa_op(current_setting('t.i9')::uuid, '00000000-0000-4000-8000-0000000000e1', NULL) ->> 'ok', 'true', 'otro dueño sin conflicto opera sobre todos los equipos');
RESET ROLE;

-- ===== Uso indebido de intentos =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[])$$, current_setting('t.i2')),
                 'TC403', 'intento_invalido', 'el intento de otro usuario no sirve');
SELECT set_config('t.j1', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-10'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e2', ARRAY['00000000-0000-4000-8000-0000000000f5']::uuid[])$$, current_setting('t.j1')),
                 'TC403', 'intento_invalido', 'un intento de un torneo no se usa en otro');
RESET ROLE;
-- Sesión distinta del mismo usuario (O1 con b9) no puede usar el intento creado con b3.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b9');
SET LOCAL ROLE authenticated;
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[])$$, current_setting('t.i3')),
                 'TC403', 'intento_invalido', 'el intento queda atado a la sesión que lo creó');
RESET ROLE;
-- Intento vencido (más de 5 minutos).
INSERT INTO app.intento_operacion (id, usuario_id, sid, operacion, torneo_id, huella, creado_en) VALUES
  ('00000000-0000-4000-8000-00000000aa01', '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'partido.ajustar',
   '00000000-0000-4000-8000-0000000000e1', sha256('viejo'), now() - interval '10 minutes');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.prueba_pa_op('00000000-0000-4000-8000-00000000aa01', '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[])$$,
                 'TC403', 'intento_invalido', 'un intento vencido no se puede ejecutar');
RESET ROLE;

-- ===== Denegaciones de acceso (no RT-14): también por excepción =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.k1', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-11'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', NULL)$$, current_setting('t.k1')), 'TC403', 'acceso_denegado', 'sin rol administrativo: acceso_denegado');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'aal1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.k2', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-12'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[])$$, current_setting('t.k2')), 'TC403', 'acceso_denegado', 'garantía insuficiente (sin segundo factor en la sesión): acceso_denegado');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT set_config('t.k3', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e2', sha256('sol-13'))::text, true);
SELECT throws_ok(format($$SELECT app.prueba_pa_op(%L, '00000000-0000-4000-8000-0000000000e2', ARRAY['00000000-0000-4000-8000-0000000000f5']::uuid[])$$, current_setting('t.k3')), 'TC403', 'acceso_denegado', 'organizador de otro torneo: acceso_denegado');
RESET ROLE;

-- ===== Unidad 3: la pasarela registra el rechazo en una transacción nueva (simulada con la identidad de quien intentó) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE app_gateway;
SELECT is(app.cerrar_intento(current_setting('t.i2')::uuid, 'denegada', 'conflicto_interes', 'rt14') ->> 'ok', 'true', 'cerrar_intento registra el rechazo por RT-14');
SELECT throws_ok(format($$SELECT app.cerrar_intento(%L, 'denegada', 'conflicto_interes', 'rt14')$$, current_setting('t.i2')), 'TC409', 'intento_ya_resuelto', 'un rechazo no se registra dos veces');
SELECT throws_ok(format($$SELECT app.cerrar_intento(%L, 'denegada', 'conflicto_interes', 'rt14')$$, current_setting('t.i1')), 'TC409', 'intento_ya_resuelto', 'un intento EJECUTADO no se reclasifica como rechazado');
SELECT throws_ok(format($$SELECT app.cerrar_intento(%L, 'ejecutada', 'x', NULL)$$, current_setting('t.i3')), 'TC422', 'entrada_invalida', 'solo se cierra como denegada o fallida');
SELECT throws_ok(format($$SELECT app.cerrar_intento(%L, 'denegada', 'Código con espacios', NULL)$$, current_setting('t.i3')), 'TC422', 'entrada_invalida', 'código con forma inválida');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE app_gateway;
SELECT throws_ok(format($$SELECT app.cerrar_intento(%L, 'denegada', 'conflicto_interes', 'rt14')$$, current_setting('t.i3')), 'TC403', 'intento_invalido', 'nadie cierra intentos ajenos');
RESET ROLE;
SELECT is((SELECT resultado || '/' || codigo FROM app.resultado_intento WHERE intento_id = current_setting('t.i2')::uuid), 'denegada/conflicto_interes', 'resultado persistido');
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'escalada.denegada' AND usuario_id = '00000000-0000-4000-8000-0000000000a3'
            AND detalle ->> 'origen' = '5d'), 1, 'evento de seguridad escalada.denegada registrado');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'conflicto.rechazado' AND entidad_id = current_setting('t.i2')::uuid
            AND torneo_id = '00000000-0000-4000-8000-0000000000e1' AND rol_actor = 'organizador'), 1, 'auditoría del rechazo RT-14 (RF-AUD-06)');
SELECT ok(NOT EXISTS (SELECT 1 FROM app.auditoria WHERE accion = 'conflicto.rechazado' AND (antes::text ~* 'correo|token' OR despues::text ~* 'correo|token')), 'la auditoría del rechazo no guarda correos ni tokens');
-- Denegación de acceso (no RT-14): evento acceso.denegado y SIN auditoría de conflicto.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SET LOCAL ROLE app_gateway;
SELECT is(app.cerrar_intento(current_setting('t.k1')::uuid, 'denegada', 'acceso_denegado', 'sin_rol_administrativo') ->> 'ok', 'true', 'cierre de una denegación de acceso');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'acceso.denegado' AND usuario_id = '00000000-0000-4000-8000-0000000000a6' AND detalle ->> 'origen' = '5d'), 1, 'evento acceso.denegado');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'conflicto.rechazado'), 1, 'solo el rechazo RT-14 genera auditoría de conflicto');
-- 'fallida' (validación o conflicto de versión) cierra sin evento de seguridad.
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE app_gateway;
SELECT is(app.cerrar_intento(current_setting('t.j1')::uuid, 'fallida', 'version_desactualizada', NULL) ->> 'resultado', 'fallida', 'cierre como fallida');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE detalle ->> 'motivo' = 'version_desactualizada'), 0, 'una falla de validación no genera evento de seguridad');

-- ===== Verificabilidad: un intento sin resultado se detecta; los cerrados no =====
INSERT INTO app.intento_operacion (id, usuario_id, sid, operacion, torneo_id, huella, creado_en) VALUES
  ('00000000-0000-4000-8000-00000000aa02', '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'partido.ajustar',
   '00000000-0000-4000-8000-0000000000e1', sha256('huerfano'), now() - interval '20 minutes');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT ok((SELECT jsonb_path_exists(app.intentos_sin_resultado('00000000-0000-4000-8000-0000000000e1') -> 'items', '$[*] ? (@.intento == "00000000-0000-4000-8000-00000000aa02")')), 'intentos_sin_resultado lista el intento huérfano');
SELECT ok(NOT (SELECT jsonb_path_exists(app.intentos_sin_resultado('00000000-0000-4000-8000-0000000000e1') -> 'items', '$[*] ? (@.intento == $i)', jsonb_build_object('i', current_setting('t.i2')))), 'los intentos cerrados no aparecen como huérfanos');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is(app.intentos_sin_resultado('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'sin rol administrativo no se consulta la verificación');
RESET ROLE;

-- ===== Solo anexado (M1) =====
SELECT throws_ok($$UPDATE app.intento_operacion SET operacion = 'editor.quitar'$$, 'TC403', NULL, 'intento_operacion: sin UPDATE');
SELECT throws_ok($$DELETE FROM app.intento_operacion$$, 'TC403', NULL, 'intento_operacion: sin DELETE');
SELECT throws_ok($$TRUNCATE app.intento_operacion CASCADE$$, 'TC403', NULL, 'intento_operacion: sin TRUNCATE');
SELECT throws_ok($$UPDATE app.resultado_intento SET resultado = 'ejecutada', codigo = NULL, motivo = NULL$$, 'TC403', NULL, 'resultado_intento: sin UPDATE (no se reclasifica)');
SELECT throws_ok($$DELETE FROM app.resultado_intento$$, 'TC403', NULL, 'resultado_intento: sin DELETE (un rollback o un borrado no elimina el rastro)');
SELECT throws_ok($$INSERT INTO app.resultado_intento (intento_id, resultado) SELECT intento_id, 'ejecutada' FROM app.resultado_intento LIMIT 1$$, '23505', NULL, 'un solo resultado por intento');
SELECT throws_ok($$INSERT INTO app.resultado_intento (intento_id, resultado) VALUES ('00000000-0000-4000-8000-00000000aa02', 'denegada')$$, '23514', NULL, 'denegada exige código');

-- ===== Efecto del rollback: el intento sobrevive a la reversión de la operación (punto de guarda = unidad 2) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT set_config('t.r1', app.iniciar_intento('partido.ajustar', '00000000-0000-4000-8000-0000000000e1', sha256('sol-r1'))::text, true);
RESET ROLE;
SAVEPOINT unidad2;
  SET LOCAL ROLE authenticated;
  SELECT app.prueba_pa_op(current_setting('t.r1')::uuid, '00000000-0000-4000-8000-0000000000e1', ARRAY['00000000-0000-4000-8000-0000000000f3']::uuid[]);
  RESET ROLE;
ROLLBACK TO SAVEPOINT unidad2;
SELECT ok(EXISTS (SELECT 1 FROM app.intento_operacion WHERE id = current_setting('t.r1')::uuid), 'tras revertir la unidad 2, el intento sigue registrado');
SELECT is((SELECT count(*)::int FROM app.resultado_intento WHERE intento_id = current_setting('t.r1')::uuid), 0, 'y no hay resultado de ejecución (nada se confirmó)');

-- ===== Observación de revisión (RT-14 contra Q-44/Q-45): ámbito por torneo, dueño incluido, persistencia histórica =====
SELECT is(app.equipos_en_conflicto_rt14('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a3'), ARRAY[]::uuid[], 'RT-14 es por torneo: ser delegado en Liga A no genera conflicto en Liga B');
SELECT is(app.equipos_en_conflicto_rt14('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a1'), ARRAY['00000000-0000-4000-8000-0000000000f2']::uuid[], 'el dueño que es delegado también queda restringido sobre su equipo (Q-44: sin exención del dueño)');
SELECT is(app.equipos_en_conflicto_rt14('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a8'), ARRAY['00000000-0000-4000-8000-0000000000f4']::uuid[], 'el conflicto persiste tras perder el rol de delegado (Q-45 C: vigentes y revocadas)');
SELECT is(app.equipos_en_conflicto_rt14('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a2'), ARRAY[]::uuid[], 'sin rol de delegado no hay conflicto');

SELECT * FROM finish();
ROLLBACK;
