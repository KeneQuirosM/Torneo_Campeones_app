-- pgTAP · 5E-1 · Captura y corrección de resultados en línea: matriz de permisos y transiciones, marcador 0–99, W.O. individual y doble,
-- corrección con motivo, historial inmutable, idempotencia, control de versión, inicio irreversible del torneo, RT-14, aislamiento por torneo.
-- Datos sintéticos (@ejemplo.invalid). Los rechazos P-A en unidad independiente se prueban en la capa de pasarela (transacciones reales).
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000a2', 'dueno2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador1@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000a8', 'organizador2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a9', 'editor.uno@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000aa', 'editor.dos@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000ab', 'editor.tres@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a2', 'dueno'), ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a8', 'organizador');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a2', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a8', '\x0102030405', true);
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'), ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'), ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000a9', now() + interval '1 hour', NULL, 'aal1'), ('00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000aa', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-0000000000ab', now() + interval '1 hour', NULL, 'aal1'), ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1');

CREATE FUNCTION pg_temp.como(p_sub text, p_sid text, p_aal text DEFAULT 'aal2', p_totp_hace integer DEFAULT 10) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 600),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - p_totp_hace))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text, true)
$$;
-- Una operación deportiva completa a la manera de la pasarela: intento (unidad 1) + operación (unidad 2) con la identidad en curso.
CREATE FUNCTION pg_temp.op(p_op text, p_torneo uuid, p_partido uuid, p_version integer, p_datos jsonb DEFAULT '{}'::jsonb, p_clave uuid DEFAULT gen_random_uuid()) RETURNS jsonb LANGUAGE sql VOLATILE AS $$
  SELECT app.operar_partido(app.iniciar_intento('partido.' || p_op, p_torneo, sha256(convert_to(gen_random_uuid()::text, 'UTF8'))), p_torneo, p_partido, p_op, p_version, p_clave, p_datos)
$$;
CREATE FUNCTION pg_temp.detalle_conflicto() RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE d text;
BEGIN
  PERFORM pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1, '{"goles_local":1,"goles_visitante":0}'::jsonb);
  RETURN NULL;
EXCEPTION WHEN SQLSTATE 'TC409' THEN
  GET STACKED DIAGNOSTICS d = PG_EXCEPTION_DETAIL;
  RETURN d::jsonb;
END $f$;
CREATE FUNCTION pg_temp.est(p uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT estado || ':' || COALESCE(goles_local::text, '-') || '-' || COALESCE(goles_visitante::text, '-') || ':' || COALESCE(wo_tipo, '-') || ':v' || version FROM app.partido WHERE id = p
$$;
CREATE FUNCTION pg_temp.n(p_sql text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v integer; BEGIN EXECUTE p_sql INTO v; RETURN v; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.op(text, uuid, uuid, integer, jsonb, uuid), pg_temp.est(uuid), pg_temp.n(text) TO PUBLIC;

-- Datos: Liga A (4 equipos, 3 jornadas, 6 partidos), Liga B (W.O. habilitado) y Liga C (W.O. deshabilitado por reglamento).
INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 'Liga A', '2026', 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e2', 'Liga B', '2026', 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e3', 'Liga C', '2026', 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.reglamento_version (torneo_id, version, criterios, wo_activo, motivo, actor_id, vigente) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 1, ARRAY['resolucion_manual'], true, 'inicial', '00000000-0000-4000-8000-0000000000a1', true), ('00000000-0000-4000-8000-0000000000e2', 1, ARRAY['resolucion_manual'], true, 'inicial', '00000000-0000-4000-8000-0000000000a1', true),
  ('00000000-0000-4000-8000-0000000000e3', 1, ARRAY['resolucion_manual'], false, 'inicial', '00000000-0000-4000-8000-0000000000a1', true);
INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'Equipo Uno', 'UNO', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'Equipo Dos', 'DOS', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e1', 'Equipo Tres', 'TRE', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e1', 'Equipo Cuatro', 'CUA', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000e2', 'Equipo Cinco', 'CIN', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f6', '00000000-0000-4000-8000-0000000000e2', 'Equipo Seis', 'SEI', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000e3', 'Equipo Siete', 'SIE', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f8', '00000000-0000-4000-8000-0000000000e3', 'Equipo Ocho', 'OCH', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.calendario (id, torneo_id, version, algoritmo, modo_orden, orden, vueltas, jornadas, partidos, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000e1', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000f4']::uuid[], 1, 3, 6, '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000e2', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000f6']::uuid[], 1, 1, 1, '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-0000000000e3', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000f8']::uuid[], 1, 1, 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.jornada (id, torneo_id, calendario_id, numero, vuelta) VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 1, 1), ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 2, 1), ('00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 3, 1), ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', 1, 1), ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000d3', 1, 1);
INSERT INTO app.partido (id, torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000011', 1, '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2'), ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000011', 1, '00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000f4'),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000012', 1, '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f3'), ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000012', 1, '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f4'),
  ('00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000013', 1, '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f4'), ('00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000013', 1, '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f3'),
  ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000021', 1, '00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000f6'), ('00000000-0000-4000-8000-0000000000c8', '00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-000000000031', 1, '00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000f8');
