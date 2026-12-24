-- pgTAP · 5B (hito 1) · Auditoría general extensible, idempotencia y limpieza por retención.
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a3', 'org1@ejemplo.invalid');
INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ('00000000-0000-4000-8000-0000000000e1', 'Torneo de prueba', '2026', 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000e1', 1, ARRAY['resolucion_manual'], 'inicial', '00000000-0000-4000-8000-0000000000a1', true);

-- ===== Catálogo de auditoría: solo los eventos mínimos de 5B; RF-AUD-02 NO se declara completo =====
SELECT is((SELECT string_agg(accion, ',' ORDER BY accion) FROM app.tipo_auditoria WHERE activo),
          'calendario.generado,calendario.regenerado,conflicto.levantado,conflicto.rechazado,dueno.designado,dueno.revocado,editor.asignado,editor.desasignado,evento.anulado,evento.corregido,evento.registrado,inscripcion.creada,inscripcion.modificada,invitacion.aceptada,invitacion.creada,invitacion.reenviada,invitacion.revocada,jornada.despublicada,jornada.publicada,jugador.alta,jugador.baja,jugador.duplicado_resuelto,jugador.editado,partido.ajustado,partido.finalizado,partido.iniciado,partido.marcador_registrado,partido.reanudado,partido.suspendido,partido.wo_declarado,partido.wo_revertido,reglamento.version_creada,resultado.corregido,rol.concedido,rol.revocado,torneo.creado,torneo.despublicado,torneo.iniciado,torneo.organizador_asignado,torneo.organizador_revocado,torneo.publicado', 'acciones activas de 5B, 5C, 5D y 5E (7 + 9 + 8 con el rechazo RT-14 + 9 + 4 + 3 + 2 de 5F)');
SELECT is((SELECT count(*)::int FROM app.tipo_auditoria WHERE modulo NOT IN ('5B','5C','5D','5E','5F')), 0, 'ninguna acción de módulos posteriores a 5F');
SELECT throws_ok($$INSERT INTO app.tipo_auditoria VALUES ('mal formato', '5B', true, 'x')$$, '23514', NULL, 'formato de acción');
SELECT lives_ok($$INSERT INTO app.tipo_auditoria VALUES ('partido.cerrado', '5E', false, 'reservada para 5E: extensible sin tocar 5B/5C')$$, 'el catálogo es extensible por módulo');

-- ===== Escritura interna de auditoría =====
SELECT lives_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e1',
                   NULL, '{"nombre":"Torneo de prueba","temporada":"2026"}', NULL)$$, 'registra un evento válido');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'torneo.creado' AND rol_actor = 'dueno' AND origen = 'api'), 1, 'el evento quedó con su actor, rol y origen');
SELECT throws_ok($$SELECT app.registrar_auditoria('partido.cerrado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'rol', NULL, NULL, NULL, NULL, NULL)$$, 'TC422', 'accion_no_activa', 'una acción reservada e inactiva no se puede emitir');
SELECT throws_ok($$SELECT app.registrar_auditoria('no.existe', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'x', NULL, NULL, NULL, NULL, NULL)$$, 'TC422', 'accion_no_activa', 'una acción inexistente se rechaza');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo', NULL, NULL, NULL, '{"password":"x"}', NULL)$$, 'TC422', 'detalle_no_permitido', 'no admite claves de secretos (password)');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo', NULL, NULL, '{"a":{"token":"x"}}', NULL, NULL)$$, 'TC422', 'detalle_no_permitido', 'ni anidadas (token)');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo', NULL, NULL, NULL, '{"correo":"a@b.c"}', NULL)$$, 'TC422', 'detalle_no_permitido', 'ni correos');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo', NULL, NULL, NULL, jsonb_build_object('x', repeat('a', 9000)), NULL)$$, 'TC422', 'detalle_no_permitido', 'tamaño máximo del detalle');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo', NULL, NULL, NULL, '[1]', NULL)$$, '23514', NULL, 'el detalle debe ser un objeto');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'jugador', 'torneo', NULL, NULL, NULL, NULL, NULL)$$, '23514', NULL, 'solo dueño, organizador, editor, delegado o sistema como actor (5C, D-C4)');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-00000000dead', 'dueno', 'torneo', NULL, NULL, NULL, NULL, NULL)$$, '23503', NULL, 'el actor debe existir');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', '00000000-0000-4000-8000-0000000000a1', 'dueno', 'torneo', NULL, '00000000-0000-4000-8000-00000000dead', NULL, NULL, NULL)$$, '23503', NULL, 'el torneo debe existir');
SELECT throws_ok($$UPDATE app.auditoria SET motivo = 'x'$$, 'TC403', 'registro_solo_anexado', 'la auditoría no se modifica');
SELECT throws_ok($$DELETE FROM app.auditoria$$, 'TC403', 'registro_solo_anexado', 'la auditoría no se elimina');
SELECT throws_ok($$TRUNCATE app.auditoria$$, 'TC403', 'registro_solo_anexado', 'ni se trunca');

