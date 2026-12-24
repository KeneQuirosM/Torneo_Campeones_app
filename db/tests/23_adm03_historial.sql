-- pgTAP · RF-ADM-03 · Historial con filtros: alcance por rol, acceso cruzado, cada filtro, días de Costa Rica y paginación. Datos sintéticos.
BEGIN;
SELECT no_plan();
INSERT INTO app.usuario (id, correo, estado) SELECT ('00000000-0000-4000-8000-0000000000a' || n)::uuid, c || '@ejemplo.invalid', 'activo'
  FROM (VALUES (1, 'dueno'), (3, 'organizador1'), (8, 'organizador2'), (4, 'editor'), (5, 'delegado')) v(n, c);
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a8', 'organizador');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) SELECT ('00000000-0000-4000-8000-0000000000a' || n)::uuid, '\x0102030405', true FROM unnest(ARRAY[1, 3, 8]) n;
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) SELECT ('00000000-0000-4000-8000-0000000000b' || n)::uuid, ('00000000-0000-4000-8000-0000000000a' || n)::uuid,
  now() + interval '1 hour', NULL, CASE WHEN n IN (1, 3, 8) THEN 'aal2' ELSE 'aal1' END FROM unnest(ARRAY[1, 3, 8, 4, 5]) n;
CREATE FUNCTION pg_temp.ej(p_n integer, p_args text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb; v_aal text := CASE WHEN p_n IN (1, 3, 8) THEN 'aal2' ELSE 'aal1' END; v_t bigint := extract(epoch FROM now())::bigint;
BEGIN
  PERFORM set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', '00000000-0000-4000-8000-0000000000a' || p_n,
    'sid', '00000000-0000-4000-8000-0000000000b' || p_n, 'aal', v_aal, 'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', v_t - 60))
      || CASE WHEN v_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', v_t - 10)) ELSE '[]'::jsonb END)::text, true);
  SET LOCAL ROLE authenticated;
  EXECUTE 'SELECT app.listar_auditoria(' || p_args || ')' INTO r;
  RESET ROLE;
  RETURN r;
END $$;
CREATE FUNCTION pg_temp.ids(p jsonb) RETURNS text LANGUAGE sql AS $$ SELECT COALESCE(string_agg(e ->> 'motivo', ',' ORDER BY n), '') FROM jsonb_array_elements(p -> 'items') WITH ORDINALITY t(e, n) $$;
DO $$ BEGIN
  INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES
    ('00000000-0000-4000-8000-0000000000e1', 'Liga A', '2026', 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e2', 'Liga B', '2026', 1, '00000000-0000-4000-8000-0000000000a1');
  INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) SELECT id, 1, ARRAY['resolucion_manual'], 'inicial', creado_por, true FROM app.torneo WHERE nombre IN ('Liga A', 'Liga B');
