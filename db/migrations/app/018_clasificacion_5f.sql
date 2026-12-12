-- 018 · Clasificación (tabla de posiciones) del torneo. SOLO DESARROLLO. Datos sintéticos.
-- Contrato (RD-TAB-01..08, 10, 11; RD-WO-03/04; Q-03; Q-33): la tabla se calcula SIEMPRE desde el marcador oficial de los partidos `finalizado` y `wo`
-- (nunca desde eventos de jugadores). 3/1/0. `programado`, `en_juego` y `suspendido` no cuentan (suspendido: exclusión provisional, Q-29).
-- Doble W.O.: ambos 0 puntos, PJ +1 y sin GF/GC (RD-WO-04); W.O. simple: marcador de adjudicación guardado en el partido (3-0 por defecto).
-- Desempates: orden configurado en el reglamento vigente (RD-TAB-04/05); algoritmo determinista y terminante (RD-TAB-06): grupos por puntos; cada criterio
-- separa en subgrupos; el enfrentamiento directo es una mini-tabla (puntos, DG, GF) solo entre los empatados, recalculada para cada subgrupo restante (Q-27, provisional).
-- Sin resolver: posición compartida y marca (RD-TAB-08). La «resolución manual» NO está habilitada (Q-22 pendiente): nunca se aplica una.
-- Como se calcula al consultar, un resultado corregido o un W.O. revertido se refleja de inmediato (RD-TAB-11). Sin tablas nuevas.

-- Estadísticas por equipo del calendario vigente (hasta la jornada indicada, o todas si es NULL).
CREATE FUNCTION app.clasif_stats_5f(p_cal uuid, p_hasta integer)
RETURNS TABLE (equipo uuid, pj integer, g integer, e integer, p integer, gf integer, gc integer, wo integer, pts integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH lados AS (
    SELECT pa.local_id AS equipo, pa.visitante_id AS rival, pa.estado, pa.wo_tipo,
           pa.goles_local AS gf, pa.goles_visitante AS gc, (pa.wo_tipo IN ('local_ausente', 'doble'))::int AS ausente
      FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id
     WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta)
    UNION ALL
    SELECT pa.visitante_id, pa.local_id, pa.estado, pa.wo_tipo,
           pa.goles_visitante, pa.goles_local, (pa.wo_tipo IN ('visitante_ausente', 'doble'))::int
      FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id
     WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta)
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

-- Clave comparable de un equipo dentro de un grupo para un criterio (mayor = mejor).
CREATE FUNCTION app.clasif_clave_5f(p_cal uuid, p_hasta integer, p_grupo uuid[], p_equipo uuid, p_criterio text) RETURNS text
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
             WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta)
               AND pa.local_id = p_equipo AND pa.visitante_id = ANY (p_grupo)
            UNION ALL
            SELECT pa.wo_tipo, pa.goles_visitante, pa.goles_local FROM app.partido pa JOIN app.jornada j ON j.id = pa.jornada_id
             WHERE pa.calendario_id = p_cal AND pa.estado IN ('finalizado', 'wo') AND (p_hasta IS NULL OR j.numero <= p_hasta)
               AND pa.visitante_id = p_equipo AND pa.local_id = ANY (p_grupo)) x;
    RETURN lpad(v_pts::text, 4, '0') || lpad((v_dg + 100000)::text, 7, '0') || lpad((v_gf + 100000)::text, 7, '0');
  END IF;
  RETURN '0';
END $$;

-- Resuelve un grupo empatado en puntos: devuelve un jsonb [[subgrupo ordenado], …] (cada subgrupo = equipos aún empatados). Termina siempre:
-- cada llamada reduce el grupo o avanza el índice de criterio (el enfrentamiento directo se reaplica solo a subgrupos estrictamente menores).
CREATE FUNCTION app.clasif_resolver_5f(p_cal uuid, p_hasta integer, p_grupo uuid[], p_criterios text[], p_idx integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_c text; v_sub record; v_res jsonb := '[]'::jsonb; v_n integer; v_sg uuid[];
BEGIN
  IF cardinality(p_grupo) <= 1 OR p_idx > cardinality(p_criterios) THEN RETURN jsonb_build_array(to_jsonb(p_grupo)); END IF;
  v_c := p_criterios[p_idx];
  SELECT count(DISTINCT app.clasif_clave_5f(p_cal, p_hasta, p_grupo, q, v_c)) INTO v_n FROM unnest(p_grupo) q;
  IF v_n = 1 THEN RETURN app.clasif_resolver_5f(p_cal, p_hasta, p_grupo, p_criterios, p_idx + 1); END IF;
  FOR v_sub IN
    SELECT clave, array_agg(q ORDER BY q) AS eq FROM (SELECT q, app.clasif_clave_5f(p_cal, p_hasta, p_grupo, q, v_c) AS clave FROM unnest(p_grupo) q) z
     GROUP BY clave ORDER BY clave DESC
  LOOP
    v_sg := v_sub.eq;
    v_res := v_res || app.clasif_resolver_5f(p_cal, p_hasta, v_sg, p_criterios, CASE WHEN v_c = 'enfrentamiento_directo' THEN p_idx ELSE p_idx + 1 END);
  END LOOP;
  RETURN v_res;
END $$;

-- Cálculo puro (sin autorización): clasificación y progreso del calendario vigente.
CREATE FUNCTION app.calcular_clasificacion_5f(p_torneo uuid, p_hasta integer) RETURNS jsonb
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
   WHERE j.calendario_id = c.id;
  SELECT count(*)::int, (count(*) FILTER (WHERE estado IN ('finalizado', 'wo')))::int INTO v_tot, v_jug FROM app.partido WHERE calendario_id = c.id;
  v_prog := jsonb_build_object('partidos_total', v_tot, 'partidos_jugados', v_jug, 'partidos_pendientes', v_tot - v_jug,
    'suspendidos', (SELECT count(*) FROM app.partido WHERE calendario_id = c.id AND estado = 'suspendido'),
    'jornadas_total', jsonb_array_length(v_jor), 'jornadas_completas', (SELECT count(*) FROM jsonb_array_elements(v_jor) x WHERE (x ->> 'completa')::boolean),
    'liga_completa', v_tot > 0 AND v_tot = v_jug, 'jornadas', v_jor);
  RETURN jsonb_build_object('calendario', true, 'filas', v_filas, 'progreso', v_prog, 'criterios', to_jsonb(ARRAY['puntos'] || v_crit),
                            'hasta_jornada', p_hasta, 'resolucion_manual', 'no_habilitada');
END $$;

-- Consulta autorizada (dueño u organizador del torneo, como `obtener_resultados`); el aislamiento por torneo lo da la autorización.
CREATE FUNCTION app.obtener_clasificacion(p_torneo uuid, p_hasta_jornada integer DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  IF p_hasta_jornada IS NOT NULL AND (p_hasta_jornada < 1 OR p_hasta_jornada > 200) THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  RETURN jsonb_build_object('ok', true, 'torneo_iniciado', app.torneo_iniciado(p_torneo), 'rol_efectivo', a ->> 'rol')
         || app.calcular_clasificacion_5f(p_torneo, p_hasta_jornada);
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.obtener_clasificacion(uuid, integer) TO authenticated;
