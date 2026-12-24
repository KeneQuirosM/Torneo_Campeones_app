-- pgTAP · 5B (hito 1) · Estructura, privilegios, RLS, validaciones puras y compatibilidad con 5A.
BEGIN;
SELECT no_plan();

-- ===== Tablas, RLS forzado y política exclusiva del propietario =====
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'app' AND c.relkind = 'r'
              AND c.relname IN ('parametro_plataforma','torneo','reglamento_version','inscripcion','asignacion_organizador','tipo_auditoria','auditoria','solicitud_idempotente')),
         8, 'las 8 tablas de 5B existen');
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'app' AND c.relname IN ('parametro_plataforma','torneo','reglamento_version','inscripcion','asignacion_organizador','tipo_auditoria','auditoria','solicitud_idempotente')
              AND c.relrowsecurity AND c.relforcerowsecurity), 8, 'RLS habilitado y forzado en las 8 tablas');
SELECT is((SELECT count(*)::int FROM pg_policies WHERE schemaname = 'app'
            AND tablename IN ('parametro_plataforma','torneo','reglamento_version','inscripcion','asignacion_organizador','tipo_auditoria','auditoria','solicitud_idempotente')
            AND policyname = 'propietario' AND roles = '{app_owner}'), 8, 'una sola política por tabla, solo para app_owner');
SELECT is((SELECT count(*)::int FROM pg_policies WHERE schemaname = 'app'
            AND tablename IN ('parametro_plataforma','torneo','reglamento_version','inscripcion','asignacion_organizador','tipo_auditoria','auditoria','solicitud_idempotente')), 8, 'no hay otras políticas');
SELECT is((SELECT count(*)::int
             FROM unnest(ARRAY['parametro_plataforma','torneo','reglamento_version','inscripcion','asignacion_organizador','tipo_auditoria','auditoria','solicitud_idempotente']) AS t
             CROSS JOIN unnest(ARRAY['anon','authenticated','app_gateway','public']) AS r
             CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p
            WHERE has_table_privilege(r, 'app.' || t, p)), 0, 'ningún rol de API ni PUBLIC tiene privilegios sobre las tablas de 5B');
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_roles o ON o.oid = c.relowner
            WHERE n.nspname = 'app' AND c.relkind = 'r' AND o.rolname <> 'app_owner'), 0, 'todas las tablas de app pertenecen a app_owner');

-- ===== Funciones: ninguna con EXECUTE para PUBLIC; las de 5B no son ejecutables por roles de API =====
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app' AND has_function_privilege('public', p.oid, 'EXECUTE')), 0, 'ninguna función de app es ejecutable por PUBLIC');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app'
              AND p.proname IN ('parametro_entero','normalizar_texto','temporada_valida','criterios_validos','torneo_iniciado','calendario_generado','impedir_eliminacion',
                                'torneo_proteger','reglamento_antes_insertar','reglamento_antes_actualizar','verificar_reglamento_vigente','inscripcion_antes_insertar',
                                'inscripcion_antes_actualizar','asignacion_antes_insertar','asignacion_antes_actualizar','rol_efectivo_en_torneo',
                                'registrar_auditoria','purgar_solicitudes_idempotentes')
              AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   OR has_function_privilege('app_gateway', p.oid, 'EXECUTE'))), 0, 'las funciones internas de 5B no son ejecutables por anon, authenticated ni app_gateway');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app'
              AND p.proname IN ('parametro_entero','normalizar_texto','temporada_valida','criterios_validos','torneo_iniciado','calendario_generado','impedir_eliminacion',
                                'torneo_proteger','reglamento_antes_insertar','reglamento_antes_actualizar','verificar_reglamento_vigente','inscripcion_antes_insertar',
                                'inscripcion_antes_actualizar','asignacion_antes_insertar','asignacion_antes_actualizar','rol_efectivo_en_torneo',
                                'registrar_auditoria','purgar_solicitudes_idempotentes')), 16, 'las 16 funciones internas de 5B vigentes existen (5C retira las 2 de disparadores de asignación, sustituidas por rol_torneo)');
