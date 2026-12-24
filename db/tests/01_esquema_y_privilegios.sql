-- pgTAP · 5A · Esquema, privilegios mínimos, RLS y frontera app/dev.
BEGIN;
SELECT no_plan();

SELECT has_schema('app'); SELECT has_schema('app_adapter'); SELECT has_schema('dev');
SELECT has_table('app', 'usuario', 'tabla app.usuario');
SELECT has_table('app', 'rol_usuario', 'tabla app.rol_usuario');
SELECT has_table('app', 'evento_seguridad', 'tabla app.evento_seguridad');
SELECT has_table('app', 'tipo_evento_seguridad', 'catálogo de eventos');

-- RLS habilitada y forzada en TODAS las tablas de app y dev.
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app', 'dev') AND c.relkind = 'r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)),
          0, 'RLS habilitada y forzada en todas las tablas de app y dev');

-- Ningún rol público ni autenticado tiene privilegios sobre tablas.
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             CROSS JOIN unnest(ARRAY['anon', 'authenticated']) AS r
             CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p
           WHERE n.nspname IN ('app', 'dev', 'app_adapter') AND c.relkind IN ('r', 'v', 'S') AND has_table_privilege(r, c.oid, p)),
          0, 'anon y authenticated sin privilegios de tabla');
SELECT ok(NOT has_schema_privilege('anon', 'dev', 'USAGE') AND NOT has_schema_privilege('authenticated', 'dev', 'USAGE'), 'sin USAGE sobre dev');
SELECT ok(NOT has_schema_privilege('anon', 'app_adapter', 'USAGE') AND NOT has_schema_privilege('authenticated', 'app_adapter', 'USAGE'), 'sin USAGE sobre app_adapter');
SELECT ok(NOT has_schema_privilege('anon', 'extensions', 'USAGE') AND NOT has_schema_privilege('authenticated', 'extensions', 'USAGE'), 'sin USAGE sobre extensions');

-- Escritura y lectura directas denegadas.
SET LOCAL ROLE authenticated;
SELECT throws_ok($$INSERT INTO app.usuario (correo) VALUES ('x@ejemplo.invalid')$$, '42501', NULL, 'authenticated no inserta usuarios');
SELECT throws_ok($$UPDATE app.rol_usuario SET rol = 'dueno'$$, '42501', NULL, 'authenticated no modifica roles');
SELECT throws_ok($$DELETE FROM app.evento_seguridad$$, '42501', NULL, 'authenticated no borra eventos');
SELECT throws_ok($$SELECT * FROM app.usuario$$, '42501', NULL, 'authenticated no lee usuarios');
SELECT throws_ok($$SELECT * FROM dev.sesion$$, '42501', NULL, 'authenticated no accede a dev');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$INSERT INTO app.rol_usuario (usuario_id, rol) VALUES (gen_random_uuid(), 'dueno')$$, '42501', NULL, 'anon no concede roles');
SELECT throws_ok($$INSERT INTO app.evento_seguridad (tipo, resultado) VALUES ('acceso.denegado', 'denegado')$$, '42501', NULL, 'anon no inserta eventos');
SELECT throws_ok($$SELECT * FROM app.evento_seguridad$$, '42501', NULL, 'anon no lee eventos');
RESET ROLE;

-- Lista blanca de funciones ejecutables (una función nueva o un permiso nuevo rompe esta prueba hasta revisión).
SELECT is((SELECT COALESCE(string_agg(p.proname, ',' ORDER BY p.proname), '') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND has_function_privilege('anon', p.oid, 'EXECUTE')),
          'publico_clasificacion,publico_listar_torneos,publico_obtener_torneo,registrar_cuenta', 'anon: registrar_cuenta (siempre rechaza) y las 3 lecturas públicas de 5F');
