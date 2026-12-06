-- 5B · Hito 2 · Funciones públicas (única superficie ejecutable por `authenticated`) y ayudantes internos.
-- Contrato: 04-diseno-tecnico.md §18. Migración ADITIVA: no modifica funciones, tablas ni restricciones de 5A ni del hito 1.
--
-- Convenciones (misma estrategia que app.acceso_panel de 5A):
--   * La identidad sale solo de app.usuario_actual() (reclamos validados por la pasarela); nunca de argumentos.
--   * Precondición de acceso: motivo_denegacion_panel() NULL (sesión válida, segundo factor enrolado, aal2).
--   * DENEGACIÓN = valor {ok:false, codigo:'acceso_denegado', motivo} + evento `acceso.denegado` (sin torneo_id: la lista
--     blanca de 5A no lo admite). No se lanza excepción para que el evento se conserve.
--   * Sin sesión: TC401. Entrada inválida: TC422. Conflicto/versión/cupo/duplicado: TC409. Dependencia pendiente: TC501.
--   * Un torneo inexistente, ajeno o sin asignación es indistinguible para el cliente: motivo genérico `sin_permiso`.
--   * Todo es SECURITY DEFINER con search_path = pg_catalog; los ayudantes internos NO son ejecutables por roles de API.
SET ROLE app_owner;

-- ============ Ayudantes internos ============
CREATE FUNCTION app.limite_pagina_5b(p_limite integer) RETURNS integer
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_limite IS NULL THEN RETURN 20; END IF;
  IF p_limite < 1 OR p_limite > 100 THEN RAISE EXCEPTION 'limite_invalido' USING ERRCODE = 'TC422'; END IF;
  RETURN p_limite;
END $$;

CREATE FUNCTION app.codificar_cursor_5b(p_ts timestamptz, p_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT to_char(p_ts AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || p_id::text
$$;

CREATE FUNCTION app.leer_cursor_5b(p_cursor text, OUT ts timestamptz, OUT id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_cursor IS NULL THEN RETURN; END IF;
  IF p_cursor !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'cursor_invalido' USING ERRCODE = 'TC422';
  END IF;
  ts := (split_part(p_cursor, '|', 1) || '+00')::timestamptz;
  id := split_part(p_cursor, '|', 2)::uuid;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
  RAISE EXCEPTION 'cursor_invalido' USING ERRCODE = 'TC422';
END $$;

CREATE FUNCTION app.json_torneo_5b(t app.torneo) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', t.id, 'nombre', t.nombre, 'temporada', t.temporada, 'descripcion', t.descripcion,
                            'tipo', t.tipo, 'estado', t.estado, 'vueltas', t.vueltas, 'creado_en', t.creado_en)
$$;

CREATE FUNCTION app.json_reglamento_5b(r app.reglamento_version) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('version', r.version, 'vigente', r.vigente,
                            'puntos', jsonb_build_object('victoria', r.puntos_victoria, 'empate', r.puntos_empate, 'derrota', r.puntos_derrota),
                            'criterios', to_jsonb(r.criterios),
                            'wo', jsonb_build_object('activo', r.wo_activo, 'marcador_ganador', r.wo_marcador_ganador, 'marcador_perdedor', r.wo_marcador_perdedor),
                            'motivo', r.motivo, 'creado_en', r.creado_en)
$$;

CREATE FUNCTION app.json_inscripcion_5b(i app.inscripcion) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', i.id, 'torneo_id', i.torneo_id, 'nombre', i.nombre, 'abreviatura', i.abreviatura,
                            'color_principal', i.color_principal, 'color_secundario', i.color_secundario,
                            'estado', i.estado, 'version', i.version, 'creado_en', i.creado_en, 'actualizado_en', i.actualizado_en)
$$;

-- Acciones que la interfaz puede ofrecer según el rol efectivo (la autorización real siempre la repite cada función).
CREATE FUNCTION app.acciones_5b(p_rol text, p_global boolean) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'crear_torneo',            COALESCE(p_global AND p_rol IN ('dueno', 'organizador'), false),
    'ver_torneo',              COALESCE(NOT p_global AND p_rol IN ('dueno', 'organizador'), false),
    'editar_reglamento',       COALESCE(NOT p_global AND p_rol IN ('dueno', 'organizador'), false),
    'inscribir_equipos',       COALESCE(NOT p_global AND p_rol IN ('dueno', 'organizador'), false),
    'corregir_equipos',        COALESCE(NOT p_global AND p_rol IN ('dueno', 'organizador'), false),
    'gestionar_organizadores', COALESCE(NOT p_global AND p_rol = 'dueno', false))
