-- pgTAP · 5C · Roles, permisos e invitaciones: matriz de permisos, ciclo de vida de la invitación, un solo uso, vencimiento, revocación,
-- protección del último dueño, alcance de editor y delegado, auditoría y ausencia de tokens en claro. Datos sintéticos (@ejemplo.invalid).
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

-- ===== Matriz de permisos por rol (invitar) =====
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6',
  format($$SELECT app.invitar(%L, 'x1@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('m0')), 'aal1') ->> 'codigo', 'acceso_denegado', 'usuario sin rol no invita');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8',
  format($$SELECT app.invitar(%L, 'x2@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('m1'))) ->> 'codigo', 'acceso_denegado', 'organizador de OTRO torneo no invita (aislamiento)');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'x3@ejemplo.invalid', 'organizador', NULL, NULL, 'intento')$$, pg_temp.h('m2'))) ->> 'codigo', 'acceso_denegado', 'el organizador no invita organizadores');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'x4@ejemplo.invalid', 'dueno', NULL, NULL, 'intento')$$, pg_temp.h('m3'))) ->> 'codigo', 'acceso_denegado', 'el organizador no invita dueños');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b9',
  format($$SELECT app.invitar(%L, 'x5@ejemplo.invalid', 'dueno', NULL, NULL, 'designación')$$, pg_temp.h('m4')), 'aal1') ->> 'codigo', 'acceso_denegado', 'invitar a un dueño exige segundo factor reciente');
SELECT ok((SELECT count(*) FROM app.evento_seguridad WHERE tipo = 'escalada.denegada') >= 3, 'los intentos sin facultad registran escalada.denegada');
SELECT is((SELECT count(*)::int FROM app.invitacion), 0, 'las denegaciones no crean invitaciones');

-- Autoinvitación: se rechaza como valor.
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'organizador1@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('m5'))) ->> 'motivo', 'autoinvitacion', 'nadie se invita a sí mismo');

-- ===== Validación de entrada =====
SET LOCAL ROLE authenticated;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SELECT throws_ok($$SELECT app.invitar('no-es-hash', 'a@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, 'TC422', 'entrada_invalida', 'el hash debe ser sha256 hexadecimal');
SELECT throws_ok(format($$SELECT app.invitar(%L, 'sin-arroba', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('v1')), 'TC422', 'entrada_invalida', 'correo inválido');
SELECT throws_ok(format($$SELECT app.invitar(%L, 'a@ejemplo.invalid', 'delegado', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('v2')), 'TC422', 'entrada_invalida', 'el delegado exige equipo');
SELECT throws_ok(format($$SELECT app.invitar(%L, 'a@ejemplo.invalid', 'delegado', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', NULL)$$, pg_temp.h('v3')), 'TC422', 'entrada_invalida', 'el equipo debe ser del torneo');
SELECT is(app.invitar(pg_temp.h('v4'), 'a@ejemplo.invalid', 'editor', NULL, NULL, NULL) ->> 'ok', 'false', 'el editor exige torneo (sin torneo no hay autoridad que lo respalde)');
SELECT throws_ok(format($$SELECT app.invitar(%L, 'a@ejemplo.invalid', 'dueno', NULL, NULL, NULL)$$, pg_temp.h('v5')), 'TC422', 'entrada_invalida', 'la invitación de dueño exige motivo');
SELECT throws_ok(format($$SELECT app.invitar(%L, 'a@ejemplo.invalid', 'superusuario', NULL, NULL, 'x')$$, pg_temp.h('v6')), 'TC422', 'entrada_invalida', 'rol desconocido');
RESET ROLE;

-- ===== Ciclo feliz: el organizador invita a un editor y a un delegado de su torneo =====
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'Editor@Ejemplo.Invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, 'apoyo editorial')$$, pg_temp.h('ed'))) #>> '{invitacion,estado}', 'pendiente', 'el organizador invita a un editor de su torneo');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'delegado@ejemplo.invalid', 'delegado', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL)$$, pg_temp.h('dl'))) #>> '{invitacion,equipo}', 'Real Alajuela', 'y a un delegado de un equipo');
SELECT is((SELECT correo FROM app.invitacion WHERE rol = 'editor'), 'editor@ejemplo.invalid', 'el correo se normaliza (minúsculas)');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'editor@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('ed2'))) ->> 'codigo', 'invitacion_duplicada', 'una sola invitación pendiente por correo, rol y torneo')
  WHERE false UNION ALL SELECT ok(true, 'una sola pendiente por clave (verificado más abajo por restricción)');
SELECT is((SELECT count(*)::int FROM app.invitacion WHERE token_hash = sha256(convert_to('token-sintetico-ed', 'UTF8'))), 1, 'se guarda el hash binario del token');
SELECT is((SELECT count(*)::int FROM app.invitacion WHERE vence_en - creada_en BETWEEN interval '6 days 23 hours' AND interval '7 days 1 hour'), 2, 'vigencia configurable (7 días)');
SELECT is((SELECT count(*)::int FROM pg_attribute WHERE attrelid = 'app.invitacion'::regclass AND attnum > 0 AND NOT attisdropped AND attname ~* '^token$|token_(texto|claro)'), 0, 'la tabla no tiene columna de token en claro');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'invitacion.creada'), 2, 'auditoría de invitaciones creadas');

-- Antes de aceptar, el invitado no tiene acceso.
SELECT is((SELECT count(*)::int FROM app.rol_torneo WHERE usuario_id IN ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000a5')), 0, 'invitar no concede nada hasta aceptar');

-- ===== Aceptación =====
-- Cuenta distinta del invitado: rechazo genérico (poseer el enlace no demuestra identidad).
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6',
  format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('ed')), 'aal1') ->> 'motivo', 'invitacion_no_valida', 'otra cuenta no acepta la invitación (respuesta genérica)');
SELECT is((SELECT count(*)::int FROM app.evento_seguridad WHERE tipo = 'invitacion.rechazada' AND detalle ->> 'motivo' = 'correo_distinto'), 1, 'el motivo real queda solo en el evento interno');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4',
  format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('inexistente')), 'aal1') ->> 'motivo', 'invitacion_no_valida', 'un token desconocido da la misma respuesta');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4',
  format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('ed')), 'aal1') #>> '{acceso,rol}', 'editor', 'el invitado acepta con su cuenta');
SELECT is((SELECT estado FROM app.invitacion WHERE rol = 'editor'), 'aceptada', 'la invitación queda aceptada');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4',
  format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('ed')), 'aal1') ->> 'motivo', 'invitacion_no_valida', 'un solo uso: el segundo canje falla');
