-- pgTAP · RF-ACC-17 · Levantamiento de la restricción histórica de RT-14: autoridad, sin autoaprobación, ámbito, anulación al reotorgar, historial. Datos sintéticos.
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a2', 'dueno2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador1@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a8', 'organizador2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a4', 'editor@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a8', 'organizador');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a2', '\x0102030405', true),
  ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a8', '\x0102030405', true);
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000a4', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000a5', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal1');   -- dueño sin segundo factor

CREATE FUNCTION pg_temp.como(p_sub text, p_sid text, p_aal text DEFAULT 'aal2') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 60),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - 10))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text, true)
$$;
CREATE FUNCTION pg_temp.h(p text) RETURNS text LANGUAGE sql AS $$ SELECT encode(sha256(convert_to('token-sintetico-' || p, 'UTF8')), 'hex') $$;
-- Ejecuta una sentencia SQL (que devuelve jsonb) como un usuario, con el rol authenticated, y deja el resultado en t.r.
CREATE FUNCTION pg_temp.ej(p_sub text, p_sid text, p_sql text, p_aal text DEFAULT 'aal2') RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  PERFORM pg_temp.como(p_sub, p_sid, p_aal);
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO r;
  RESET ROLE;
  RETURN r;
END $$;

CREATE FUNCTION pg_temp.torneo(p_id uuid, p_nombre text, p_creador uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES (p_id, p_nombre, '2026', 1, p_creador);
  INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES (p_id, 1, ARRAY['resolucion_manual'], 'inicial', p_creador, true);
END $$;
SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000e1', 'Liga A', '00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000e2', 'Liga B', '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'Real Alajuela', 'RAL', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'Peña FC', 'PEN', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e2', 'Otro Equipo', 'OTR', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1');
-- O1 es organizador de Liga A (designación del dueño); O2 no tiene torneos.
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'designación sintética');

-- D1 (a1) y D2 (a2) son dueños; O1 (a3) organiza Liga A y Liga B y fue delegado del equipo f1 en Liga A.
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES ('00000000-0000-4000-8000-0000000000a2', 'dueno');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'designación');
CREATE FUNCTION pg_temp.u(p integer) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-8000-0000000000a' || p)::uuid $$;
CREATE FUNCTION pg_temp.quien(p_n integer, p_sql text, p_aal text DEFAULT 'aal2') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a' || p_n, '00000000-0000-4000-8000-0000000000b' || p_n, p_sql, p_aal) $$;
CREATE FUNCTION pg_temp.lev(p_n integer, p_de integer, p_equipo text DEFAULT 'f1', p_torneo text DEFAULT 'e1', p_motivo text DEFAULT 'ya no representa al equipo', p_aal text DEFAULT 'aal2') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.quien(p_n, format('SELECT app.levantar_conflicto(%L, %L, %L, %L)', '00000000-0000-4000-8000-0000000000' || p_torneo, pg_temp.u(p_de), '00000000-0000-4000-8000-0000000000' || p_equipo, p_motivo), p_aal) $$;
CREATE FUNCTION pg_temp.delegar(p_n integer, p_equipo text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta)
  VALUES ('00000000-0000-4000-8000-0000000000e1', pg_temp.u(p_n), 'delegado', ('00000000-0000-4000-8000-0000000000' || p_equipo)::uuid, 'dueno', pg_temp.u(CASE WHEN p_n = 1 THEN 2 ELSE 1 END), 'sintético') $$;
CREATE FUNCTION pg_temp.quitar(p_n integer) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.quien(CASE WHEN p_n = 1 THEN 2 ELSE 1 END, format('SELECT app.revocar_acceso(%L, ''delegado'', ''00000000-0000-4000-8000-0000000000e1'', ''fin'')', pg_temp.u(p_n))) $$;
CREATE FUNCTION pg_temp.conf(p_n integer) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE((SELECT string_agg(right(x::text, 2), ',' ORDER BY x) FROM unnest(app.equipos_en_conflicto_rt14('00000000-0000-4000-8000-0000000000e1', pg_temp.u(p_n))) x), '') $$;
CREATE FUNCTION pg_temp.lista(p_n integer) RETURNS jsonb LANGUAGE sql AS $$ SELECT pg_temp.quien(p_n, $q$SELECT app.listar_conflictos('00000000-0000-4000-8000-0000000000e1')$q$) -> 'items' $$;

