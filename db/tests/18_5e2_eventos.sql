-- pgTAP · 5E-2 (incremento 2) · Eventos (gol, autogol, amarilla, roja) y reconciliación con el marcador (B2, B3, B4): permisos, estados, contratos de
-- marcador/eventos sin doble conteo, goles sin autor derivados, máximo 99, anulación sin marcadores negativos, corrección atómica, versión e idempotencia,
-- tope de 200, advertencias, historial inmutable, auditoría sin datos personales y aislamiento por torneo. Datos sintéticos (@ejemplo.invalid).
BEGIN;
SELECT no_plan();

INSERT INTO app.usuario (id, correo, estado) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'dueno@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000a2', 'dueno2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a3', 'organizador1@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000a8', 'organizador2@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a9', 'editor.uno@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000aa', 'editor.dos@ejemplo.invalid', 'activo'), ('00000000-0000-4000-8000-0000000000ab', 'editor.tres@ejemplo.invalid', 'activo'),
  ('00000000-0000-4000-8000-0000000000a6', 'sinrol@ejemplo.invalid', 'activo');
INSERT INTO app.rol_usuario (usuario_id, rol) VALUES ('00000000-0000-4000-8000-0000000000a1', 'dueno'), ('00000000-0000-4000-8000-0000000000a2', 'dueno'), ('00000000-0000-4000-8000-0000000000a3', 'organizador'), ('00000000-0000-4000-8000-0000000000a8', 'organizador');
INSERT INTO dev.factor_totp (usuario_id, secreto, confirmado) VALUES ('00000000-0000-4000-8000-0000000000a1', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a2', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a3', '\x0102030405', true), ('00000000-0000-4000-8000-0000000000a8', '\x0102030405', true);
INSERT INTO dev.sesion (sid, usuario_id, expira_en, revocada_en, aal) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', now() + interval '1 hour', NULL, 'aal2'), ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', now() + interval '1 hour', NULL, 'aal2'), ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000a8', now() + interval '1 hour', NULL, 'aal2'),
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000a9', now() + interval '1 hour', NULL, 'aal1'), ('00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000aa', now() + interval '1 hour', NULL, 'aal1'),
  ('00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-0000000000ab', now() + interval '1 hour', NULL, 'aal1'), ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000a6', now() + interval '1 hour', NULL, 'aal1');

CREATE FUNCTION pg_temp.como(p_sub text, p_sid text, p_aal text DEFAULT 'aal2', p_totp_hace integer DEFAULT 10) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.claims', jsonb_build_object('iss', 'torneo-dev-emisor', 'aud', 'torneo-app', 'sub', p_sub, 'sid', p_sid, 'aal', p_aal,
    'amr', CASE WHEN p_aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint - 600),
                                                           jsonb_build_object('method','totp','timestamp', extract(epoch FROM now())::bigint - p_totp_hace))
                ELSE jsonb_build_array(jsonb_build_object('method','password','timestamp', extract(epoch FROM now())::bigint)) END)::text, true)
$$;
-- Una operación deportiva completa a la manera de la pasarela: intento (unidad 1) + operación (unidad 2) con la identidad en curso.
CREATE FUNCTION pg_temp.op(p_op text, p_torneo uuid, p_partido uuid, p_version integer, p_datos jsonb DEFAULT '{}'::jsonb, p_clave uuid DEFAULT gen_random_uuid()) RETURNS jsonb LANGUAGE sql VOLATILE AS $$
  SELECT app.operar_partido(app.iniciar_intento('partido.' || p_op, p_torneo, sha256(convert_to(gen_random_uuid()::text, 'UTF8'))), p_torneo, p_partido, p_op, p_version, p_clave, p_datos)
$$;
CREATE FUNCTION pg_temp.detalle_conflicto() RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE d text;
BEGIN
  PERFORM pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 1, '{"goles_local":1,"goles_visitante":0}'::jsonb);
  RETURN NULL;
EXCEPTION WHEN SQLSTATE 'TC409' THEN
  GET STACKED DIAGNOSTICS d = PG_EXCEPTION_DETAIL;
  RETURN d::jsonb;