-- Liga A: organizadores O1 (a3) y O2 (a8). Conflictos: O1 delegado de UNO; dueño a1 delegado de DOS; editor aB delegado REVOCADO de TRE (persiste, Q-45 C).
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a8', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'delegado', '00000000-0000-4000-8000-0000000000f1', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a1', 'delegado', '00000000-0000-4000-8000-0000000000f2', 'dueno', '00000000-0000-4000-8000-0000000000a2', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000ab', 'delegado', '00000000-0000-4000-8000-0000000000f3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a9', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000aa', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = '00000000-0000-4000-8000-0000000000a1', motivo_revocacion = 'sintético' WHERE usuario_id = '00000000-0000-4000-8000-0000000000ab' AND rol = 'delegado';
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000ab', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
INSERT INTO app.asignacion_editor_partido (torneo_id, partido_id, editor_id, asignado_por) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-0000000000ab', '00000000-0000-4000-8000-0000000000a1');

-- ===== Estructura y privilegios =====
SELECT ok(to_regclass('app.historial_resultado') IS NOT NULL AND to_regclass('app.operacion_partido') IS NOT NULL, 'existen el historial de resultados y la tabla de operaciones idempotentes');
SELECT ok((SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('app.historial_resultado'::regclass, 'app.operacion_partido'::regclass)), 'RLS forzado en ambas tablas');
SELECT ok(NOT has_table_privilege('authenticated', 'app.historial_resultado', 'SELECT') AND NOT has_table_privilege('anon', 'app.operacion_partido', 'SELECT')
          AND NOT has_table_privilege('app_gateway', 'app.historial_resultado', 'INSERT') AND NOT has_table_privilege('authenticated', 'app.partido', 'UPDATE'), 'sin acceso directo a tablas desde roles de la API ni la pasarela');
