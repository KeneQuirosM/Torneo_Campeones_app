-- pgTAP · 5A · Identidad confiable, vigencia de sesión, nivel de garantía, perfil_actual y acceso al panel.
BEGIN;
SELECT no_plan();

-- Datos sintéticos (UUID fijos). Los inserta el superusuario; las comprobaciones se hacen con los roles reales.
INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno.mfa@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a2', 'dueno.sinmfa@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a4', 'editor@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a7', 'desactivado@ejemplo.invalid', 'desactivado');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a2', 'dueno'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a4', 'editor'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true),
  ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true),
  ('00000000-0000-4000-8000-0000000000a4', '\x0102030405', true);   -- editor con factor opcional enrolado
-- Sesiones: b1 dueño aal2, b2 dueño sin mfa aal1, b3 organizador aal1, b4 editor aal2, b5 delegado aal1, b6 sin rol aal1,
--           b7 revocada, b8 expirada, b9 usuario desactivado, ba organizador aal2
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000a4', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000a5', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', now(), 'aal2'),
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a1', now() - interval '1 second', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000a7', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2');

CREATE FUNCTION pg_temp.reclamos(p_sub text, p_sid text, p_aal text, p_totp_hace integer DEFAULT 10) RETURNS text LANGUAGE sql AS $$
  SELECT jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 60),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - p_totp_hace))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text
$$;
GRANT EXECUTE ON FUNCTION pg_temp.reclamos(text, text, text, integer) TO PUBLIC;

-- ===== Vigencia de sesión =====
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'aal2'), true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.sesion_vigente()$$, '42501', NULL, 'las funciones internas no son ejecutables por authenticated');
SELECT is((SELECT (app.perfil_actual() #>> '{usuario,id}')), '00000000-0000-4000-8000-0000000000a1', 'perfil_actual: sesión vigente devuelve el usuario del token validado');
RESET ROLE;

-- Comprobaciones internas con el propietario (las funciones auxiliares no son públicas).
SET LOCAL ROLE app_owner;
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'aal2'), true);
SELECT ok(app.sesion_vigente(), 'sesión vigente');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b7', 'aal2'), true);
SELECT ok(NOT app.sesion_vigente(), 'sesión revocada no es vigente');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b8', 'aal2'), true);
SELECT ok(NOT app.sesion_vigente(), 'sesión expirada no es vigente');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a7', '00000000-0000-4000-8000-0000000000b9', 'aal1'), true);
SELECT ok(NOT app.sesion_vigente(), 'usuario desactivado: sesión no vigente');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b1', 'aal2'), true);
SELECT ok(NOT app.sesion_vigente(), 'sub distinto del dueño de la sesión: no vigente');
SELECT set_config('app.claims', '{"sub":"no-es-uuid","sid":"tampoco"}', true);
SELECT ok(NOT app.sesion_vigente(), 'reclamos mal formados: no vigente');
SELECT set_config('app.claims', '', true);
SELECT ok(NOT app.sesion_vigente() AND app.usuario_actual() IS NULL, 'sin reclamos: sin identidad');
SELECT is(app.nivel_garantia(), 'aal0', 'sin reclamos: aal0');

-- ===== Nivel de garantía: nunca supera lo que la sesión alcanzó =====
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'aal1'), true);
SELECT is(app.nivel_garantia(), 'aal1', 'aal1 en sesión aal1');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'aal2'), true);
SELECT is(app.nivel_garantia(), 'aal1', 'token aal2 sobre sesión aal1 NO eleva el nivel');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000ba', 'aal2'), true);
SELECT is(app.nivel_garantia(), 'aal2', 'aal2 solo con sesión y token aal2');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000ba', 'aal9'), true);
SELECT is(app.nivel_garantia(), 'aal0', 'nivel desconocido: aal0');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000ba', 'aal2', 10), true);
SELECT ok(app.mfa_reciente(300), 'segundo factor reciente (10 s) dentro de 300 s');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000ba', 'aal2', 1000), true);
SELECT ok(NOT app.mfa_reciente(300), 'segundo factor de hace 1000 s no es reciente');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'aal1'), true);
SELECT ok(NOT app.mfa_reciente(300), 'sin segundo factor no hay recencia');
RESET ROLE;

