-- pgTAP · 5B (hito 1) · Integridad de torneos, reglamento versionado e inscripciones.
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador@ejemplo.invalid');

-- Auxiliar de prueba: torneo + reglamento v1 en la misma transacción (como hará la función pública).
CREATE FUNCTION pg_temp.torneo(p_id uuid, p_nombre text, p_temporada text DEFAULT '2026') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES (p_id, p_nombre, p_temporada, 1, '00000000-0000-4000-8000-0000000000a1');
  INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente)
  VALUES (p_id, 1, ARRAY['puntos','diferencia_goles','goles_favor','enfrentamiento_directo','resolucion_manual'], 'reglamento inicial', '00000000-0000-4000-8000-0000000000a1', true);
END $$;

SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000c1', 'Liga Apertura');

-- ===== Torneos =====
SELECT is((SELECT tipo || '/' || estado FROM app.torneo WHERE id = '00000000-0000-4000-8000-0000000000c1'), 'liga/borrador', 'el torneo nace como liga en borrador');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por, tipo) VALUES ('Copa X', '2026', 1, '00000000-0000-4000-8000-0000000000a1', 'copa')$$, '23514', NULL, 'solo liga');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por, estado) VALUES ('Estado X', '2026', 1, '00000000-0000-4000-8000-0000000000a1', 'publicado')$$, '23514', NULL, 'en 5B solo borrador');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por) VALUES ('Vueltas X', '2026', 3, '00000000-0000-4000-8000-0000000000a1')$$, '23514', NULL, 'vueltas 1 o 2');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por) VALUES ('Temp X', '2027-2026', 1, '00000000-0000-4000-8000-0000000000a1')$$, '23514', NULL, 'temporada cronológica');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por) VALUES ('ab', '2026', 1, '00000000-0000-4000-8000-0000000000a1')$$, '23514', NULL, 'nombre demasiado corto');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por) VALUES (' Con espacios ', '2026', 1, '00000000-0000-4000-8000-0000000000a1')$$, '23514', NULL, 'nombre sin recortar');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por) VALUES (repeat('x', 81), '2026', 1, '00000000-0000-4000-8000-0000000000a1')$$, '23514', NULL, 'nombre demasiado largo');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por, descripcion) VALUES ('Desc X', '2026', 1, '00000000-0000-4000-8000-0000000000a1', repeat('d', 501))$$, '23514', NULL, 'descripción ≤ 500');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por) VALUES ('Sin creador', '2026', 1, '00000000-0000-4000-8000-00000000dead')$$, '23503', NULL, 'el creador debe existir');
SELECT throws_ok($$INSERT INTO app.torneo (nombre, temporada, vueltas, creado_por) VALUES ('LIGA  apertura', '2026', 1, '00000000-0000-4000-8000-0000000000a1')$$, '23505', NULL, 'mismo nombre normalizado en la misma temporada: rechazado');
SELECT lives_ok($$SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000c2', 'Liga Apertura', '2026-2027')$$, 'el mismo nombre en otra temporada se permite');
SELECT lives_ok($$SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000c3', 'Copa de Peña')$$, 'Peña…');
SELECT lives_ok($$SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000c4', 'Copa de Pena')$$, '…y Pena coexisten (nombres distintos)');
SELECT throws_ok($$SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000c5', 'COPA DE PEÑA')$$, '23505', NULL, 'mayúsculas distintas del mismo nombre: rechazado');
SELECT lives_ok($$SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000c6', 'Atlético Güímar')$$, 'nombre con tildes');
SELECT throws_ok($$SELECT pg_temp.torneo('00000000-0000-4000-8000-0000000000c7', 'atletico guimar')$$, '23505', NULL, 'sin tildes ni mayúsculas: duplicado');
SELECT throws_ok($$DELETE FROM app.torneo WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC403', 'eliminacion_no_permitida', 'no se eliminan torneos');
SET CONSTRAINTS ALL IMMEDIATE;
SELECT throws_ok($$TRUNCATE app.torneo CASCADE$$, 'TC403', 'eliminacion_no_permitida', 'no se truncan torneos');
SET CONSTRAINTS ALL DEFERRED;
SELECT throws_ok($$UPDATE app.torneo SET tipo = 'liga', creado_por = '00000000-0000-4000-8000-0000000000a3' WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC403', 'columna_inmutable', 'creado_por es inmutable');
SELECT throws_ok($$UPDATE app.torneo SET txid_creacion = '1'::xid8 WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC403', 'columna_inmutable', 'txid_creacion es inmutable');
SELECT lives_ok($$UPDATE app.torneo SET vueltas = 2 WHERE id = '00000000-0000-4000-8000-0000000000c1'$$, 'vueltas editables mientras no hay calendario (5B)');

-- ===== Reglamento versionado =====
SELECT is((SELECT count(*)::int FROM app.reglamento_version WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1' AND vigente), 1, 'v1 vigente');
SELECT lives_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente, wo_marcador_ganador)
                  VALUES ('00000000-0000-4000-8000-0000000000c1', 2, ARRAY['puntos','goles_favor','resolucion_manual'], 'cambio 1', '00000000-0000-4000-8000-0000000000a1', true, 4)$$, 'v2');
SELECT is((SELECT version FROM app.reglamento_version WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1' AND vigente), 2, 'la vigente pasa a ser v2');
SELECT is((SELECT count(*)::int FROM app.reglamento_version WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1' AND vigente), 1, 'el disparador cerró la v1: solo una vigente');
SELECT lives_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 3, ARRAY['puntos','resolucion_manual'], 'cambio 2', '00000000-0000-4000-8000-0000000000a1', true)$$, 'v3');
SELECT lives_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 4, ARRAY['resolucion_manual'], 'cambio 3', '00000000-0000-4000-8000-0000000000a1', true)$$, 'v4');
SELECT is((SELECT count(*)::int FROM app.reglamento_version WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1'), 4, 'tras 3 cambios existen 4 versiones consultables (RD-REG-01)');
SELECT is((SELECT string_agg(version::text, ',' ORDER BY version) FROM app.reglamento_version WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1'), '1,2,3,4', 'versiones consecutivas');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 6, ARRAY['resolucion_manual'], 'salto', '00000000-0000-4000-8000-0000000000a1', true)$$, 'TC409', 'version_fuera_de_secuencia', 'no se salta ninguna versión');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 4, ARRAY['resolucion_manual'], 'repetida', '00000000-0000-4000-8000-0000000000a1', true)$$, 'TC409', 'version_fuera_de_secuencia', 'no se repite una versión');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 5, ARRAY['resolucion_manual'], 'no vigente', '00000000-0000-4000-8000-0000000000a1', false)$$, 'TC422', 'version_nueva_debe_ser_vigente', 'la versión nueva es la vigente');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-00000000dead', 1, ARRAY['resolucion_manual'], 'huérfana', '00000000-0000-4000-8000-0000000000a1', true)$$, 'TC422', 'torneo_inexistente', 'reglamento de un torneo inexistente');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 5, ARRAY['puntos'], 'sin manual', '00000000-0000-4000-8000-0000000000a1', true)$$, '23514', NULL, 'criterios sin resolución manual al final');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente, puntos_victoria) VALUES ('00000000-0000-4000-8000-0000000000c1', 5, ARRAY['resolucion_manual'], 'puntos', '00000000-0000-4000-8000-0000000000a1', true, 4)$$, '23514', NULL, 'puntos fijos 3/1/0 (Q-33)');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente, wo_marcador_ganador, wo_marcador_perdedor) VALUES ('00000000-0000-4000-8000-0000000000c1', 5, ARRAY['resolucion_manual'], 'wo', '00000000-0000-4000-8000-0000000000a1', true, 1, 1)$$, '23514', NULL, 'W.O.: ganador mayor que perdedor');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente, wo_marcador_perdedor) VALUES ('00000000-0000-4000-8000-0000000000c1', 5, ARRAY['resolucion_manual'], 'wo', '00000000-0000-4000-8000-0000000000a1', true, -1)$$, '23514', NULL, 'W.O.: enteros no negativos');
SELECT throws_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 5, ARRAY['resolucion_manual'], '   ', '00000000-0000-4000-8000-0000000000a1', true)$$, '23514', NULL, 'motivo obligatorio');
SELECT throws_ok($$UPDATE app.reglamento_version SET motivo = 'cambiado' WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1' AND version = 4$$, 'TC403', 'registro_solo_anexado', 'una versión no se modifica');
SELECT throws_ok($$UPDATE app.reglamento_version SET vigente = true WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1' AND version = 1$$, 'TC403', 'registro_solo_anexado', 'una versión cerrada no se reabre');
SELECT throws_ok($$DELETE FROM app.reglamento_version WHERE torneo_id = '00000000-0000-4000-8000-0000000000c1' AND version = 1$$, 'TC403', 'registro_solo_anexado', 'una versión no se elimina');
SET CONSTRAINTS ALL IMMEDIATE;
SELECT throws_ok($$TRUNCATE app.reglamento_version CASCADE$$, 'TC403', 'registro_solo_anexado', 'no se trunca');
SET CONSTRAINTS ALL DEFERRED;
-- Siempre hay un reglamento vigente (se comprueba al cerrar la transacción; aquí se fuerza la comprobación inmediata).
SET CONSTRAINTS ALL IMMEDIATE;
SELECT throws_ok($$INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ('00000000-0000-4000-8000-0000000000d1', 'Sin reglamento', '2026', 1, '00000000-0000-4000-8000-0000000000a1')$$, 'TC409', 'torneo_sin_reglamento_vigente', 'un torneo sin reglamento vigente no se confirma');
SELECT throws_ok($$UPDATE app.reglamento_version SET vigente = false WHERE torneo_id = '00000000-0000-4000-8000-0000000000c2' AND vigente$$, 'TC409', 'torneo_sin_reglamento_vigente', 'cerrar la vigente sin reemplazo no se confirma');
SET CONSTRAINTS ALL DEFERRED;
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
-- RD-REG-02 (literal): con calendario vigente y todos los partidos «programado» el torneo NO está iniciado y el reglamento sigue editable.
SAVEPOINT cal5d;
SELECT pg_temp.calendario_minimo('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1');
SELECT lives_ok($$INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ('00000000-0000-4000-8000-0000000000c1', 5, ARRAY['resolucion_manual'], 'bloqueada', '00000000-0000-4000-8000-0000000000a1', true)$$, 'con calendario generado y todos programados el reglamento sigue editable (RD-REG-02 literal)');
ROLLBACK TO SAVEPOINT cal5d;

-- ===== Inscripciones =====
CREATE FUNCTION pg_temp.equipo(p_torneo uuid, p_nombre text, p_abrev text, p_c1 text DEFAULT '#0A2358', p_c2 text DEFAULT '#FFFFFF') RETURNS void LANGUAGE sql AS $$
  INSERT INTO app.inscripcion (torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por)
  VALUES (p_torneo, p_nombre, p_abrev, p_c1, p_c2, '00000000-0000-4000-8000-0000000000a1')
$$;
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Real Alajuela', 'RAL')$$, 'inscripción válida');
SELECT is((SELECT estado || '/' || version::text FROM app.inscripcion WHERE abreviatura = 'RAL'), 'inscrito/1', 'estado inscrito, versión 1');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'real  ALAJUELA', 'XYZ')$$, '23505', NULL, 'nombre duplicado (normalizado) en el mismo torneo');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Otro Equipo', 'RAL')$$, '23505', NULL, 'abreviatura duplicada en el mismo torneo');
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c2', 'Real Alajuela', 'RAL')$$, 'el mismo nombre y abreviatura en OTRO torneo se permiten (inscripciones independientes)');
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Peña FC', 'PEÑ')$$, 'abreviatura con Ñ');
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Pena FC', 'PEN')$$, 'Peña FC y Pena FC coexisten');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Dos Letras', 'AB')$$, '23514', NULL, 'abreviatura de 2 caracteres');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Cinco', 'ABCDE')$$, '23514', NULL, 'abreviatura de 5 caracteres');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Minúscula', 'abc')$$, '23514', NULL, 'abreviatura en minúsculas');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Símbolo', 'A-B')$$, '23514', NULL, 'abreviatura con símbolos');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Color', 'ECL', '#abcdef')$$, '23514', NULL, 'color en minúsculas (se guarda normalizado)');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Color', 'ECL', '123456')$$, '23514', NULL, 'color sin #');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Color', 'ECL', '#12345')$$, '23514', NULL, 'color incompleto');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Equipo Color', 'ECL', '#0A2358', 'azul')$$, '23514', NULL, 'color secundario inválido');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'X', 'EXX')$$, '23514', NULL, 'nombre de 1 carácter');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-00000000dead', 'Equipo Huérfano', 'EHU')$$, 'TC422', 'torneo_inexistente', 'inscripción a un torneo inexistente');
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Oficial Oscuro', 'OSC', '#000000', '#001F5B')$$, 'se aceptan colores oficiales aunque sean muy oscuros (la accesibilidad se resuelve al presentarlos)');
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Mismos Colores', 'MCO', '#0A2358', '#FFFFFF')$$, 'dos equipos pueden compartir los mismos colores oficiales');
-- Estructura para claves foráneas compuestas (RT-08).
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'app.inscripcion'::regclass AND conname = 'inscripcion_torneo_id_uq' AND contype = 'u'), 1, 'UNIQUE (torneo_id, id) disponible como destino de claves foráneas compuestas');
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'app.inscripcion'::regclass AND contype = 'f' AND confrelid = 'app.torneo'::regclass), 1, 'la inscripción referencia al torneo');
-- Cupo bajo bloqueo del torneo.
UPDATE app.parametro_plataforma SET valor_entero = 7 WHERE clave = 'max_equipos_por_torneo';   -- ya hay 5 en c1
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Octavo', 'OC8')$$, 'sexto equipo');
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Noveno', 'NO9')$$, 'séptimo equipo (cupo exacto)');
SELECT throws_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c1', 'Décimo', 'DEC')$$, 'TC409', 'cupo_equipos_agotado', 'sobrepasar el cupo configurable');
SELECT lives_ok($$SELECT pg_temp.equipo('00000000-0000-4000-8000-0000000000c3', 'Otro torneo', 'OTR')$$, 'el cupo es por torneo');
-- Correcciones con control de versión.
SELECT throws_ok($$UPDATE app.inscripcion SET nombre = 'Real Alajuela B', version = 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE abreviatura = 'RAL' AND torneo_id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC409', 'version_desactualizada', 'la corrección exige la versión siguiente');
SELECT throws_ok($$UPDATE app.inscripcion SET nombre = 'Real Alajuela B', version = 2 WHERE abreviatura = 'RAL' AND torneo_id = '00000000-0000-4000-8000-0000000000c1'$$, 'TC422', 'actualizado_por_obligatorio', 'la corrección registra quién la hace');
SELECT lives_ok($$UPDATE app.inscripcion SET nombre = 'Real Alajuela B', version = 2, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE abreviatura = 'RAL' AND torneo_id = '00000000-0000-4000-8000-0000000000c1'$$, 'corrección válida');
SELECT isnt((SELECT actualizado_en FROM app.inscripcion WHERE nombre = 'Real Alajuela B'), NULL, 'se registra la fecha de la corrección');
SELECT throws_ok($$UPDATE app.inscripcion SET torneo_id = '00000000-0000-4000-8000-0000000000c2', version = 3, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE nombre = 'Real Alajuela B'$$, 'TC403', 'columna_inmutable', 'una inscripción no cambia de torneo');
SELECT throws_ok($$UPDATE app.inscripcion SET nombre = 'Peña FC', version = 3, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE nombre = 'Real Alajuela B'$$, '23505', NULL, 'una corrección no puede duplicar un nombre existente');
SELECT throws_ok($$DELETE FROM app.inscripcion WHERE abreviatura = 'RAL'$$, 'TC403', 'eliminacion_no_permitida', 'no hay bajas de inscripciones en 5B');
-- 5C: rol_torneo e invitacion referencian a inscripcion; el TRUNCATE simple falla por la FK, y con CASCADE lo frenan los disparadores.
SELECT throws_ok($$TRUNCATE app.inscripcion$$, '0A000', NULL, 'no se truncan (la FK de 5C lo impide)');
SELECT throws_ok($$TRUNCATE app.inscripcion CASCADE$$, 'TC403', NULL, 'ni en cascada (disparadores)');
SELECT throws_ok($$UPDATE app.inscripcion SET estado = 'retirado', version = 3, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE nombre = 'Real Alajuela B'$$, 'TC403', 'columna_inmutable', 'el retiro no existe (Q-26)');
-- Correcciones bloqueadas con calendario vigente (las correcciones posteriores al calendario siguen pendientes y fallan cerradas).
SAVEPOINT cal5d_b;
SELECT pg_temp.calendario_minimo((SELECT torneo_id FROM app.inscripcion WHERE nombre = 'Real Alajuela B'), '00000000-0000-4000-8000-0000000000a1');
SELECT throws_ok($$UPDATE app.inscripcion SET nombre = 'Real Alajuela C', version = 3, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE nombre = 'Real Alajuela B'$$, 'TC409', 'inscripcion_bloqueada_por_calendario', 'la corrección se bloquea con calendario vigente');
ROLLBACK TO SAVEPOINT cal5d_b;

-- ===== Mecanismo de ampliación de estados (migración controlada futura; todo se revierte) =====
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE conname IN ('torneo_estado_5f','torneo_tipo_5b','inscripcion_estado_5b') AND contype = 'c'), 3, 'los CHECK de estado/tipo tienen nombre estable');
CREATE TEMP TABLE tmp_antes AS SELECT id, estado FROM app.torneo;
SAVEPOINT ampliar;
ALTER TABLE app.torneo DROP CONSTRAINT torneo_estado_5f;
ALTER TABLE app.torneo ADD CONSTRAINT torneo_estado_5g CHECK (estado IN ('borrador', 'publicado', 'prueba_ampliacion'));
SELECT is((SELECT count(*)::int FROM app.torneo t JOIN tmp_antes a USING (id) WHERE t.estado = a.estado), (SELECT count(*)::int FROM tmp_antes), 'ampliar el CHECK no altera los datos existentes');
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'app.torneo'::regclass AND conname = 'torneo_estado_5g' AND pg_get_constraintdef(oid) ~ 'prueba_ampliacion'), 1, 'el conjunto ampliado queda definido por la nueva restricción');
ROLLBACK TO ampliar;
SELECT ok((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'app.torneo'::regclass AND conname = 'torneo_estado_5f') ~ 'borrador.*publicado' AND NOT (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'app.torneo'::regclass AND conname = 'torneo_estado_5f') ~ 'prueba_ampliacion', 'tras revertir, solo existen borrador y publicado');

SELECT * FROM finish();
ROLLBACK;
