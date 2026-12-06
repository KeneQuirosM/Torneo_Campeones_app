SET ROLE app_owner;

-- Operaciones del EMISOR de desarrollo. Solo las ejecuta la pasarela (app_gateway). Nada de esto existe en `app`.
CREATE FUNCTION dev.config_int(p_clave text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT valor::integer FROM dev.configuracion WHERE clave = p_clave
$$;

CREATE FUNCTION dev.leer_configuracion() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT COALESCE(jsonb_object_agg(clave, valor), '{}'::jsonb) FROM dev.configuracion
$$;

CREATE FUNCTION dev.verificar_entorno() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM dev.marca_entorno WHERE entorno = 'desarrollo')
$$;

CREATE FUNCTION dev.verificar_credenciales(p_correo text, p_contrasena text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, extensions AS $$
DECLARE
  v_clave text := encode(digest(lower(COALESCE(p_correo, '')), 'sha256'), 'hex');
  v_uid uuid; v_hash text;
  v_dummy constant text := '$2a$06$CCCCCCCCCCCCCCCCCCCCCuO1sHn9b7M2n0Wc1tEyk0P9Jf0pXq3rW';
BEGIN
  DELETE FROM dev.intento_login WHERE ocurrido_en < now() - make_interval(secs => dev.config_int('bloqueo_segundos'));
  IF (SELECT count(*) FROM dev.intento_login WHERE clave_hash = v_clave AND NOT exitoso) >= dev.config_int('intentos_max') THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'intentos_excedidos');
  END IF;
  SELECT u.id, c.hash INTO v_uid, v_hash
  FROM app.usuario u JOIN dev.credencial c ON c.usuario_id = u.id
  WHERE u.correo = lower(p_correo) AND u.estado = 'activo';
  IF NOT FOUND THEN
    PERFORM crypt(COALESCE(p_contrasena, ''), v_dummy);  -- iguala el tiempo de respuesta
    INSERT INTO dev.intento_login (clave_hash, exitoso) VALUES (v_clave, false);
    RETURN jsonb_build_object('ok', false, 'motivo', 'credenciales_invalidas');
  END IF;
  IF crypt(COALESCE(p_contrasena, ''), v_hash) = v_hash THEN
    DELETE FROM dev.intento_login WHERE clave_hash = v_clave;
    RETURN jsonb_build_object('ok', true, 'usuario_id', v_uid);
  END IF;
  INSERT INTO dev.intento_login (clave_hash, exitoso) VALUES (v_clave, false);
  RETURN jsonb_build_object('ok', false, 'motivo', 'credenciales_invalidas', 'usuario_id', v_uid);
END $$;

CREATE FUNCTION dev.crear_sesion(p_usuario uuid, p_aal text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_sid uuid;
BEGIN
  INSERT INTO dev.sesion (usuario_id, expira_en, aal, mfa_verificado_en)
  VALUES (p_usuario, now() + make_interval(secs => dev.config_int('sesion_ttl_segundos')), p_aal,
          CASE WHEN p_aal = 'aal2' THEN now() END)
  RETURNING sid INTO v_sid;
  RETURN jsonb_build_object('sid', v_sid, 'token_ttl_segundos', dev.config_int('token_ttl_segundos'));
END $$;

CREATE FUNCTION dev.elevar_sesion(p_sid uuid, p_usuario uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE dev.sesion SET aal = 'aal2', mfa_verificado_en = now()
  WHERE sid = p_sid AND usuario_id = p_usuario AND revocada_en IS NULL AND expira_en > now();
  RETURN FOUND;
END $$;

CREATE FUNCTION dev.revocar_sesion(p_sid uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE dev.sesion SET revocada_en = now() WHERE sid = p_sid AND revocada_en IS NULL;
  RETURN FOUND;
END $$;

CREATE FUNCTION dev.iniciar_enrolamiento_totp(p_usuario uuid, p_secreto bytea) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM dev.factor_totp WHERE usuario_id = p_usuario AND confirmado) THEN
    RETURN false;  -- ya enrolado: no se reemplaza sin un flujo de recuperación (fuera de 5A)
  END IF;
  INSERT INTO dev.factor_totp (usuario_id, secreto) VALUES (p_usuario, p_secreto)
  ON CONFLICT (usuario_id) DO UPDATE SET secreto = EXCLUDED.secreto, ultimo_paso = 0, creado_en = now()
  WHERE NOT dev.factor_totp.confirmado;
  RETURN true;
END $$;

CREATE FUNCTION dev.secreto_totp(p_usuario uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT COALESCE((SELECT jsonb_build_object('secreto_hex', encode(secreto, 'hex'), 'confirmado', confirmado, 'ultimo_paso', ultimo_paso)
                   FROM dev.factor_totp WHERE usuario_id = p_usuario), 'null'::jsonb)
$$;

-- Consume un paso TOTP: rechaza repetición (paso <= último usado). Con p_confirmar = true también confirma el factor.
CREATE FUNCTION dev.consumir_paso_totp(p_usuario uuid, p_paso bigint, p_confirmar boolean) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE dev.factor_totp
     SET ultimo_paso = p_paso, confirmado = confirmado OR p_confirmar
   WHERE usuario_id = p_usuario AND p_paso > ultimo_paso AND (confirmado OR p_confirmar);
  RETURN FOUND;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA dev FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  dev.leer_configuracion(), dev.verificar_entorno(), dev.verificar_credenciales(text, text),
  dev.crear_sesion(uuid, text), dev.elevar_sesion(uuid, uuid), dev.revocar_sesion(uuid),
  dev.iniciar_enrolamiento_totp(uuid, bytea), dev.secreto_totp(uuid), dev.consumir_paso_totp(uuid, bigint, boolean)
  TO app_gateway;
-- app_owner lee lo mínimo que necesita el adaptador (ya es propietario; el resto de tablas no se usa desde `app`).
