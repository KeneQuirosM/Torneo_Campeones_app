-- pgTAP · 5B (hito 2) · Funciones públicas: lista blanca, matriz de permisos, denegaciones, aislamiento entre torneos y revocación inmediata.
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador1@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a8', 'organizador2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a4', 'editor@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a3', 'organizador'),
  ('00000000-0000-4000-8000-0000000000a8', 'organizador'), ('00000000-0000-4000-8000-0000000000a4', 'editor'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true),
  ('00000000-0000-4000-8000-0000000000a8', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a4', '\x0102030405', true);
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'),   -- dueño
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'),   -- organizador 1
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),   -- organizador 2
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000a4', now() + interval '1 hour', NULL, 'aal2'),   -- editor
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000a5', now() + interval '1 hour', NULL, 'aal1'),   -- delegado
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1'),   -- sin rol
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal1'),   -- organizador sin verificar
  ('00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', now(), 'aal2');  -- sesión revocada

CREATE FUNCTION pg_temp.como(p_sub text, p_sid text, p_aal text DEFAULT 'aal2', p_totp_hace integer DEFAULT 10) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 60),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - p_totp_hace))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text, true)
$$;

-- ===== Lista blanca de EXECUTE =====
SELECT is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')),
          'acceso_panel,aceptar_invitacion,ajustar_partido,asignar_editor,asignar_organizador,confirmar_calendario,consultar_permisos,contexto_calendario,corregir_equipo,crear_torneo,crear_version_reglamento,historial_partido,iniciar_intento,inscribir_equipo,intentos_sin_resultado,invitar,levantar_conflicto,listar_accesos,listar_asignaciones,listar_auditoria,listar_candidatos_organizador,listar_conflictos,listar_editores_torneo,listar_equipos,listar_eventos,listar_incidencias_sin_conexion,listar_invitaciones,listar_reglamentos,listar_torneos,mis_accesos,mis_partidos,mis_plantillas,obtener_calendario,obtener_clasificacion,obtener_equipo,obtener_plantillas,obtener_resultados,obtener_torneo,operar_evento,operar_jugador,operar_partido,perfil_actual,previsualizar_ajuste,publicar_jornada,publicar_torneo,quitar_editor,reenviar_invitacion,registrar_cuenta,registrar_incidencia_sin_conexion,revocar_acceso,revocar_invitacion,revocar_organizador,serie_sin_conexion',
          'authenticated: lista blanca exacta (3 de 5A + 14 de 5B + 8 de 5C + 11 de 5D + 4 de 5E-1 + 3 de 5E-2 + 2 de eventos + 1 de clasificación + 1 de publicación 5F)');
SELECT is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND has_function_privilege('anon', p.oid, 'EXECUTE')), 'publico_clasificacion,publico_listar_torneos,publico_obtener_torneo,registrar_cuenta', 'anon: registrar_cuenta y las 3 lecturas públicas de 5F');
SELECT is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND has_function_privilege('app_gateway', p.oid, 'EXECUTE')), 'canjear_invitacion_nueva,cerrar_intento,registrar_evento', 'app_gateway: registrar_evento y canjear_invitacion_nueva (5C)');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.proname IN ('crear_torneo','listar_torneos','obtener_torneo','listar_reglamentos','crear_version_reglamento','inscribir_equipo','listar_equipos','obtener_equipo','corregir_equipo','listar_asignaciones','listar_candidatos_organizador','asignar_organizador','revocar_organizador','consultar_permisos')
             AND (NOT p.prosecdef OR p.proconfig IS NULL OR NOT 'search_path=pg_catalog' = ANY (p.proconfig))), 0, 'las 14 públicas son SECURITY DEFINER con search_path fijo');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.proname IN ('autorizar_5b','error_restriccion_5b','acciones_5b','limite_pagina_5b','leer_cursor_5b','codificar_cursor_5b','json_torneo_5b','json_reglamento_5b','json_inscripcion_5b')
             AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('app_gateway', p.oid, 'EXECUTE'))), 0, 'los ayudantes internos no son ejecutables por roles de API');

