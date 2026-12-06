SET ROLE app_owner;

-- Códigos de error: SQLSTATE TC401 (no autenticado / sesión), TC403 (denegado), TC422 (entrada inválida).

-- Identidad confiable: solo la pasarela (única conexión a la base) fija este ajuste, tras validar el token.
-- Nada que llegue del cliente se usa para decidir identidad, rol o nivel de segundo factor.
CREATE FUNCTION app.claims() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NULLIF(current_setting('app.claims', true), '')::jsonb
$$;

CREATE FUNCTION app.sesion_vigente() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c jsonb := app.claims(); v_sid uuid; v_sub uuid; r record;
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  BEGIN
    v_sid := (c ->> 'sid')::uuid; v_sub := (c ->> 'sub')::uuid;
  EXCEPTION WHEN others THEN RETURN false;
  END;
  SELECT * INTO r FROM app_adapter.sesion_info(v_sid);
  RETURN FOUND AND r.vigente AND r.usuario_id = v_sub;
END $$;

CREATE FUNCTION app.usuario_actual() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN app.sesion_vigente() THEN (app.claims() ->> 'sub')::uuid END
$$;

CREATE FUNCTION app.nivel_garantia() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c jsonb := app.claims(); r record; v_claim text;
BEGIN
  IF NOT app.sesion_vigente() THEN RETURN 'aal0'; END IF;
  v_claim := c ->> 'aal';
  SELECT * INTO r FROM app_adapter.sesion_info((c ->> 'sid')::uuid);
  -- El nivel efectivo nunca supera lo que la sesión registrada alcanzó realmente.
  IF v_claim = 'aal2' AND r.aal = 'aal2' THEN RETURN 'aal2'; END IF;
  IF v_claim IN ('aal1', 'aal2') THEN RETURN 'aal1'; END IF;
  RETURN 'aal0';
END $$;

CREATE FUNCTION app.mfa_reciente(p_segundos integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT app.nivel_garantia() = 'aal2' AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(app.claims() -> 'amr', '[]'::jsonb)) AS e
    WHERE e ->> 'method' = 'totp'
      AND (e ->> 'timestamp')::bigint >= extract(epoch FROM now())::bigint - p_segundos
  )
$$;

CREATE FUNCTION app.mfa_requerido(p_usuario uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.rol_usuario
                 WHERE usuario_id = p_usuario AND estado = 'vigente' AND rol IN ('dueno', 'organizador'))
$$;

CREATE FUNCTION app.motivo_denegacion_panel() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual();
BEGIN
  IF v_uid IS NULL THEN RETURN 'sesion_no_vigente'; END IF;
  IF NOT app.mfa_requerido(v_uid) THEN RETURN 'sin_rol_administrativo'; END IF;
  IF NOT app_adapter.mfa_enrolado(v_uid) THEN RETURN 'mfa_no_enrolado'; END IF;
  IF app.nivel_garantia() <> 'aal2' THEN RETURN 'garantia_insuficiente'; END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION app.puede_acceder_panel() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT app.motivo_denegacion_panel() IS NULL
$$;

CREATE FUNCTION app.registrar_evento(p_tipo text, p_usuario uuid, p_sid uuid, p_resultado text, p_detalle jsonb DEFAULT '{}'::jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE k text; v jsonb; v_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.tipo_evento_seguridad WHERE tipo = p_tipo AND activo) THEN
    RAISE EXCEPTION 'tipo_evento_no_activo' USING ERRCODE = 'TC422';
  END IF;
  IF p_detalle IS NULL OR jsonb_typeof(p_detalle) <> 'object' THEN
    RAISE EXCEPTION 'detalle_invalido' USING ERRCODE = 'TC422';
  END IF;
  -- Lista blanca de claves y valores cortos: impide registrar contraseñas, tokens, códigos u otros secretos.
  FOR k, v IN SELECT * FROM jsonb_each(p_detalle) LOOP
    IF k NOT IN ('motivo', 'metodo', 'origen', 'codigo_error') THEN
      RAISE EXCEPTION 'detalle_clave_no_permitida' USING ERRCODE = 'TC422';
    END IF;
    IF jsonb_typeof(v) <> 'string' OR length(v #>> '{}') > 64 THEN
      RAISE EXCEPTION 'detalle_valor_no_permitido' USING ERRCODE = 'TC422';
    END IF;
  END LOOP;
  INSERT INTO app.evento_seguridad (tipo, usuario_id, sid, resultado, detalle)
  VALUES (p_tipo, p_usuario, p_sid, p_resultado, p_detalle) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION app.perfil_actual() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_motivo text; v_correo text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401';
  END IF;
  SELECT correo INTO v_correo FROM app.usuario WHERE id = v_uid;
  v_motivo := app.motivo_denegacion_panel();
  RETURN jsonb_build_object(
    'usuario', jsonb_build_object('id', v_uid, 'correo', v_correo),
    -- En 5A los roles no tienen ámbito: no conceden permisos sobre torneos ni equipos.
    'roles', COALESCE((SELECT jsonb_agg(jsonb_build_object('rol', rol, 'ambito', NULL, 'concede_permisos_de_ambito', false) ORDER BY rol)
                       FROM app.rol_usuario WHERE usuario_id = v_uid AND estado = 'vigente'), '[]'::jsonb),
    'nivel_garantia', app.nivel_garantia(),
    'mfa', jsonb_build_object('requerido', app.mfa_requerido(v_uid), 'enrolado', app_adapter.mfa_enrolado(v_uid)),
    'panel', jsonb_build_object('acceso', v_motivo IS NULL, 'motivo', v_motivo)
  );
END $$;

-- Guarda de acceso al panel (restricción de acceso por rol aplicable a 5A). Devuelve el resultado en vez de lanzar
-- una excepción para que el evento de seguridad se conserve (una excepción revertiría la transacción).
CREATE FUNCTION app.acceso_panel() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_motivo text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401';
  END IF;
  v_motivo := app.motivo_denegacion_panel();
  IF v_motivo IS NOT NULL THEN
    PERFORM app.registrar_evento('acceso.denegado', v_uid, (app.claims() ->> 'sid')::uuid, 'denegado',
                                 jsonb_build_object('motivo', v_motivo));
  END IF;
  RETURN jsonb_build_object('acceso', v_motivo IS NULL, 'motivo', v_motivo);
END $$;

-- Autorregistro: SIEMPRE rechazado (RF-ACC-01). No inspecciona, almacena ni registra los argumentos.
CREATE FUNCTION app.registrar_cuenta(p_correo text, p_contrasena text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.registrar_evento('registro.rechazado', NULL, NULL, 'denegado', jsonb_build_object('motivo', 'registro_cerrado'));
  RETURN jsonb_build_object('rechazado', true, 'codigo', 'registro_no_permitido');
END $$;

-- Privilegios de ejecución explícitos (lista blanca).
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.registrar_cuenta(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION app.perfil_actual(), app.acceso_panel() TO authenticated;
GRANT EXECUTE ON FUNCTION app.registrar_evento(text, uuid, uuid, text, jsonb) TO app_gateway;