$$;

-- Autorización común. Devuelve {rol, uid} si procede; si no, el objeto de denegación (ya registrado como evento).
-- p_global = true: operación sin torneo (crear/listar); el rol es el global vigente (el dueño prevalece).
CREATE FUNCTION app.autorizar_5b(p_torneo uuid, p_global boolean DEFAULT false, p_solo_dueno boolean DEFAULT false,
                                 p_mfa_reciente boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_sid uuid; v_mot text; v_rol text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  v_sid := (app.claims() ->> 'sid')::uuid;
  v_mot := app.motivo_denegacion_panel();
  IF v_mot IS NULL THEN
    IF p_global THEN
      v_rol := CASE WHEN EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = v_uid AND rol = 'dueno' AND estado = 'vigente') THEN 'dueno'
                    WHEN EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = v_uid AND rol = 'organizador' AND estado = 'vigente') THEN 'organizador' END;
    ELSE
      v_rol := app.rol_efectivo_en_torneo(p_torneo);
    END IF;
    IF v_rol IS NULL OR (p_solo_dueno AND v_rol <> 'dueno') THEN v_mot := 'sin_permiso';
    ELSIF p_mfa_reciente AND NOT app.mfa_reciente(app.parametro_entero('mfa_reciente_segundos')) THEN v_mot := 'mfa_no_reciente';
    END IF;
  END IF;
  IF v_mot IS NOT NULL THEN
    PERFORM app.registrar_evento('acceso.denegado', v_uid, v_sid, 'denegado', jsonb_build_object('motivo', v_mot, 'origen', '5b'));
    RETURN jsonb_build_object('ok', false, 'codigo', 'acceso_denegado', 'motivo', v_mot);
  END IF;
  RETURN jsonb_build_object('rol', v_rol, 'uid', v_uid);
END $$;

-- Traducción uniforme de violaciones de restricciones de la base a los códigos del contrato (sin detalle SQL).
CREATE FUNCTION app.error_restriccion_5b(p_restriccion text, p_estado text) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_estado = '23505' THEN
    RAISE EXCEPTION '%', CASE p_restriccion
      WHEN 'torneo_temporada_nombre_uq'    THEN 'torneo_duplicado'
      WHEN 'inscripcion_nombre_uq'         THEN 'equipo_nombre_duplicado'
      WHEN 'inscripcion_abreviatura_uq'    THEN 'equipo_abreviatura_duplicada'
      WHEN 'asignacion_activa_uq'          THEN 'asignacion_duplicada'
      ELSE 'conflicto' END USING ERRCODE = 'TC409';
  END IF;
  RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
END $$;