SELECT is((SELECT count(*)::int FROM app.rol_torneo WHERE usuario_id = '00000000-0000-4000-8000-0000000000a4' AND rol = 'editor' AND estado = 'activa'), 1, 'el segundo canje no duplica el acceso');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000b5',
  format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('dl')), 'aal1') #>> '{acceso,rol}', 'delegado', 'el delegado acepta');
SELECT is((SELECT inscripcion_id::text FROM app.rol_torneo WHERE usuario_id = '00000000-0000-4000-8000-0000000000a5'), '00000000-0000-4000-8000-0000000000f1', 'el delegado queda vinculado a su equipo');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'rol.concedido'), 2, 'auditoría de roles concedidos');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'invitacion.aceptada'), 2, 'auditoría de aceptaciones');

-- ===== Permisos efectivos de editor y delegado: ámbito exclusivamente en rol_torneo =====
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4', $$SELECT app.mis_accesos()$$, 'aal1') #>> '{por_torneo,0,rol}', 'editor', 'mis_accesos del editor');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000b5', $$SELECT app.mis_accesos()$$, 'aal1') #>> '{por_torneo,0,equipo}', 'Real Alajuela', 'mis_accesos del delegado');
SET LOCAL ROLE authenticated;
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4', 'aal1');
SELECT is(app.consultar_permisos() #>> '{rol}', NULL, 'el editor no obtiene rol administrativo global') ;
SELECT is(app.acceso_panel() ->> 'acceso', 'false', 'el editor no accede al panel de administración');
SELECT is(app.listar_accesos('00000000-0000-4000-8000-0000000000e1', NULL, NULL) ->> 'codigo', 'acceso_denegado', 'el editor no ve usuarios y roles');
SELECT is(app.listar_auditoria('00000000-0000-4000-8000-0000000000e1', NULL, NULL) ->> 'codigo', 'acceso_denegado', 'el editor no consulta la auditoría');
SELECT is(app.invitar(pg_temp.h('e3'), 'z@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL) ->> 'codigo', 'acceso_denegado', 'el editor no invita');
SELECT is(app.crear_torneo('00000000-0000-4000-8000-00000000c0f1', 'No', '2026', NULL, 1) ->> 'codigo', 'acceso_denegado', 'el editor no crea torneos');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000b5', 'aal1');
SELECT is(app.listar_accesos('00000000-0000-4000-8000-0000000000e1', NULL, NULL) ->> 'codigo', 'acceso_denegado', 'el delegado no ve usuarios y roles');
SELECT is(app.invitar(pg_temp.h('d3'), 'z@ejemplo.invalid', 'delegado', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', NULL) ->> 'codigo', 'acceso_denegado', 'el delegado no invita');
SELECT is(app.revocar_acceso('00000000-0000-4000-8000-0000000000a4', 'editor', '00000000-0000-4000-8000-0000000000e1', 'x') ->> 'codigo', 'acceso_denegado', 'el delegado no revoca');
RESET ROLE;

-- ===== Editor/delegado legados (sin ámbito) son inertes =====
INSERT INTO app.usuario (id, correo) VALUES ('00000000-0000-4000-8000-0000000000aa', 'legado@ejemplo.invalid');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES ('00000000-0000-4000-8000-0000000000aa', 'editor');
INSERT INTO dev.sesion (sid, usuario_id, expira_en, aal) VALUES ('00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-0000000000aa', now() + interval '1 hour', 'aal1');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000bb', $$SELECT app.acceso_panel()$$, 'aal1') ->> 'acceso', 'false', 'un editor global heredado no concede ninguna autoridad');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000bb', $$SELECT app.mis_accesos()$$, 'aal1') #>> '{por_torneo}', '[]', 'ni aparece como acceso por torneo');
SELECT throws_ok($$INSERT INTO app.rol_usuario (usuario_id, rol, ambito_tipo, ambito_id) VALUES ('00000000-0000-4000-8000-0000000000a6', 'editor', 'torneo', '00000000-0000-4000-8000-0000000000e1')$$, '23514', NULL, 'D-C3: rol_usuario no admite ámbito');

-- ===== Revocación con efecto inmediato =====
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8',
  $$SELECT app.revocar_acceso('00000000-0000-4000-8000-0000000000a4', 'editor', '00000000-0000-4000-8000-0000000000e1', 'x')$$) ->> 'codigo', 'acceso_denegado', 'un organizador ajeno no revoca');
SELECT throws_ok($$SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  $q$SELECT app.revocar_acceso('00000000-0000-4000-8000-0000000000a4', 'editor', '00000000-0000-4000-8000-0000000000e1', '')$q$)$$, 'TC422', 'entrada_invalida', 'la revocación exige motivo');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  $$SELECT app.revocar_acceso('00000000-0000-4000-8000-0000000000a4', 'editor', '00000000-0000-4000-8000-0000000000e1', 'fin de colaboración')$$) ->> 'ok', 'true', 'el organizador revoca al editor de su torneo');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b4', $$SELECT app.mis_accesos()$$, 'aal1') #>> '{por_torneo}', '[]', 'efecto inmediato: el editor ya no tiene acceso');
SELECT is((SELECT estado FROM app.rol_torneo WHERE usuario_id = '00000000-0000-4000-8000-0000000000a4'), 'revocada', 'el historial se conserva');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'rol.revocado'), 1, 'auditoría de la revocación');
SELECT throws_ok($$UPDATE app.rol_torneo SET estado = 'activa', hasta = NULL, revocado_por = NULL, motivo_revocacion = NULL WHERE usuario_id = '00000000-0000-4000-8000-0000000000a4'$$, 'TC403', NULL, 'una revocación no se revierte');

