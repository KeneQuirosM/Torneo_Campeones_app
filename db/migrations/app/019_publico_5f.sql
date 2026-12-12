-- 019 · 5F público mínimo. SOLO DESARROLLO. Datos sintéticos.
-- Contratos: RF-TOR-02 (ciclo de vida: `borrador` → `publicado`; publicar/despublicar: dueño y organizador asignado, matriz fila 13), RF-PUB-01..04 y §9.6
-- (visible solo si el torneo está `publicado` Y la jornada `publicada` Y el resultado es oficial), PRV-03 (nunca públicos: personas, correos, editores, auditoría).
-- Esta migración solo AMPLÍA el CHECK de estado según el procedimiento previsto en 006 (`en curso`, `finalizado` y `archivado` NO se habilitan: sin contrato).
-- La lectura pública es solo por funciones de lista blanca ejecutables por `anon`: ninguna lee jugadores, eventos, editores, invitaciones ni auditoría.
-- La clasificación pública reutiliza el cálculo de 018 restringido a jornadas publicadas (Q-27 y Q-29 siguen siendo reglas PROVISIONALES).

ALTER TABLE app.torneo ADD COLUMN publicado_en timestamptz;
ALTER TABLE app.torneo DROP CONSTRAINT torneo_estado_5b;
ALTER TABLE app.torneo ADD CONSTRAINT torneo_estado_5f CHECK (estado IN ('borrador', 'publicado'));
ALTER TABLE app.torneo ADD CONSTRAINT torneo_publicacion_coherente CHECK ((estado = 'publicado') = (publicado_en IS NOT NULL));

INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('torneo.publicado',    '5F', true, 'Torneo publicado'),
  ('torneo.despublicado', '5F', true, 'Torneo despublicado con motivo');

-- Publicar o despublicar un torneo (dueño u organizador asignado). Despublicar exige motivo (misma práctica que RD-CAL-08; decisión técnica, no contrato).
CREATE FUNCTION app.publicar_torneo(p_torneo uuid, p_publicar boolean, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; t app.torneo; v_motivo text := btrim(p_motivo); v_uid uuid; v_rol text; v_sid uuid; tn app.torneo;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF p_publicar IS NULL OR (NOT p_publicar AND (v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 1 AND 200 OR v_motivo ~ '[[:cntrl:]]'))
     OR (p_publicar AND p_motivo IS NOT NULL) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  SELECT * INTO t FROM app.torneo WHERE id = p_torneo FOR UPDATE;
  IF (t.estado = 'publicado') = p_publicar THEN RAISE EXCEPTION 'estado_sin_cambio' USING ERRCODE = 'TC409'; END IF;
  UPDATE app.torneo SET estado = CASE WHEN p_publicar THEN 'publicado' ELSE 'borrador' END, publicado_en = CASE WHEN p_publicar THEN now() END
   WHERE id = p_torneo RETURNING * INTO tn;
  PERFORM app.registrar_auditoria(CASE WHEN p_publicar THEN 'torneo.publicado' ELSE 'torneo.despublicado' END, v_uid, v_rol, 'torneo', tn.id, tn.id,
    jsonb_build_object('estado', t.estado), jsonb_build_object('estado', tn.estado), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'torneo', jsonb_build_object('id', tn.id, 'estado', tn.estado, 'publicado_en', tn.publicado_en));
END $$;

-- Interruptor local de la transacción: restringe el cálculo de 018 a jornadas publicadas (lo activa solo la lectura pública).
CREATE FUNCTION app.clasif_solo_publicas_5f() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$ SELECT COALESCE(current_setting('app.clasif_solo_publicas', true), '') = 'on' $$;

-- Cálculo de 018 con el interruptor de jornadas publicadas (mismas firmas; sin el interruptor el resultado es idéntico al de 018).
CREATE OR REPLACE FUNCTION app.clasif_stats_5f(p_cal uuid, p_hasta integer)
RETURNS TABLE (equipo uuid, pj integer, g integer, e integer, p integer, gf integer, gc integer, wo integer, pts integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH lados AS (
    SELECT pa.local_id AS equipo, pa.visitante_id AS rival, pa.estado, pa.wo_tipo,
           pa.goles_local AS gf, pa.goles_visitante AS gc, (pa.wo_tipo IN ('local_ausente', 'doble'))::int AS ausente
      FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id
     WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta) AND (NOT app.clasif_solo_publicas_5f() OR j.estado = 'publicada')
    UNION ALL
    SELECT pa.visitante_id, pa.local_id, pa.estado, pa.wo_tipo,
           pa.goles_visitante, pa.goles_local, (pa.wo_tipo IN ('visitante_ausente', 'doble'))::int
      FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id
     WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta) AND (NOT app.clasif_solo_publicas_5f() OR j.estado = 'publicada')
  ), r AS (
    SELECT equipo, ausente,
           CASE WHEN wo_tipo = 'doble' THEN 'D' WHEN gf > gc THEN 'G' WHEN gf = gc THEN 'E' ELSE 'P' END AS res,
           CASE WHEN wo_tipo = 'doble' THEN 0 ELSE gf END AS gf, CASE WHEN wo_tipo = 'doble' THEN 0 ELSE gc END AS gc
      FROM lados
  ), t AS (
    SELECT e AS equipo FROM app.calendario c, unnest(c.orden) AS e WHERE c.id = p_cal
  )
  SELECT t.equipo,
         count(r.res)::int, (count(*) FILTER (WHERE r.res = 'G'))::int, (count(*) FILTER (WHERE r.res = 'E'))::int, (count(*) FILTER (WHERE r.res = 'P'))::int,
         COALESCE(sum(r.gf), 0)::int, COALESCE(sum(r.gc), 0)::int, COALESCE(sum(r.ausente), 0)::int,
         (3 * count(*) FILTER (WHERE r.res = 'G') + count(*) FILTER (WHERE r.res = 'E'))::int
    FROM t LEFT JOIN r ON r.equipo = t.equipo GROUP BY t.equipo