-- ÚNICA vía de escritura de asignaciones (contrato v3): las funciones públicas la invocan; los disparadores del hito 1 la custodian.
CREATE FUNCTION app.escribir_asignacion_5b(p_operacion text, p_torneo uuid, p_usuario uuid, p_origen text, p_actor uuid, p_motivo text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  IF p_operacion = 'alta' THEN
    INSERT INTO app.asignacion_organizador (torneo_id, usuario_id, origen, asignado_por, motivo_alta)
    VALUES (p_torneo, p_usuario, p_origen, p_actor, p_motivo) RETURNING id INTO v_id;
  ELSIF p_operacion = 'revocacion' THEN
    UPDATE app.asignacion_organizador SET estado = 'revocada', hasta = now(), revocado_por = p_actor, motivo_revocacion = p_motivo
     WHERE torneo_id = p_torneo AND usuario_id = p_usuario AND estado = 'activa' RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  ELSE
    RAISE EXCEPTION 'operacion_invalida' USING ERRCODE = 'TC422';
  END IF;
  RETURN v_id;
END $$;

-- ============ Torneos ============
CREATE FUNCTION app.crear_torneo(p_clave uuid, p_nombre text, p_temporada text, p_descripcion text, p_vueltas integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_nombre text; v_desc text; v_huella bytea; v_prev record;
  v_id uuid := gen_random_uuid(); v_t app.torneo; v_r app.reglamento_version; v_asig jsonb := NULL; v_res jsonb;
  v_estado text; v_cons text;
BEGIN
  a := app.autorizar_5b(NULL, true);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;

  v_nombre := btrim(p_nombre); v_desc := NULLIF(btrim(p_descripcion), '');
  IF p_clave IS NULL OR v_nombre IS NULL OR char_length(v_nombre) NOT BETWEEN 3 AND 80 OR v_nombre ~ '[[:cntrl:]]'
     OR NOT app.temporada_valida(p_temporada) OR p_vueltas IS NULL OR p_vueltas NOT IN (1, 2)
     OR (v_desc IS NOT NULL AND (char_length(v_desc) > 500 OR v_desc ~ '[[:cntrl:]]')) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;

  v_huella := sha256(convert_to(jsonb_build_object('nombre', v_nombre, 'temporada', p_temporada, 'descripcion', v_desc, 'vueltas', p_vueltas)::text, 'UTF8'));
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':crear_torneo:' || p_clave::text, 0));   -- serializa reintentos concurrentes
  SELECT huella, respuesta INTO v_prev FROM app.solicitud_idempotente WHERE usuario_id = v_uid AND operacion = 'crear_torneo' AND clave = p_clave;
  IF FOUND THEN
    IF v_prev.huella <> v_huella THEN RAISE EXCEPTION 'clave_idempotencia_reutilizada' USING ERRCODE = 'TC409'; END IF;
    RETURN jsonb_build_object('ok', true, 'resultado', v_prev.respuesta -> 'resultado', 'meta', jsonb_build_object('reutilizada', true));
  END IF;

  -- Creación atómica: torneo, reglamento v1, asignación (si crea un organizador), auditoría e idempotencia en UNA transacción.
  INSERT INTO app.torneo (id, nombre, temporada, descripcion, vueltas, creado_por)
  VALUES (v_id, v_nombre, p_temporada, v_desc, p_vueltas, v_uid) RETURNING * INTO v_t;
  INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente)
  VALUES (v_id, 1, ARRAY['puntos', 'diferencia_goles', 'goles_favor', 'enfrentamiento_directo', 'resolucion_manual'], 'Reglamento inicial', v_uid, true)
  RETURNING * INTO v_r;
  PERFORM app.registrar_auditoria('torneo.creado', v_uid, v_rol, 'torneo', v_id, v_id, NULL, app.json_torneo_5b(v_t), NULL, 'api', v_sid);
  IF v_rol = 'organizador' THEN
    v_asig := jsonb_build_object('id', app.escribir_asignacion_5b('alta', v_id, v_uid, 'creacion', v_uid, 'Creación del torneo'), 'rol', 'organizador', 'origen', 'creacion');
    PERFORM app.registrar_auditoria('torneo.organizador_asignado', v_uid, v_rol, 'asignacion_organizador', (v_asig ->> 'id')::uuid, v_id,
                                    NULL, jsonb_build_object('usuario_id', v_uid, 'origen', 'creacion'), 'Creación del torneo', 'api', v_sid);
  END IF;
  v_res := jsonb_build_object('torneo', app.json_torneo_5b(v_t), 'reglamento', app.json_reglamento_5b(v_r), 'asignacion', v_asig);
  INSERT INTO app.solicitud_idempotente (usuario_id, operacion, clave, huella, respuesta, torneo_id)
  VALUES (v_uid, 'crear_torneo', p_clave, v_huella, jsonb_build_object('resultado', v_res), v_id);
  RETURN jsonb_build_object('ok', true, 'resultado', v_res, 'meta', jsonb_build_object('reutilizada', false));
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