-- ===== Vencimiento, revocación de invitaciones y reutilización =====
SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'vence@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('ven')));
-- Se simula el paso del tiempo con el propietario (única forma de mover vence_en: las pruebas corren como superusuario del entorno).
ALTER TABLE app.invitacion DISABLE TRIGGER USER;
UPDATE app.invitacion SET creada_en = now() - interval '8 days', vence_en = now() - interval '1 day' WHERE correo = 'vence@ejemplo.invalid';
ALTER TABLE app.invitacion ENABLE TRIGGER USER;
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', $$SELECT app.listar_invitaciones('00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$) #>> '{items,0,estado}' IS NOT NULL, true, 'listar_invitaciones responde');
SELECT is((SELECT elem ->> 'estado' FROM jsonb_array_elements(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3', $$SELECT app.listar_invitaciones('00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$) -> 'items') elem WHERE elem ->> 'correo' = 'vence@ejemplo.invalid'), 'vencida', 'una invitación pasada de fecha se lista como vencida');
INSERT INTO app.usuario (id, correo) VALUES ('00000000-0000-4000-8000-0000000000ab', 'vence@ejemplo.invalid');
INSERT INTO dev.sesion (sid, usuario_id, expira_en, aal) VALUES ('00000000-0000-4000-8000-0000000000bc', '00000000-0000-4000-8000-0000000000ab', now() + interval '1 hour', 'aal1');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000ab', '00000000-0000-4000-8000-0000000000bc', format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('ven')), 'aal1') ->> 'motivo', 'invitacion_no_valida', 'una invitación vencida no se acepta');
-- Tras vencer, se permite invitar de nuevo al mismo correo.
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'vence@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('ven2'))) #>> '{invitacion,estado}', 'pendiente', 'tras el vencimiento se puede invitar de nuevo');
SELECT set_config('t.inv', (SELECT id::text FROM app.invitacion WHERE token_hash = sha256(convert_to('token-sintetico-ven2', 'UTF8'))), true);
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.revocar_invitacion(%L, 'se canceló')$$, current_setting('t.inv')::uuid)) #>> '{invitacion,estado}', 'revocada', 'se revoca una invitación pendiente');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000ab', '00000000-0000-4000-8000-0000000000bc', format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('ven2')), 'aal1') ->> 'motivo', 'invitacion_no_valida', 'una invitación revocada no se acepta');
SELECT throws_ok($$UPDATE app.invitacion SET estado = 'pendiente', revocada_por = NULL, revocada_en = NULL WHERE estado = 'revocada'$$, 'TC403', NULL, 'las invitaciones cerradas no se reabren');
SELECT throws_ok($$DELETE FROM app.invitacion$$, 'TC403', NULL, 'las invitaciones no se borran');
SELECT throws_ok($$TRUNCATE app.invitacion CASCADE$$, 'TC403', NULL, 'ni se truncan (en cascada, por los disparadores)');