SELECT ok(has_function_privilege('authenticated', 'app.operar_partido(uuid, uuid, uuid, text, integer, uuid, jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'app.operar_partido(uuid, uuid, uuid, text, integer, uuid, jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'app.obtener_resultados(uuid)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.mis_partidos()', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'app.historial_partido(uuid, uuid)', 'EXECUTE'), 'las cuatro funciones públicas de 5E-1: solo authenticated');
SELECT ok(NOT has_function_privilege('authenticated', 'app.autorizar_5e(uuid, text, uuid, uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.es_editor_asignado_5e(uuid, uuid, uuid)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'app.json_resultado_5e(app.partido, integer)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.error_restriccion_5e(text, text)', 'EXECUTE'), 'los ayudantes internos no se exponen');
SELECT ok(NOT has_function_privilege('authenticated', 'app.cerrar_intento(uuid, text, text, text)', 'EXECUTE') AND has_function_privilege('app_gateway', 'app.cerrar_intento(uuid, text, text, text)', 'EXECUTE'), 'cerrar_intento sigue siendo solo de la pasarela');
SELECT is((SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('operar_partido','obtener_resultados','mis_partidos','historial_partido','autorizar_5e','es_editor_asignado_5e','json_resultado_5e','json_equipo_5e','acciones_partido_5e','marcador_valido_5e','error_restriccion_5e')
            AND (NOT p.prosecdef OR p.proconfig IS NULL OR NOT 'search_path=pg_catalog' = ANY (p.proconfig))), 0, 'todas SECURITY DEFINER con search_path = pg_catalog');
SELECT is((SELECT count(*)::int FROM app.operacion_sujeta_rt14 WHERE operacion LIKE 'partido.%' AND operacion <> 'partido.ajustar'), 11, 'once operaciones deportivas sujetas a RT-14 (8 de 5E-1 y 3 de eventos)');
SELECT ok(EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.partido'::regclass AND conname = 'partido_estado_5e'), 'CHECK de estados de 5E y coherencia de marcador/W.O. declarados');

-- ===== Sin permiso: usuario sin rol y operación sobre un torneo ajeno =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'sin rol: obtener_resultados denegado como valor');
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1)$$, 'TC403', 'acceso_denegado', 'sin rol: operar denegado');
SELECT is(app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1') ->> 'ok', 'false', 'sin rol: historial denegado');
SELECT is(jsonb_array_length(app.mis_partidos() -> 'items'), 0, 'sin rol: sin partidos propios');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c1'), 'programado:---:-:v1', 'la denegación no cambió nada');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo$$), 0, 'ningún inicio de torneo todavía (generar o publicar no inicia)');

-- ===== Inicio: organizador sin conflicto (O2) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') -> 'resumen' ->> 'programados', '6', 'vista: 6 partidos programados');
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') ->> 'torneo_iniciado', 'false', 'vista: el torneo aún no está iniciado');
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') -> 'jornadas' -> 0 -> 'partidos' -> 0 -> 'acciones', '["iniciar","finalizar","wo"]'::jsonb, 'acciones de un partido programado para el organizador');
SELECT is(pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1, '{}'::jsonb, '00000000-0000-4000-8000-0000000000a0') -> 'partido' ->> 'estado', 'en_juego', 'O2 inicia C1');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c1'), 'en_juego:0-0:-:v2', 'C1: en juego 0-0, versión 2');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND partido_id = '00000000-0000-4000-8000-0000000000c1' AND estado_nuevo = 'en_juego'$$), 1, 'el primer partido que sale de programado registró el inicio histórico');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion = 'torneo.iniciado' AND torneo_id = '00000000-0000-4000-8000-0000000000e1'$$), 1, 'auditoría torneo.iniciado');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion = 'partido.iniciado' AND entidad_id = '00000000-0000-4000-8000-0000000000c1' AND rol_actor = 'organizador' AND origen = 'api'$$), 1, 'auditoría partido.iniciado (actor, rol y origen)');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.historial_resultado WHERE partido_id = '00000000-0000-4000-8000-0000000000c1' AND operacion = 'iniciar' AND estado_anterior = 'programado' AND estado_nuevo = 'en_juego' AND origen = 'en_linea'$$), 1, 'historial: una fila de inicio');
SELECT is(app.torneo_iniciado('00000000-0000-4000-8000-0000000000e1'), true, 'torneo_iniciado verdadero');
SELECT is(app.consecuencias_regeneracion_5d('00000000-0000-4000-8000-0000000000e1') ->> 'todos_programados', 'false', 'la regeneración del calendario queda bloqueada tras el inicio');

-- ===== Idempotencia, versión y marcador =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1, '{}'::jsonb, '00000000-0000-4000-8000-0000000000a0') ->> 'repetida', 'true', 'reenviar la misma operación devuelve la respuesta original');
SELECT is(pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1, '{}'::jsonb, '00000000-0000-4000-8000-0000000000a0') -> 'partido' ->> 'version', '2', 'la respuesta repetida conserva la versión original');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":1,"goles_visitante":0}'::jsonb, '00000000-0000-4000-8000-0000000000a0')$$, 'TC409', 'clave_idempotencia_reutilizada', 'la misma clave con otra solicitud se rechaza');
RESET ROLE;
SELECT is(pg_temp.n($$SELECT count(*) FROM app.historial_resultado WHERE partido_id = '00000000-0000-4000-8000-0000000000c1'$$), 1, 'diez reenvíos no duplican historial');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion = 'partido.iniciado' AND entidad_id = '00000000-0000-4000-8000-0000000000c1'$$), 1, 'ni auditoría');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.resultado_intento r JOIN app.intento_operacion i ON i.id = r.intento_id WHERE i.operacion = 'partido.iniciar' AND r.resultado = 'ejecutada'$$), 3, 'cada intento (también los repetidos) queda cerrado como ejecutado');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1, '{"goles_local":1,"goles_visitante":0}'::jsonb)$$, 'TC409', 'version_desactualizada', 'versión desactualizada: sin sobrescritura silenciosa');
SELECT is(pg_temp.detalle_conflicto() ->> 'id', '00000000-0000-4000-8000-0000000000c1', 'RD-RES-04: el conflicto adjunta el estado vigente del mismo partido');
SELECT is('v' || (pg_temp.detalle_conflicto() ->> 'version'), split_part(pg_temp.est('00000000-0000-4000-8000-0000000000c1'), ':', 4), 'RD-RES-04: la versión adjunta es la vigente');
SELECT ok(NOT (pg_temp.detalle_conflicto() ? 'editor') AND NOT (pg_temp.detalle_conflicto()::text ~ '@'), 'RD-RES-04: sin correo ni datos del editor en el detalle');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":-1,"goles_visitante":0}'::jsonb)$$, 'TC422', 'entrada_invalida', 'marcador negativo rechazado');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":100,"goles_visitante":0}'::jsonb)$$, 'TC422', 'entrada_invalida', 'marcador 100 rechazado (tope 99)');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":1.5,"goles_visitante":0}'::jsonb)$$, 'TC422', 'entrada_invalida', 'marcador no entero rechazado');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":"2","goles_visitante":0}'::jsonb)$$, 'TC422', 'entrada_invalida', 'marcador como texto rechazado');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":1}'::jsonb)$$, 'TC422', 'entrada_invalida', 'marcador incompleto rechazado');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":1,"goles_visitante":0,"extra":1}'::jsonb)$$, 'TC422', 'entrada_invalida', 'esquema cerrado: clave desconocida rechazada');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":0,"goles_visitante":0}'::jsonb)$$, 'TC409', 'sin_cambios', 'marcador sin cambios rechazado');
SELECT throws_ok($$SELECT pg_temp.op('inventada', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2)$$, 'TC422', 'entrada_invalida', 'operación fuera del catálogo');
SELECT is(pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":99,"goles_visitante":0}'::jsonb) -> 'partido' ->> 'goles_local', '99', 'el tope 99 se acepta');
SELECT is(pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 3, '{"goles_local":2,"goles_visitante":1}'::jsonb) -> 'partido' ->> 'version', '4', 'marcador 2-1: versión 4');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c1'), 'en_juego:2-1:-:v4', 'los rechazos no dejaron cambios parciales');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.historial_resultado WHERE partido_id = '00000000-0000-4000-8000-0000000000c1'$$), 3, 'historial: inicio y dos marcadores');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'$$), 1, 'el inicio histórico sigue siendo único');