$$;

CREATE OR REPLACE FUNCTION app.clasif_clave_5f(p_cal uuid, p_hasta integer, p_grupo uuid[], p_equipo uuid, p_criterio text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_pts integer; v_dg integer; v_gf integer; s record;
BEGIN
  IF p_criterio = 'diferencia_goles' THEN
    SELECT gf - gc INTO v_dg FROM app.clasif_stats_5f(p_cal, p_hasta) WHERE equipo = p_equipo;
    RETURN lpad((v_dg + 100000)::text, 7, '0');
  ELSIF p_criterio = 'goles_favor' THEN
    SELECT gf INTO v_gf FROM app.clasif_stats_5f(p_cal, p_hasta) WHERE equipo = p_equipo;
    RETURN lpad((v_gf + 100000)::text, 7, '0');
  ELSIF p_criterio = 'enfrentamiento_directo' THEN
    -- Mini-tabla solo con los partidos entre los equipos del grupo vigente (todas las vueltas jugadas hasta la jornada indicada).
    SELECT COALESCE(sum(CASE WHEN x.wo_tipo = 'doble' THEN 0 WHEN x.gf > x.gc THEN 3 WHEN x.gf = x.gc THEN 1 ELSE 0 END), 0)::int,
           COALESCE(sum(CASE WHEN x.wo_tipo = 'doble' THEN 0 ELSE x.gf - x.gc END), 0)::int,
           COALESCE(sum(CASE WHEN x.wo_tipo = 'doble' THEN 0 ELSE x.gf END), 0)::int
      INTO v_pts, v_dg, v_gf
      FROM (SELECT pa.wo_tipo, pa.goles_local AS gf, pa.goles_visitante AS gc FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id
             WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta) AND (NOT app.clasif_solo_publicas_5f() OR j.estado = 'publicada')
               AND pa.local_id = p_equipo AND pa.visitante_id = ANY (p_grupo)
            UNION ALL
            SELECT pa.wo_tipo, pa.goles_visitante, pa.goles_local FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id
             WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta) AND (NOT app.clasif_solo_publicas_5f() OR j.estado = 'publicada')
               AND pa.visitante_id = p_equipo AND pa.local_id = ANY (p_grupo)) x;
    RETURN lpad(v_pts::text, 4, '0') || lpad((v_dg + 100000)::text, 7, '0') || lpad((v_gf + 100000)::text, 7, '0');
  END IF;
  RETURN '0';
END $$;