CREATE FUNCTION app.listar_torneos(p_limite integer DEFAULT NULL, p_cursor text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_lim integer; v_c record; v_items jsonb := '[]'::jsonb; v_n integer := 0; v_sig text := NULL; t app.torneo;
BEGIN
  a := app.autorizar_5b(NULL, true);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_lim := app.limite_pagina_5b(p_limite); v_c := app.leer_cursor_5b(p_cursor);
  FOR t IN
    SELECT x.* FROM app.torneo x
     WHERE app.rol_efectivo_en_torneo(x.id) IS NOT NULL      -- autoridad: único lector (5C solo cambia su cuerpo)
       AND (v_c.id IS NULL OR (x.creado_en, x.id) < (v_c.ts, v_c.id))
     ORDER BY x.creado_en DESC, x.id DESC LIMIT v_lim + 1
  LOOP
    v_n := v_n + 1;
    IF v_n > v_lim THEN EXIT; END IF;
    v_items := v_items || jsonb_build_array(app.json_torneo_5b(t));
    v_sig := app.codificar_cursor_5b(t.creado_en, t.id);
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'items', v_items, 'siguiente', CASE WHEN v_n > v_lim THEN v_sig END, 'acciones', app.acciones_5b(v_rol, true));
END $$;

CREATE FUNCTION app.obtener_torneo(p_torneo uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_rol text; t app.torneo; r app.reglamento_version;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_rol := a ->> 'rol';
  SELECT * INTO t FROM app.torneo WHERE id = p_torneo;
  SELECT * INTO r FROM app.reglamento_version WHERE torneo_id = p_torneo AND vigente;
  RETURN jsonb_build_object('ok', true, 'torneo', app.json_torneo_5b(t), 'reglamento', app.json_reglamento_5b(r),
    'equipos', (SELECT count(*) FROM app.inscripcion WHERE torneo_id = p_torneo),
    'cupo', app.parametro_entero('max_equipos_por_torneo'), 'rol_efectivo', v_rol, 'acciones', app.acciones_5b(v_rol, false));
END $$;

-- ============ Reglamento ============
CREATE FUNCTION app.listar_reglamentos(p_torneo uuid, p_limite integer DEFAULT NULL, p_cursor text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_lim integer; v_desde integer := NULL; v_items jsonb := '[]'::jsonb; v_n integer := 0; v_sig text := NULL; r app.reglamento_version;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_lim := app.limite_pagina_5b(p_limite);
  IF p_cursor IS NOT NULL THEN
    IF p_cursor !~ '^[0-9]{1,9}$' THEN RAISE EXCEPTION 'cursor_invalido' USING ERRCODE = 'TC422'; END IF;
    v_desde := p_cursor::integer;
  END IF;
  FOR r IN SELECT x.* FROM app.reglamento_version x WHERE x.torneo_id = p_torneo AND (v_desde IS NULL OR x.version < v_desde)
            ORDER BY x.version DESC LIMIT v_lim + 1
  LOOP
    v_n := v_n + 1;
    IF v_n > v_lim THEN EXIT; END IF;
    v_items := v_items || jsonb_build_array(app.json_reglamento_5b(r));
    v_sig := r.version::text;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'items', v_items, 'siguiente', CASE WHEN v_n > v_lim THEN v_sig END);
END $$;

CREATE FUNCTION app.crear_version_reglamento(p_torneo uuid, p_version_base integer, p_criterios text[], p_wo_activo boolean,
                                             p_wo_ganador integer, p_wo_perdedor integer, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_motivo text := btrim(p_motivo); v_vig app.reglamento_version; v_nueva app.reglamento_version; v_estado text; v_cons text;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF p_version_base IS NULL OR p_version_base < 1 OR NOT app.criterios_validos(p_criterios) OR p_wo_activo IS NULL
     OR p_wo_ganador IS NULL OR p_wo_perdedor IS NULL OR p_wo_ganador NOT BETWEEN 0 AND 99 OR p_wo_perdedor NOT BETWEEN 0 AND 99
     OR p_wo_ganador <= p_wo_perdedor OR v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 1 AND 200 OR v_motivo ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  PERFORM 1 FROM app.torneo WHERE id = p_torneo FOR UPDATE;                       -- serializa ediciones del mismo torneo
  SELECT * INTO v_vig FROM app.reglamento_version WHERE torneo_id = p_torneo AND vigente;
  IF v_vig.version <> p_version_base THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
  IF app.torneo_iniciado(p_torneo) THEN RAISE EXCEPTION 'reglamento_bloqueado_torneo_iniciado' USING ERRCODE = 'TC409'; END IF;
  INSERT INTO app.reglamento_version (torneo_id, version, criterios, wo_activo, wo_marcador_ganador, wo_marcador_perdedor, motivo, actor_id, vigente)
  VALUES (p_torneo, p_version_base + 1, p_criterios, p_wo_activo, p_wo_ganador, p_wo_perdedor, v_motivo, v_uid, true) RETURNING * INTO v_nueva;
  PERFORM app.registrar_auditoria('reglamento.version_creada', v_uid, v_rol, 'reglamento_version', NULL, p_torneo,
                                  app.json_reglamento_5b(v_vig), app.json_reglamento_5b(v_nueva), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'reglamento', app.json_reglamento_5b(v_nueva));
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

-- ============ Inscripciones ============
CREATE FUNCTION app.inscribir_equipo(p_torneo uuid, p_nombre text, p_abreviatura text, p_color_principal text, p_color_secundario text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_nombre text := btrim(p_nombre); v_abrev text := upper(btrim(p_abreviatura));
        v_c1 text := upper(btrim(p_color_principal)); v_c2 text := upper(btrim(p_color_secundario)); i app.inscripcion; v_estado text; v_cons text;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF v_nombre IS NULL OR char_length(v_nombre) NOT BETWEEN 2 AND 60 OR v_nombre ~ '[[:cntrl:]]'
     OR v_abrev IS NULL OR v_abrev !~ '^[A-ZÑ0-9]{3,4}$' OR v_c1 IS NULL OR v_c1 !~ '^#[0-9A-F]{6}$' OR v_c2 IS NULL OR v_c2 !~ '^#[0-9A-F]{6}$' THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  INSERT INTO app.inscripcion (torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por)
  VALUES (p_torneo, v_nombre, v_abrev, v_c1, v_c2, v_uid) RETURNING * INTO i;
  PERFORM app.registrar_auditoria('inscripcion.creada', v_uid, v_rol, 'inscripcion', i.id, p_torneo, NULL, app.json_inscripcion_5b(i), NULL, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'equipo', app.json_inscripcion_5b(i));
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

CREATE FUNCTION app.listar_equipos(p_torneo uuid, p_limite integer DEFAULT NULL, p_cursor text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_lim integer; v_c record; v_items jsonb := '[]'::jsonb; v_n integer := 0; v_sig text := NULL; i app.inscripcion;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_lim := app.limite_pagina_5b(p_limite); v_c := app.leer_cursor_5b(p_cursor);
  FOR i IN SELECT x.* FROM app.inscripcion x WHERE x.torneo_id = p_torneo AND (v_c.id IS NULL OR (x.creado_en, x.id) > (v_c.ts, v_c.id))
            ORDER BY x.creado_en, x.id LIMIT v_lim + 1
  LOOP
    v_n := v_n + 1;
    IF v_n > v_lim THEN EXIT; END IF;
    v_items := v_items || jsonb_build_array(app.json_inscripcion_5b(i));
    v_sig := app.codificar_cursor_5b(i.creado_en, i.id);
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'items', v_items, 'siguiente', CASE WHEN v_n > v_lim THEN v_sig END);
END $$;

CREATE FUNCTION app.obtener_equipo(p_inscripcion uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; i app.inscripcion;
BEGIN
  SELECT * INTO i FROM app.inscripcion WHERE id = p_inscripcion;
  a := app.autorizar_5b(i.torneo_id);          -- inscripción inexistente = torneo NULL = misma denegación genérica
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  RETURN jsonb_build_object('ok', true, 'equipo', app.json_inscripcion_5b(i));
END $$;

CREATE FUNCTION app.corregir_equipo(p_inscripcion uuid, p_version_base integer, p_nombre text, p_abreviatura text, p_color_principal text, p_color_secundario text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_nombre text := btrim(p_nombre); v_abrev text := upper(btrim(p_abreviatura));
        v_c1 text := upper(btrim(p_color_principal)); v_c2 text := upper(btrim(p_color_secundario)); i app.inscripcion; v_antes jsonb; v_estado text; v_cons text;
BEGIN
  SELECT * INTO i FROM app.inscripcion WHERE id = p_inscripcion;
  a := app.autorizar_5b(i.torneo_id);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF p_version_base IS NULL OR v_nombre IS NULL OR char_length(v_nombre) NOT BETWEEN 2 AND 60 OR v_nombre ~ '[[:cntrl:]]'
     OR v_abrev IS NULL OR v_abrev !~ '^[A-ZÑ0-9]{3,4}$' OR v_c1 IS NULL OR v_c1 !~ '^#[0-9A-F]{6}$' OR v_c2 IS NULL OR v_c2 !~ '^#[0-9A-F]{6}$' THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  SELECT * INTO i FROM app.inscripcion WHERE id = p_inscripcion FOR UPDATE;       -- relee bajo bloqueo: la versión debe coincidir
  IF i.version <> p_version_base THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
  v_antes := app.json_inscripcion_5b(i);
  UPDATE app.inscripcion SET nombre = v_nombre, abreviatura = v_abrev, color_principal = v_c1, color_secundario = v_c2,
         version = i.version + 1, actualizado_por = v_uid WHERE id = p_inscripcion RETURNING * INTO i;
  PERFORM app.registrar_auditoria('inscripcion.modificada', v_uid, v_rol, 'inscripcion', i.id, i.torneo_id, v_antes, app.json_inscripcion_5b(i), NULL, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'equipo', app.json_inscripcion_5b(i));
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

-- ============ Organizadores (solo el dueño) ============
CREATE FUNCTION app.listar_asignaciones(p_torneo uuid, p_limite integer DEFAULT NULL, p_cursor text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_lim integer; v_c record; v_items jsonb := '[]'::jsonb; v_n integer := 0; v_sig text := NULL; s record;
BEGIN
  a := app.autorizar_5b(p_torneo, false, true);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_lim := app.limite_pagina_5b(p_limite); v_c := app.leer_cursor_5b(p_cursor);
  FOR s IN SELECT x.id, x.usuario_id, u.correo, x.estado, x.origen, x.desde, x.hasta, x.motivo_alta, x.motivo_revocacion
             FROM app.asignacion_organizador x JOIN app.usuario u ON u.id = x.usuario_id
            WHERE x.torneo_id = p_torneo AND (v_c.id IS NULL OR (x.desde, x.id) < (v_c.ts, v_c.id))
            ORDER BY x.desde DESC, x.id DESC LIMIT v_lim + 1
  LOOP
    v_n := v_n + 1;
    IF v_n > v_lim THEN EXIT; END IF;
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', s.id, 'usuario_id', s.usuario_id, 'correo', s.correo, 'estado', s.estado,
                'origen', s.origen, 'desde', s.desde, 'hasta', s.hasta, 'motivo_alta', s.motivo_alta, 'motivo_revocacion', s.motivo_revocacion));
    v_sig := app.codificar_cursor_5b(s.desde, s.id);
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'items', v_items, 'siguiente', CASE WHEN v_n > v_lim THEN v_sig END);
END $$;

CREATE FUNCTION app.listar_candidatos_organizador(p_torneo uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb;
BEGIN
  a := app.autorizar_5b(p_torneo, false, true);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('usuario_id', u.id, 'correo', u.correo) ORDER BY u.correo)
      FROM (SELECT x.id, x.correo FROM app.usuario x
             WHERE x.estado = 'activo'
               AND EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = x.id AND r.rol = 'organizador' AND r.estado = 'vigente')
               AND NOT EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = x.id AND r.rol = 'dueno' AND r.estado = 'vigente')
               AND NOT EXISTS (SELECT 1 FROM app.asignacion_organizador s WHERE s.torneo_id = p_torneo AND s.usuario_id = x.id AND s.estado = 'activa')
             ORDER BY x.correo LIMIT 100) u), '[]'::jsonb));