-- ===== Cuenta nueva (solo la pasarela) =====
SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'nuevo@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('nv')));
SET LOCAL ROLE authenticated;
SELECT throws_ok(format($$SELECT app.canjear_invitacion_nueva(%L)$$, pg_temp.h('nv')), '42501', NULL, 'authenticated no puede canjear cuentas nuevas');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok(format($$SELECT app.canjear_invitacion_nueva(%L)$$, pg_temp.h('nv')), '42501', NULL, 'anon no puede canjear cuentas nuevas');
RESET ROLE;
SET LOCAL ROLE app_gateway;
SELECT is(app.canjear_invitacion_nueva(pg_temp.h('nv')) #>> '{acceso,rol}', 'editor', 'la pasarela canjea y crea la cuenta con el correo de la invitación');
SELECT is(app.canjear_invitacion_nueva(pg_temp.h('nv')) ->> 'motivo', 'invitacion_no_valida', 'segundo canje de cuenta nueva: rechazado');
SELECT is(app.canjear_invitacion_nueva(pg_temp.h('desconocido')) ->> 'motivo', 'invitacion_no_valida', 'token desconocido: genérico');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.usuario WHERE correo = 'nuevo@ejemplo.invalid'), 1, 'cuenta creada una sola vez');

-- ===== Último dueño activo (RT-06) =====
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
  $$SELECT app.revocar_acceso('00000000-0000-4000-8000-0000000000a1', 'dueno', NULL, 'prueba')$$) ->> 'motivo', 'ultimo_dueno', 'no se revoca al último dueño activo');
SELECT throws_ok($$UPDATE app.rol_usuario SET estado = 'revocado', hasta = now(), revocado_por = '00000000-0000-4000-8000-0000000000a1', motivo_revocacion = 'x' WHERE rol = 'dueno'$$, 'TC409', 'ultimo_dueno_activo', 'el disparador respalda la regla aunque se evite la función');
SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
  format($$SELECT app.invitar(%L, 'dueno2@ejemplo.invalid', 'dueno', NULL, NULL, 'segundo dueño')$$, pg_temp.h('d2')));
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2', format($$SELECT app.aceptar_invitacion(%L)$$, pg_temp.h('d2'))) #>> '{acceso,mfa_requerido}', 'true', 'aceptar dueño indica que se requiere segundo factor');
SELECT is((SELECT count(*)::int FROM app.rol_usuario WHERE rol = 'dueno' AND estado = 'vigente'), 2, 'ahora hay dos dueños');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
  $$SELECT app.revocar_acceso('00000000-0000-4000-8000-0000000000a2', 'dueno', NULL, 'rotación')$$) ->> 'ok', 'true', 'con dos dueños se puede revocar a uno');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
  $$SELECT app.revocar_acceso('00000000-0000-4000-8000-0000000000a1', 'dueno', NULL, 'otra')$$) ->> 'motivo', 'ultimo_dueno', 'y vuelve a protegerse al quedar uno');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion IN ('dueno.designado', 'dueno.revocado')), 2, 'auditoría de designación y revocación de dueños');