-- ===== Editor asignado: solo sus partidos y solo sus transiciones =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.mis_partidos() -> 'items'), 2, 'el editor ve solo sus 2 partidos');
SELECT is(app.mis_partidos() -> 'items' -> 0 -> 'acciones', '["iniciar","finalizar"]'::jsonb, 'el editor no recibe W.O. ni corrección entre sus acciones');
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', 1)$$, 'TC403', 'acceso_denegado', 'el editor no opera partidos de otro editor');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 4, '{"goles_local":3,"goles_visitante":1}'::jsonb)$$, 'TC403', 'acceso_denegado', 'el editor no opera partidos sin asignación');
SELECT throws_ok($$SELECT pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 1, '{"tipo":"doble","motivo":"ninguno se presentó"}'::jsonb)$$, 'TC403', 'acceso_denegado', 'el editor no declara W.O.');
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'el editor no consulta la vista administrativa');
SELECT is(pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 1) -> 'partido' ->> 'estado', 'en_juego', 'el editor inicia su partido sin 2FA');
SELECT is(pg_temp.op('suspender', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 2) -> 'partido' ->> 'estado', 'suspendido', 'el editor suspende su partido');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 3, '{"goles_local":1,"goles_visitante":0}'::jsonb)$$, 'TC409', 'transicion_no_permitida', 'suspendido: no se admiten cambios de marcador (RD-EVT-12, lectura estricta)');
SELECT throws_ok($$SELECT pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 3, '{"goles_local":1,"goles_visitante":0,"confirma":true}'::jsonb)$$, 'TC409', 'transicion_no_permitida', 'suspendido → finalizado NO está habilitada (Q-29), tampoco para el editor');
SELECT is(pg_temp.op('reanudar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 3) -> 'partido' ->> 'estado', 'en_juego', 'el editor reanuda su partido');
SELECT throws_ok($$SELECT pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 4, '{"goles_local":1,"goles_visitante":0}'::jsonb)$$, 'TC409', 'confirmacion_requerida', 'finalizar exige confirmación explícita (sin confirma)');
SELECT throws_ok($$SELECT pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 4, '{"goles_local":1,"goles_visitante":0,"confirma":false}'::jsonb)$$, 'TC409', 'confirmacion_requerida', 'finalizar exige confirmación explícita (confirma = false)');
SELECT is(pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 4, '{"goles_local":1,"goles_visitante":0,"confirma":true}'::jsonb) -> 'partido' ->> 'estado', 'finalizado', 'el editor finaliza con confirmación');
SELECT throws_ok($$SELECT pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 5, '{"goles_local":2,"goles_visitante":0,"motivo":"corrección no autorizada"}'::jsonb)$$, 'TC403', 'acceso_denegado', 'el editor no corrige resultados finalizados');
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 5)$$, 'TC409', 'transicion_no_permitida', 'un partido finalizado no se reabre en 5E-1');
SELECT throws_ok($$SELECT pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', 1, '{"confirma":true}'::jsonb)$$, 'TC422', 'marcador_obligatorio', 'no existe finalizado con marcador nulo (RD-RES-03)');
SELECT is(pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', 1, '{"goles_local":3,"goles_visitante":3,"confirma":true}'::jsonb) -> 'partido' ->> 'goles_visitante', '3', 'captura directa programado → finalizado con marcador');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c2'), 'finalizado:1-0:-:v5', 'C2 finalizado 1-0');
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c3'), 'finalizado:3-3:-:v2', 'C3 finalizado 3-3 desde programado');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1'$$), 1, 'más partidos iniciados no duplican el inicio del torneo');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion = 'torneo.iniciado' AND torneo_id = '00000000-0000-4000-8000-0000000000e1'$$), 1, 'torneo.iniciado se audita una sola vez');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion = 'partido.finalizado' AND rol_actor = 'editor' AND torneo_id = '00000000-0000-4000-8000-0000000000e1'$$), 2, 'auditoría con el rol del editor');