END $$;

CREATE FUNCTION app.asignar_organizador(p_torneo uuid, p_usuario uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_motivo text := btrim(p_motivo); v_id uuid; v_estado text; v_cons text;
BEGIN
  a := app.autorizar_5b(p_torneo, false, true, true);       -- solo el dueño, con segundo factor reciente
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF p_usuario IS NULL OR p_usuario = v_uid OR v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 1 AND 200 OR v_motivo ~ '[[:cntrl:]]'
     OR NOT EXISTS (SELECT 1 FROM app.usuario u JOIN app.rol_usuario r ON r.usuario_id = u.id
                     WHERE u.id = p_usuario AND u.estado = 'activo' AND r.rol = 'organizador' AND r.estado = 'vigente') THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  v_id := app.escribir_asignacion_5b('alta', p_torneo, p_usuario, 'dueno', v_uid, v_motivo);
  PERFORM app.registrar_auditoria('torneo.organizador_asignado', v_uid, v_rol, 'asignacion_organizador', v_id, p_torneo, NULL,
                                  jsonb_build_object('usuario_id', p_usuario, 'origen', 'dueno'), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'asignacion', jsonb_build_object('id', v_id, 'torneo_id', p_torneo, 'usuario_id', p_usuario, 'estado', 'activa'));
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

CREATE FUNCTION app.revocar_organizador(p_torneo uuid, p_usuario uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_motivo text := btrim(p_motivo); v_id uuid;
BEGIN
  a := app.autorizar_5b(p_torneo, false, true, true);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF p_usuario IS NULL OR v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 1 AND 200 OR v_motivo ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  v_id := app.escribir_asignacion_5b('revocacion', p_torneo, p_usuario, NULL, v_uid, v_motivo);
  PERFORM app.registrar_auditoria('torneo.organizador_revocado', v_uid, v_rol, 'asignacion_organizador', v_id, p_torneo,
                                  jsonb_build_object('usuario_id', p_usuario, 'estado', 'activa'), jsonb_build_object('usuario_id', p_usuario, 'estado', 'revocada'), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'asignacion', jsonb_build_object('id', v_id, 'torneo_id', p_torneo, 'usuario_id', p_usuario, 'estado', 'revocada'));
END $$;

-- ============ Permisos efectivos (consulta; no registra evento) ============
CREATE FUNCTION app.consultar_permisos(p_torneo uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_mot text; v_rol text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  v_mot := app.motivo_denegacion_panel();
  IF v_mot IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'panel', jsonb_build_object('acceso', false, 'motivo', v_mot), 'rol_efectivo', NULL,
                              'mfa_reciente', false, 'acciones', app.acciones_5b(NULL, p_torneo IS NULL));
  END IF;
  IF p_torneo IS NULL THEN
    v_rol := CASE WHEN EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = v_uid AND rol = 'dueno' AND estado = 'vigente') THEN 'dueno'
                  WHEN EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = v_uid AND rol = 'organizador' AND estado = 'vigente') THEN 'organizador' END;
  ELSE
    v_rol := app.rol_efectivo_en_torneo(p_torneo);
  END IF;
  RETURN jsonb_build_object('ok', true, 'panel', jsonb_build_object('acceso', true, 'motivo', NULL), 'rol_efectivo', v_rol,
                            'mfa_reciente', app.mfa_reciente(app.parametro_entero('mfa_reciente_segundos')),
                            'acciones', app.acciones_5b(v_rol, p_torneo IS NULL));
END $$;

-- ============ Lista blanca de EXECUTE ============
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.crear_torneo(uuid, text, text, text, integer),
  app.listar_torneos(integer, text),
  app.obtener_torneo(uuid),
  app.listar_reglamentos(uuid, integer, text),
  app.crear_version_reglamento(uuid, integer, text[], boolean, integer, integer, text),
  app.inscribir_equipo(uuid, text, text, text, text),
  app.listar_equipos(uuid, integer, text),
  app.obtener_equipo(uuid),
  app.corregir_equipo(uuid, integer, text, text, text, text),
  app.listar_asignaciones(uuid, integer, text),
  app.listar_candidatos_organizador(uuid),
  app.asignar_organizador(uuid, uuid, text),
  app.revocar_organizador(uuid, uuid, text),
  app.consultar_permisos(uuid)
TO authenticated;