-- Estructura
SELECT is((SELECT count(*)::int FROM unnest(ARRAY['anon','authenticated','app_gateway','public']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p
            WHERE has_table_privilege(r, 'app.levantamiento_conflicto', p)), 0, 'ningún rol de API accede a la tabla');
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'app.levantamiento_conflicto'::regclass), 'RLS forzada');
SELECT ok(NOT has_function_privilege('anon', 'app.levantar_conflicto(uuid, uuid, uuid, text)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.listar_conflictos(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'app.administra_torneo_5c(uuid, uuid)', 'EXECUTE'), 'sin acceso público ni al ayudante interno');

-- Conflicto vigente: no se levanta
SELECT pg_temp.delegar(3, 'f1');
SELECT is(pg_temp.lista(1) #>> '{0,estado}', 'vigente', 'se lista como vigente');
SELECT throws_ok($$SELECT pg_temp.lev(1, 3)$$, 'TC409', 'delegado_vigente', 'el conflicto vigente no se levanta');
SELECT pg_temp.quitar(3);
SELECT is(pg_temp.conf(3), 'f1', 'al perder el rol, la restricción persiste (Q-45 C)');
SELECT is(pg_temp.lista(1) #>> '{0,estado}', 'historico', 'se lista como histórica');
SELECT is(pg_temp.lista(1) #>> '{0,puede_levantar}', 'true', 'otro dueño puede levantarla');
SELECT is(pg_temp.lista(3) #>> '{0,puede_levantar}', 'false', 'el interesado la ve, pero no puede levantarla');

-- Autoridad
SELECT is(pg_temp.lev(3, 3) ->> 'codigo', 'acceso_denegado', 'el organizador interesado no se la levanta');
SELECT is(pg_temp.lev(8, 3) ->> 'codigo', 'acceso_denegado', 'ni un organizador ajeno');
SELECT is(pg_temp.lev(4, 3, p_aal => 'aal1') ->> 'codigo', 'acceso_denegado', 'ni un editor');
SELECT is(pg_temp.quien(4, $$SELECT app.listar_conflictos('00000000-0000-4000-8000-0000000000e1')$$, 'aal1') ->> 'codigo', 'acceso_denegado', 'el editor no consulta conflictos');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b9', format('SELECT app.levantar_conflicto(%L, %L, %L, %L)',
  '00000000-0000-4000-8000-0000000000e1', pg_temp.u(3), '00000000-0000-4000-8000-0000000000f1', 'x'), 'aal1') ->> 'codigo', 'acceso_denegado', 'un dueño sin segundo factor no levanta');
SELECT throws_ok($$SELECT pg_temp.lev(1, 3, p_motivo => '  ')$$, 'TC422', 'entrada_invalida', 'exige motivo');
SELECT throws_ok($$SELECT pg_temp.lev(1, 3, 'f3')$$, 'TC422', 'entrada_invalida', 'el equipo debe ser del torneo');
SELECT throws_ok($$SELECT pg_temp.lev(1, 3, 'f2')$$, 'TC409', 'sin_restriccion', 'no hay nada que levantar en otro equipo');
SELECT throws_ok($$SELECT pg_temp.lev(1, 6)$$, 'TC422', 'entrada_invalida', 'solo aplica a dueños y organizadores del torneo');
SELECT is(pg_temp.conf(3), 'f1', 'los intentos rechazados no cambian la restricción');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'conflicto.rechazado' AND entidad_id = '00000000-0000-4000-8000-0000000000f1' AND actor_id = pg_temp.u(3)), 1, 'el intento del organizador queda auditado (RF-AUD-06)');

-- Dueños: sin autoaprobación y sin aprobador en conflicto
SELECT pg_temp.delegar(1, 'f1'); SELECT pg_temp.quitar(1);
SELECT is(pg_temp.lev(1, 1) ->> 'motivo', 'autoaprobacion', 'un dueño no levanta la suya');
SELECT is(pg_temp.lev(1, 3) ->> 'motivo', 'aprobador_en_conflicto', 'un dueño con conflicto en el mismo equipo no aprueba');
SELECT is(pg_temp.conf(1) || '|' || pg_temp.conf(3), 'f1|f1', 'sin un dueño habilitado, la restricción permanece');
SELECT is((SELECT string_agg(despues ->> 'razon', ',' ORDER BY id) FROM app.auditoria WHERE accion = 'conflicto.rechazado' AND actor_id = pg_temp.u(1)), 'sin_autoridad,autoaprobacion,aprobador_en_conflicto', 'cada intento queda auditado con su razón');
SELECT throws_ok($$INSERT INTO app.levantamiento_conflicto SELECT id, torneo_id, usuario_id, inscripcion_id, usuario_id, 'x', now() FROM app.rol_torneo WHERE usuario_id = pg_temp.u(3) AND rol = 'delegado'$$, '23514', NULL, 'la tabla misma impide la autoaprobación');

-- «Dueño activo»: con el rol revocado o la cuenta desactivada ya no levanta, aunque conserve la sesión
SAVEPOINT inactivo;
UPDATE app.rol_usuario SET estado = 'revocado', hasta = now(), revocado_por = pg_temp.u(1), motivo_revocacion = 'fin' WHERE usuario_id = pg_temp.u(2) AND rol = 'dueno';
SELECT is(pg_temp.lev(2, 3) ->> 'codigo', 'acceso_denegado', 'un dueño con el rol revocado no levanta');
SELECT is(pg_temp.conf(3), 'f1', 'y la restricción permanece');
ROLLBACK TO SAVEPOINT inactivo;
UPDATE app.usuario SET estado = 'desactivado' WHERE id = pg_temp.u(2);
SELECT throws_ok($$SELECT pg_temp.lev(2, 3)$$, 'TC401', NULL, 'un dueño con la cuenta desactivada no levanta');
SELECT is(pg_temp.conf(3), 'f1', 'y la restricción sigue');
ROLLBACK TO SAVEPOINT inactivo;

-- Levantamiento válido: solo X en T, sin tocar roles
SELECT set_config('t.roles', (SELECT string_agg(r::text, ';' ORDER BY r.id) FROM app.rol_torneo r) || (SELECT string_agg(g::text, ';' ORDER BY g.id) FROM app.rol_usuario g), true);
SELECT is(pg_temp.lev(2, 3) ->> 'ok', 'true', 'otro dueño sin conflicto la levanta');
SELECT is(pg_temp.conf(3), '', 'el interesado queda habilitado');
SELECT is(pg_temp.conf(1), 'f1', 'pero no los demás');
SELECT is((SELECT string_agg(r::text, ';' ORDER BY r.id) FROM app.rol_torneo r) || (SELECT string_agg(g::text, ';' ORDER BY g.id) FROM app.rol_usuario g), current_setting('t.roles'), 'no cambia roles ni el historial de asignaciones');
SELECT is((SELECT motivo || '|' || rol_actor FROM app.auditoria WHERE accion = 'conflicto.levantado' AND actor_id = pg_temp.u(2)), 'ya no representa al equipo|dueno', 'auditado con aprobador y motivo');
SELECT is((SELECT e ->> 'estado' || '|' || (e ->> 'levantado_por') FROM jsonb_array_elements(pg_temp.lista(1)) e WHERE e ->> 'usuario_id' = pg_temp.u(3)::text), 'levantado|dueno2@ejemplo.invalid', 'la lista muestra quién la levantó');
SELECT throws_ok($$SELECT pg_temp.lev(2, 3)$$, 'TC409', 'sin_restriccion', 'no se levanta dos veces');
SELECT throws_ok($$UPDATE app.levantamiento_conflicto SET motivo = 'otro'$$, 'TC403', NULL, 'solo anexado: no se modifica');
SELECT throws_ok($$DELETE FROM app.levantamiento_conflicto$$, 'TC403', NULL, 'ni se borra');

-- Reotorgar el rol lo anula, también después de volver a revocarlo (CL-62); otro equipo no queda cubierto
SELECT pg_temp.delegar(3, 'f1');
SELECT is(pg_temp.conf(3), 'f1', 'con el rol de nuevo, el conflicto vigente aplica');
SELECT pg_temp.quitar(3);
SELECT is(pg_temp.conf(3), 'f1', 'y al revocarlo otra vez la restricción histórica renace');
SELECT is(pg_temp.lev(2, 3) ->> 'ok', 'true', 'hace falta un levantamiento nuevo');
SELECT pg_temp.delegar(3, 'f2'); SELECT pg_temp.quitar(3);
SELECT is(pg_temp.conf(3), 'f2', 'el levantamiento de un equipo no cubre a otro');
SELECT * FROM finish();
ROLLBACK;