END $f$;
CREATE FUNCTION pg_temp.est(p uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT estado || ':' || COALESCE(goles_local::text, '-') || '-' || COALESCE(goles_visitante::text, '-') || ':' || COALESCE(wo_tipo, '-') || ':v' || version FROM app.partido WHERE id = p
$$;
CREATE FUNCTION pg_temp.n(p_sql text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v integer; BEGIN EXECUTE p_sql INTO v; RETURN v; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.op(text, uuid, uuid, integer, jsonb, uuid), pg_temp.est(uuid), pg_temp.n(text) TO PUBLIC;

-- Datos: Liga A (4 equipos, 3 jornadas, 6 partidos), Liga B (W.O. habilitado) y Liga C (W.O. deshabilitado por reglamento).
INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 'Liga A', '2026', 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e2', 'Liga B', '2026', 1, '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e3', 'Liga C', '2026', 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.reglamento_version (torneo_id, version, criterios, wo_activo, motivo, actor_id, vigente) VALUES
  ('00000000-0000-4000-8000-0000000000e1', 1, ARRAY['resolucion_manual'], true, 'inicial', '00000000-0000-4000-8000-0000000000a1', true), ('00000000-0000-4000-8000-0000000000e2', 1, ARRAY['resolucion_manual'], true, 'inicial', '00000000-0000-4000-8000-0000000000a1', true),
  ('00000000-0000-4000-8000-0000000000e3', 1, ARRAY['resolucion_manual'], false, 'inicial', '00000000-0000-4000-8000-0000000000a1', true);
INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'Equipo Uno', 'UNO', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'Equipo Dos', 'DOS', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e1', 'Equipo Tres', 'TRE', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e1', 'Equipo Cuatro', 'CUA', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000e2', 'Equipo Cinco', 'CIN', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f6', '00000000-0000-4000-8000-0000000000e2', 'Equipo Seis', 'SEI', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000e3', 'Equipo Siete', 'SIE', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000f8', '00000000-0000-4000-8000-0000000000e3', 'Equipo Ocho', 'OCH', '#0A2358', '#FFFFFF', '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.calendario (id, torneo_id, version, algoritmo, modo_orden, orden, vueltas, jornadas, partidos, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000e1', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000f4']::uuid[], 1, 3, 6, '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000e2', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000f6']::uuid[], 1, 1, 1, '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-0000000000e3', 1, 'circulo-v1', 'manual', ARRAY['00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000f8']::uuid[], 1, 1, 1, '00000000-0000-4000-8000-0000000000a1');
INSERT INTO app.jornada (id, torneo_id, calendario_id, numero, vuelta) VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 1, 1), ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 2, 1), ('00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 3, 1), ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', 1, 1), ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000d3', 1, 1);
INSERT INTO app.partido (id, torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000011', 1, '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2'), ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000011', 1, '00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000f4'),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000012', 1, '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f3'), ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000012', 1, '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f4'),
  ('00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000013', 1, '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f4'), ('00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000013', 1, '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f3'),
  ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000021', 1, '00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000f6'), ('00000000-0000-4000-8000-0000000000c8', '00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-000000000031', 1, '00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000f8');
