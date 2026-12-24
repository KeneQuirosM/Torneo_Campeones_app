-- pgTAP · OFF-20 incidencias de sincronización (migración 021): solo metadatos, aislamiento por torneo, quién registra y quién consulta, idempotencia,
-- solo anexado y privilegios. Datos sintéticos (@ejemplo.invalid).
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


-- Fixture rápido: torneo con 4 equipos (Alfa, Beta, Gama, Delta), criterios dados y partidos [local, visitante, gl, gv, jornada, estado, wo_tipo] con letras A–D.
CREATE FUNCTION pg_temp.nuevo(p_nombre text, p_crit text[], p_part jsonb) RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE t uuid := gen_random_uuid(); c uuid := gen_random_uuid(); ids uuid[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()]; x jsonb; j uuid; nj integer;
  dueno uuid := '00000000-0000-4000-8000-0000000000a1';
BEGIN
  INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES (t, p_nombre, '2026', 1, dueno);
  INSERT INTO app.reglamento_version (torneo_id, version, criterios, wo_activo, motivo, actor_id, vigente) VALUES (t, 1, p_crit, true, 'inicial', dueno, true);
  INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
    (ids[1], t, 'Alfa', 'ALF', '#0A2358', '#FFFFFF', dueno), (ids[2], t, 'Beta', 'BET', '#0A2358', '#FFFFFF', dueno), (ids[3], t, 'Gama', 'GAM', '#0A2358', '#FFFFFF', dueno), (ids[4], t, 'Delta', 'DEL', '#0A2358', '#FFFFFF', dueno);
  SELECT count(DISTINCT (e ->> 4)::int) INTO nj FROM jsonb_array_elements(p_part) e;
  INSERT INTO app.calendario (id, torneo_id, version, algoritmo, modo_orden, orden, vueltas, jornadas, partidos, creado_por) VALUES (c, t, 1, 'circulo-v1', 'manual', ids, 1, nj, jsonb_array_length(p_part), dueno);
  FOR x IN SELECT value FROM jsonb_array_elements(p_part) LOOP
    SELECT id INTO j FROM app.jornada WHERE calendario_id = c AND numero = (x ->> 4)::int;
    IF j IS NULL THEN j := gen_random_uuid(); INSERT INTO app.jornada (id, torneo_id, calendario_id, numero, vuelta) VALUES (j, t, c, (x ->> 4)::int, 1); END IF;
    INSERT INTO app.partido (torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id, estado, goles_local, goles_visitante, wo_tipo)
    VALUES (t, c, j, 1, ids[ascii(x ->> 0) - 64], ids[ascii(x ->> 1) - 64], COALESCE(x ->> 5, 'finalizado'), (x ->> 2)::int, (x ->> 3)::int, x ->> 6);
  END LOOP;
  RETURN t;