CREATE OR REPLACE FUNCTION app.calcular_clasificacion_5f(p_torneo uuid, p_hasta integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c app.calendario; v_crit text[]; v_filas jsonb := '[]'::jsonb; v_pos integer := 1; v_grp record; v_sub jsonb; v_ids uuid[]; v_sin boolean; v_prog jsonb; v_jor jsonb;
        v_tot integer; v_jug integer;
BEGIN
  SELECT * INTO c FROM app.calendario WHERE torneo_id = p_torneo AND estado = 'vigente';
  IF c.id IS NULL THEN RETURN jsonb_build_object('calendario', false, 'filas', '[]'::jsonb); END IF;
  SELECT array_remove(array_remove(r.criterios, 'puntos'), 'resolucion_manual') INTO v_crit FROM app.reglamento_version r WHERE r.torneo_id = p_torneo AND r.vigente;
  v_crit := COALESCE(v_crit, ARRAY[]::text[]);
  FOR v_grp IN SELECT s.pts, array_agg(s.equipo ORDER BY s.equipo) AS eq FROM app.clasif_stats_5f(c.id, p_hasta) s GROUP BY s.pts ORDER BY s.pts DESC LOOP
    FOR v_sub IN SELECT value FROM jsonb_array_elements(app.clasif_resolver_5f(c.id, p_hasta, v_grp.eq, v_crit, 1)) LOOP
      SELECT array_agg(x::uuid) INTO v_ids FROM jsonb_array_elements_text(v_sub) x;
      v_sin := cardinality(v_ids) > 1;
      v_filas := v_filas || COALESCE((
        SELECT jsonb_agg(jsonb_build_object('posicion', v_pos, 'equipo', app.json_equipo_5e(s.equipo), 'pj', s.pj, 'g', s.g, 'e', s.e, 'p', s.p, 'gf', s.gf, 'gc', s.gc,
                                            'dg', s.gf - s.gc, 'pts', s.pts, 'wo', s.wo, 'empate_sin_resolver', v_sin) ORDER BY i.nombre, s.equipo)
          FROM app.clasif_stats_5f(c.id, p_hasta) s JOIN app.inscripcion i ON i.id = s.equipo WHERE s.equipo = ANY (v_ids)), '[]'::jsonb);
      v_pos := v_pos + cardinality(v_ids);
    END LOOP;
  END LOOP;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('numero', j.numero, 'vuelta', j.vuelta, 'total', t.total, 'jugados', t.jugados, 'pendientes', t.total - t.jugados,
                                               'completa', t.total > 0 AND t.total = t.jugados) ORDER BY j.numero), '[]'::jsonb)
    INTO v_jor FROM app.jornada j,
      LATERAL (SELECT count(*)::int AS total, (count(*) FILTER (WHERE pa.estado IN ('finalizado', 'wo')))::int AS jugados FROM app.partido pa WHERE pa.jornada_id = j.id) t
   WHERE j.calendario_id = c.id AND (NOT app.clasif_solo_publicas_5f() OR j.estado = 'publicada');
  SELECT count(*)::int, (count(*) FILTER (WHERE pa.estado IN ('finalizado', 'wo')))::int INTO v_tot, v_jug FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id WHERE pa.calendario_id = c.id AND (NOT app.clasif_solo_publicas_5f() OR j.estado = 'publicada');
  v_prog := jsonb_build_object('partidos_total', v_tot, 'partidos_jugados', v_jug, 'partidos_pendientes', v_tot - v_jug,
    'suspendidos', (SELECT count(*) FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id WHERE pa.calendario_id = c.id AND pa.estado = 'suspendido' AND (NOT app.clasif_solo_publicas_5f() OR j.estado = 'publicada')),
    'jornadas_total', jsonb_array_length(v_jor), 'jornadas_completas', (SELECT count(*) FROM jsonb_array_elements(v_jor) x WHERE (x ->> 'completa')::boolean),
    'liga_completa', v_tot > 0 AND v_tot = v_jug, 'jornadas', v_jor);
  RETURN jsonb_build_object('calendario', true, 'filas', v_filas, 'progreso', v_prog, 'criterios', to_jsonb(ARRAY['puntos'] || v_crit),
                            'hasta_jornada', p_hasta, 'resolucion_manual', 'no_habilitada');
END $$;

-- La consulta administrativa nunca hereda el interruptor.
CREATE OR REPLACE FUNCTION app.obtener_clasificacion(p_torneo uuid, p_hasta_jornada integer DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  IF p_hasta_jornada IS NOT NULL AND (p_hasta_jornada < 1 OR p_hasta_jornada > 200) THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  PERFORM set_config('app.clasif_solo_publicas', 'off', true);
  RETURN jsonb_build_object('ok', true, 'torneo_iniciado', app.torneo_iniciado(p_torneo), 'rol_efectivo', a ->> 'rol')
         || app.calcular_clasificacion_5f(p_torneo, p_hasta_jornada);
END $$;

-- ===== Lectura pública (lista blanca de campos; sin identificadores internos de equipos, partidos ni personas) =====
CREATE FUNCTION app.json_equipo_publico_5f(p_inscripcion uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('nombre', i.nombre, 'abreviatura', i.abreviatura, 'color_principal', i.color_principal, 'color_secundario', i.color_secundario)
    FROM app.inscripcion i WHERE i.id = p_inscripcion
$$;

CREATE FUNCTION app.publico_listar_torneos() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('ok', true, 'generado_en', now(), 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', t.id, 'nombre', t.nombre, 'temporada', t.temporada, 'descripcion', t.descripcion, 'vueltas', t.vueltas,
             'equipos', (SELECT count(*) FROM app.calendario c, unnest(c.orden) WHERE c.torneo_id = t.id AND c.estado = 'vigente'),
             'jornadas_publicadas', (SELECT count(*) FROM app.jornada j JOIN app.calendario c ON c.id = j.calendario_id WHERE c.torneo_id = t.id AND c.estado = 'vigente' AND j.estado = 'publicada'))
             ORDER BY t.publicado_en DESC, t.id)
      FROM app.torneo t WHERE t.estado = 'publicado'), '[]'::jsonb))