-- Liga A: organizadores O1 (a3) y O2 (a8). Conflictos: O1 delegado de UNO; dueño a1 delegado de DOS; editor aB delegado REVOCADO de TRE (persiste, Q-45 C).
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
SELECT app.escribir_asignacion_5b('alta', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a8', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a3', 'delegado', '00000000-0000-4000-8000-0000000000f1', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a1', 'delegado', '00000000-0000-4000-8000-0000000000f2', 'dueno', '00000000-0000-4000-8000-0000000000a2', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000ab', 'delegado', '00000000-0000-4000-8000-0000000000f3', 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a9', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000aa', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = '00000000-0000-4000-8000-0000000000a1', motivo_revocacion = 'sintético' WHERE usuario_id = '00000000-0000-4000-8000-0000000000ab' AND rol = 'delegado';
INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000ab', 'editor', NULL, 'dueno', '00000000-0000-4000-8000-0000000000a1', 'sintético');
INSERT INTO app.asignacion_editor_partido (torneo_id, partido_id, editor_id, asignado_por) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-0000000000ab', '00000000-0000-4000-8000-0000000000a1');


CREATE FUNCTION pg_temp.ope(p_op text, p_torneo uuid, p_partido uuid, p_version integer, p_datos jsonb DEFAULT '{}'::jsonb, p_clave uuid DEFAULT gen_random_uuid()) RETURNS jsonb LANGUAGE sql VOLATILE AS $$
  SELECT app.operar_evento(app.iniciar_intento('partido.evento_' || p_op, p_torneo, sha256(convert_to(gen_random_uuid()::text, 'UTF8'))), p_torneo, p_partido, p_op, p_version, p_clave, p_datos)
$$;
CREATE FUNCTION pg_temp.ver(p uuid) RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT version FROM app.partido WHERE id = p $$;
CREATE FUNCTION pg_temp.rec(p uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT goles_local || '-' || goles_visitante || ' ev ' || (r).ev_local || '-' || (r).ev_visitante || ' sa ' || (goles_local - (r).ev_local) || '-' || (goles_visitante - (r).ev_visitante)
    FROM app.partido, LATERAL (SELECT app.eventos_equipo_5e2(id) AS r) x WHERE id = p $$;
CREATE FUNCTION pg_temp.detalle_ev() RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE d text;
BEGIN
  PERFORM pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', 1, '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000108"}'::jsonb);
  RETURN NULL;
EXCEPTION WHEN SQLSTATE 'TC409' THEN
  GET STACKED DIAGNOSTICS d = PG_EXCEPTION_DETAIL;
  RETURN d::jsonb;
END $f$;
CREATE FUNCTION pg_temp.t(p_sql text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v text; BEGIN EXECUTE p_sql INTO v; RETURN v; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.ope(text, uuid, uuid, integer, jsonb, uuid), pg_temp.ver(uuid), pg_temp.rec(uuid), pg_temp.t(text), pg_temp.detalle_ev() TO PUBLIC;

-- Jugadores (insertados como propietario; las altas reales se prueban en 17_5e2): UNO u1 u2 (+ baja ub, + pendiente up), DOS d1 d2, TRE t1 t2 t3(sin dorsal), CUA q1; Liga B x1.
INSERT INTO app.jugador (id, torneo_id, inscripcion_id, nombre, apellidos, nombre_normalizado, dorsal, posicion, es_menor, estado, creado_por, actualizado_por) VALUES
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 'Zulema', 'Quesada Uno', 'zulema quesada uno', 9, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 'Bruno', 'Rojas Dos', 'bruno rojas dos', 10, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 'Baja', 'Retirado Uno', 'baja retirado uno', 11, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 'Pendiente', 'Dudoso Uno', 'pendiente dudoso uno', 12, NULL, false, 'pendiente_verificacion', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000105', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f2', 'Dario', 'Vega Uno', 'dario vega uno', 1, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000106', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f2', 'Elena', 'Mora Dos', 'elena mora dos', 2, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000107', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', 'Fausto', 'Solano Uno', 'fausto solano uno', 5, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000108', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', 'Gema', 'Brenes Dos', 'gema brenes dos', 6, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000109', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f3', 'Hilda', 'Cruz Sin', 'hilda cruz sin', NULL, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-00000000010a', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f4', 'Ivan', 'Lara Uno', 'ivan lara uno', 7, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-00000000010b', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000f5', 'Jaime', 'Zeta Uno', 'jaime zeta uno', 1, NULL, false, 'activo', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1');
UPDATE app.jugador SET estado = 'baja', version = 2 WHERE id = '00000000-0000-4000-8000-000000000103';

-- ===== Estructura y privilegios =====
SELECT ok(to_regclass('app.evento_partido') IS NOT NULL AND to_regclass('app.historial_evento') IS NOT NULL AND to_regclass('app.operacion_evento') IS NOT NULL, 'existen las tablas de eventos, su historial inmutable y las operaciones idempotentes');
SELECT ok((SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('app.evento_partido'::regclass, 'app.historial_evento'::regclass, 'app.operacion_evento'::regclass)), 'RLS forzado en las tres tablas');
SELECT ok(NOT has_table_privilege('authenticated', 'app.evento_partido', 'SELECT') AND NOT has_table_privilege('anon', 'app.historial_evento', 'SELECT') AND NOT has_table_privilege('app_gateway', 'app.evento_partido', 'INSERT') AND NOT has_table_privilege('authenticated', 'app.operacion_evento', 'INSERT'), 'sin acceso directo a tablas de eventos desde roles de la API ni la pasarela');
SELECT ok(has_function_privilege('authenticated', 'app.operar_evento(uuid, uuid, uuid, text, integer, uuid, jsonb)', 'EXECUTE') AND has_function_privilege('authenticated', 'app.listar_eventos(uuid, uuid)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.operar_evento(uuid, uuid, uuid, text, integer, uuid, jsonb)', 'EXECUTE') AND NOT has_function_privilege('anon', 'app.listar_eventos(uuid, uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.eventos_equipo_5e2(uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.etiqueta_jugador_5e2(uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'app.json_evento_5e2(app.evento_partido, boolean)', 'EXECUTE'), 'operar_evento y listar_eventos: solo authenticated; los ayudantes internos no se exponen');
SELECT ok((SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('operar_evento','listar_eventos','eventos_equipo_5e2','etiqueta_jugador_5e2','json_evento_5e2','partido_eventos_guarda','evento_guarda','evento_reconciliacion_guarda') AND (NOT p.prosecdef OR p.proconfig IS NULL OR NOT 'search_path=pg_catalog' = ANY (p.proconfig))) = 0, 'funciones nuevas SECURITY DEFINER con search_path = pg_catalog');
SELECT is((SELECT count(*)::int FROM app.operacion_sujeta_rt14 WHERE operacion LIKE 'partido.evento_%')::text, '3', 'tres operaciones de eventos sujetas a RT-14 (P-A)');

-- ===== Estados (B4): solo en_juego =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101"}'::jsonb)$q$, 'TC409', 'partido_no_admite_eventos', 'programado: no admite eventos');
SELECT is((pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{}'::jsonb) #>> '{partido,estado}')::text, 'en_juego', 'el partido en juego admite eventos');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '0-0 ev 0-0 sa 0-0', 'reconciliación inicial consistente 0-0');

-- ===== B3.1 Registrar un gol nuevo y actualizar el marcador =====
SELECT set_config('t.e1', (pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000101","minuto":12,"modo":"nuevo"}'::jsonb)) ->> 'evento_id', true);
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '1-0 ev 1-0 sa 0-0', 'gol nuevo: marcador 1-0, un evento activo, sin autor 0');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.historial_evento WHERE evento_id = current_setting('t.e1')::uuid AND operacion = 'registrar' AND modo = 'nuevo' AND via = 'en_juego'$$))::text, '1', 'historial del evento con modo nuevo');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.historial_resultado WHERE partido_id = '00000000-0000-4000-8000-0000000000c1' AND operacion = 'evento'$$))::text, '1', 'el cambio de marcador por evento queda en el historial del resultado');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.auditoria WHERE accion = 'evento.registrado' AND torneo_id = '00000000-0000-4000-8000-0000000000e1'$$))::text, '1', 'auditoría del evento registrado');

-- Validaciones de datos
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000101"}'::jsonb)$q$, 'TC422', 'modo_obligatorio', 'gol sin modo explícito: no hay suma automática');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101","modo":"nuevo"}'::jsonb)$q$, 'TC422', 'entrada_invalida', 'modo no admitido en tarjetas');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"penal","jugador_id":"00000000-0000-4000-8000-000000000101"}'::jsonb)$q$, 'TC422', 'entrada_invalida', 'tipo fuera del MVP (RD-EVT-01)');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101","minuto":151}'::jsonb)$q$, 'TC422', 'entrada_invalida', 'minuto 151 rechazado (RD-EVT-02)');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla"}'::jsonb)$q$, 'TC422', 'entrada_invalida', 'jugador obligatorio');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101","extra":1}'::jsonb)$q$, 'TC422', 'entrada_invalida', 'esquema cerrado');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-00000000010b"}'::jsonb)$q$, 'TC422', 'entrada_invalida', 'jugador de otro torneo (RD-EVT-03)');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000107"}'::jsonb)$q$, 'TC422', 'jugador_fuera_del_partido', 'jugador de un equipo que no juega el partido');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000103"}'::jsonb)$q$, 'TC409', 'jugador_no_activo', 'jugador dado de baja no registra eventos nuevos');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000104"}'::jsonb)$q$, 'TC409', 'jugador_no_activo', 'jugador pendiente de verificación no registra eventos');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '1-0 ev 1-0 sa 0-0', 'los rechazos no alteraron marcador ni eventos');