END $f$;
CREATE FUNCTION pg_temp.sql(p_sql text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN EXECUTE p_sql; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.nuevo(text, text[], jsonb), pg_temp.sql(text) TO PUBLIC;

SELECT ok(NOT has_function_privilege('anon', 'app.listar_incidencias_sin_conexion(uuid)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.registrar_incidencia_sin_conexion(uuid, uuid, uuid, integer, text, text, text, text)', 'EXECUTE'), 'anon no registra ni consulta incidencias');
SELECT ok(NOT has_table_privilege('authenticated', 'app.incidencia_sin_conexion', 'SELECT') AND NOT has_table_privilege('authenticated', 'app.incidencia_sin_conexion', 'INSERT') AND NOT has_table_privilege('anon', 'app.incidencia_sin_conexion', 'SELECT'), 'la tabla no es accesible directamente');
SELECT ok((SELECT c.relrowsecurity AND c.relforcerowsecurity FROM pg_class c WHERE c.oid = 'app.incidencia_sin_conexion'::regclass), 'RLS habilitado y forzado');
SELECT is((SELECT string_agg(attname::text, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'app.incidencia_sin_conexion'::regclass AND attnum > 0 AND NOT attisdropped),
  'id,torneo_id,partido_id,usuario_id,clave,secuencia,tipo,operacion,estado,codigo,creado_en', 'solo metadatos: ninguna columna guarda el contenido de la captura');

SELECT set_config('t.t', pg_temp.nuevo('Liga A', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","B",null,null,1,"programado"]]'::jsonb)::text, true);
SELECT set_config('t.u', pg_temp.nuevo('Liga B', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","B",null,null,1,"programado"]]'::jsonb)::text, true);
SELECT set_config('t.p', (SELECT id::text FROM app.partido WHERE torneo_id = current_setting('t.t')::uuid), true), set_config('t.q', (SELECT id::text FROM app.partido WHERE torneo_id = current_setting('t.u')::uuid), true);
SELECT set_config('t.k', gen_random_uuid()::text, true);
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
  SELECT current_setting('t.t')::uuid, u, 'editor', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético' FROM unnest(ARRAY['00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000aa']::uuid[]) u;
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES
  (current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a3', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),
  (current_setting('t.u')::uuid, '00000000-0000-4000-8000-0000000000a8', 'organizador', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
-- a9: editor RETIRADO del partido (reasignación, CL-47).
INSERT INTO app.asignacion_editor_partido (torneo_id, partido_id, editor_id, estado, hasta, asignado_por, retirado_por, motivo_retiro)
  VALUES (current_setting('t.t')::uuid, current_setting('t.p')::uuid, '00000000-0000-4000-8000-0000000000a9', 'retirada', now(), '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', 'reasignado');
CREATE FUNCTION pg_temp.inc(p_codigo text DEFAULT 'acceso_denegado', p_estado text DEFAULT 'rechazada', p_t text DEFAULT 't.t', p_p text DEFAULT 't.p') RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT app.registrar_incidencia_sin_conexion(current_setting(p_t)::uuid, current_setting(p_p)::uuid, current_setting('t.k')::uuid, 1, 'partido', 'marcador', p_estado, p_codigo) ->> 'registrada'
$$;
GRANT EXECUTE ON FUNCTION pg_temp.inc(text, text, text, text) TO PUBLIC;

SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.inc()$$, 'TC401', 'sesion_no_vigente', 'sin sesión no se registra');
SELECT throws_ok($$SELECT app.listar_incidencias_sin_conexion(current_setting('t.t')::uuid)$$, 'TC401', 'sesion_no_vigente', 'sin sesión no se consulta');

SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SELECT is(pg_temp.inc(), 'true', 'el editor retirado deja rastro de lo que el servidor le rechazó');
SELECT is(pg_temp.inc(), 'false', 'un reenvío no duplica la incidencia');
SELECT is(pg_temp.inc('version_desactualizada', 'en_conflicto'), 'true', 'el conflicto se registra aparte');
SELECT throws_ok($$SELECT pg_temp.inc('Texto libre: Juan')$$, 'TC422', 'entrada_invalida', 'el código no admite texto libre');
SELECT throws_ok($$SELECT pg_temp.inc('x', 'confirmada')$$, 'TC422', 'entrada_invalida', 'solo en conflicto o rechazada');
SELECT throws_ok($$SELECT pg_temp.inc('x', 'rechazada', 't.t', 't.q')$$, 'TC422', 'entrada_invalida', 'el partido debe ser del torneo');
SELECT throws_ok($$SELECT pg_temp.inc('x', 'rechazada', 't.u', 't.q')$$, 'TC403', 'sin_permiso', 'no se deja rastro en un torneo ajeno');
SELECT ok(NOT COALESCE((app.listar_incidencias_sin_conexion(current_setting('t.t')::uuid) ->> 'ok')::boolean, false), 'un editor no consulta las incidencias');

SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SELECT throws_ok($$SELECT pg_temp.inc()$$, 'TC403', 'sin_permiso', 'quien no tiene relación con el partido no registra');

SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SELECT set_config('t.v', app.listar_incidencias_sin_conexion(current_setting('t.t')::uuid)::text, true);
SELECT is(current_setting('t.v')::jsonb -> 'resumen', '{"en_conflicto": 1, "rechazadas": 1}'::jsonb, 'el organizador del torneo ve el resumen');
SELECT is((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(current_setting('t.v')::jsonb #> '{items,0}') k), 'codigo,creado_en,editor,estado,id,operacion,partido_id,secuencia,tipo', 'la consulta entrega solo metadatos');
SELECT ok(NOT COALESCE((app.listar_incidencias_sin_conexion(current_setting('t.u')::uuid) ->> 'ok')::boolean, false), 'el organizador no ve las de otro torneo');

SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SELECT ok(NOT COALESCE((app.listar_incidencias_sin_conexion(current_setting('t.t')::uuid) ->> 'ok')::boolean, false), 'otro organizador no ve las de este torneo');
SELECT is(app.listar_incidencias_sin_conexion(current_setting('t.u')::uuid) -> 'items', '[]'::jsonb, 'su torneo no tiene incidencias');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'aal1');
SELECT ok(NOT COALESCE((app.listar_incidencias_sin_conexion(current_setting('t.t')::uuid) ->> 'ok')::boolean, false), 'sin segundo factor no se consulta');

RESET ROLE;
SELECT throws_ok($$SELECT pg_temp.sql('UPDATE app.incidencia_sin_conexion SET codigo = ''x''')$$, 'TC409', 'registro_solo_anexado', 'no se modifica');
SELECT throws_ok($$SELECT pg_temp.sql('DELETE FROM app.incidencia_sin_conexion')$$, 'TC409', 'registro_solo_anexado', 'no se borra');
SELECT * FROM finish();
ROLLBACK;