$$;

-- Un torneo no publicado o inexistente responde igual (404 indistinguible, RF-PUB-01).
CREATE FUNCTION app.publico_obtener_torneo(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE t app.torneo; c app.calendario; v_jor jsonb;
BEGIN
  SELECT * INTO t FROM app.torneo WHERE id = p_torneo AND estado = 'publicado';
  IF t.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'codigo', 'no_encontrado'); END IF;
  SELECT * INTO c FROM app.calendario WHERE torneo_id = t.id AND estado = 'vigente';
  SELECT COALESCE(jsonb_agg(jsonb_build_object('numero', j.numero, 'vuelta', j.vuelta,
           'partidos', (SELECT COALESCE(jsonb_agg(jsonb_build_object('local', app.json_equipo_publico_5f(p.local_id), 'visitante', app.json_equipo_publico_5f(p.visitante_id),
                          'estado', p.estado,
                          'goles_local', CASE WHEN p.estado IN ('finalizado', 'wo') THEN p.goles_local END,
                          'goles_visitante', CASE WHEN p.estado IN ('finalizado', 'wo') THEN p.goles_visitante END,
                          'wo_tipo', CASE WHEN p.estado = 'wo' THEN p.wo_tipo END,
                          'fecha', p.fecha, 'hora', to_char(p.hora, 'HH24:MI'), 'sede', p.sede)
                        ORDER BY p.fecha NULLS LAST, p.hora NULLS LAST, p.id), '[]'::jsonb) FROM app.partido p WHERE p.jornada_id = j.id)) ORDER BY j.numero), '[]'::jsonb)
    INTO v_jor FROM app.jornada j WHERE j.calendario_id = c.id AND j.estado = 'publicada';
  RETURN jsonb_build_object('ok', true, 'generado_en', now(),
    'torneo', jsonb_build_object('id', t.id, 'nombre', t.nombre, 'temporada', t.temporada, 'descripcion', t.descripcion, 'vueltas', t.vueltas, 'publicado_en', t.publicado_en),
    'jornadas', CASE WHEN c.id IS NULL THEN '[]'::jsonb ELSE v_jor END);
END $$;

CREATE FUNCTION app.publico_clasificacion(p_torneo uuid, p_hasta_jornada integer DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r jsonb;
BEGIN
  IF p_hasta_jornada IS NOT NULL AND (p_hasta_jornada < 1 OR p_hasta_jornada > 200) THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.torneo WHERE id = p_torneo AND estado = 'publicado') THEN RETURN jsonb_build_object('ok', false, 'codigo', 'no_encontrado'); END IF;
  PERFORM set_config('app.clasif_solo_publicas', 'on', true);
  r := app.calcular_clasificacion_5f(p_torneo, p_hasta_jornada);
  PERFORM set_config('app.clasif_solo_publicas', 'off', true);
  RETURN jsonb_build_object('ok', true, 'generado_en', now(), 'calendario', r -> 'calendario',
    'filas', COALESCE((SELECT jsonb_agg(jsonb_set(f, '{equipo}', app.json_equipo_publico_5f((f -> 'equipo' ->> 'id')::uuid)) ORDER BY o) FROM jsonb_array_elements(r -> 'filas') WITH ORDINALITY AS x(f, o)), '[]'::jsonb),
    'progreso', r -> 'progreso', 'criterios', r -> 'criterios', 'hasta_jornada', r -> 'hasta_jornada',
    'reglas_provisionales', jsonb_build_array('Q-27', 'Q-29'));
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.publicar_torneo(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION app.publico_listar_torneos(), app.publico_obtener_torneo(uuid), app.publico_clasificacion(uuid, integer) TO anon;
