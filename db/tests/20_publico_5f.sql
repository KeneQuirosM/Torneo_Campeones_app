-- pgTAP · 5F público mínimo (migración 019): publicación de torneos, visibilidad §9.6 (torneo publicado Y jornada publicada Y resultado oficial), clasificación pública
-- solo con jornadas publicadas, recálculo tras corrección, lista blanca de campos (sin identificadores internos ni personas) y privilegios de anon.
-- Datos sintéticos (@ejemplo.invalid).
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
CREATE FUNCTION pg_temp.tab(p_t uuid, p_hasta integer DEFAULT NULL) RETURNS text LANGUAGE sql AS $f$
  SELECT string_agg((f ->> 'posicion') || '.' || (f -> 'equipo' ->> 'nombre') || '.' || (f ->> 'pts') || CASE WHEN (f ->> 'empate_sin_resolver')::boolean THEN '?' ELSE '' END, ' ' ORDER BY ord)
    FROM jsonb_array_elements(app.calcular_clasificacion_5f(p_t, p_hasta) -> 'filas') WITH ORDINALITY AS z(f, ord)
$f$;
CREATE FUNCTION pg_temp.fila(p_t uuid, p_nombre text, p_campo text) RETURNS text LANGUAGE sql AS $f$
  SELECT f ->> p_campo FROM jsonb_array_elements(app.calcular_clasificacion_5f(p_t, NULL) -> 'filas') f WHERE f -> 'equipo' ->> 'nombre' = p_nombre
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.nuevo(text, text[], jsonb), pg_temp.tab(uuid, integer), pg_temp.fila(uuid, text, text) TO PUBLIC;


