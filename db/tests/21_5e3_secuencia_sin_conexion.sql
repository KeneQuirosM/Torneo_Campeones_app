-- pgTAP · 5E-3 secuencia sin conexión (migración 020): contigüidad entre lotes, huecos, duplicados idempotentes, rechazo definitivo (D-11),
-- aislamiento entre usuarios, solo anexado, privilegios y entradas inválidas. Datos sintéticos (@ejemplo.invalid).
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
CREATE FUNCTION pg_temp.filas() RETURNS SETOF app.secuencia_sin_conexion LANGUAGE sql SECURITY DEFINER AS $$ SELECT * FROM app.secuencia_sin_conexion WHERE usuario_id = '00000000-0000-4000-8000-0000000000a9' $$;
GRANT EXECUTE ON FUNCTION pg_temp.nuevo(text, text[], jsonb), pg_temp.sql(text), pg_temp.filas() TO PUBLIC;

-- ===== Privilegios y estructura =====
SELECT ok(has_function_privilege('authenticated', 'app.serie_sin_conexion(uuid, uuid, integer, uuid, text)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.serie_sin_conexion(uuid, uuid, integer, uuid, text)', 'EXECUTE'), 'solo authenticated ejecuta serie_sin_conexion');
SELECT ok(NOT has_table_privilege('authenticated', 'app.secuencia_sin_conexion', 'SELECT') AND NOT has_table_privilege('anon', 'app.secuencia_sin_conexion', 'SELECT') AND NOT has_table_privilege('authenticated', 'app.secuencia_sin_conexion', 'INSERT'), 'la tabla no es accesible directamente por authenticated ni anon');
SELECT ok((SELECT c.relrowsecurity AND c.relforcerowsecurity FROM pg_class c WHERE c.oid = 'app.secuencia_sin_conexion'::regclass), 'RLS habilitado y forzado');