-- Toda función de app fija search_path (también las inmutables y los disparadores).
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app' AND NOT (p.proconfig IS NOT NULL AND 'search_path=pg_catalog' = ANY (p.proconfig))), 0, 'toda función de app fija search_path = pg_catalog');
-- Sin SQL dinámico en las funciones de 5B.
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app' AND p.prosrc ~* '(^|[^a-z_])execute($|[^a-z_])' AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')), 0, 'ninguna función plpgsql de app usa SQL dinámico');
-- Ninguna función de 5B recibe «quién soy»: la identidad solo sale de los reclamos.
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app' AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))
              AND p.proargnames && ARRAY['p_actor','p_usuario_actual','p_sub','p_uid']), 0, 'ninguna función pública recibe la identidad del actor como parámetro');

-- ===== Compatibilidad con 5A (sin modificar nada de 5A) =====
SELECT is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')), 'acceso_panel,aceptar_invitacion,ajustar_partido,asignar_editor,asignar_organizador,confirmar_calendario,consultar_permisos,contexto_calendario,corregir_equipo,crear_torneo,crear_version_reglamento,historial_partido,iniciar_intento,inscribir_equipo,intentos_sin_resultado,invitar,levantar_conflicto,listar_accesos,listar_asignaciones,listar_auditoria,listar_candidatos_organizador,listar_conflictos,listar_editores_torneo,listar_equipos,listar_eventos,listar_incidencias_sin_conexion,listar_invitaciones,listar_reglamentos,listar_torneos,mis_accesos,mis_partidos,mis_plantillas,obtener_calendario,obtener_clasificacion,obtener_equipo,obtener_plantillas,obtener_resultados,obtener_torneo,operar_evento,operar_jugador,operar_partido,perfil_actual,previsualizar_ajuste,publicar_jornada,publicar_torneo,quitar_editor,reenviar_invitacion,registrar_cuenta,registrar_incidencia_sin_conexion,revocar_acceso,revocar_invitacion,revocar_organizador,serie_sin_conexion', 'authenticated: lista blanca de 5A + 5B + 5C + 5D + 5E');
SELECT is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'app' AND has_function_privilege('app_gateway', p.oid, 'EXECUTE')), 'canjear_invitacion_nueva,cerrar_intento,registrar_evento', 'app_gateway: registrar_evento (5A) y canjear_invitacion_nueva (5C)');
SELECT is((SELECT string_agg(attname, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'app.rol_usuario'::regclass AND attnum > 0 AND NOT attisdropped),
          'id,usuario_id,rol,ambito_tipo,ambito_id,estado,desde,hasta,concedido_por,revocado_por,motivo_revocacion', 'app.rol_usuario conserva las columnas de 5A y añade las de 5C');
SELECT is((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'app.rol_usuario'::regclass AND conname = 'rol_usuario_sin_ambito'),
          'CHECK (((ambito_tipo IS NULL) AND (ambito_id IS NULL)))', 'D-C3: rol_usuario_sin_ambito conserva la restricción de «sin ámbito» (sustituye a rol_ambito_reservado_5a)');
SELECT is((SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'app.rol_usuario'::regclass),
          'rol_usuario_concedido_por_fkey,rol_usuario_estado_check,rol_usuario_estado_coherente,rol_usuario_motivo_revocacion_check,rol_usuario_pkey,rol_usuario_revocado_por_fkey,rol_usuario_rol_check,rol_usuario_sin_ambito,rol_usuario_usuario_id_fkey', 'app.rol_usuario: restricciones de 5A (salvo la sustituida por D-C3) y la de coherencia de 5C');
SELECT is((SELECT count(*)::int FROM app.tipo_evento_seguridad), 12, 'el catálogo de eventos de seguridad conserva sus 12 tipos');
SELECT is((SELECT count(*)::int FROM app.tipo_evento_seguridad WHERE activo), 12, 'y 5C activa los 2 reservados (12 activos)');
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'app.tipo_evento_seguridad'::regclass AND contype = 'c'), 1, 'sin cambios en sus restricciones');