-- ===== Corrección por organizador (sin plazo, con motivo y historial) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 5, '{"goles_local":1,"goles_visitante":1}'::jsonb)$$, 'TC422', 'motivo_obligatorio', 'corregir sin motivo');
SELECT throws_ok($$SELECT pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 5, '{"goles_local":1,"goles_visitante":1,"motivo":"corto"}'::jsonb)$$, 'TC422', 'motivo_obligatorio', 'corregir con motivo de menos de 10 caracteres');
SELECT throws_ok($$SELECT pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 5, '{"goles_local":1,"goles_visitante":0,"motivo":"mismo marcador sin cambio"}'::jsonb)$$, 'TC409', 'sin_cambios', 'corregir con el mismo marcador');
SELECT throws_ok($$SELECT pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 4, '{"goles_local":1,"goles_visitante":1,"motivo":"el partido sigue en juego"}'::jsonb)$$, 'TC409', 'transicion_no_permitida', 'solo se corrigen partidos finalizados');
SELECT is(pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 5, '{"goles_local":1,"goles_visitante":1,"motivo":"Error de captura del marcador"}'::jsonb) -> 'partido' ->> 'estado', 'finalizado', 'corrección: sigue finalizado');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c2'), 'finalizado:1-1:-:v6', 'C2 corregido 1-1, versión 6');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.historial_resultado WHERE partido_id = '00000000-0000-4000-8000-0000000000c2' AND operacion = 'corregir' AND goles_local_antes = 1 AND goles_visitante_antes = 0 AND goles_local_despues = 1 AND goles_visitante_despues = 1 AND motivo = 'Error de captura del marcador' AND rol_actor = 'organizador'$$), 1, 'historial: resultado anterior, nuevo, motivo y actor');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion = 'resultado.corregido' AND entidad_id = '00000000-0000-4000-8000-0000000000c2' AND motivo = 'Error de captura del marcador'$$), 1, 'auditoría de la corrección con motivo');

