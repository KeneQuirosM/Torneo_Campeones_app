-- pgTAP · 5B (hito 2) · Funciones públicas: flujos, validación, idempotencia, auditoría, versiones, cupo y paginación.
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador1@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a8', 'organizador2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a4', 'editor@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a3', 'organizador'),
  ('00000000-0000-4000-8000-0000000000a8', 'organizador'), ('00000000-0000-4000-8000-0000000000a4', 'editor'),
  ('00000000-0000-4000-8000-0000000000a5', 'delegado');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true),
  ('00000000-0000-4000-8000-0000000000a8', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a4', '\x0102030405', true);
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'),   -- dueño
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'),   -- organizador 1
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),   -- organizador 2
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000a4', now() + interval '1 hour', NULL, 'aal2'),   -- editor
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000a5', now() + interval '1 hour', NULL, 'aal1'),   -- delegado
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1'),   -- sin rol
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal1'),   -- organizador sin verificar
  ('00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', now(), 'aal2');  -- sesión revocada

CREATE FUNCTION pg_temp.como(p_sub text, p_sid text, p_aal text DEFAULT 'aal2', p_totp_hace integer DEFAULT 10) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 60),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - p_totp_hace))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text, true)
$$;


SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;

-- ===== Validación de torneos (TC422) =====
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c101', 'Ab', '2026', NULL, 1)$$, 'TC422', 'entrada_invalida', 'nombre demasiado corto');
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c102', 'Liga válida', '2026-2028', NULL, 1)$$, 'TC422', 'entrada_invalida', 'temporada con años no consecutivos');
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c103', 'Liga válida', '2026', NULL, 3)$$, 'TC422', 'entrada_invalida', 'vueltas fuera de 1 o 2');
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c104', 'Liga válida', '2026', repeat('x', 501), 1)$$, 'TC422', 'entrada_invalida', 'descripción demasiado larga');
SELECT throws_ok($$SELECT app.crear_torneo(NULL, 'Liga válida', '2026', NULL, 1)$$, 'TC422', 'entrada_invalida', 'la clave de idempotencia es obligatoria');
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c105', E'Liga\tcon control', '2026', NULL, 1)$$, 'TC422', 'entrada_invalida', 'sin caracteres de control');