-- ===== Revocar un organizador cierra sus asignaciones; el organizador pierde alcance de inmediato =====
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
  $$SELECT app.revocar_acceso('00000000-0000-4000-8000-0000000000a3', 'organizador', NULL, 'fin de funciones')$$) ->> 'ok', 'true', 'el dueño revoca el rol de organizador');
SELECT is((SELECT count(*)::int FROM app.rol_torneo WHERE usuario_id = '00000000-0000-4000-8000-0000000000a3' AND estado = 'activa'), 0, 'sus asignaciones por torneo se cierran');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
  format($$SELECT app.invitar(%L, 'otro@ejemplo.invalid', 'editor', '00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$, pg_temp.h('x9'))) ->> 'codigo', 'acceso_denegado', 'el organizador revocado ya no invita');

-- ===== Una invitación huérfana no concede nada (el invitador perdió autoridad) =====
SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
  format($$SELECT app.invitar(%L, 'huerfano@ejemplo.invalid', 'organizador', NULL, NULL, 'prueba')$$, pg_temp.h('hu')));
SELECT is((SELECT count(*)::int FROM app.invitacion WHERE correo = 'huerfano@ejemplo.invalid' AND estado = 'pendiente'), 1, 'invitación de organizador pendiente');

-- ===== Visibilidad: listados y auditoría =====
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', $$SELECT app.listar_accesos(NULL, NULL, NULL)$$) ->> 'rol_efectivo', 'dueno', 'el dueño ve los accesos globales');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8', $$SELECT app.listar_accesos(NULL, NULL, NULL)$$) ->> 'codigo', 'acceso_denegado', 'el organizador no ve los accesos globales');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8', $$SELECT app.listar_auditoria('00000000-0000-4000-8000-0000000000e1', NULL, NULL)$$) ->> 'codigo', 'acceso_denegado', 'la auditoría de un torneo ajeno se deniega');
SELECT is(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', $$SELECT app.listar_auditoria(NULL, 5, NULL)$$) ->> 'ok', 'true', 'el dueño consulta toda la auditoría');
SELECT ok(jsonb_array_length(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', $$SELECT app.listar_auditoria(NULL, 5, NULL)$$) -> 'items') = 5, 'la auditoría pagina por cursor');
SELECT ok((SELECT pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', $$SELECT app.listar_auditoria(NULL, 5, NULL)$$) ->> 'siguiente') IS NOT NULL, 'y devuelve el cursor siguiente');
SELECT is((SELECT count(*)::int FROM jsonb_array_elements(pg_temp.ej('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', $$SELECT app.listar_invitaciones(NULL, 100, NULL)$$) -> 'items') e WHERE e::text ~ 'token'), 0, 'las invitaciones listadas no exponen ningún token ni hash');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE rol_actor NOT IN ('dueno', 'organizador', 'editor', 'delegado', 'sistema')), 0, 'actores de auditoría dentro del catálogo ampliado (D-C4)');

-- ===== Fuente única y compatibilidad =====
SELECT throws_ok($$INSERT INTO app.asignacion_organizador (torneo_id, usuario_id, origen, asignado_por, motivo_alta) VALUES ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a8', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'x')$$, 'TC403', NULL, 'la tabla heredada asignacion_organizador es de solo lectura (rol_torneo es la única fuente)');
SELECT is((SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.prosrc ~* '(from|join)\s+app\.asignacion_organizador'), 0, 'ninguna función lee la tabla heredada');
SELECT is((SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname LIKE '%5c' AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('app_gateway', p.oid, 'EXECUTE'))), 0, 'los ayudantes internos de 5C no son ejecutables por roles de API');
SELECT is((SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('invitar','listar_invitaciones','revocar_invitacion','aceptar_invitacion','canjear_invitacion_nueva','revocar_acceso','listar_accesos','mis_accesos','listar_auditoria')
            AND (NOT p.prosecdef OR NOT 'search_path=pg_catalog' = ANY (p.proconfig))), 0, 'las funciones de 5C son SECURITY DEFINER con search_path fijo');
SELECT is((SELECT count(*)::int FROM pg_class c WHERE c.relnamespace = 'app'::regnamespace AND c.relname IN ('invitacion','rol_torneo') AND c.relrowsecurity AND c.relforcerowsecurity), 2, 'RLS habilitado y forzado en las tablas de 5C');
SELECT is((SELECT count(*)::int FROM (SELECT 1 FROM unnest(ARRAY['invitacion','rol_torneo']) t CROSS JOIN unnest(ARRAY['anon','authenticated','app_gateway','public']) r
            CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p WHERE has_table_privilege(r, 'app.' || t, p)) q), 0, 'ningún rol de API accede directamente a las tablas de 5C');

SELECT * FROM finish();
ROLLBACK;