-- ===== Solicitudes idempotentes =====
SELECT lives_ok($$INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
                   VALUES ('00000000-0000-4000-8000-0000000000a1', 'crear_torneo', '11111111-1111-4111-8111-111111111111', sha256('a'::bytea), '{"resultado":{}}', '00000000-0000-4000-8000-0000000000e1')$$, 'registro válido');
SELECT throws_ok($$INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
                   VALUES ('00000000-0000-4000-8000-0000000000a1', 'crear_torneo', '11111111-1111-4111-8111-111111111111', sha256('b'::bytea), '{"resultado":{}}', '00000000-0000-4000-8000-0000000000e1')$$, '23505', NULL, 'la clave es única por usuario y operación');
SELECT lives_ok($$INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
                   VALUES ('00000000-0000-4000-8000-0000000000a3', 'crear_torneo', '11111111-1111-4111-8111-111111111111', sha256('a'::bytea), '{"resultado":{}}', '00000000-0000-4000-8000-0000000000e1')$$, 'la misma clave en otro usuario no colisiona');
SELECT throws_ok($$INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
                   VALUES ('00000000-0000-4000-8000-0000000000a1', 'crear_torneo', '22222222-2222-4222-8222-222222222222', '\x00', '{"resultado":{}}', '00000000-0000-4000-8000-0000000000e1')$$, '23514', NULL, 'la huella debe medir 32 bytes (sha256)');
SELECT throws_ok($$INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
                   VALUES ('00000000-0000-4000-8000-0000000000a1', 'otra_operacion', '22222222-2222-4222-8222-222222222222', sha256('a'::bytea), '{}', '00000000-0000-4000-8000-0000000000e1')$$, '23514', NULL, 'solo la operación crear_torneo');
SELECT throws_ok($$INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
                   VALUES ('00000000-0000-4000-8000-0000000000a1', 'crear_torneo', '22222222-2222-4222-8222-222222222222', sha256('a'::bytea), '[]', '00000000-0000-4000-8000-0000000000e1')$$, '23514', NULL, 'la respuesta es un objeto');
SELECT throws_ok($$INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
                   VALUES ('00000000-0000-4000-8000-0000000000a1', 'crear_torneo', '22222222-2222-4222-8222-222222222222', sha256('a'::bytea), '{}', '00000000-0000-4000-8000-00000000dead')$$, '23503', NULL, 'el torneo debe existir');

-- ===== Limpieza por retención (90 días) =====
DELETE FROM app.solicitud_idempotente;
INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id, creada_en)
SELECT '00000000-0000-4000-8000-0000000000a1', 'crear_torneo', ('00000000-0000-4000-8000-00000000000' || g)::uuid, sha256('x'::bytea), '{"resultado":{}}', '00000000-0000-4000-8000-0000000000e1',
       now() - (CASE g WHEN 1 THEN 100 WHEN 2 THEN 91 WHEN 3 THEN 89 WHEN 4 THEN 10 ELSE 200 END) * interval '1 day'
  FROM generate_series(1, 5) g;
CREATE TEMP TABLE antes AS SELECT (SELECT count(*) FROM app.torneo) AS torneos, (SELECT count(*) FROM app.auditoria) AS auditoria, (SELECT count(*) FROM app.reglamento_version) AS reglamentos;
SELECT throws_ok($$SELECT app.purgar_solicitudes_idempotentes(0)$$, 'TC422', 'lote_invalido', 'lote 0 inválido');
SELECT throws_ok($$SELECT app.purgar_solicitudes_idempotentes(10001)$$, 'TC422', 'lote_invalido', 'lote excesivo inválido');
SELECT throws_ok($$SELECT app.purgar_solicitudes_idempotentes(NULL)$$, 'TC422', 'lote_invalido', 'lote nulo inválido');
SELECT is(app.purgar_solicitudes_idempotentes(1), 1, 'respeta el tamaño de lote');
SELECT is(app.purgar_solicitudes_idempotentes(), 2, 'borra el resto de las vencidas (3 en total: 200, 100 y 91 días)');
SELECT is((SELECT count(*)::int FROM app.solicitud_idempotente), 2, 'conserva las de 89 y 10 días (dentro de la retención)');
SELECT is(app.purgar_solicitudes_idempotentes(), 0, 'es idempotente');
UPDATE app.parametro_plataforma SET valor_entero = 5 WHERE clave = 'idempotencia_retencion_dias';
SELECT is(app.purgar_solicitudes_idempotentes(), 2, 'la retención es configurable (5 días)');
SELECT is((SELECT count(*)::int FROM app.solicitud_idempotente), 0, 'no queda ninguna');
SELECT is((SELECT (torneos = (SELECT count(*) FROM app.torneo) AND auditoria = (SELECT count(*) FROM app.auditoria) AND reglamentos = (SELECT count(*) FROM app.reglamento_version)) FROM antes),
          true, 'la limpieza no altera torneos, reglamentos ni auditoría');
SELECT throws_ok($$UPDATE app.parametro_plataforma SET valor_entero = 0 WHERE clave = 'idempotencia_retencion_dias'$$, '23514', NULL, 'la retención nunca baja de 1 día');

SELECT * FROM finish();
ROLLBACK;