-- ===== Sin sesión / sesión inválida: TC401 =====
SELECT set_config('app.claims', '', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.listar_torneos()$$, 'TC401', 'sesion_no_vigente', 'sin reclamos: TC401');
SELECT throws_ok($$SELECT app.consultar_permisos()$$, 'TC401', 'sesion_no_vigente', 'consultar_permisos sin sesión: TC401');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000ba');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c0f0', 'Torneo X', '2026', NULL, 1)$$, 'TC401', 'sesion_no_vigente', 'sesión revocada: TC401');
RESET ROLE;

-- ===== Creación por dueño y por organizador; datos de base para el resto =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT set_config('t.t1', app.crear_torneo('00000000-0000-4000-8000-00000000c001', 'Liga A', '2026', NULL, 1) #>> '{resultado,torneo,id}', true);
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT set_config('t.t2', app.crear_torneo('00000000-0000-4000-8000-00000000c002', 'Liga B', '2026', NULL, 2) #>> '{resultado,torneo,id}', true);
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.rol_torneo WHERE torneo_id = current_setting('t.t1')::uuid), 0, 'el dueño no recibe asignación al crear');
SELECT is((SELECT count(*)::int FROM app.rol_torneo WHERE torneo_id = current_setting('t.t2')::uuid AND usuario_id = '00000000-0000-4000-8000-0000000000a3' AND estado = 'activa' AND origen = 'creacion'), 1, 'el organizador queda asignado de forma atómica a su torneo');
SELECT is((SELECT count(*)::int FROM app.rol_torneo WHERE usuario_id = '00000000-0000-4000-8000-0000000000a3'), 1, 'y solo a ese torneo');

