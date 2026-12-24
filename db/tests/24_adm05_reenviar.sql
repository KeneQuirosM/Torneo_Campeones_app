-- pgTAP · RF-ADM-05 · Reenviar invitaciones: permisos, enlace anterior inválido, vencidas, sin duplicados ni cambios a medias. Datos sintéticos.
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

CREATE FUNCTION pg_temp.quien(p_n integer, p_sql text, p_aal text DEFAULT 'aal2') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a' || p_n, '00000000-0000-4000-8000-0000000000b' || p_n, p_sql, p_aal) $$;
CREATE FUNCTION pg_temp.inv(p_n integer, p_hash text, p_correo text, p_rol text, p_torneo uuid, p_ins uuid DEFAULT NULL, p_motivo text DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$
  SELECT (pg_temp.quien(p_n, format('SELECT app.invitar(%L, %L, %L, %L, %L, %L)', pg_temp.h(p_hash), p_correo, p_rol, p_torneo, p_ins, p_motivo)) #>> '{invitacion,id}')::uuid $$;
CREATE FUNCTION pg_temp.re(p_n integer, p_id uuid, p_hash text, p_aal text DEFAULT 'aal2') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.quien(p_n, format('SELECT app.reenviar_invitacion(%L, %L)', p_id, pg_temp.h(p_hash)), p_aal) $$;
CREATE FUNCTION pg_temp.est(p_id uuid) RETURNS text LANGUAGE sql AS $$ SELECT estado FROM app.invitacion WHERE id = p_id $$;

SELECT set_config('t.ed', pg_temp.inv(3, 'ed1', 'editor@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, 'apoyo')::text, true);
SELECT set_config('t.de', pg_temp.inv(3, 'de1', 'delegado@ejemplo.invalid', 'delegado', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1')::text, true);
SELECT set_config('t.org', pg_temp.inv(1, 'or1', 'sinrol@ejemplo.invalid', 'organizador', NULL)::text, true);
SELECT set_config('t.du', pg_temp.inv(1, 'du1', 'dueno2@ejemplo.invalid', 'dueno', NULL, NULL, 'respaldo')::text, true);

-- Permisos
SELECT ok(NOT has_function_privilege('anon', 'app.reenviar_invitacion(uuid, text)', 'EXECUTE') AND NOT has_function_privilege('app_gateway', 'app.reenviar_invitacion(uuid, text)', 'EXECUTE'), 'solo con sesión');
SELECT is(pg_temp.re(8, current_setting('t.ed')::uuid, 'x1') ->> 'codigo', 'acceso_denegado', 'un organizador ajeno no reenvía');
SELECT is(pg_temp.re(4, current_setting('t.ed')::uuid, 'x2', 'aal1') ->> 'codigo', 'acceso_denegado', 'el editor no reenvía');
SELECT is(pg_temp.re(5, current_setting('t.de')::uuid, 'x3', 'aal1') ->> 'codigo', 'acceso_denegado', 'el delegado no reenvía');
SELECT is(pg_temp.re(3, current_setting('t.org')::uuid, 'x4') ->> 'codigo', 'acceso_denegado', 'un organizador no reenvía la de otro organizador');
SELECT is(pg_temp.re(3, current_setting('t.du')::uuid, 'x5') ->> 'codigo', 'acceso_denegado', 'ni la de un dueño');
SELECT is(pg_temp.re(3, '00000000-0000-4000-8000-00000000dead', 'x6') ->> 'codigo', 'acceso_denegado', 'una inexistente no se distingue para el organizador');
SELECT is((SELECT count(*)::int FROM app.invitacion WHERE estado = 'pendiente'), 4, 'los intentos denegados no cambian nada');
SELECT throws_ok($$SELECT pg_temp.quien(3, format('SELECT app.reenviar_invitacion(%L, %L)', current_setting('t.ed'), 'corto'))$$, 'TC422', 'entrada_invalida', 'el hash se valida');

-- Reenvío de una pendiente
SELECT set_config('t.r', pg_temp.re(3, current_setting('t.ed')::uuid, 'ed2')::text, true);
SELECT is(current_setting('t.r')::jsonb ->> 'ok', 'true', 'el organizador reenvía la de su torneo');
SELECT is((SELECT row(correo, rol, torneo_id, motivo, estado)::text FROM app.invitacion WHERE id = (current_setting('t.r')::jsonb #>> '{invitacion,id}')::uuid),
          row('editor@ejemplo.invalid'::text, 'editor'::text, '00000000-0000-4000-8000-0000000000e1'::uuid, 'apoyo'::text, 'pendiente'::text)::text, 'conserva destinatario, rol, ámbito y motivo');
SELECT is(pg_temp.est(current_setting('t.ed')::uuid), 'revocada', 'la anterior queda cerrada');
SELECT ok(current_setting('t.r') !~ 'token|hash', 'la respuesta no expone el hash');
SELECT is(pg_temp.quien(4, format('SELECT app.aceptar_invitacion(%L)', pg_temp.h('ed1')), 'aal1') ->> 'motivo', 'invitacion_no_valida', 'el enlace anterior deja de funcionar');
SELECT throws_ok($$SELECT pg_temp.re(3, current_setting('t.ed')::uuid, 'ed3')$$, 'TC409', 'invitacion_no_pendiente', 'la ya reemplazada no se reenvía otra vez');
SELECT is((SELECT despues ->> 'estado' FROM app.auditoria WHERE accion = 'invitacion.reenviada' AND entidad_id = current_setting('t.ed')::uuid), 'revocada', 'queda auditado');
SELECT is(pg_temp.quien(4, format('SELECT app.aceptar_invitacion(%L)', pg_temp.h('ed2')), 'aal1') ->> 'ok', 'true', 'el enlace nuevo funciona');
SELECT throws_ok($$SELECT pg_temp.re(3, (current_setting('t.r')::jsonb #>> '{invitacion,id}')::uuid, 'ed4')$$, 'TC409', 'invitacion_no_pendiente', 'una aceptada no se reenvía');

-- Delegado (conserva el equipo), organizador y dueño
SELECT is(pg_temp.re(1, current_setting('t.de')::uuid, 'de2') #>> '{invitacion,inscripcion_id}', '00000000-0000-4000-8000-0000000000f1', 'el dueño reenvía al delegado con su equipo');
SELECT is(pg_temp.re(1, current_setting('t.org')::uuid, 'or2') ->> 'ok', 'true', 'el dueño reenvía al organizador');
SELECT is(pg_temp.re(1, current_setting('t.du')::uuid, 'du2') ->> 'ok', 'true', 'y al segundo dueño, con segundo factor reciente');

-- Vencida: se reenvía una sola vez y no deja dos pendientes
ALTER TABLE app.invitacion DISABLE TRIGGER USER;
UPDATE app.invitacion SET creada_en = now() - interval '8 days', vence_en = now() - interval '1 day' WHERE token_hash = decode(pg_temp.h('de2'), 'hex');
ALTER TABLE app.invitacion ENABLE TRIGGER USER;
SELECT set_config('t.v', (SELECT id::text FROM app.invitacion WHERE token_hash = decode(pg_temp.h('de2'), 'hex')), true);
SELECT is(pg_temp.re(3, current_setting('t.v')::uuid, 'de3') #>> '{invitacion,estado}', 'pendiente', 'una vencida se puede reenviar');
SELECT is(pg_temp.est(current_setting('t.v')::uuid), 'vencida', 'la vencida conserva su estado');
SELECT throws_ok($$SELECT pg_temp.re(3, current_setting('t.v')::uuid, 'de4')$$, 'TC409', 'invitacion_duplicada', 'con otra pendiente no se duplica');

-- Sin cambios a medias: nadie se reenvía a sí mismo y la invitación sigue pendiente
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a8', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'designación');
SELECT set_config('t.s', pg_temp.inv(3, 'se1', 'organizador2@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1')::text, true);
SELECT is(pg_temp.re(8, current_setting('t.s')::uuid, 'se2') ->> 'motivo', 'autoinvitacion', 'nadie se reenvía su propia invitación');
SELECT is(pg_temp.est(current_setting('t.s')::uuid), 'pendiente', 'y la original no se altera');
SELECT * FROM finish();
ROLLBACK;