CREATE FUNCTION pg_temp.sql(p_sql text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN EXECUTE p_sql; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.sql(text) TO PUBLIC;
-- Publica el torneo y las jornadas indicadas directamente (el flujo con permisos se prueba más abajo).
CREATE FUNCTION pg_temp.pub(p_t uuid, p_jor int[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE app.torneo SET estado = 'publicado', publicado_en = now() WHERE id = p_t;
  UPDATE app.jornada SET estado = 'publicada', publicada_en = now(), publicada_por = '00000000-0000-4000-8000-0000000000a1' WHERE torneo_id = p_t AND numero = ANY (p_jor);
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.pub(uuid, int[]) TO PUBLIC;
CREATE FUNCTION pg_temp.tabp(p_t uuid, p_hasta integer DEFAULT NULL) RETURNS text LANGUAGE sql AS $f$
  SELECT string_agg((f ->> 'posicion') || '.' || (f -> 'equipo' ->> 'nombre') || '.' || (f ->> 'pj') || '.' || (f ->> 'pts'), ' ' ORDER BY ord)
    FROM jsonb_array_elements(app.publico_clasificacion(p_t, p_hasta) -> 'filas') WITH ORDINALITY AS z(f, ord)
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.tabp(uuid, integer) TO PUBLIC;

-- ===== Privilegios =====
SELECT ok(has_function_privilege('anon', 'app.publico_listar_torneos()', 'EXECUTE') AND has_function_privilege('anon', 'app.publico_obtener_torneo(uuid)', 'EXECUTE') AND has_function_privilege('anon', 'app.publico_clasificacion(uuid, integer)', 'EXECUTE'), 'anon ejecuta las tres lecturas públicas');
SELECT ok(NOT has_function_privilege('anon', 'app.publicar_torneo(uuid, boolean, text)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.obtener_clasificacion(uuid, integer)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.obtener_resultados(uuid)', 'EXECUTE'), 'anon no ejecuta publicar ni las vistas administrativas');
SELECT ok(has_function_privilege('authenticated', 'app.publicar_torneo(uuid, boolean, text)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.publico_clasificacion(uuid, integer)', 'EXECUTE'), 'publicar_torneo: solo authenticated; la lectura pública no se mezcla con la administrativa');
SELECT ok(NOT has_function_privilege('anon', 'app.calcular_clasificacion_5f(uuid, integer)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.clasif_stats_5f(uuid, integer)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.json_equipo_5e(uuid)', 'EXECUTE'), 'anon no llama al cálculo interno ni a ayudantes con identificadores');

-- ===== Fixture: Liga publicable. J1 (A–B 2-0, C–D 1-1) · J2 (A–C 3-0 finalizado; B–D 1-0 en juego) · J3 (A–D programado) =====
SELECT set_config('t.p', pg_temp.nuevo('Liga publica', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'],
  '[["A","B",2,0,1],["C","D",1,1,1],["A","C",3,0,2],["B","D",1,0,2,"en_juego"],["A","D",null,null,3,"programado"]]'::jsonb)::text, true);
SELECT set_config('t.q', pg_temp.nuevo('Liga otra', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","B",5,0,1]]'::jsonb)::text, true);

-- Torneo en borrador: invisible, e indistinguible de uno inexistente.
SET LOCAL ROLE anon;
SELECT is(jsonb_array_length(app.publico_listar_torneos() -> 'items'), 0, 'borrador: no aparece en la lista pública');
SELECT is(app.publico_obtener_torneo(current_setting('t.p')::uuid) - 'generado_en', '{"ok": false, "codigo": "no_encontrado"}'::jsonb, 'borrador: el detalle responde no_encontrado');
SELECT is(app.publico_obtener_torneo(current_setting('t.p')::uuid), app.publico_obtener_torneo(gen_random_uuid()), 'borrador e inexistente son indistinguibles');
SELECT is(app.publico_clasificacion(current_setting('t.p')::uuid), app.publico_clasificacion(gen_random_uuid()), 'la clasificación de un borrador es indistinguible de un torneo inexistente');
SELECT throws_ok($q$SELECT app.publico_clasificacion('00000000-0000-4000-8000-0000000000e1', 0)$q$, 'TC422', 'entrada_invalida', 'jornada fuera de rango');
RESET ROLE;

-- ===== Publicar / despublicar: permisos, validación y auditoría =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SELECT is(app.publicar_torneo(current_setting('t.p')::uuid, true, NULL) ->> 'ok', 'false', 'sin rol: no publica');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SELECT is(app.publicar_torneo(current_setting('t.p')::uuid, true, NULL) ->> 'ok', 'false', 'el editor no publica');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SELECT is(app.publicar_torneo(current_setting('t.p')::uuid, true, NULL) ->> 'ok', 'false', 'un organizador sin asignación no publica');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SELECT throws_ok($q$SELECT app.publicar_torneo(current_setting('t.p')::uuid, true, 'motivo no pedido')$q$, 'TC422', 'entrada_invalida', 'publicar no admite motivo');
SELECT throws_ok($q$SELECT app.publicar_torneo(current_setting('t.p')::uuid, false, 'sin cambio')$q$, 'TC409', 'estado_sin_cambio', 'despublicar un borrador: sin cambio');
SELECT is(app.publicar_torneo(current_setting('t.p')::uuid, true, NULL) #>> '{torneo,estado}', 'publicado', 'el dueño publica');
SELECT throws_ok($q$SELECT app.publicar_torneo(current_setting('t.p')::uuid, true, NULL)$q$, 'TC409', 'estado_sin_cambio', 'publicar dos veces: sin cambio');
SELECT throws_ok($q$SELECT app.publicar_torneo(current_setting('t.p')::uuid, false, '  ')$q$, 'TC422', 'entrada_invalida', 'despublicar exige motivo');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'torneo.publicado' AND torneo_id = current_setting('t.p')::uuid AND despues = '{"estado":"publicado"}'::jsonb), 1, 'la publicación queda auditada');
SELECT app.escribir_asignacion_5b('alta', current_setting('t.p')::uuid, '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SELECT is(app.publicar_torneo(current_setting('t.p')::uuid, false, 'Se corrige la sede') #>> '{torneo,estado}', 'borrador', 'el organizador asignado despublica con motivo');
SELECT is(app.publicar_torneo(current_setting('t.p')::uuid, true, NULL) #>> '{torneo,estado}', 'publicado', 'y vuelve a publicar');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'torneo.despublicado' AND torneo_id = current_setting('t.p')::uuid AND motivo = 'Se corrige la sede'), 1, 'la despublicación guarda el motivo');
SELECT is(app.publicar_torneo(current_setting('t.q')::uuid, true, NULL) ->> 'ok', 'false', 'el organizador no publica un torneo ajeno (aislamiento)');
SELECT is((SELECT estado FROM app.torneo WHERE id = current_setting('t.q')::uuid), 'borrador', 'el torneo ajeno sigue en borrador');
RESET ROLE;
SELECT throws_ok($q$UPDATE app.torneo SET estado = 'publicado', publicado_en = NULL WHERE id = current_setting('t.q')::uuid$q$, '23514', NULL, 'publicado exige fecha de publicación');
SELECT throws_ok($q$UPDATE app.torneo SET estado = 'finalizado' WHERE id = current_setting('t.q')::uuid$q$, '23514', NULL, 'los estados sin contrato (en curso, finalizado, archivado) no existen');

-- ===== Visibilidad: torneo publicado + jornada publicada =====
SET LOCAL ROLE anon;
SELECT is(jsonb_array_length(app.publico_listar_torneos() -> 'items'), 1, 'solo el torneo publicado aparece (el otro es borrador)');
SELECT is(app.publico_obtener_torneo(current_setting('t.p')::uuid) -> 'jornadas', '[]'::jsonb, 'torneo publicado sin jornadas publicadas: calendario vacío');
SELECT is(pg_temp.tabp(current_setting('t.p')::uuid), '1.Alfa.0.0 1.Beta.0.0 1.Delta.0.0 1.Gama.0.0', 'sin jornadas publicadas, la tabla no revela ningún resultado');
RESET ROLE;
SELECT pg_temp.sql(format('UPDATE app.jornada SET estado = %L, publicada_en = now(), publicada_por = %L WHERE torneo_id = %L AND numero = 1', 'publicada', '00000000-0000-4000-8000-0000000000a1', current_setting('t.p')));
SET LOCAL ROLE anon;
SELECT is(jsonb_array_length(app.publico_obtener_torneo(current_setting('t.p')::uuid) -> 'jornadas'), 1, 'solo la jornada publicada es visible');
SELECT is((app.publico_obtener_torneo(current_setting('t.p')::uuid) #>> '{jornadas,0,numero}'), '1', 'es la jornada 1');
SELECT is(pg_temp.tabp(current_setting('t.p')::uuid), '1.Alfa.1.3 2.Delta.1.1 2.Gama.1.1 4.Beta.1.0', 'la tabla pública cuenta solo la jornada publicada (A–C 3-0 de la jornada 2 no se filtra)');
SELECT is(app.publico_clasificacion(current_setting('t.p')::uuid) #>> '{progreso,partidos_total}', '2', 'el avance público solo considera jornadas publicadas');
SELECT is(app.publico_clasificacion(current_setting('t.p')::uuid) #>> '{progreso,jornadas_total}', '1', 'y no revela el número de jornadas sin publicar');
RESET ROLE;
SELECT pg_temp.sql(format('UPDATE app.jornada SET estado = %L, publicada_en = now(), publicada_por = %L WHERE torneo_id = %L AND numero = 2', 'publicada', '00000000-0000-4000-8000-0000000000a1', current_setting('t.p')));
SET LOCAL ROLE anon;
SELECT is(pg_temp.tabp(current_setting('t.p')::uuid), '1.Alfa.2.6 2.Delta.1.1 3.Gama.2.1 4.Beta.1.0', 'con la jornada 2 publicada suma A–C; el partido en juego no cuenta');
SELECT is(pg_temp.tabp(current_setting('t.p')::uuid, 1), '1.Alfa.1.3 2.Delta.1.1 2.Gama.1.1 4.Beta.1.0', 'filtro «hasta la jornada 1»');
-- Marcador público: solo de partidos oficiales (finalizado o W.O.); un partido en juego no publica marcador.
SELECT is((SELECT string_agg(x ->> 'estado' || ':' || COALESCE(x ->> 'goles_local', '-') || '-' || COALESCE(x ->> 'goles_visitante', '-'), ' ' ORDER BY x ->> 'estado')
             FROM jsonb_array_elements(app.publico_obtener_torneo(current_setting('t.p')::uuid) #> '{jornadas,1,partidos}') x), 'en_juego:--- finalizado:3-0'::text, 'el partido en juego no publica marcador; el finalizado sí');
RESET ROLE;

-- ===== Correcciones, W.O. y recálculo en la vista pública =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SELECT pg_temp.sql(format('UPDATE app.partido SET goles_local = 0, goles_visitante = 2, version = version + 1, actualizado_por = %L WHERE torneo_id = %L AND estado = %L AND local_id = (SELECT id FROM app.inscripcion WHERE torneo_id = %L AND nombre = %L) AND visitante_id = (SELECT id FROM app.inscripcion WHERE torneo_id = %L AND nombre = %L)', '00000000-0000-4000-8000-0000000000a1', current_setting('t.p'), 'finalizado', current_setting('t.p'), 'Alfa', current_setting('t.p'), 'Beta'));
SET LOCAL ROLE anon;
SELECT is(pg_temp.tabp(current_setting('t.p')::uuid, 1), '1.Beta.1.3 2.Delta.1.1 2.Gama.1.1 4.Alfa.1.0', 'una corrección del resultado se refleja de inmediato en la tabla pública');
RESET ROLE;
SELECT set_config('t.w', pg_temp.nuevo('Liga con WO', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'],
  '[["A","B",0,0,1,"wo","doble"],["C","D",3,0,1,"wo","visitante_ausente"]]'::jsonb)::text, true);
SELECT pg_temp.pub(current_setting('t.w')::uuid, ARRAY[1]);
SET LOCAL ROLE anon;
SELECT is(pg_temp.tabp(current_setting('t.w')::uuid), '1.Gama.1.3 2.Alfa.1.0 2.Beta.1.0 4.Delta.1.0', 'W.O. público: individual 3-0 y doble con 0 puntos para ambos, ambos con PJ');
SELECT is((SELECT string_agg(x ->> 'wo_tipo', ',' ORDER BY x ->> 'wo_tipo') FROM jsonb_array_elements(app.publico_obtener_torneo(current_setting('t.w')::uuid) #> '{jornadas,0,partidos}') x WHERE x ->> 'estado' = 'wo'), 'doble,visitante_ausente', 'el W.O. se identifica sin datos personales');
RESET ROLE;

-- ===== Lista blanca de campos y ausencia de datos personales =====
SET LOCAL ROLE anon;
SELECT is((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(app.publico_obtener_torneo(current_setting('t.p')::uuid) -> 'torneo') k), 'descripcion,id,nombre,publicado_en,temporada,vueltas', 'torneo: campos exactos');
SELECT is((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(app.publico_obtener_torneo(current_setting('t.p')::uuid) #> '{jornadas,0,partidos,0}') k), 'estado,fecha,goles_local,goles_visitante,hora,local,sede,visitante,wo_tipo', 'partido: campos exactos (sin identificadores, versión ni editor)');
SELECT is((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(app.publico_obtener_torneo(current_setting('t.p')::uuid) #> '{jornadas,0,partidos,0,local}') k), 'abreviatura,color_principal,color_secundario,nombre', 'equipo público sin identificador');
SELECT is((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(app.publico_clasificacion(current_setting('t.p')::uuid) -> 'filas' -> 0) k), 'dg,e,empate_sin_resolver,equipo,g,gc,gf,p,pj,posicion,pts,wo', 'fila de tabla: campos exactos');
SELECT is((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(app.publico_clasificacion(current_setting('t.p')::uuid)) k), 'calendario,criterios,filas,generado_en,hasta_jornada,ok,progreso,reglas_provisionales', 'respuesta de clasificación: campos exactos (sin resolución manual)');
SELECT is(app.publico_clasificacion(current_setting('t.p')::uuid) -> 'reglas_provisionales', '["Q-27","Q-29"]'::jsonb, 'las reglas provisionales Q-27 y Q-29 están identificadas');
SELECT ok(NOT (app.publico_obtener_torneo(current_setting('t.p')::uuid)::text || app.publico_clasificacion(current_setting('t.p')::uuid)::text || app.publico_listar_torneos()::text) ~* 'ejemplo\.invalid|correo|usuario|editor|jugador|sesion|token|creado_por',
          'ninguna respuesta pública contiene correos, usuarios, editores ni jugadores');
SELECT throws_ok($q$SELECT * FROM app.jugador$q$, '42501', NULL, 'anon no lee jugadores');
SELECT throws_ok($q$SELECT * FROM app.partido$q$, '42501', NULL, 'anon no lee partidos directamente');
SELECT throws_ok($q$SELECT * FROM app.torneo$q$, '42501', NULL, 'anon no lee torneos directamente');
RESET ROLE;

-- ===== La vista administrativa no hereda el interruptor público y no se alteró =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SELECT is(app.obtener_clasificacion(current_setting('t.p')::uuid) -> 'progreso' ->> 'partidos_total', '5', 'la vista administrativa sigue contando todas las jornadas (también las no publicadas)');
SELECT is(pg_temp.tab(current_setting('t.p')::uuid), (SELECT string_agg((f ->> 'posicion') || '.' || (f -> 'equipo' ->> 'nombre') || '.' || (f ->> 'pts') || CASE WHEN (f ->> 'empate_sin_resolver')::boolean THEN '?' ELSE '' END, ' ' ORDER BY ord)
          FROM jsonb_array_elements(app.obtener_clasificacion(current_setting('t.p')::uuid) -> 'filas') WITH ORDINALITY AS z(f, ord)), 'el cálculo interno y la vista administrativa coinciden');
SELECT * FROM finish();
ROLLBACK;