-- ===== W.O. individual, doble y reversión (Q-21) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 1, '{"tipo":"local_ausente"}'::jsonb)$$, 'TC422', 'motivo_obligatorio', 'W.O. sin motivo');
SELECT throws_ok($$SELECT pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 1, '{"tipo":"nadie","motivo":"tipo no válido de ausencia"}'::jsonb)$$, 'TC422', 'entrada_invalida', 'W.O. con tipo inválido');
SELECT throws_ok($$SELECT pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 1, '{"tipo":"doble","motivo":"marcador impuesto por el cliente","goles_local":9,"goles_visitante":0}'::jsonb)$$, 'TC422', 'entrada_invalida', 'el cliente no impone el marcador del W.O.');
SELECT throws_ok($$SELECT pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 4, '{"tipo":"doble","motivo":"el partido ya empezó y está en juego"}'::jsonb)$$, 'TC409', 'transicion_no_permitida', 'W.O. solo desde programado');
SELECT is(pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 1, '{"tipo":"local_ausente","motivo":"El equipo local no se presentó"}'::jsonb) -> 'partido' ->> 'goles_visitante', '3', 'W.O. individual: marcador del reglamento a favor del presente');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c5'), 'wo:0-3:local_ausente:v2', 'C5: W.O. 0-3 (local ausente)');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 2)$$, 'TC409', 'transicion_no_permitida', 'un W.O. no se inicia');
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 2, '{"goles_local":1,"goles_visitante":0}'::jsonb)$$, 'TC409', 'transicion_no_permitida', 'un W.O. no admite marcador');
SELECT throws_ok($$SELECT pg_temp.op('revertir_wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 2, '{"motivo":"corto"}'::jsonb)$$, 'TC422', 'motivo_obligatorio', 'revertir W.O. exige motivo de 10+ caracteres');
SELECT is(pg_temp.op('revertir_wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 2, '{"motivo":"Declarado por error del árbitro"}'::jsonb) -> 'partido' ->> 'estado', 'programado', 'revertir W.O. → programado');
SELECT is(pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', 3, '{"tipo":"visitante_ausente","motivo":"El visitante no se presentó"}'::jsonb) -> 'partido' ->> 'goles_local', '3', 'W.O. del visitante: 3-0');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c5'), 'wo:3-0:visitante_ausente:v4', 'C5: W.O. 3-0 (visitante ausente), versión 4');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.historial_resultado WHERE partido_id = '00000000-0000-4000-8000-0000000000c5' AND operacion IN ('wo', 'revertir_wo')$$), 3, 'historial: W.O., reversión y nuevo W.O.');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.auditoria WHERE accion IN ('partido.wo_declarado', 'partido.wo_revertido') AND entidad_id = '00000000-0000-4000-8000-0000000000c5'$$), 3, 'auditoría de W.O. y reversión con motivo');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e1' AND partido_id = '00000000-0000-4000-8000-0000000000c1'$$), 1, 'el inicio histórico de Liga A sigue siendo C1');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', 1, '{"tipo":"doble","motivo":"Ninguno de los equipos se presentó"}'::jsonb) -> 'partido' ->> 'wo_tipo', 'doble', 'doble W.O. por el dueño');
SELECT throws_ok($$SELECT pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000c8', 1, '{"tipo":"doble","motivo":"W.O. con reglamento deshabilitado"}'::jsonb)$$, 'TC409', 'wo_no_habilitado', 'W.O. deshabilitado por el reglamento del torneo');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c6'), 'wo:0-0:doble:v2', 'C6: doble W.O. con marcador administrativo 0-0');
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c8'), 'programado:---:-:v1', 'C8 sin cambios tras el rechazo');

