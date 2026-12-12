-- pgTAP · Clasificación (tabla de posiciones, migración 018): puntos 3/1/0 desde el marcador oficial, desempates configurables (RD-TAB-04..08),
-- W.O. individual y doble (RD-WO-03/04), exclusión de partidos no finalizados, recálculo tras corrección, filtro por jornada, progreso, permisos y aislamiento.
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

-- ===== Estructura y privilegios =====
SELECT ok(has_function_privilege('authenticated', 'app.obtener_clasificacion(uuid, integer)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.obtener_clasificacion(uuid, integer)', 'EXECUTE'), 'obtener_clasificacion: solo authenticated');
SELECT ok(NOT has_function_privilege('authenticated', 'app.calcular_clasificacion_5f(uuid, integer)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.clasif_stats_5f(uuid, integer)', 'EXECUTE'), 'el cálculo interno no es invocable directamente por authenticated');

-- ===== V/E/D, puntos 3/1/0 y orden por puntos (liga de 3 jornadas) =====
SELECT set_config('t.l1', pg_temp.nuevo('Liga uno', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'],
  '[["A","B",2,0,1],["C","D",1,1,1],["A","C",0,0,2],["B","D",3,1,2],["A","D",1,0,3],["B","C",0,2,3]]'::jsonb)::text, true);
SELECT is(pg_temp.tab(current_setting('t.l1')::uuid), '1.Alfa.7 2.Gama.5 3.Beta.3 4.Delta.1', 'liga completa: puntos 3/1/0 y orden');
SELECT is(pg_temp.fila(current_setting('t.l1')::uuid, 'Alfa', 'pj') || '/' || pg_temp.fila(current_setting('t.l1')::uuid, 'Alfa', 'g') || '/' || pg_temp.fila(current_setting('t.l1')::uuid, 'Alfa', 'e') || '/' || pg_temp.fila(current_setting('t.l1')::uuid, 'Alfa', 'p') || '/' || pg_temp.fila(current_setting('t.l1')::uuid, 'Alfa', 'gf') || '/' || pg_temp.fila(current_setting('t.l1')::uuid, 'Alfa', 'gc') || '/' || pg_temp.fila(current_setting('t.l1')::uuid, 'Alfa', 'dg'), '3/2/1/0/3/0/3', 'Alfa: PJ, G, E, P, GF, GC y DG');
SELECT is(pg_temp.fila(current_setting('t.l1')::uuid, 'Beta', 'dg'), '-2', 'diferencia de goles negativa');
SELECT is((app.calcular_clasificacion_5f(current_setting('t.l1')::uuid, NULL) -> 'progreso' ->> 'liga_completa')::text, 'true', 'progreso: liga completa');
SELECT is(app.calcular_clasificacion_5f(current_setting('t.l1')::uuid, NULL) -> 'progreso' -> 'jornadas', '[{"numero":1,"vuelta":1,"total":2,"jugados":2,"pendientes":0,"completa":true},{"numero":2,"vuelta":1,"total":2,"jugados":2,"pendientes":0,"completa":true},{"numero":3,"vuelta":1,"total":2,"jugados":2,"pendientes":0,"completa":true}]'::jsonb, 'progreso por jornada');
-- Clasificación hasta una jornada
SELECT is(pg_temp.tab(current_setting('t.l1')::uuid, 1), '1.Alfa.3 2.Delta.1? 2.Gama.1? 4.Beta.0', 'hasta la jornada 1: Alfa 3; Delta y Gama empatados en todo (sin resolver); Beta 0');
SELECT is(pg_temp.tab(current_setting('t.l1')::uuid, 2), '1.Alfa.4 2.Beta.3 3.Gama.2 4.Delta.1', 'hasta la jornada 2');