-- ===== Parámetros de plataforma =====
SELECT is((SELECT valor_entero FROM app.parametro_plataforma WHERE clave = 'max_equipos_por_torneo'), 20, 'máximo de equipos: 20');
SELECT is((SELECT valor_entero FROM app.parametro_plataforma WHERE clave = 'idempotencia_retencion_dias'), 90, 'retención de idempotencia: 90 días');
SELECT is((SELECT valor_entero FROM app.parametro_plataforma WHERE clave = 'mfa_reciente_segundos'), 300, 'segundo factor reciente: 300 s');
SELECT is((SELECT count(*)::int FROM app.parametro_plataforma WHERE provisional), 4, 'los cuatro parámetros están marcados como provisionales');
SELECT is((SELECT count(*)::int FROM app.parametro_plataforma), 4, 'no hay otros parámetros (5C añade invitacion_vigencia_dias)');
SELECT throws_ok($$UPDATE app.parametro_plataforma SET valor_entero = 1000 WHERE clave = 'max_equipos_por_torneo'$$, '23514', NULL, 'un valor fuera de rango se rechaza');
SELECT throws_ok($$SELECT app.parametro_entero('no_existe')$$, 'TC422', 'parametro_inexistente', 'un parámetro inexistente falla cerrado');
SELECT is(app.parametro_entero('max_equipos_por_torneo'), 20, 'el lector devuelve el valor');

-- ===== Normalización: Peña y Pena son distintos; sin tildes en vocales; mayúsculas y espacios =====
SELECT is(app.normalizar_texto('Peña'), 'peña', 'Peña → peña');
SELECT is(app.normalizar_texto('PEÑA'), 'peña', 'PEÑA → peña (Ñ→ñ explícito, sin depender de la configuración regional)');
SELECT is(app.normalizar_texto('Pena'), 'pena', 'Pena → pena');
SELECT isnt(app.normalizar_texto('Peña'), app.normalizar_texto('Pena'), 'Peña y Pena son nombres distintos');
SELECT is(app.normalizar_texto('  Atlético   Güímar '), 'atletico guimar', 'tildes, diéresis, mayúsculas y espacios');
SELECT is(app.normalizar_texto('ÁÉÍÓÚ áéíóú'), 'aeiou aeiou', 'todas las vocales acentuadas');
SELECT is(app.normalizar_texto(U&'Cafe\0301'), 'cafe', 'normaliza a NFC antes de quitar tildes');
SELECT is(app.normalizar_texto(NULL), NULL, 'NULL permanece NULL');
SELECT is((SELECT provolatile::text FROM pg_proc WHERE proname = 'normalizar_texto' AND pronamespace = 'app'::regnamespace), 'i', 'normalizar_texto es inmutable (apta para índices)');

-- ===== Temporada =====
SELECT ok(app.temporada_valida('2026'), '2026 válida');
SELECT ok(app.temporada_valida('2026-2027'), '2026-2027 válida');
SELECT ok(NOT app.temporada_valida('2027-2026'), '2027-2026 inválida (orden cronológico)');
SELECT ok(NOT app.temporada_valida('2026-2028'), '2026-2028 inválida (no consecutivos)');
SELECT ok(NOT app.temporada_valida('2026-2026'), '2026-2026 inválida');
SELECT ok(NOT app.temporada_valida('26-27'), '26-27 inválida');
SELECT ok(NOT app.temporada_valida('1999'), '1999 fuera de rango');
SELECT ok(NOT app.temporada_valida('2101'), '2101 fuera de rango');
SELECT ok(NOT app.temporada_valida('2026-'), '2026- inválida');
SELECT ok(NOT app.temporada_valida(' 2026'), 'con espacios inválida');
SELECT ok(NOT app.temporada_valida(NULL), 'NULL inválida');
SELECT ok(NOT app.temporada_valida('2026/2027'), 'otro separador inválido');