END $$;
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'designación');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a8', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'designación');
-- Fechas en el límite del día de Costa Rica (UTC-6): r2 es el último instante del 10 y r3 el primero del 11.
INSERT INTO app.auditoria (ocurrido_en, actor_id, rol_actor, accion, entidad, torneo_id, motivo) VALUES
  ('2020-03-10 06:00:00+00', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo.creado', 'torneo', '00000000-0000-4000-8000-0000000000e1', 'r1'),
  ('2020-03-11 05:59:59+00', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'inscripcion.creada', 'inscripcion', '00000000-0000-4000-8000-0000000000e1', 'r2'),
  ('2020-03-11 06:00:00+00', '00000000-0000-4000-8000-0000000000a3', 'organizador', 'partido.iniciado', 'partido', '00000000-0000-4000-8000-0000000000e1', 'r3'),
  ('2020-03-11 12:00:00+00', '00000000-0000-4000-8000-0000000000a8', 'organizador', 'partido.iniciado', 'partido', '00000000-0000-4000-8000-0000000000e2', 'r4');

SELECT ok(NOT has_function_privilege('anon', 'app.listar_auditoria(uuid, integer, text, text, uuid, date, date)', 'EXECUTE'), 'el público no ejecuta el historial');
SELECT is((SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'listar_auditoria'), 1, 'una sola versión de la función');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$NULL, 50, NULL, p_desde => '2020-03-10', p_hasta => '2020-03-11'$$)), 'r4,r3,r2,r1', 'el dueño ve todos los torneos');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$NULL, 50, NULL, p_desde => '2020-03-10', p_hasta => '2020-03-10'$$)), 'r2,r1', '«hasta» incluye el día completo de Costa Rica');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$NULL, 50, NULL, p_desde => '2020-03-11', p_hasta => '2020-03-11'$$)), 'r4,r3', '«desde» empieza a medianoche de Costa Rica');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$NULL, 50, NULL, p_hasta => '2020-03-09'$$)), '', 'fuera de rango: vacío');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$NULL, 50, NULL, p_entidad => 'partido', p_hasta => '2020-12-31'$$)), 'r4,r3', 'filtro por entidad');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$NULL, 50, NULL, p_filtro_autor => '00000000-0000-4000-8000-0000000000a3', p_hasta => '2020-12-31'$$)), 'r3,r2', 'filtro por actor');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$'00000000-0000-4000-8000-0000000000e2', 50, NULL, p_entidad => 'partido', p_hasta => '2020-12-31'$$)), 'r4', 'torneo y entidad combinados');
SELECT is(pg_temp.ids(pg_temp.ej(3, $$'00000000-0000-4000-8000-0000000000e1', 50, NULL, p_hasta => '2020-12-31'$$)), 'r3,r2,r1', 'el organizador ve su torneo');
SELECT is(pg_temp.ids(pg_temp.ej(3, $$'00000000-0000-4000-8000-0000000000e1', 50, NULL, p_filtro_autor => '00000000-0000-4000-8000-0000000000a8'$$)), '', 'filtrar por alguien de otro torneo no revela nada');
SELECT is(pg_temp.ej(3, $$'00000000-0000-4000-8000-0000000000e2', 50, NULL$$) ->> 'codigo', 'acceso_denegado', 'el organizador no ve el historial de otro torneo');
SELECT is(pg_temp.ej(3, $$NULL, 50, NULL, p_entidad => 'partido'$$) ->> 'codigo', 'acceso_denegado', 'ni el de toda la plataforma');
SELECT is(pg_temp.ej(4, $$'00000000-0000-4000-8000-0000000000e1', 50, NULL$$) ->> 'codigo', 'acceso_denegado', 'el editor no tiene acceso');
SELECT is(pg_temp.ej(5, $$'00000000-0000-4000-8000-0000000000e1', 50, NULL$$) ->> 'codigo', 'acceso_denegado', 'el delegado no tiene acceso');
SELECT ok(pg_temp.ej(3, $$'00000000-0000-4000-8000-0000000000e1', 50, NULL$$)::text !~ 'organizador2|Liga B', 'ni los registros ni las opciones del organizador mencionan otros torneos');
SELECT is(pg_temp.ej(3, $$'00000000-0000-4000-8000-0000000000e1', 50, NULL$$) #> '{opciones,torneos}', '[]'::jsonb, 'el organizador no recibe lista de torneos');
SELECT ok(pg_temp.ej(1, $$NULL, 50, NULL$$) #> '{opciones,torneos}' @> '[{"nombre": "Liga A"}, {"nombre": "Liga B"}]', 'el dueño puede elegir cualquier torneo');
SELECT is(pg_temp.ids(pg_temp.ej(1, $$NULL, 2, NULL, p_hasta => '2020-12-31'$$)), 'r4,r3', 'primera página filtrada');
SELECT is(pg_temp.ids(pg_temp.ej(1, format('NULL, 2, %L, p_hasta => %L', pg_temp.ej(1, $$NULL, 2, NULL, p_hasta => '2020-12-31'$$) ->> 'siguiente', '2020-12-31'))), 'r2,r1', 'la segunda página conserva el filtro, sin saltos ni repetidos');
SELECT throws_ok($$SELECT pg_temp.ej(1, 'NULL, 50, NULL, p_desde => ''2020-03-11'', p_hasta => ''2020-03-10''')$$, 'TC422', 'rango_invalido', 'rango invertido');
SELECT * FROM finish();
ROLLBACK;