-- ===== Desempates =====
-- (a) igualdad de puntos: decide la diferencia de goles
SELECT is(pg_temp.tab(pg_temp.nuevo('Desempate DG', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","C",2,0,1],["B","D",1,0,1]]'::jsonb)), '1.Alfa.3 2.Beta.3 3.Delta.0 4.Gama.0', 'RD-TAB-07(a): igual puntaje, decide la diferencia de goles');
-- goles a favor cuando la DG es igual
SELECT is(pg_temp.tab(pg_temp.nuevo('Desempate GF', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","C",2,1,1],["B","D",1,0,1]]'::jsonb)), '1.Alfa.3 2.Beta.3 3.Gama.0 4.Delta.0', 'igual DG: decide los goles a favor');
-- el orden de los criterios es configurable: con DG primero gana Beta (+2); con GF primero gana Alfa (5 GF)
SELECT is(pg_temp.tab(pg_temp.nuevo('Orden DG primero', ARRAY['diferencia_goles','goles_favor','resolucion_manual'], '[["A","C",5,4,1],["B","D",2,0,1]]'::jsonb)), '1.Beta.3 2.Alfa.3 3.Gama.0 4.Delta.0', 'DG primero: Beta supera a Alfa');
SELECT is(pg_temp.tab(pg_temp.nuevo('Orden GF primero', ARRAY['goles_favor','diferencia_goles','resolucion_manual'], '[["A","C",5,4,1],["B","D",2,0,1]]'::jsonb)), '1.Alfa.3 2.Beta.3 3.Gama.0 4.Delta.0', 'GF primero: Alfa supera a Beta; Gama supera a Delta por GF (4 > 0)');
-- el enfrentamiento directo decide cuando puntos, DG y GF coinciden (Alfa ganó a Beta): antes de la resolución manual
SELECT is(pg_temp.tab(pg_temp.nuevo('Directo dos', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'],
  '[["A","B",1,0,1],["C","D",0,0,1],["A","C",0,1,2],["B","D",1,0,2]]'::jsonb)), '1.Gama.4 2.Alfa.3 3.Beta.3 4.Delta.1', 'enfrentamiento directo entre dos equipos igualados en puntos, DG y GF');
-- sin el criterio directo configurado, esos dos quedan sin resolver (el orden alfabético no es ventaja)
SELECT is(pg_temp.tab(pg_temp.nuevo('Sin directo', ARRAY['diferencia_goles','goles_favor','resolucion_manual'],
  '[["A","B",1,0,1],["C","D",0,0,1],["A","C",0,1,2],["B","D",1,0,2]]'::jsonb)), '1.Gama.4 2.Alfa.3? 2.Beta.3? 4.Delta.1', 'sin enfrentamiento directo configurado: empate sin resolver con posición compartida');
-- RD-TAB-07(b): ciclo A>B, B>C, C>A con misma DG y GF: sin resolver, sin bucle
SELECT is(pg_temp.tab(pg_temp.nuevo('Ciclo igual', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","B",1,0,1],["B","C",1,0,2],["C","A",1,0,3]]'::jsonb)), '1.Alfa.3? 1.Beta.3? 1.Gama.3? 4.Delta.0', 'RD-TAB-07(b): ciclo con mini-tabla idéntica queda sin resolver, con posición compartida y orden alfabético');
-- RD-TAB-07(c): mismo ciclo con DG distinta
SELECT is(pg_temp.tab(pg_temp.nuevo('Ciclo DG', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], '[["A","B",3,0,1],["B","C",1,0,2],["C","A",1,0,3]]'::jsonb)), '1.Alfa.3 2.Gama.3 3.Beta.3 4.Delta.0', 'RD-TAB-07(c): resuelve la diferencia de goles');
-- RD-TAB-07(e): cuatro equipos 1G-1E-1P
SELECT is(pg_temp.tab(pg_temp.nuevo('Circulo muerte', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'],
  '[["A","B",1,0,1],["B","C",1,0,2],["C","D",1,0,3],["D","A",1,0,4],["A","C",0,0,5],["B","D",0,0,6]]'::jsonb)), '1.Alfa.4? 1.Beta.4? 1.Delta.4? 1.Gama.4?', 'RD-TAB-07(e): cuatro equipos 1G-1E-1P sin bucle y sin resolver');
-- «resolución manual» no habilitada: nunca se aplica
SELECT is(app.calcular_clasificacion_5f(current_setting('t.l1')::uuid, NULL) ->> 'resolucion_manual', 'no_habilitada', 'la resolución manual no está habilitada (Q-22 pendiente)');

-- ===== W.O. =====
SELECT set_config('t.w1', pg_temp.nuevo('Liga WO', ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'],
  '[["A","B",3,0,1,"wo","visitante_ausente"],["C","D",0,0,1,"wo","doble"]]'::jsonb)::text, true);
SELECT is(pg_temp.tab(current_setting('t.w1')::uuid), '1.Alfa.3 2.Delta.0? 2.Gama.0? 4.Beta.0', 'W.O. simple: 3-0 para el presente; doble W.O.: ambos 0 puntos');
SELECT is(pg_temp.fila(current_setting('t.w1')::uuid, 'Alfa', 'pj') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Alfa', 'gf') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Alfa', 'wo'), '1/3/0', 'el presente suma PJ y GF con el marcador de adjudicación');
SELECT is(pg_temp.fila(current_setting('t.w1')::uuid, 'Beta', 'pj') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Beta', 'p') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Beta', 'gc') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Beta', 'wo'), '1/1/3/1', 'el ausente suma PJ, derrota y GC; cuenta su W.O.');
SELECT is(pg_temp.fila(current_setting('t.w1')::uuid, 'Gama', 'pj') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Gama', 'g') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Gama', 'e') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Gama', 'p') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Gama', 'gf') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Gama', 'gc') || '/' || pg_temp.fila(current_setting('t.w1')::uuid, 'Gama', 'wo'), '1/0/0/0/0/0/1', 'doble W.O.: PJ +1, 0 puntos, sin GF/GC y sin contar como victoria, empate ni derrota');

-- ===== Partidos que no cuentan =====
SELECT is(pg_temp.tab(pg_temp.nuevo('No jugados', ARRAY['diferencia_goles','goles_favor','resolucion_manual'],
  '[["A","B",5,0,1,"en_juego"],["C","D",4,0,1,"suspendido"],["A","C",null,null,2,"programado"]]'::jsonb)), '1.Alfa.0? 1.Beta.0? 1.Delta.0? 1.Gama.0?', 'programado, en juego y suspendido no cuentan');

-- ===== Recálculo tras corregir un resultado (flujo real de partidos, RD-TAB-11) =====
INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ('00000000-0000-4000-8000-0000000000e1', 'Liga real', '2026', 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e2', 'Liga otra', '2026', 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.reglamento_version (torneo_id, version, criterios, wo_activo, motivo, actor_id, vigente) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 1, ARRAY['diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], true, 'inicial', '00000000-0000-4000-8000-0000000000a1', true), ('00000000-0000-4000-8000-0000000000e2', 1, ARRAY['diferencia_goles','goles_favor','resolucion_manual'], true, 'inicial', '00000000-0000-4000-8000-0000000000a1', true);
INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'Alfa', 'ALF', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'Beta', 'BET', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000e2', 'Cinco', 'CIN', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f6', '00000000-0000-4000-8000-0000000000e2', 'Seis', 'SEI', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.calendario (id, torneo_id, version, algoritmo, modo_orden, orden, vueltas, jornadas, partidos, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000e1', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2']::uuid[], 1, 1, 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000e2', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000f6']::uuid[], 1, 1, 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.jornada (id, torneo_id, calendario_id, numero, vuelta) VALUES ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 1, 1), ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', 1, 1);
INSERT INTO app.partido (id, torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000011', 1, '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2'), ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000021', 1, '00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000f6');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SELECT is((pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1) #>> '{partido,estado}')::text, 'en_juego', 'se inicia el partido real');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') -> 'filas' -> 0 ->> 'pj', '0', 'un partido en juego no cuenta en la tabla');
SELECT is((pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 2, '{"goles_local":2,"goles_visitante":0,"confirma":true}'::jsonb) #>> '{partido,estado}')::text, 'finalizado', 'se finaliza 2-0');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') -> 'filas' -> 0 -> 'equipo' ->> 'nombre', 'Alfa', 'al finalizar, Alfa lidera');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') -> 'progreso' ->> 'liga_completa', 'true', 'una liga de un partido finalizado está completa');
SELECT is((pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 3, '{"goles_local":0,"goles_visitante":1,"motivo":"Error de captura del acta"}'::jsonb) #>> '{partido,goles_visitante}')::text, '1', 'se corrige a 0-1');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') -> 'filas' -> 0 -> 'equipo' ->> 'nombre', 'Beta', 'tras la corrección, Beta lidera (recálculo inmediato)');
SELECT is((app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') -> 'filas' -> 0 ->> 'pts') || '/' || (app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') -> 'filas' -> 1 ->> 'pts'), '3/0', 'puntos tras la corrección');
SELECT is(pg_temp.tab('00000000-0000-4000-8000-0000000000e1'), '1.Beta.3 2.Alfa.0', 'consulta interna coherente con la vista autorizada');

-- ===== Autorización y aislamiento =====
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e2') ->> 'ok', 'true', 'el dueño consulta cualquier torneo');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e2') -> 'filas' -> 0 -> 'equipo' ->> 'nombre', 'Cinco', 'cada torneo ve solo sus equipos');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'sin rol: denegado como valor');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'el editor no consulta la vista administrativa');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'false', 'un organizador sin asignación al torneo no consulta su clasificación');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1') ->> 'ok', 'true', 'el organizador asignado consulta su torneo');
SELECT is(app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e2') ->> 'ok', 'false', 'y no el de otro torneo (aislamiento)');
SELECT throws_ok($q$SELECT app.obtener_clasificacion('00000000-0000-4000-8000-0000000000e1', 0)$q$, 'TC422', 'entrada_invalida', 'jornada fuera de rango');
SELECT * FROM finish();
ROLLBACK;
