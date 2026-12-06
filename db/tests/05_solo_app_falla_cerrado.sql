-- pgTAP · 5A · Con SOLO las migraciones `app` (sin dev) el adaptador falla CERRADO y no existe ningún objeto de desarrollo.
BEGIN;
SELECT no_plan();
SELECT hasnt_schema('dev', 'el esquema dev no existe sin las migraciones de desarrollo');
SELECT is((SELECT count(*)::int FROM pg_namespace WHERE nspname IN ('dev', 'extensions')), 0, 'ni dev ni extensions');
INSERT INTO app.usuario (id, correo) VALUES ('00000000-0000-4000-8000-0000000000f1', 'cerrado@ejemplo.invalid');
SELECT set_config('app.claims', '{"sub":"00000000-0000-4000-8000-0000000000f1","sid":"00000000-0000-4000-8000-0000000000f2","aal":"aal2","amr":[]}', true);
SELECT throws_ok($$SELECT app_adapter.mfa_enrolado('00000000-0000-4000-8000-0000000000f1')$$, 'TC401', 'adaptador_no_configurado', 'mfa_enrolado falla cerrado');
SET LOCAL ROLE app_owner;
SELECT throws_ok($$SELECT app.sesion_vigente()$$, 'TC401', 'adaptador_no_configurado', 'sesion_vigente falla cerrado: sin adaptador no hay identidad');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.perfil_actual()$$, 'TC401', 'adaptador_no_configurado', 'perfil_actual falla cerrado');
RESET ROLE;
-- registrar_cuenta no depende del adaptador y sigue rechazando.
SET LOCAL ROLE anon;
SELECT is((app.registrar_cuenta('a@ejemplo.invalid', 'b') ->> 'codigo'), 'registro_no_permitido', 'el rechazo del autorregistro no depende del proveedor');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