-- ===== perfil_actual y acceso al panel por rol (como authenticated) =====
CREATE FUNCTION pg_temp.panel_de(p_sub text, p_sid text, p_aal text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('app.claims', pg_temp.reclamos(p_sub, p_sid, p_aal), true);
  SET LOCAL ROLE authenticated;
  r := (SELECT COALESCE(app.perfil_actual() #>> '{panel,motivo}', '') || '|' || (app.perfil_actual() #>> '{panel,acceso}'));
  RESET ROLE;
  RETURN r;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.panel_de(text, text, text) TO PUBLIC;

SELECT is(pg_temp.panel_de('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'aal2'), '|true'::text, 'dueño con 2FA enrolado y aal2: acceso al panel');
SELECT is(pg_temp.panel_de('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2', 'aal1'), 'mfa_no_enrolado|false', 'dueño sin 2FA enrolado: denegado');
SELECT is(pg_temp.panel_de('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', 'aal1'), 'garantia_insuficiente|false', 'organizador enrolado pero aal1: denegado');
SELECT is(pg_temp.panel_de('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000ba', 'aal2'), '|true'::text, 'organizador con aal2: acceso');
SELECT is(pg_temp.panel_de('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4', 'aal2'), 'sin_rol_administrativo|false', 'editor (aun con aal2): sin panel en 5A');
SELECT is(pg_temp.panel_de('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000b5', 'aal1'), 'sin_rol_administrativo|false', 'delegado: sin panel en 5A');
SELECT is(pg_temp.panel_de('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1'), 'sin_rol_administrativo|false', 'autenticado sin rol equivale al público (RF-ACC-14)');

SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b7', 'aal2'), true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.perfil_actual()$$, 'TC401', 'sesion_no_vigente', 'perfil_actual con sesión revocada: sesion_no_vigente');
SELECT throws_ok($$SELECT app.acceso_panel()$$, 'TC401', 'sesion_no_vigente', 'acceso_panel con sesión revocada: sesion_no_vigente');
RESET ROLE;

-- Roles sin ámbito: no conceden permisos sobre torneos inexistentes.
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4', 'aal2'), true);
SET LOCAL ROLE authenticated;
SELECT is((app.perfil_actual() #>> '{roles,0,concede_permisos_de_ambito}'), 'false', 'el rol de editor no concede permisos de ámbito');
SELECT is((app.perfil_actual() #> '{roles,0,ambito}')::text, 'null', 'el ámbito está reservado (nulo)');
RESET ROLE;
SELECT throws_ok($$INSERT INTO app.rol_usuario (usuario_id, rol, ambito_tipo, ambito_id) VALUES ('00000000-0000-4000-8000-0000000000a6', 'organizador', 'torneo', gen_random_uuid())$$,
                 '23514', NULL, 'no se puede asignar un rol a un torneo inexistente en 5A');

-- Aislamiento: cada identidad solo ve sus propios roles.
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000b5', 'aal1'), true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT jsonb_array_length(app.perfil_actual() -> 'roles')), 1, 'el delegado ve un solo rol (el propio)');
SELECT is((app.perfil_actual() #>> '{roles,0,rol}'), 'delegado', 'y es «delegado»');
RESET ROLE;

-- acceso_panel: la denegación conserva su evento de seguridad (sin secretos).
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4', 'aal2'), true);
SET LOCAL ROLE authenticated;
SELECT is((app.acceso_panel() ->> 'acceso'), 'false', 'acceso_panel deniega al editor');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'acceso.denegado' AND usuario_id = '00000000-0000-4000-8000-0000000000a4'), 1, 'evento acceso.denegado registrado');
SELECT is((SELECT detalle::text FROM app.evento_seguridad WHERE tipo = 'acceso.denegado' ORDER BY id DESC LIMIT 1), '{"motivo": "sin_rol_administrativo"}', 'el evento solo contiene el motivo');
SELECT set_config('app.claims', pg_temp.reclamos('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'aal2'), true);
SET LOCAL ROLE authenticated;
SELECT is((app.acceso_panel() ->> 'acceso'), 'true', 'acceso_panel permite al dueño con aal2');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE usuario_id = '00000000-0000-4000-8000-0000000000a1'), 0, 'el acceso permitido no genera evento de denegación');

SELECT * FROM finish();
ROLLBACK;