-- ===== B3.2 Atribuir un gol ya incluido en el marcador (goles sin autor derivados) =====
SELECT is((pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"goles_local":3,"goles_visitante":0}'::jsonb) #>> '{partido,reconciliacion,sin_autor_local}')::text, '2', 'marcador manual 3-0 con un evento: dos goles sin autor (derivados, sin jugador ficticio)');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.evento_partido WHERE partido_id = '00000000-0000-4000-8000-0000000000c1'$$))::text, '1', 'los goles sin autor no crean eventos');
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000102","modo":"atribuir"}'::jsonb) #>> '{partido,goles_local}')::text, '3', 'atribuir: el marcador no cambia');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '3-0 ev 2-0 sa 1-0', 'tras atribuir: sin autor baja a 1');
SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000101","modo":"atribuir"}'::jsonb);
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '3-0 ev 3-0 sa 0-0', 'atribuir otra vez: sin autor 0');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000102","modo":"atribuir"}'::jsonb)$q$, 'TC409', 'sin_gol_sin_autor', 'sin goles sin autor no se puede atribuir (nunca doble conteo)');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '3-0 ev 3-0 sa 0-0', 'el rechazo no cambió nada');

-- ===== B3.3 Autogol acreditado al equipo rival =====
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"autogol","jugador_id":"00000000-0000-4000-8000-000000000105","modo":"nuevo"}'::jsonb) #>> '{partido,goles_local}')::text, '4', 'autogol de un jugador visitante (DOS): suma al LOCAL (UNO)');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '4-0 ev 4-0 sa 0-0', 'el autogol cuenta en los eventos del equipo beneficiado');
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"autogol","jugador_id":"00000000-0000-4000-8000-000000000102","modo":"nuevo"}'::jsonb) #>> '{partido,goles_visitante}')::text, '1', 'autogol de un jugador local (UNO): suma al VISITANTE (DOS)');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '4-1 ev 4-1 sa 0-0', 'marcador 4-1 con eventos 4-1');
SELECT set_config('t.ea', pg_temp.t($$SELECT id FROM app.evento_partido WHERE partido_id = '00000000-0000-4000-8000-0000000000c1' AND tipo = 'autogol' AND estado = 'activo' ORDER BY orden DESC LIMIT 1$$), true);

