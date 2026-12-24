-- RF-ADM-03 · Historial con filtros por torneo, entidad, actor y fecha. Conserva la autorización (dueño: todo; organizador: solo sus torneos;
-- editor y delegado: nada; decidida siempre con la sesión, no con «p_filtro_autor») y la paginación de 5C. Los filtros solo reducen lo que ya se podía ver; las opciones salen de ese mismo alcance.
SET ROLE app_owner;

DROP FUNCTION app.listar_auditoria(uuid, integer, text);
CREATE FUNCTION app.listar_auditoria(p_torneo uuid, p_limite integer, p_cursor text,
  p_entidad text DEFAULT NULL, p_filtro_autor uuid DEFAULT NULL, p_desde date DEFAULT NULL, p_hasta date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_rol text; v_lim integer := app.limite_pagina_5b(p_limite); v_cur bigint; v_items jsonb; v_n integer; v_opc jsonb;
  -- Los días son los de Costa Rica; «hasta» incluye el día completo.
  v_ini timestamptz := p_desde::timestamp AT TIME ZONE 'America/Costa_Rica';
  v_fin timestamptz := (p_hasta + 1)::timestamp AT TIME ZONE 'America/Costa_Rica';
BEGIN
  a := app.autorizar_5c(p_torneo, p_torneo IS NULL, p_torneo IS NULL, false);   -- sin torneo: solo el dueño
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_rol := a ->> 'rol';
  IF p_cursor IS NOT NULL THEN
    IF p_cursor !~ '^[0-9]{1,18}$' THEN RAISE EXCEPTION 'cursor_invalido' USING ERRCODE = 'TC422'; END IF;
    v_cur := p_cursor::bigint;
  END IF;
  IF p_desde > p_hasta THEN RAISE EXCEPTION 'rango_invalido' USING ERRCODE = 'TC422'; END IF;
  WITH x AS (
    SELECT l.*, u.correo AS actor_correo, t.nombre AS torneo_nombre
      FROM app.auditoria l JOIN app.usuario u ON u.id = l.actor_id LEFT JOIN app.torneo t ON t.id = l.torneo_id
     WHERE (p_torneo IS NULL OR l.torneo_id = p_torneo) AND (v_cur IS NULL OR l.id < v_cur)
       AND (p_entidad IS NULL OR l.entidad = p_entidad) AND (p_filtro_autor IS NULL OR l.actor_id = p_filtro_autor)
       AND (v_ini IS NULL OR l.ocurrido_en >= v_ini) AND (v_fin IS NULL OR l.ocurrido_en < v_fin)
     ORDER BY l.id DESC LIMIT v_lim + 1)
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'ocurrido_en', x.ocurrido_en, 'accion', x.accion, 'actor', x.actor_correo,
           'rol_actor', x.rol_actor, 'entidad', x.entidad, 'torneo_id', x.torneo_id, 'torneo', x.torneo_nombre, 'motivo', x.motivo, 'origen', x.origen,
           'antes', x.antes, 'despues', x.despues) ORDER BY x.id DESC), '[]'::jsonb)
    INTO v_n, v_items FROM x;
  IF v_cur IS NULL THEN   -- las opciones solo acompañan a la primera página
    SELECT jsonb_build_object(
      'entidades', COALESCE((SELECT jsonb_agg(e.entidad ORDER BY e.entidad) FROM (SELECT DISTINCT l.entidad FROM app.auditoria l WHERE p_torneo IS NULL OR l.torneo_id = p_torneo) e), '[]'::jsonb),
      'actores', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', u.id, 'correo', u.correo) ORDER BY u.correo) FROM app.usuario u
                            WHERE u.id IN (SELECT l.actor_id FROM app.auditoria l WHERE p_torneo IS NULL OR l.torneo_id = p_torneo)), '[]'::jsonb),
      'torneos', CASE WHEN v_rol = 'dueno' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'nombre', t.nombre, 'temporada', t.temporada) ORDER BY t.nombre, t.id)
                                                            FROM app.torneo t), '[]'::jsonb) ELSE '[]'::jsonb END) INTO v_opc;
  END IF;
  RETURN jsonb_build_object('ok', true, 'items', CASE WHEN v_n > v_lim THEN v_items - v_lim ELSE v_items END,
    'siguiente', CASE WHEN v_n > v_lim THEN (SELECT (e ->> 'id') FROM jsonb_array_elements(v_items) WITH ORDINALITY t(e, n) WHERE n = v_lim) END,
    'rol_efectivo', v_rol, 'opciones', v_opc);
END $$;

RESET ROLE;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.listar_auditoria(uuid, integer, text, text, uuid, date, date) TO authenticated;