SELECT set_config('t.t', pg_temp.nuevo('Liga secuencia', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","B",null,null,1,"programado"],["C","D",null,null,1,"programado"]]'::jsonb)::text, true);
SELECT set_config('t.p', (SELECT id::text FROM app.partido WHERE torneo_id = current_setting('t.t')::uuid ORDER BY id LIMIT 1), true);
SELECT set_config('t.s', gen_random_uuid()::text, true);
SELECT set_config('t.k1', gen_random_uuid()::text, true); SELECT set_config('t.k2', gen_random_uuid()::text, true); SELECT set_config('t.k3', gen_random_uuid()::text, true); SELECT set_config('t.k9', gen_random_uuid()::text, true);
CREATE FUNCTION pg_temp.ser(p_sec integer, p_clave text, p_accion text, p_serie text DEFAULT NULL) RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT app.serie_sin_conexion(current_setting('t.p')::uuid, COALESCE(p_serie, current_setting('t.s'))::uuid, p_sec, p_clave::uuid, p_accion) ->> 'estado'
$$;
CREATE FUNCTION pg_temp.otro_partido() RETURNS TABLE (id uuid) LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM app.partido WHERE torneo_id = current_setting('t.t')::uuid AND id <> current_setting('t.p')::uuid LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION pg_temp.otro_partido() TO PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.ser(integer, text, text, text) TO PUBLIC;

-- ===== Contigüidad y duplicados (editor 1) =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SELECT is(pg_temp.ser(1, current_setting('t.k1'), 'verificar'), 'siguiente', 'la primera secuencia de una serie nueva es 1');
SELECT is(pg_temp.ser(2, current_setting('t.k2'), 'verificar'), 'hueco', 'saltar a la 2 sin aplicar la 1 es un hueco');
SELECT is(pg_temp.ser(51, current_setting('t.k9'), 'verificar'), 'hueco', 'un lote posterior (51) que llega antes que el primero es un hueco');
SELECT is(pg_temp.ser(1, current_setting('t.k1'), 'aplicada'), 'aplicada', 'registra la 1 como aplicada');
SELECT is(pg_temp.ser(1, current_setting('t.k1'), 'aplicada'), 'aplicada', 'registrar dos veces lo mismo es idempotente');
SELECT is(pg_temp.ser(1, current_setting('t.k1'), 'verificar'), 'duplicada', 'reenviar la 1 con la misma clave es duplicada (idempotente)');
SELECT is(pg_temp.ser(1, current_setting('t.k9'), 'verificar'), 'secuencia_reutilizada', 'la misma secuencia con otra clave se rechaza');
SELECT is(pg_temp.ser(2, current_setting('t.k1'), 'verificar'), 'secuencia_reutilizada', 'la misma clave con otra secuencia se rechaza');
SELECT is(pg_temp.ser(2, current_setting('t.k2'), 'verificar'), 'siguiente', 'tras aplicar la 1, la 2 es la siguiente');
SELECT throws_ok($$SELECT pg_temp.ser(1, current_setting('t.k9'), 'aplicada')$$, 'TC409', 'secuencia_reutilizada', 'registrar otra clave sobre una secuencia ya registrada falla');

-- ===== Rechazo definitivo (D-11) y bloqueo de lo posterior (OFF-25) =====
SELECT is(pg_temp.ser(2, current_setting('t.k2'), 'rechazada'), 'rechazada', 'registra la 2 como rechazada');
SELECT is(pg_temp.ser(2, current_setting('t.k2'), 'verificar'), 'rechazada_previa', 'reenviar la rechazada no la vuelve válida');
SELECT is(pg_temp.ser(3, current_setting('t.k3'), 'verificar'), 'bloqueada_por_rechazo', 'lo posterior a una rechazada queda bloqueado');
SELECT throws_ok($$SELECT pg_temp.ser(2, current_setting('t.k2'), 'aplicada')$$, 'TC409', 'secuencia_reutilizada', 'una rechazada no puede registrarse luego como aplicada');
SELECT is(pg_temp.ser(1, current_setting('t.k1'), 'verificar', gen_random_uuid()::text), 'siguiente', 'una serie nueva empieza desde 1 sin heredar el rechazo');

-- ===== Aislamiento entre usuarios =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000ba', 'aal1');
SELECT is(pg_temp.ser(1, current_setting('t.k1'), 'verificar'), 'siguiente', 'otro usuario no ve ni hereda la secuencia del primero (misma serie y clave)');
SELECT is(pg_temp.ser(2, current_setting('t.k2'), 'verificar'), 'hueco', 'su cola es independiente: la 2 sigue siendo un hueco para él');
SELECT is((SELECT count(*)::int FROM pg_temp.filas()), 2, 'el primer usuario tiene 2 filas registradas (1 aplicada y 1 rechazada)');

-- ===== Reenvío reconocido (migración 025): versión con que se aplicó la propia operación =====
SELECT pg_temp.sql(format($q$INSERT INTO app.operacion_evento (usuario_id, clave, operacion, torneo_id, partido_id, huella, respuesta)
  VALUES ('00000000-0000-4000-8000-0000000000a9', %L, 'registrar', %L, %L, sha256('x'), '{"partido": {"version": 6}}')$q$, current_setting('t.k3'), current_setting('t.t'), current_setting('t.p')));
SELECT set_config('t.s2', gen_random_uuid()::text, true);
SELECT is((app.serie_sin_conexion(current_setting('t.p')::uuid, current_setting('t.s2')::uuid, 1, current_setting('t.k3')::uuid, 'verificar') ->> 'version_aplicada')::int, NULL, 'la operación aplicada por otra persona no se revela');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SELECT is(app.serie_sin_conexion(current_setting('t.p')::uuid, current_setting('t.s2')::uuid, 1, current_setting('t.k3')::uuid, 'verificar'), '{"estado": "siguiente", "version_aplicada": 5}'::jsonb, 'reconoce la propia operación aplicada aunque la serie no se hubiera anotado');
SELECT is(pg_temp.ser(1, current_setting('t.k3'), 'aplicada', current_setting('t.s2')), 'aplicada', 'y permite anotarla');
SELECT is(app.serie_sin_conexion(current_setting('t.p')::uuid, current_setting('t.s2')::uuid, 1, current_setting('t.k3')::uuid, 'verificar'), '{"estado": "duplicada", "version_aplicada": 5}'::jsonb, 'anotada, sigue informando la versión');
SELECT is((app.serie_sin_conexion(current_setting('t.p')::uuid, current_setting('t.s2')::uuid, 2, current_setting('t.k9')::uuid, 'verificar') -> 'version_aplicada'), 'null'::jsonb, 'una clave sin aplicar no informa versión');
SELECT is((app.serie_sin_conexion((SELECT id FROM (SELECT p.id FROM pg_temp.otro_partido() p) x), current_setting('t.s2')::uuid, 1, current_setting('t.k3')::uuid, 'verificar') -> 'version_aplicada'), 'null'::jsonb, 'la misma clave en otro partido no se reconoce');

-- ===== Entradas inválidas y sesión =====
SELECT throws_ok($$SELECT pg_temp.ser(0, current_setting('t.k1'), 'verificar')$$, 'TC422', 'entrada_invalida', 'secuencia 0 inválida');
SELECT throws_ok($$SELECT pg_temp.ser(1, current_setting('t.k1'), 'borrar')$$, 'TC422', 'entrada_invalida', 'acción desconocida inválida');
SELECT throws_ok($$SELECT app.serie_sin_conexion(gen_random_uuid(), gen_random_uuid(), 1, gen_random_uuid(), 'verificar')$$, 'TC422', 'entrada_invalida', 'partido inexistente inválido');
SELECT set_config('app.claims', '', true);
SELECT throws_ok($$SELECT pg_temp.ser(1, current_setting('t.k1'), 'verificar')$$, 'TC401', 'sesion_no_vigente', 'sin sesión: TC401');

-- ===== Solo anexado =====
SELECT throws_ok($$SELECT pg_temp.sql('UPDATE app.secuencia_sin_conexion SET resultado = ''aplicada''')$$, 'TC409', 'registro_solo_anexado', 'no se puede modificar el registro');
SELECT throws_ok($$SELECT pg_temp.sql('DELETE FROM app.secuencia_sin_conexion')$$, 'TC409', 'registro_solo_anexado', 'no se puede borrar el registro');

SELECT * FROM finish();
ROLLBACK;