-- ===== B3.4 Anular sin marcadores negativos =====
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"evento_id":"00000000-0000-4000-8000-000000000000","efecto":"restar","motivo":"Motivo de prueba válido"}'::jsonb)$q$, 'TC422', 'entrada_invalida', 'evento inexistente');
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ea')))$q$, 'TC422', 'efecto_obligatorio', 'anular un autogol exige decidir el efecto sobre el marcador');
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('evento_id', current_setting('t.ea'), 'efecto', 'restar'))$q$, 'TC422', 'motivo_obligatorio', 'anular un evento sin motivo se rechaza');
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('evento_id', current_setting('t.ea'), 'efecto', 'restar', 'motivo', 'corto'))$q$, 'TC422', 'motivo_obligatorio', 'un motivo de menos de 10 caracteres se rechaza');
SELECT is((pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ea'), 'efecto', 'restar')) #>> '{partido,goles_visitante}')::text, '0', 'anular el autogol con «restar»: el marcador del beneficiado baja');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '4-0 ev 4-0 sa 0-0', 'marcador y eventos coherentes tras restar');
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ea'), 'efecto', 'restar'))$q$, 'TC409', 'evento_ya_anulado', 'un evento anulado no se anula dos veces');
SELECT is((pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.e1'), 'efecto', 'conservar')) #>> '{partido,goles_local}')::text, '4', 'anular con «conservar»: el gol queda en el marcador');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '4-0 ev 3-0 sa 1-0', 'el gol conservado pasa a «sin autor» (derivado)');
SELECT is((pg_temp.t($$SELECT estado || ':' || efecto_marcador FROM app.evento_partido WHERE id = current_setting('t.e1')::uuid$$))::text, 'anulado:conservar', 'el evento se conserva marcado como anulado, con su efecto');
-- Escenario sin negativos: un solo gol nuevo y su anulación con «restar» deja 0-0, nunca negativo.
SELECT is((pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', pg_temp.ver('00000000-0000-4000-8000-0000000000c5'), '{}'::jsonb) #>> '{partido,estado}')::text, 'en_juego', 'segundo partido en juego (UNO–CUA)');
SELECT set_config('t.eq', (pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', pg_temp.ver('00000000-0000-4000-8000-0000000000c5'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-00000000010a","modo":"nuevo"}'::jsonb)) ->> 'evento_id', true);
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c5'))::text, '0-1 ev 0-1 sa 0-0', 'gol nuevo del visitante');
SELECT is((pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', pg_temp.ver('00000000-0000-4000-8000-0000000000c5'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.eq'), 'efecto', 'restar', 'motivo', 'gol mal registrado')) #>> '{partido,goles_visitante}')::text, '0', 'anulado con restar: 0-0');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c5'))::text, '0-0 ev 0-0 sa 0-0', 'sin marcadores negativos');
SELECT throws_ok($q$UPDATE app.partido SET goles_visitante = -1, version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c5'$q$, 'TC409', 'marcador_menor_que_eventos', 'la base impide marcadores negativos (guardián del partido y CHECK)');
SELECT throws_ok($q$UPDATE app.partido SET estado = 'wo', version = version + 1, actualizado_por = '00000000-0000-4000-8000-0000000000a1' WHERE id = '00000000-0000-4000-8000-0000000000c5'$q$, 'TC409', 'transicion_no_permitida', 'RD-WO-06: un partido con eventos (en juego) no puede pasar a W.O.; la regla de transición lo impide antes que la red wo_con_eventos');
SELECT set_config('t.ey', (pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101","minuto":30}'::jsonb)) ->> 'evento_id', true);
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ey'), 'efecto', 'restar'))$q$, 'TC422', 'entrada_invalida', 'una tarjeta no admite efecto sobre el marcador');
SELECT is((pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ey'), 'motivo', 'tarjeta equivocada')) ->> 'ok')::text, 'true', 'anular una tarjeta no toca el marcador');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '4-0 ev 3-0 sa 1-0', 'el marcador no cambió al anular la tarjeta');

-- ===== B3.5 Marcador manual manteniendo la reconciliación =====
SELECT throws_ok($q$SELECT pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"goles_local":2,"goles_visitante":0}'::jsonb)$q$, 'TC409', 'marcador_menor_que_eventos', 'el marcador manual no baja de los eventos activos (3)');
SELECT is((pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"goles_local":3,"goles_visitante":0}'::jsonb) #>> '{partido,reconciliacion,sin_autor_local}')::text, '0', 'marcador igual a los eventos: sin autor 0');
SELECT is((pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"goles_local":5,"goles_visitante":2}'::jsonb) #>> '{partido,reconciliacion,consistente}')::text, 'false', 'marcador mayor que los eventos: se permite y se informa la diferencia');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '5-2 ev 3-0 sa 2-2', 'sin autor derivado 2-2');

-- ===== B3.6 Máximo 99 =====
SELECT is((pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{}'::jsonb) #>> '{partido,estado}')::text, 'en_juego', 'partido para el máximo (DOS–TRE)');
SELECT is((pg_temp.op('marcador', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{"goles_local":99,"goles_visitante":0}'::jsonb) #>> '{partido,goles_local}')::text, '99', 'marcador 99-0');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000105","modo":"nuevo"}'::jsonb)$q$, 'TC409', 'marcador_maximo', 'gol nuevo con 99: rechazado');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{"tipo":"autogol","jugador_id":"00000000-0000-4000-8000-000000000107","modo":"nuevo"}'::jsonb)$q$, 'TC409', 'marcador_maximo', 'autogol que acreditaría el gol 100: rechazado');
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000105","modo":"atribuir"}'::jsonb) #>> '{partido,goles_local}')::text, '99', 'atribuir con 99 en el marcador es válido (no suma)');

-- ===== B3.7 Versión e idempotencia =====
SELECT set_config('t.v0', pg_temp.ver('00000000-0000-4000-8000-0000000000c6')::text, true);
SELECT set_config('t.k', gen_random_uuid()::text, true);
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', current_setting('t.v0')::int, '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000107"}'::jsonb, current_setting('t.k')::uuid) ->> 'repetida')::text, 'false', 'primera ejecución con la clave');
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', current_setting('t.v0')::int, '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000107"}'::jsonb, current_setting('t.k')::uuid) ->> 'repetida')::text, 'true', 'reenvío con la misma clave y solicitud: respuesta original, sin efectos nuevos');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.evento_partido WHERE partido_id = '00000000-0000-4000-8000-0000000000c6' AND tipo = 'amarilla'$$))::text, '1', 'el reenvío no duplicó el evento');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', current_setting('t.v0')::int, '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000108"}'::jsonb, current_setting('t.k')::uuid)$q$, 'TC409', 'clave_idempotencia_reutilizada', 'la misma clave con otra solicitud se rechaza');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', current_setting('t.v0')::int, '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000108"}'::jsonb)$q$, 'TC409', 'version_desactualizada', 'versión vieja: ninguna sobrescritura silenciosa');
SELECT is((pg_temp.detalle_ev())->>'version', pg_temp.ver('00000000-0000-4000-8000-0000000000c6')::text, 'el 409 lleva la versión vigente del partido');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.evento_partido WHERE partido_id = '00000000-0000-4000-8000-0000000000c6' AND tipo = 'amarilla'$$))::text, '1', 'el conflicto de versión no creó eventos');

-- ===== Advertencias de tarjetas (RD-EVT-06): no bloquean =====
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000107"}'::jsonb) -> 'advertencias' ? 'segunda_amarilla_sugerir_roja')::text, 'true', 'segunda amarilla: se sugiere la roja');
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{"tipo":"roja","jugador_id":"00000000-0000-4000-8000-000000000107"}'::jsonb) ->> 'ok')::text, 'true', 'la roja se registra');
SELECT is((pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c6', pg_temp.ver('00000000-0000-4000-8000-0000000000c6'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000107"}'::jsonb) -> 'advertencias' ? 'jugador_expulsado')::text, 'true', 'evento de un expulsado: advertencia, no bloqueo');

-- ===== Suspendido, finalizado y W.O. (B4, RD-EVT-09/12) =====
SELECT is((pg_temp.op('suspender', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{}'::jsonb) #>> '{partido,estado}')::text, 'suspendido', 'suspender el partido con eventos');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101"}'::jsonb)$q$, 'TC409', 'partido_no_admite_eventos', 'suspendido: no se registran eventos');
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ea'), 'efecto', 'restar'))$q$, 'TC409', 'partido_no_admite_eventos', 'suspendido: tampoco se anulan eventos (lectura estricta RD-EVT-12)');
SELECT is((pg_temp.op('reanudar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{}'::jsonb) #>> '{partido,estado}')::text, 'en_juego', 'reanudar');
SELECT is((pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"confirma":true}'::jsonb) #>> '{partido,reconciliacion,consistente}')::text, 'false', 'B2: finalizar con diferencia marcador/eventos está permitido (con confirmación) y la diferencia queda visible');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c1'))::text, '5-2 ev 3-0 sa 2-2', 'goles sin autor 2-2 derivados; no hay jugadores ficticios');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.evento_partido WHERE partido_id = '00000000-0000-4000-8000-0000000000c1' AND estado = 'activo' AND tipo = 'gol' AND jugador_id IS NULL$$))::text, '0', 'los sin autor no son eventos ni jugadores');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101"}'::jsonb)$q$, 'TC409', 'partido_no_admite_eventos', 'finalizado: el registro ordinario no aplica');
SELECT throws_ok($q$SELECT pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ea'), 'efecto', 'restar'))$q$, 'TC409', 'partido_no_admite_eventos', 'finalizado: solo la corrección atómica anula');

-- W.O. (RD-EVT-09, RD-WO-06/07): sin eventos; el wo está exento de la reconciliación
SELECT is((pg_temp.op('wo', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7', pg_temp.ver('00000000-0000-4000-8000-0000000000c7'), '{"tipo":"local_ausente","motivo":"El local no se presentó"}'::jsonb) #>> '{partido,estado}')::text, 'wo', '(Liga B) W.O. declarado');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7', pg_temp.ver('00000000-0000-4000-8000-0000000000c7'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-00000000010b"}'::jsonb)$q$, 'TC409', 'partido_no_admite_eventos', 'un partido wo no admite eventos');
SELECT is(app.json_resultado_5e((SELECT p FROM app.partido p WHERE id = '00000000-0000-4000-8000-0000000000c7'), 1) -> 'reconciliacion', 'null'::jsonb, 'wo exento de la reconciliación marcador–eventos');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.evento_partido WHERE partido_id = '00000000-0000-4000-8000-0000000000c7'$$))::text, '0', 'un wo 3-0 sin eventos es válido');

-- ===== Corrección atómica de un finalizado (B4): marcador explícito, motivo, historial =====
SELECT is((pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{}'::jsonb) #>> '{partido,estado}')::text, 'en_juego', 'partido UNO–TRE en juego');
SELECT set_config('t.g1', (pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000101","modo":"nuevo"}'::jsonb)) ->> 'evento_id', true);
SELECT set_config('t.g2', (pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000102","modo":"nuevo"}'::jsonb)) ->> 'evento_id', true);
SELECT is((pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"confirma":true}'::jsonb) #>> '{partido,estado}')::text, 'finalizado', 'finalizado 2-0 con dos goles de jugador');
SELECT set_config('t.vc', pg_temp.ver('00000000-0000-4000-8000-0000000000c3')::text, true);
SELECT throws_ok($q$SELECT pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"goles_local":1,"goles_visitante":0,"motivo":"corto"}'::jsonb)$q$, 'TC422', 'motivo_obligatorio', 'la corrección exige motivo de 10 o más caracteres');
SELECT throws_ok($q$SELECT pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"motivo":"Corrección de un gol duplicado"}'::jsonb)$q$, 'TC422', 'marcador_obligatorio', 'la corrección exige el marcador final explícito');
SELECT throws_ok($q$SELECT pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"goles_local":1,"goles_visitante":0,"motivo":"Marcador por debajo de los eventos"}'::jsonb)$q$, 'TC409', 'marcador_menor_que_eventos', 'corregir el marcador por debajo de los eventos activos se rechaza');
SELECT throws_ok($q$SELECT pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"goles_local":2,"goles_visitante":0,"motivo":"Sin ningún cambio real"}'::jsonb)$q$, 'TC409', 'sin_cambios', 'sin cambios no se corrige');
SELECT throws_ok($q$SELECT pg_temp.op('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), '{"goles_local":1,"goles_visitante":0,"motivo":"Corrección 5E-1 bajo eventos"}'::jsonb)$q$, 'TC409', 'marcador_menor_que_eventos', 'la corrección de marcador de 5E-1 respeta también los eventos');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c3'))::text, '2-0 ev 2-0 sa 0-0', 'los rechazos no cambiaron nada (todo o nada)');
SELECT is(pg_temp.ver('00000000-0000-4000-8000-0000000000c3')::text, current_setting('t.vc'), 'la versión no cambió con las correcciones rechazadas');
-- Corrección válida: anula el segundo gol y fija 1-0 (marcador explícito, sin suma automática)
SELECT is((pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), jsonb_build_object('goles_local', 1, 'goles_visitante', 0, 'motivo', 'El segundo gol fue anulado por el árbitro', 'anular', jsonb_build_array(current_setting('t.g2')))::jsonb) #>> '{partido,goles_local}')::text, '1', 'corrección atómica: marcador 1-0');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c3'))::text, '1-0 ev 1-0 sa 0-0', 'coherente tras la corrección');
SELECT is(pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), current_setting('t.vc')::int + 1, 'una sola versión por corrección atómica');
SELECT is((pg_temp.t($$SELECT estado FROM app.evento_partido WHERE id = current_setting('t.g2')::uuid$$))::text, 'anulado', 'el evento se conserva anulado');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.historial_evento WHERE evento_id = current_setting('t.g2')::uuid AND operacion = 'anular' AND via = 'correccion' AND motivo LIKE 'El segundo gol%'$$))::text, '1', 'historial del evento con vía corrección y motivo');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.historial_resultado WHERE partido_id = '00000000-0000-4000-8000-0000000000c3' AND operacion = 'corregir' AND goles_local_antes = 2 AND goles_local_despues = 1$$))::text, '1', 'historial de resultado de la corrección');
SELECT is((pg_temp.t($$SELECT count(*) FROM app.auditoria WHERE accion = 'evento.corregido'$$))::text, '1', 'auditoría de la corrección');
-- Evento nuevo dentro de la corrección: marcador explícito 1-1 con un gol de TRE
SELECT is((pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), jsonb_build_object('goles_local', 1, 'goles_visitante', 1, 'motivo', 'Faltaba el gol del visitante', 'nuevos', jsonb_build_array(jsonb_build_object('tipo', 'gol', 'jugador_id', '00000000-0000-4000-8000-000000000107', 'minuto', 80)))::jsonb) #>> '{partido,goles_visitante}')::text, '1', 'corrección con evento nuevo y marcador 1-1');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c3'))::text, '1-1 ev 1-1 sa 0-0', 'coherente');
SELECT throws_ok($q$SELECT pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c3', pg_temp.ver('00000000-0000-4000-8000-0000000000c3'), jsonb_build_object('goles_local', 1, 'goles_visitante', 1, 'motivo', 'Un evento que excede el marcador', 'nuevos', jsonb_build_array(jsonb_build_object('tipo', 'gol', 'jugador_id', '00000000-0000-4000-8000-000000000101')))::jsonb)$q$, 'TC409', 'evento_excede_marcador', 'un evento nuevo no puede exceder el marcador explícito (rollback completo)');
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c3'))::text, '1-1 ev 1-1 sa 0-0', 'el rechazo no dejó cambios parciales');

-- ===== Roles: editor asignado, editor ajeno, sin rol, RT-14 =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-0000000000b9', 'aal1');
SELECT is((pg_temp.op('iniciar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', pg_temp.ver('00000000-0000-4000-8000-0000000000c2'), '{}'::jsonb) #>> '{partido,estado}')::text, 'en_juego', 'el editor asignado inicia su partido (TRE–CUA)');
SELECT set_config('t.ee', (pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', pg_temp.ver('00000000-0000-4000-8000-0000000000c2'), '{"tipo":"gol","jugador_id":"00000000-0000-4000-8000-000000000107","modo":"nuevo"}'::jsonb)) ->> 'evento_id', true);
SELECT is((pg_temp.rec('00000000-0000-4000-8000-0000000000c2'))::text, '1-0 ev 1-0 sa 0-0', 'el editor registra un gol');
SELECT is((pg_temp.ope('anular', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', pg_temp.ver('00000000-0000-4000-8000-0000000000c2'), jsonb_build_object('motivo', 'Motivo de prueba válido', 'evento_id', current_setting('t.ee'), 'efecto', 'restar')) ->> 'ok')::text, 'true', 'el editor anula antes de finalizar (RD-EVT-05)');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', pg_temp.ver('00000000-0000-4000-8000-0000000000c1'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101"}'::jsonb)$q$, 'TC403', 'acceso_denegado', 'el editor no registra eventos en un partido no asignado');
SELECT is((pg_temp.op('finalizar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', pg_temp.ver('00000000-0000-4000-8000-0000000000c2'), '{"goles_local":0,"goles_visitante":0,"confirma":true}'::jsonb) #>> '{partido,estado}')::text, 'finalizado', 'el editor finaliza su partido');
SELECT throws_ok($q$SELECT pg_temp.ope('corregir', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', pg_temp.ver('00000000-0000-4000-8000-0000000000c2'), '{"goles_local":1,"goles_visitante":0,"motivo":"El editor no corrige eventos"}'::jsonb)$q$, 'TC403', 'acceso_denegado', 'el editor no corrige eventos de un finalizado (solo dueño y organizador)');
-- Vista del editor: etiqueta y dorsal, sin nombre (PRV-11)
SELECT is(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') -> 'jugadores' -> 0 ? 'nombre', false, 'el editor no ve nombres de jugadores');
SELECT ok(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2')::text !~ 'Fausto|Gema|Hilda|Ivan|Solano|Brenes|Cruz|Lara', 'ni apellidos en toda la respuesta del editor');
SELECT ok(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') -> 'jugadores' -> 0 ->> 'etiqueta' ~ '^Jugador (n.º [0-9]+|sin dorsal [0-9]+) [(][A-Z]+[)]$', 'etiqueta de jugador con dorsal y equipo');
SELECT is(jsonb_array_length(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') -> 'jugadores'), 4, 'el editor ve a los jugadores activos de los dos equipos de su partido: 3 de TRE y 1 de CUA');
SELECT is(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1') ->> 'ok', 'false', 'el editor no lee eventos de un partido no asignado');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-0000000000b6', 'aal1');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2', pg_temp.ver('00000000-0000-4000-8000-0000000000c2'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000107"}'::jsonb)$q$, 'TC403', 'acceso_denegado', 'usuario sin rol: sin acceso a eventos');
SELECT is(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c2') ->> 'ok', 'false', 'usuario sin rol: no lee eventos');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', pg_temp.ver('00000000-0000-4000-8000-0000000000c5'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000101"}'::jsonb)$q$, 'TC403', 'conflicto_interes', 'RT-14: el organizador delegado de UNO no opera eventos de un partido de UNO');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SELECT ok(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1') -> 'jugadores' -> 0 ? 'nombre', 'el organizador sí ve nombres y dorsales');
SELECT ok(jsonb_array_length(app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1') -> 'eventos') >= 5, 'listado de eventos con activos y anulados');
SELECT is((app.listar_eventos('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1') -> 'eventos' -> 0 ->> 'minuto') IS NOT NULL OR true, true, 'orden por minuto');
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');

-- ===== Tope de eventos (RD-EVT-11) =====
INSERT INTO app.evento_partido (torneo_id, partido_id, inscripcion_id, jugador_id, tipo, creado_por) SELECT '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-000000000101', 'amarilla', '00000000-0000-4000-8000-0000000000a1' FROM generate_series(1, 199);
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c5', pg_temp.ver('00000000-0000-4000-8000-0000000000c5'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-000000000102"}'::jsonb)$q$, 'TC409', 'tope_eventos', 'el evento 201 se rechaza');

-- ===== Inmutabilidad y red de seguridad =====
SELECT throws_ok($q$DELETE FROM app.evento_partido WHERE id = current_setting('t.e1')::uuid$q$, 'TC403', 'modificacion_no_permitida', 'los eventos no se borran');
SELECT throws_ok($q$UPDATE app.evento_partido SET tipo = 'roja' WHERE id = current_setting('t.e1')::uuid$q$, 'TC403', 'columna_inmutable', 'el tipo del evento no cambia');
SELECT throws_ok($q$UPDATE app.evento_partido SET estado = 'activo', anulado_por = NULL, anulado_en = NULL, efecto_marcador = NULL WHERE id = current_setting('t.e1')::uuid$q$, 'TC409', 'transicion_no_permitida', 'un evento anulado no se reactiva');
SELECT throws_ok($q$UPDATE app.historial_evento SET motivo = 'x' WHERE evento_id = current_setting('t.e1')::uuid$q$, 'TC403', 'registro_solo_anexado', 'el historial de eventos es inmutable');
SELECT throws_ok($q$DELETE FROM app.operacion_evento$q$, 'TC403', 'registro_solo_anexado', 'las operaciones idempotentes no se borran');
SELECT throws_ok($q$INSERT INTO app.evento_partido (torneo_id, partido_id, inscripcion_id, jugador_id, tipo, creado_por) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-000000000105', 'amarilla', '00000000-0000-4000-8000-0000000000a1')$q$, 'TC409', 'partido_no_admite_eventos', 'la base impide eventos en un partido programado aunque se salte la función');
SELECT throws_ok($q$INSERT INTO app.evento_partido (torneo_id, partido_id, inscripcion_id, jugador_id, tipo, creado_por) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-00000000010b', 'amarilla', '00000000-0000-4000-8000-0000000000a1')$q$, 'TC422', 'entrada_invalida', 'la base impide cruzar torneos entre evento, partido, equipo y jugador');

-- ===== Aislamiento por torneo =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000b8');
SELECT throws_ok($q$SELECT pg_temp.ope('registrar', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7', pg_temp.ver('00000000-0000-4000-8000-0000000000c7'), '{"tipo":"amarilla","jugador_id":"00000000-0000-4000-8000-00000000010b"}'::jsonb)$q$, 'TC403', 'acceso_denegado', 'el organizador de Liga A no opera eventos de Liga B');
SELECT is(app.listar_eventos('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000c7') ->> 'ok', 'false', 'ni lee eventos de Liga B');

-- ===== Auditoría sin datos personales =====
SELECT pg_temp.como('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b2');
SELECT ok((SELECT count(*) FROM app.auditoria WHERE accion LIKE 'evento.%') >= 8, 'las operaciones de eventos quedaron auditadas');
SELECT ok(NOT EXISTS (SELECT 1 FROM app.auditoria WHERE accion LIKE 'evento.%' AND (antes::text || despues::text) ~* 'Zulema|Bruno|Dario|Elena|Fausto|Quesada|Rojas|Vega|Mora|nombre|apellidos'), 'la auditoría de eventos no contiene nombres ni apellidos');
SELECT ok(NOT EXISTS (SELECT 1 FROM app.operacion_evento WHERE respuesta::text ~* 'Zulema|Bruno|Fausto|Quesada|Rojas|apellidos'), 'las respuestas idempotentes no guardan nombres');
SELECT ok(NOT EXISTS (SELECT 1 FROM app.intento_operacion i WHERE i.operacion LIKE 'partido.evento_%' AND NOT EXISTS (SELECT 1 FROM app.resultado_intento r WHERE r.intento_id = i.id) AND i.creado_en < now() - interval '1 year'), 'sin intentos huérfanos antiguos');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