-- ===== Inicio irreversible: un W.O. revertido no deshace el inicio (Liga B) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e2') ->> 'torneo_iniciado', 'false', 'Liga B: aún no iniciada');
SELECT is(pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7', 1, '{"tipo":"doble","motivo":"Ninguno de los equipos se presentó"}'::jsonb) ->> 'inicio_registrado', 'true', 'el primer W.O. válido registra el inicio');
SELECT is(pg_temp.op('revertir_wo', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7', 2, '{"motivo":"Se declaró por error en el acta"}'::jsonb) -> 'partido' ->> 'estado', 'programado', 'el W.O. se revierte a programado');
RESET ROLE;
SELECT is(app.torneo_iniciado('00000000-0000-4000-8000-0000000000e2'), true, 'el torneo SIGUE iniciado aunque todos los partidos vuelvan a programado');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2' AND partido_id = '00000000-0000-4000-8000-0000000000c7' AND estado_nuevo = 'wo'$$), 1, 'el registro histórico del inicio permanece intacto');
SELECT is(app.consecuencias_regeneracion_5d('00000000-0000-4000-8000-0000000000e2') ->> 'todos_programados', 'false', 'la regeneración sigue bloqueada tras revertir el W.O. (hecho irreversible)');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7', 3) ->> 'inicio_registrado', 'false', 'un inicio posterior no reemplaza ni repite el inicio histórico');
RESET ROLE;
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2'$$), 1, 'un único inicio por torneo');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo WHERE torneo_id = '00000000-0000-4000-8000-0000000000e2' AND estado_nuevo = 'wo'$$), 1, 'conserva el estado con el que se inició');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.inicio_torneo$$), 2, 'Liga A y Liga B iniciadas; Liga C no');

-- ===== RT-14: conflicto de interés por efecto (dueño incluido; el conflicto histórico persiste) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', 1)$$, 'TC403', 'conflicto_interes', 'el dueño delegado de DOS no opera un partido de DOS');
SELECT throws_ok($$SELECT pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', 1, '{"tipo":"doble","motivo":"el dueño no puede declarar este W.O."}'::jsonb)$$, 'TC403', 'conflicto_interes', 'ni declara W.O. sobre su equipo');
SELECT is((SELECT p -> 'acciones' FROM jsonb_array_elements(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') -> 'jornadas') j, jsonb_array_elements(j -> 'partidos') p WHERE p ->> 'id' = '00000000-0000-4000-8000-0000000000c4'), '[]'::jsonb, 'la vista no ofrece acciones sobre partidos en conflicto');
SELECT is((SELECT p -> 'acciones' FROM jsonb_array_elements(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') -> 'jornadas') j, jsonb_array_elements(j -> 'partidos') p WHERE p ->> 'id' = '00000000-0000-4000-8000-0000000000c2'), '["corregir"]'::jsonb, 'y sí sobre los que no lo están');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 4, '{"goles_local":3,"goles_visitante":1}'::jsonb)$$, 'TC403', 'conflicto_interes', 'O1 (delegado de UNO) no captura el partido de UNO');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000ab', '00000000-0000-4000-8000-0000000000bb', 'aal1');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', 1)$$, 'TC403', 'conflicto_interes', 'el conflicto histórico (delegado revocado) también alcanza al editor');
SELECT is(app.mis_partidos() -> 'items' -> 0 -> 'acciones', '[]'::jsonb, 'mis_partidos no ofrece acciones en conflicto');
RESET ROLE;
SELECT is(pg_temp.est('00000000-0000-4000-8000-0000000000c4'), 'programado:---:-:v1', 'los rechazos RT-14 no dejaron cambios');
-- Editor limpio sobre su partido y direct UPDATE en suspendido
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000ba', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', 1) -> 'partido' ->> 'estado', 'en_juego', 'el segundo editor opera su propio partido');
SELECT is(pg_temp.op('suspender', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', 2, '{"motivo":"Lluvia intensa"}'::jsonb) -> 'partido' ->> 'estado', 'suspendido', 'suspender con motivo opcional');
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', 6)$$, 'TC403', 'acceso_denegado', 'el segundo editor no opera el partido del primero');
RESET ROLE;

-- ===== Lecturas: historial y aislamiento =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') -> 'items'), 5, 'el editor asignado ve el historial de su partido (5 cambios)');
SELECT is(app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') -> 'items' -> 0 ->> 'operacion', 'corregir', 'el historial va del más reciente al más antiguo');
SELECT is(app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') -> 'items' -> 0 ->> 'actor', NULL, 'el editor no ve la identidad de otros actores');
SELECT is(app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1') ->> 'ok', 'false', 'el editor no ve el historial de un partido que no es suyo');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SET LOCAL ROLE authenticated;
SELECT is(app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') -> 'items' -> 0 ->> 'actor', 'organizador2@ejemplo.invalid', 'el organizador ve quién corrigió');
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e1') -> 'resumen', '{"total":6,"programados":0,"en_juego":1,"suspendidos":1,"finalizados":2,"wo":2}'::jsonb, 'resumen por estado de Liga A');
SELECT is(app.obtener_resultados('00000000-0000-4000-8000-0000000000e2') ->> 'ok', 'false', 'el organizador de Liga A no consulta Liga B');
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7', 4)$$, 'TC403', 'acceso_denegado', 'ni opera partidos de Liga B');
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c7', 4)$$, 'TC422', 'entrada_invalida', 'un partido de otro torneo no se alcanza con el torneo propio');
SELECT throws_ok($$SELECT app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c7')$$, 'TC422', 'entrada_invalida', 'el historial tampoco cruza torneos');
RESET ROLE;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000ba', 'aal1');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.mis_partidos() -> 'items'), 1, 'el segundo editor ve solo su partido');
SELECT is(app.historial_partido('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') ->> 'ok', 'false', 'y no el historial de partidos ajenos');
RESET ROLE;

-- ===== Integridad en la base ante cualquier escritor =====
SELECT throws_ok($$UPDATE app.partido SET estado = 'programado', goles_local = NULL, goles_visitante = NULL, version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC409', 'transicion_no_permitida', 'en juego → programado no existe');
SELECT throws_ok($$UPDATE app.partido SET estado = 'en_juego', version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c2'$$, 'TC409', 'transicion_no_permitida', 'finalizado → en juego (reabrir) no está habilitada en 5E-1');
SELECT throws_ok($$UPDATE app.partido SET estado = 'finalizado', version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c4'$$, 'TC409', 'transicion_no_permitida', 'suspendido → finalizado no está habilitada');
SELECT throws_ok($$UPDATE app.partido SET goles_local = 1, goles_visitante = 1, version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c8'$$, '23514', NULL, 'un partido programado no tiene marcador');
SELECT throws_ok($$UPDATE app.partido SET estado = 'en_juego', version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c8'$$, '23514', NULL, 'un partido en juego exige marcador');
SELECT throws_ok($$UPDATE app.partido SET estado = 'wo', goles_local = 0, goles_visitante = 0, version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c8'$$, '23514', NULL, 'un W.O. exige su tipo');
SELECT throws_ok($$UPDATE app.partido SET goles_local = 100, version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, '23514', NULL, 'el marcador no pasa de 99 en la base');
SELECT throws_ok($$UPDATE app.partido SET torneo_id = '00000000-0000-4000-8000-0000000000e2', version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC403', 'columna_inmutable', 'el torneo del partido es inmutable');
SELECT throws_ok($$UPDATE app.partido SET local_id = visitante_id, visitante_id = local_id, version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC409', 'partido_no_programado', 'la estructura solo cambia en partidos programados');
SELECT throws_ok($$UPDATE app.partido SET goles_local = 5, version = version + 5, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC409', 'version_desactualizada', 'la versión avanza de uno en uno');
SELECT throws_ok($$UPDATE app.historial_resultado SET motivo = 'alterado'$$, 'TC403', NULL, 'historial: sin UPDATE');
SELECT throws_ok($$DELETE FROM app.historial_resultado$$, 'TC403', NULL, 'historial: sin DELETE');
SELECT throws_ok($$TRUNCATE app.historial_resultado CASCADE$$, 'TC403', NULL, 'historial: sin TRUNCATE');
SELECT throws_ok($$UPDATE app.operacion_partido SET operacion = 'x'$$, 'TC403', NULL, 'operaciones: sin UPDATE');
SELECT throws_ok($$DELETE FROM app.operacion_partido$$, 'TC403', NULL, 'operaciones: sin DELETE');
SELECT throws_ok($$INSERT INTO app.historial_resultado (torneo_id, partido_id, version_resultante, operacion, estado_anterior, estado_nuevo, actor_id, rol_actor, clave_operacion) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 90, 'corregir', 'finalizado', 'finalizado', '00000000-0000-4000-8000-0000000000a1', 'dueno', gen_random_uuid())$$, '23514', NULL, 'una corrección sin motivo no entra al historial');
SELECT throws_ok($$INSERT INTO app.historial_resultado (torneo_id, partido_id, version_resultante, operacion, estado_anterior, estado_nuevo, actor_id, rol_actor, clave_operacion) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, 'iniciar', 'programado', 'en_juego', '00000000-0000-4000-8000-0000000000a1', 'dueno', gen_random_uuid())$$, '23505', NULL, 'una sola fila de historial por versión del partido');
SELECT throws_ok($$INSERT INTO app.historial_resultado (torneo_id, partido_id, version_resultante, operacion, estado_anterior, estado_nuevo, actor_id, rol_actor, clave_operacion) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c7', 90, 'iniciar', 'programado', 'en_juego', '00000000-0000-4000-8000-0000000000a1', 'dueno', gen_random_uuid())$$, '23503', NULL, 'el historial no cruza torneos (clave foránea compuesta)');
-- Calendario archivado: no se capturan resultados
UPDATE app.calendario SET estado = 'archivado', archivado_por = '00000000-0000-4000-8000-0000000000a1', archivado_en = now() WHERE id = '00000000-0000-4000-8000-0000000000d3';
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000c8', 1)$$, 'TC409', 'calendario_archivado', 'un calendario archivado no admite resultados');
RESET ROLE;
-- Todos los intentos de las operaciones exitosas quedaron cerrados como ejecutados; las denegaciones no los dejaron a medias en esta unidad.
SELECT is(pg_temp.n($$SELECT count(*) FROM app.intento_operacion i WHERE i.operacion LIKE 'partido.%' AND i.operacion <> 'partido.ajustar' AND EXISTS (SELECT 1 FROM app.resultado_intento r WHERE r.intento_id = i.id)$$) > 0, true, 'hay intentos cerrados como ejecutados');
SELECT is(pg_temp.n($$SELECT count(*) FROM app.torneo WHERE estado <> 'borrador'$$), 0, 'ningún cambio automático de torneo.estado en 5E-1');

SELECT * FROM finish();
ROLLBACK;