-- ===== Roles sin autorización: denegación como valor, con evento y motivo genérico =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4');   -- editor
SET LOCAL ROLE authenticated;
SELECT is(app.crear_torneo('00000000-0000-4000-8000-00000000c003', 'Torneo del editor', '2026', NULL, 1) #>> '{motivo}', 'sin_rol_administrativo', 'editor no crea torneos (denegación como valor)');
SELECT is(app.listar_torneos() #>> '{codigo}', 'acceso_denegado', 'editor no lista torneos');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000b5', 'aal1');   -- delegado
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_torneo(current_setting('t.t1')::uuid) #>> '{ok}', 'false', 'delegado no consulta torneos');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');   -- sin rol
SET LOCAL ROLE authenticated;
SELECT is(app.inscribir_equipo(current_setting('t.t1')::uuid, 'Equipo X', 'EQX', '#112233', '#FFFFFF') #>> '{ok}', 'false', 'sin rol no inscribe');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b9', 'aal1');   -- organizador sin segundo factor verificado
SET LOCAL ROLE authenticated;
SELECT is(app.listar_torneos() #>> '{motivo}', 'garantia_insuficiente', 'organizador sin aal2 no entra');
RESET ROLE;
SELECT cmp_ok((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'acceso.denegado'), '>=', 5, 'cada denegación queda registrada como evento de seguridad');
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'acceso.denegado' AND detalle::text ~* 'torneo|uuid|[0-9a-f]{8}-'), 0, 'los eventos no contienen ids de torneo ni datos del cliente');

-- ===== Aislamiento entre torneos (organizador 1 solo ve Liga B; organizador 2 no ve nada) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_torneo(current_setting('t.t2')::uuid) #>> '{rol_efectivo}', 'organizador', 'organizador consulta su torneo');
SELECT is(app.obtener_torneo(current_setting('t.t1')::uuid) #>> '{motivo}', 'sin_permiso', 'organizador no consulta torneos ajenos');
SELECT is(app.obtener_torneo('00000000-0000-4000-8000-00000000dead') #>> '{motivo}', 'sin_permiso', 'torneo inexistente: misma respuesta que uno ajeno (no filtra existencia)');
SELECT is(jsonb_array_length(app.listar_torneos() -> 'items'), 1, 'el organizador lista solo sus torneos asignados');
SELECT is(app.listar_equipos(current_setting('t.t1')::uuid) #>> '{ok}', 'false', 'no lista equipos de torneos ajenos');
SELECT is(app.listar_reglamentos(current_setting('t.t1')::uuid) #>> '{ok}', 'false', 'no lista reglamentos de torneos ajenos');
SELECT is(app.crear_version_reglamento(current_setting('t.t1')::uuid, 1, ARRAY['puntos','resolucion_manual'], true, 3, 0, 'intento ajeno') #>> '{ok}', 'false', 'no edita reglamentos ajenos');
SELECT is(app.inscribir_equipo(current_setting('t.t1')::uuid, 'Intruso', 'INT', '#112233', '#FFFFFF') #>> '{ok}', 'false', 'no inscribe en torneos ajenos');
SELECT is(app.listar_asignaciones(current_setting('t.t2')::uuid) #>> '{ok}', 'false', 'el organizador no ve las asignaciones (solo el dueño)');
SELECT is(app.asignar_organizador(current_setting('t.t2')::uuid, '00000000-0000-4000-8000-0000000000a8', 'intento') #>> '{motivo}', 'sin_permiso', 'el organizador no asigna a otros');
SELECT is(app.revocar_organizador(current_setting('t.t2')::uuid, '00000000-0000-4000-8000-0000000000a3', 'intento') #>> '{motivo}', 'sin_permiso', 'ni se revoca a sí mismo ni a otros');
SELECT is(app.consultar_permisos(current_setting('t.t2')::uuid) #>> '{acciones,gestionar_organizadores}', 'false', 'permisos efectivos: sin gestión de organizadores');
SELECT is(app.consultar_permisos(current_setting('t.t1')::uuid) #>> '{rol_efectivo}', NULL, 'permisos efectivos: sin rol en torneo ajeno');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.listar_torneos() -> 'items'), 0, 'organizador sin asignaciones no lista torneos');
SELECT is(app.obtener_torneo(current_setting('t.t2')::uuid) #>> '{motivo}', 'sin_permiso', 'organizador sin asignación no consulta');
RESET ROLE;

-- ===== El dueño ve todo y administra organizadores; MFA reciente requerida =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.listar_torneos() -> 'items'), 2, 'el dueño lista todos los torneos');
SELECT is(app.obtener_torneo(current_setting('t.t2')::uuid) #>> '{rol_efectivo}', 'dueno', 'el dueño consulta cualquier torneo');
SELECT is(app.asignar_organizador(current_setting('t.t2')::uuid, '00000000-0000-4000-8000-0000000000a8', 'Apoyo en la liga B') #>> '{ok}', 'true', 'el dueño asigna un organizador (segundo factor reciente)');
SELECT throws_ok($$SELECT app.asignar_organizador(current_setting('t.t2')::uuid, '00000000-0000-4000-8000-0000000000a8', 'otra vez')$$, 'TC409', 'asignacion_duplicada', 'asignación duplicada: conflicto TC409');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'aal2', 1000);
SET LOCAL ROLE authenticated;
SELECT is(app.revocar_organizador(current_setting('t.t2')::uuid, '00000000-0000-4000-8000-0000000000a8', 'sin factor reciente') #>> '{motivo}', 'mfa_no_reciente', 'revocar exige segundo factor reciente');
SELECT is(app.listar_asignaciones(current_setting('t.t2')::uuid) #>> '{ok}', 'true', 'listar asignaciones no exige factor reciente (solo lectura)');
RESET ROLE;
SELECT is((SELECT estado FROM app.rol_torneo WHERE torneo_id = current_setting('t.t2')::uuid AND usuario_id = '00000000-0000-4000-8000-0000000000a8'), 'activa', 'sin factor reciente la asignación sigue activa');

-- ===== Efecto inmediato de la revocación y del rol global =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_torneo(current_setting('t.t2')::uuid) #>> '{rol_efectivo}', 'organizador', 'el organizador asignado por el dueño accede');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT is(app.revocar_organizador(current_setting('t.t2')::uuid, '00000000-0000-4000-8000-0000000000a8', 'Fin del apoyo') #>> '{ok}', 'true', 'el dueño revoca');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_torneo(current_setting('t.t2')::uuid) #>> '{motivo}', 'sin_permiso', 'tras revocar, la siguiente operación se rechaza al instante');
RESET ROLE;
UPDATE app.rol_usuario SET estado = 'revocado' WHERE usuario_id = '00000000-0000-4000-8000-0000000000a3' AND rol = 'organizador';
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT ok(app.obtener_torneo(current_setting('t.t2')::uuid) #>> '{ok}' = 'false', 'sin rol global vigente no hay autoridad aunque la asignación siga activa');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