-- ===== Creación, idempotencia y duplicados =====
SELECT set_config('t.r1', app.crear_torneo('00000000-0000-4000-8000-00000000c110', '  Liga Nacional  ', '2026-2027', 'Descripción', 2)::text, true);
SELECT is(current_setting('t.r1')::jsonb #>> '{meta,reutilizada}', 'false', 'primera creación');
SELECT is(current_setting('t.r1')::jsonb #>> '{resultado,torneo,nombre}', 'Liga Nacional', 'el nombre se guarda sin espacios sobrantes');
SELECT is(current_setting('t.r1')::jsonb #>> '{resultado,torneo,estado}', 'borrador', 'nace en borrador');
SELECT is(current_setting('t.r1')::jsonb #>> '{resultado,reglamento,version}', '1', 'nace con reglamento versión 1');
SELECT set_config('t.r2', app.crear_torneo('00000000-0000-4000-8000-00000000c110', 'Liga Nacional', '2026-2027', 'Descripción', 2)::text, true);
SELECT is(current_setting('t.r2')::jsonb #>> '{meta,reutilizada}', 'true', 'el reintento con la misma clave reutiliza la respuesta');
SELECT is(current_setting('t.r2')::jsonb -> 'resultado', current_setting('t.r1')::jsonb -> 'resultado', 'el resultado es literalmente idéntico');
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c110', 'Liga Nacional', '2026-2027', 'Descripción', 1)$$, 'TC409', 'clave_idempotencia_reutilizada', 'misma clave con otra solicitud: TC409');
SELECT throws_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c111', 'LIGA NACIONAL', '2026-2027', NULL, 1)$$, 'TC409', 'torneo_duplicado', 'nombre duplicado en la temporada (normalizado): TC409');
SELECT lives_ok($$SELECT app.crear_torneo('00000000-0000-4000-8000-00000000c112', 'Liga Nacional', '2027-2028', NULL, 1)$$, 'el mismo nombre en otra temporada es válido');
SELECT set_config('t.t', current_setting('t.r1')::jsonb #>> '{resultado,torneo,id}', true);
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.torneo WHERE nombre = 'Liga Nacional' AND temporada = '2026-2027'), 1, 'el reintento no creó otro torneo');
SELECT is((SELECT count(*)::int FROM app.solicitud_idempotente WHERE clave = '00000000-0000-4000-8000-00000000c111'), 0, 'una creación fallida no deja clave de idempotencia');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'torneo.creado' AND entidad_id = current_setting('t.t')::uuid), 1, 'una auditoría de creación (el reintento no duplica)');

-- ===== Reglamento versionado =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.listar_reglamentos(current_setting('t.t')::uuid) -> 'items'), 1, 'historial inicial: una versión');
SELECT is(app.obtener_torneo(current_setting('t.t')::uuid) #>> '{reglamento,criterios}', '["puntos", "diferencia_goles", "goles_favor", "enfrentamiento_directo", "resolucion_manual"]', 'criterios iniciales con resolución manual al final');
SELECT is(app.crear_version_reglamento(current_setting('t.t')::uuid, 1, ARRAY['puntos','enfrentamiento_directo','resolucion_manual'], true, 3, 0, 'Cambia el desempate') #>> '{reglamento,version}', '2', 'versión 2 creada desde la 1');
SELECT throws_ok($$SELECT app.crear_version_reglamento(current_setting('t.t')::uuid, 1, ARRAY['puntos','resolucion_manual'], true, 3, 0, 'base vieja')$$, 'TC409', 'version_desactualizada', 'editar sobre una versión desactualizada: TC409');
SELECT throws_ok($$SELECT app.crear_version_reglamento(current_setting('t.t')::uuid, 2, ARRAY['resolucion_manual','puntos'], true, 3, 0, 'orden inválido')$$, 'TC422', 'entrada_invalida', 'la resolución manual debe ir al final');
SELECT throws_ok($$SELECT app.crear_version_reglamento(current_setting('t.t')::uuid, 2, ARRAY['puntos','puntos','resolucion_manual'], true, 3, 0, 'repetido')$$, 'TC422', 'entrada_invalida', 'criterios repetidos');
SELECT throws_ok($$SELECT app.crear_version_reglamento(current_setting('t.t')::uuid, 2, ARRAY['puntos','resolucion_manual'], true, 1, 1, 'wo')$$, 'TC422', 'entrada_invalida', 'W.O.: ganador debe superar al perdedor');
SELECT throws_ok($$SELECT app.crear_version_reglamento(current_setting('t.t')::uuid, 2, ARRAY['puntos','resolucion_manual'], true, 3, 0, '   ')$$, 'TC422', 'entrada_invalida', 'el motivo es obligatorio');
SELECT is(jsonb_array_length(app.listar_reglamentos(current_setting('t.t')::uuid) -> 'items'), 2, 'el historial conserva ambas versiones');
SELECT is(app.listar_reglamentos(current_setting('t.t')::uuid, 1) #>> '{items,0,version}', '2', 'la más reciente primero');
SELECT is(app.listar_reglamentos(current_setting('t.t')::uuid, 1) #>> '{siguiente}', '2', 'cursor de la primera página');
SELECT is(app.listar_reglamentos(current_setting('t.t')::uuid, 1, '2') #>> '{items,0,version}', '1', 'segunda página: versión 1');
SELECT is(app.listar_reglamentos(current_setting('t.t')::uuid, 1, '2') #>> '{siguiente}', NULL, 'sin más páginas');
SELECT throws_ok($$SELECT app.listar_reglamentos(current_setting('t.t')::uuid, 0)$$, 'TC422', 'limite_invalido', 'límite 0 inválido');
SELECT throws_ok($$SELECT app.listar_reglamentos(current_setting('t.t')::uuid, 101)$$, 'TC422', 'limite_invalido', 'límite máximo 100');
SELECT throws_ok($$SELECT app.listar_reglamentos(current_setting('t.t')::uuid, 10, 'x; DROP TABLE')$$, 'TC422', 'cursor_invalido', 'cursor mal formado');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.reglamento_version WHERE torneo_id = current_setting('t.t')::uuid AND vigente), 1, 'una única versión vigente');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'reglamento.version_creada' AND torneo_id = current_setting('t.t')::uuid AND antes ->> 'version' = '1' AND despues ->> 'version' = '2'), 1, 'auditoría con antes y después');

-- ===== Inscripciones =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT is(app.inscribir_equipo(current_setting('t.t')::uuid, ' Peña FC ', 'pen', '#0a2358', '#ffffff') #>> '{equipo,abreviatura}', 'PEN', 'la abreviatura se normaliza a mayúsculas');
SELECT is((SELECT e ->> 'color_principal' FROM jsonb_array_elements(app.listar_equipos(current_setting('t.t')::uuid) -> 'items') e WHERE e ->> 'nombre' = 'Peña FC'), '#0A2358', 'los colores se guardan en mayúsculas');
SELECT is(app.inscribir_equipo(current_setting('t.t')::uuid, 'Pena FC', 'PNA', '#112233', '#FFFFFF') #>> '{ok}', 'true', 'Peña y Pena son equipos distintos');
SELECT throws_ok($$SELECT app.inscribir_equipo(current_setting('t.t')::uuid, 'PEÑA fc', 'PXX', '#112233', '#FFFFFF')$$, 'TC409', 'equipo_nombre_duplicado', 'nombre duplicado (mayúsculas): TC409');
SELECT throws_ok($$SELECT app.inscribir_equipo(current_setting('t.t')::uuid, 'Otro Club', 'pen', '#112233', '#FFFFFF')$$, 'TC409', 'equipo_abreviatura_duplicada', 'abreviatura duplicada: TC409');
SELECT throws_ok($$SELECT app.inscribir_equipo(current_setting('t.t')::uuid, 'Otro Club', 'AB', '#112233', '#FFFFFF')$$, 'TC422', 'entrada_invalida', 'abreviatura de 2 caracteres');
SELECT throws_ok($$SELECT app.inscribir_equipo(current_setting('t.t')::uuid, 'Otro Club', 'OTC', 'rojo', '#FFFFFF')$$, 'TC422', 'entrada_invalida', 'color inválido');
SELECT throws_ok($$SELECT app.inscribir_equipo(current_setting('t.t')::uuid, 'X', 'OTC', '#112233', '#FFFFFF')$$, 'TC422', 'entrada_invalida', 'nombre demasiado corto');
RESET ROLE;
UPDATE app.parametro_plataforma SET valor_entero = 3 WHERE clave = 'max_equipos_por_torneo';
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT is(app.inscribir_equipo(current_setting('t.t')::uuid, 'Tercer Club', 'TER', '#112233', '#FFFFFF') #>> '{ok}', 'true', 'el tercer equipo cabe en el cupo');
SELECT throws_ok($$SELECT app.inscribir_equipo(current_setting('t.t')::uuid, 'Cuarto Club', 'CUA', '#112233', '#FFFFFF')$$, 'TC409', 'cupo_equipos_agotado', 'cupo agotado: TC409');
SELECT is(app.obtener_torneo(current_setting('t.t')::uuid) #>> '{equipos}', '3', 'el torneo informa 3 equipos');
SELECT is(app.obtener_torneo(current_setting('t.t')::uuid) #>> '{cupo}', '3', 'y el cupo vigente');
-- Paginación de equipos
SELECT is(jsonb_array_length(app.listar_equipos(current_setting('t.t')::uuid, 2) -> 'items'), 2, 'primera página de 2');
SELECT set_config('t.cur', app.listar_equipos(current_setting('t.t')::uuid, 2) #>> '{siguiente}', true);
SELECT is(jsonb_array_length(app.listar_equipos(current_setting('t.t')::uuid, 2, current_setting('t.cur')) -> 'items'), 1, 'segunda página con el equipo restante');
SELECT is(app.listar_equipos(current_setting('t.t')::uuid, 2, current_setting('t.cur')) #>> '{siguiente}', NULL, 'sin tercera página');
SELECT is(jsonb_array_length(app.listar_equipos(current_setting('t.t')::uuid) -> 'items'), 3, 'sin límite: 20 por defecto');
-- Correcciones
SELECT set_config('t.e', (SELECT e ->> 'id' FROM jsonb_array_elements(app.listar_equipos(current_setting('t.t')::uuid) -> 'items') e WHERE e ->> 'nombre' = 'Peña FC'), true);
SELECT is(app.corregir_equipo(current_setting('t.e')::uuid, 1, 'Peña Fútbol Club', 'PFC', '#0A2358', '#FFD700') #>> '{equipo,version}', '2', 'corrección con la versión base correcta');
SELECT throws_ok($$SELECT app.corregir_equipo(current_setting('t.e')::uuid, 1, 'Otra vez', 'PFC', '#0A2358', '#FFD700')$$, 'TC409', 'version_desactualizada', 'corrección con versión vieja: TC409');
SELECT throws_ok($$SELECT app.corregir_equipo(current_setting('t.e')::uuid, 2, 'Pena FC', 'PFC', '#0A2358', '#FFD700')$$, 'TC409', 'equipo_nombre_duplicado', 'una corrección no puede duplicar un nombre');
SELECT is(app.obtener_equipo(current_setting('t.e')::uuid) #>> '{equipo,nombre}', 'Peña Fútbol Club', 'obtener_equipo refleja la corrección');
SELECT is(app.obtener_equipo('00000000-0000-4000-8000-00000000dead') #>> '{motivo}', 'sin_permiso', 'equipo inexistente: denegación genérica');
RESET ROLE;
UPDATE app.parametro_plataforma SET valor_entero = 20 WHERE clave = 'max_equipos_por_torneo';
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'inscripcion.creada' AND torneo_id = current_setting('t.t')::uuid), 3, 'auditoría de 3 inscripciones');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion = 'inscripcion.modificada' AND antes ->> 'nombre' = 'Peña FC' AND despues ->> 'nombre' = 'Peña Fútbol Club'), 1, 'auditoría de la corrección con antes y después');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE antes::text ~* 'correo|password|token' OR despues::text ~* 'correo|password|token'), 0, 'la auditoría no contiene correos ni secretos');

-- ===== Organizadores: candidatos, asignación y auditoría =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(app.listar_candidatos_organizador(current_setting('t.t')::uuid) -> 'items'), 2, 'candidatos: los dos organizadores designados (no el dueño)');
SELECT throws_ok($$SELECT app.asignar_organizador(current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a1', 'a mí mismo')$$, 'TC422', 'entrada_invalida', 'el dueño no se asigna a sí mismo');
SELECT throws_ok($$SELECT app.asignar_organizador(current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a4', 'es editor')$$, 'TC422', 'entrada_invalida', 'solo se asignan usuarios con rol organizador');
SELECT throws_ok($$SELECT app.asignar_organizador(current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a3', '')$$, 'TC422', 'entrada_invalida', 'el motivo es obligatorio');
SELECT is(app.asignar_organizador(current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a3', 'Organiza la liga') #>> '{asignacion,estado}', 'activa', 'asignación creada');
SELECT is(jsonb_array_length(app.listar_candidatos_organizador(current_setting('t.t')::uuid) -> 'items'), 1, 'el asignado deja de ser candidato');
SELECT is(app.listar_asignaciones(current_setting('t.t')::uuid) #>> '{items,0,correo}', 'organizador1@ejemplo.invalid', 'el dueño ve las asignaciones');
SELECT throws_ok($$SELECT app.revocar_organizador(current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a8', 'no asignado')$$, 'TC422', 'entrada_invalida', 'revocar a quien no está asignado');
SELECT is(app.revocar_organizador(current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a3', 'Fin') #>> '{asignacion,estado}', 'revocada', 'revocación');
SELECT is(app.listar_asignaciones(current_setting('t.t')::uuid) #>> '{items,0,estado}', 'revocada', 'la asignación revocada se conserva en el historial');
SELECT is(app.consultar_permisos() #>> '{acciones,crear_torneo}', 'true', 'permisos globales del dueño: puede crear torneos');
SELECT is(app.consultar_permisos(current_setting('t.t')::uuid) #>> '{acciones,gestionar_organizadores}', 'true', 'permisos por torneo del dueño');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE accion IN ('torneo.organizador_asignado','torneo.organizador_revocado') AND torneo_id = current_setting('t.t')::uuid), 2, 'asignación y revocación auditadas');
SELECT is((SELECT count(*)::int FROM app.auditoria WHERE sid IS NULL OR actor_id IS NULL), 0, 'toda auditoría registra actor y sesión');

-- ===== Dependencia contractual pendiente: TC501 (no es denegación ni genera evento) =====
CREATE FUNCTION pg_temp.calendario_minimo(p_torneo uuid, p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_ids uuid[]; v_cal uuid := gen_random_uuid(); v_jor uuid := gen_random_uuid();
BEGIN
  WHILE (SELECT count(*) FROM app.inscripcion WHERE torneo_id = p_torneo) < 2 LOOP
    INSERT INTO app.inscripcion (torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por)
    VALUES (p_torneo, 'Equipo auxiliar ' || gen_random_uuid(), upper(substr(md5(random()::text), 1, 4)), '#0A2358', '#FFFFFF', p_uid);
  END LOOP;
  SELECT array_agg(id ORDER BY id) INTO v_ids FROM app.inscripcion WHERE torneo_id = p_torneo;
  INSERT INTO app.calendario (id, torneo_id, version, algoritmo, modo_orden, orden, vueltas, jornadas, partidos, creado_por) VALUES (v_cal, p_torneo, 1, 'circulo-v1', 'manual', v_ids, 1, 1, 1, p_uid);
  INSERT INTO app.jornada (id, torneo_id, calendario_id, numero, vuelta) VALUES (v_jor, p_torneo, v_cal, 1, 1);
  INSERT INTO app.partido (torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id) VALUES (p_torneo, v_cal, v_jor, 1, v_ids[1], v_ids[2]);
END $$;
CREATE TEMP TABLE tmp_ev1 AS SELECT count(*) AS c FROM app.evento_seguridad;
SELECT pg_temp.calendario_minimo(current_setting('t.t')::uuid, '00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT is(app.crear_version_reglamento(current_setting('t.t')::uuid, 2, ARRAY['puntos','resolucion_manual'], true, 3, 0, 'con calendario')->>'ok', 'true', 'RD-REG-02: con calendario generado y todos los partidos programados el reglamento sigue siendo editable (matriz 11)');
SELECT throws_ok($$SELECT app.corregir_equipo(current_setting('t.e')::uuid, 2, 'Peña FC', 'PFC', '#0A2358', '#FFD700')$$, 'TC409', 'inscripcion_bloqueada_por_calendario', 'con calendario vigente la corrección se bloquea');
RESET ROLE;
SELECT is((SELECT count(*) FROM app.evento_seguridad), (SELECT c FROM tmp_ev1), 'ni TC501 ni el bloqueo por calendario generan eventos de seguridad');

SELECT * FROM finish();
ROLLBACK;
