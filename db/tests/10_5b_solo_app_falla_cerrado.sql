-- pgTAP · 5B (hito 1) · Con SOLO las migraciones `app` (sin dev), 5B existe, no depende de dev y la autoridad falla cerrada.
BEGIN;
SELECT no_plan();
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'app' AND c.relname IN ('parametro_plataforma','torneo','reglamento_version','inscripcion','asignacion_organizador','tipo_auditoria','auditoria','solicitud_idempotente')), 8, 'las 8 tablas de 5B existen sin dev');
SELECT is((SELECT count(*)::int FROM pg_namespace WHERE nspname IN ('dev', 'extensions')), 0, 'sigue sin existir dev ni extensions');
SELECT is(app.normalizar_texto('Peña'), 'peña', 'las funciones puras no dependen de dev');
SELECT is(app.parametro_entero('max_equipos_por_torneo'), 20, 'los parámetros no dependen de dev');
INSERT INTO app.usuario (id, correo) VALUES ('00000000-0000-4000-8000-0000000000f1', 'cerrado@ejemplo.invalid');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES ('00000000-0000-4000-8000-0000000000f1', 'dueno');
SELECT set_config('app.claims', '{"sub":"00000000-0000-4000-8000-0000000000f1","sid":"00000000-0000-4000-8000-0000000000f2","aal":"aal2","amr":[]}', true);
SELECT throws_ok($$SELECT app.rol_efectivo_en_torneo('00000000-0000-4000-8000-0000000000e1')$$, 'TC401', 'adaptador_no_configurado', 'sin adaptador no hay autoridad: falla cerrado');
SELECT * FROM finish();
ROLLBACK;