-- ===== Criterios de desempate (RD-REG-04) =====
SELECT ok(app.criterios_validos(ARRAY['puntos','diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual']), 'orden por defecto válido');
SELECT ok(app.criterios_validos(ARRAY['resolucion_manual']), 'solo resolución manual: válido');
SELECT ok(NOT app.criterios_validos(ARRAY['puntos','diferencia_goles']), 'sin resolución manual: inválido');
SELECT ok(NOT app.criterios_validos(ARRAY['resolucion_manual','puntos']), 'resolución manual no es la última: inválido');
SELECT ok(NOT app.criterios_validos(ARRAY['puntos','puntos','resolucion_manual']), 'duplicados: inválido');
SELECT ok(NOT app.criterios_validos(ARRAY['puntos','fair_play','resolucion_manual']), 'criterio fuera del catálogo: inválido');
SELECT ok(NOT app.criterios_validos(ARRAY[]::text[]), 'vacío: inválido');
SELECT ok(NOT app.criterios_validos(NULL), 'NULL: inválido');
SELECT ok(NOT app.criterios_validos(ARRAY['puntos',NULL,'resolucion_manual']), 'elemento nulo: inválido');

-- ===== Guardas (RD-REG-02 por confirmar): no dependen del estado del TORNEO; sin calendario no hay nada que decidir =====
SELECT ok(NOT app.torneo_iniciado('00000000-0000-4000-8000-000000000001'), 'sin calendario: torneo_iniciado devuelve falso');
SELECT ok(NOT app.calendario_generado('00000000-0000-4000-8000-000000000001'), 'sin calendario vigente: calendario_generado devuelve falso');
SELECT is((SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('torneo_iniciado','calendario_generado') AND prosrc ~* 'app\.torneo\M'), 0, 'las guardas no consultan el estado del torneo (5D: tampoco su ciclo de vida)');
SELECT is((SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('torneo_iniciado','calendario_generado') AND prosrc ~ 'TC403'), 0, 'las guardas no usan TC403 (denegación de autorización)');
SELECT ok((SELECT prosrc ~ 'p\.estado <> ''programado''' AND prosrc !~ 'TC501' FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'torneo_iniciado'), 'torneo_iniciado aplica RD-REG-02 literal: solo un partido fuera de «programado» inicia el torneo (provisional hasta confirmar)');

-- ===== Roles de API no pueden ejecutar las funciones internas =====
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT app.rol_efectivo_en_torneo('00000000-0000-4000-8000-000000000001')$$, '42501', NULL, 'authenticated no ejecuta rol_efectivo_en_torneo');
SELECT throws_ok($$SELECT app.registrar_auditoria('torneo.creado', NULL, 'dueno', 'torneo', NULL, NULL, NULL, NULL, NULL)$$, '42501', NULL, 'authenticated no ejecuta registrar_auditoria');
SELECT throws_ok($$SELECT app.purgar_solicitudes_idempotentes()$$, '42501', NULL, 'authenticated no ejecuta la purga');
SELECT throws_ok($$SELECT * FROM app.torneo$$, '42501', NULL, 'authenticated no lee torneo');
SELECT throws_ok($$INSERT INTO app.parametro_plataforma (clave, valor_entero, minimo, maximo, descripcion) VALUES ('hack', 1, 1, 2, 'x')$$, '42501', NULL, 'authenticated no escribe parámetros');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT app.normalizar_texto('x')$$, '42501', NULL, 'anon no ejecuta funciones internas');
SELECT throws_ok($$SELECT * FROM app.auditoria$$, '42501', NULL, 'anon no lee auditoría');
RESET ROLE;
SET LOCAL ROLE app_gateway;
SELECT throws_ok($$SELECT app.rol_efectivo_en_torneo('00000000-0000-4000-8000-000000000001')$$, '42501', NULL, 'app_gateway no ejecuta rol_efectivo_en_torneo');
SELECT throws_ok($$SELECT * FROM app.solicitud_idempotente$$, '42501', NULL, 'app_gateway no lee idempotencia');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