SELECT is((SELECT COALESCE(string_agg(p.proname, ',' ORDER BY p.proname), '') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')),
          'acceso_panel,aceptar_invitacion,ajustar_partido,asignar_editor,asignar_organizador,confirmar_calendario,consultar_permisos,contexto_calendario,corregir_equipo,crear_torneo,crear_version_reglamento,historial_partido,iniciar_intento,inscribir_equipo,intentos_sin_resultado,invitar,levantar_conflicto,listar_accesos,listar_asignaciones,listar_auditoria,listar_candidatos_organizador,listar_conflictos,listar_editores_torneo,listar_equipos,listar_eventos,listar_incidencias_sin_conexion,listar_invitaciones,listar_reglamentos,listar_torneos,mis_accesos,mis_partidos,mis_plantillas,obtener_calendario,obtener_clasificacion,obtener_equipo,obtener_plantillas,obtener_resultados,obtener_torneo,operar_evento,operar_jugador,operar_partido,perfil_actual,previsualizar_ajuste,publicar_jornada,publicar_torneo,quitar_editor,reenviar_invitacion,registrar_cuenta,registrar_incidencia_sin_conexion,revocar_acceso,revocar_invitacion,revocar_organizador,serie_sin_conexion', 'authenticated: lista blanca de 3 funciones de 5A, 14 de 5B, 8 de 5C y 11 de 5D (con P-A) y 4 de 5E-1 y 3 de 5E-2 y 2 de 5E-2 (eventos) y 1 de clasificación');
SELECT is((SELECT COALESCE(string_agg(p.proname, ',' ORDER BY p.proname), '') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND has_function_privilege('app_gateway', p.oid, 'EXECUTE')),
          'canjear_invitacion_nueva,cerrar_intento,registrar_evento', 'app_gateway: solo registrar_evento y canjear_invitacion_nueva (5C)');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app', 'dev', 'app_adapter') AND has_function_privilege('anon', p.oid, 'EXECUTE')
             AND NOT (n.nspname = 'app' AND p.proname IN ('registrar_cuenta', 'publico_listar_torneos', 'publico_obtener_torneo', 'publico_clasificacion'))),
          0, 'anon sin otras funciones ejecutables (app, dev, app_adapter)');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('dev', 'app_adapter') AND has_function_privilege('authenticated', p.oid, 'EXECUTE')),
          0, 'authenticated sin acceso a dev ni al adaptador');
SELECT is((SELECT COALESCE(string_agg(p.proname, ',' ORDER BY p.proname), '') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'dev' AND has_function_privilege('app_gateway', p.oid, 'EXECUTE')),
          'consumir_paso_totp,crear_credencial,crear_sesion,elevar_sesion,iniciar_enrolamiento_totp,leer_configuracion,revocar_sesion,secreto_totp,verificar_credenciales,verificar_entorno',
          'app_gateway: lista exacta de funciones del emisor de desarrollo');

-- Roles sin privilegios elevados.
SELECT is((SELECT count(*)::int FROM pg_roles WHERE rolname IN ('app_owner', 'anon', 'authenticated', 'app_gateway') AND (rolsuper OR rolbypassrls)),
          0, 'ningún rol de aplicación es superusuario ni omite RLS');
SELECT ok((SELECT NOT rolinherit FROM pg_roles WHERE rolname = 'app_gateway'), 'app_gateway no hereda privilegios (solo SET ROLE)');
SELECT ok(NOT (SELECT rolcanlogin FROM pg_roles WHERE rolname = 'authenticated') AND NOT (SELECT rolcanlogin FROM pg_roles WHERE rolname = 'anon'),
          'anon y authenticated no inician sesión en la base');

-- Funciones SECURITY DEFINER con search_path fijo.
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app', 'dev', 'app_adapter') AND p.prosecdef
             AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')),
          0, 'todas las funciones SECURITY DEFINER fijan search_path');

-- Registro de seguridad solo anexado.
INSERT INTO app.evento_seguridad (tipo, resultado) VALUES ('acceso.denegado', 'denegado');
SELECT throws_ok($$UPDATE app.evento_seguridad SET resultado = 'exito'$$, 'TC403', 'registro_solo_anexado', 'UPDATE de eventos prohibido (incluso superusuario)');
SELECT throws_ok($$DELETE FROM app.evento_seguridad$$, 'TC403', 'registro_solo_anexado', 'DELETE de eventos prohibido');
SELECT throws_ok($$TRUNCATE app.evento_seguridad$$, 'TC403', 'registro_solo_anexado', 'TRUNCATE de eventos prohibido');

-- Tipos reservados para 5C no se pueden emitir en 5A.
SELECT lives_ok($$SELECT app.registrar_evento('escalada.denegada', NULL, NULL, 'denegado', '{}')$$, 'tipo de 5C activado por la migración 011');
SELECT is((SELECT count(*)::int FROM app.tipo_evento_seguridad WHERE modulo = '5C' AND NOT activo), 0, 'tipos de 5C activos en 5C');

-- Frontera app/dev: `app` no depende de `dev`.
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.prosrc ~ '\mdev\.'), 0, 'ninguna función de app referencia el esquema dev');
SELECT is((SELECT count(*)::int FROM pg_constraint k JOIN pg_class a ON a.oid = k.conrelid JOIN pg_namespace na ON na.oid = a.relnamespace
             JOIN pg_class b ON b.oid = k.confrelid JOIN pg_namespace nb ON nb.oid = b.relnamespace
           WHERE na.nspname = 'app' AND nb.nspname = 'dev'), 0, 'ninguna tabla de app referencia tablas de dev');
SELECT ok((SELECT dev.verificar_entorno()), 'marca de entorno de desarrollo presente');
SELECT throws_ok($$INSERT INTO dev.marca_entorno VALUES ('produccion')$$, '23514', NULL, 'la marca de entorno solo admite «desarrollo»');
SELECT throws_ok($$INSERT INTO app.usuario (correo) VALUES ('persona.real@correo-real.com')$$, '23514', NULL, 'la base de desarrollo rechaza correos no ficticios');

SELECT * FROM finish();
ROLLBACK;
