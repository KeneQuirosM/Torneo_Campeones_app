-- SOLO DESARROLLO · 5C · Credencial sintética para una cuenta creada por una invitación simulada.
-- Se invoca desde la pasarela, en la MISMA transacción que app.canjear_invitacion_nueva (todo o nada).
SET ROLE app_owner;

CREATE FUNCTION dev.crear_credencial(p_usuario uuid, p_contrasena text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, extensions AS $$
BEGIN
  IF p_contrasena IS NULL OR char_length(p_contrasena) < 12 OR char_length(p_contrasena) > 128 THEN
    RAISE EXCEPTION 'contrasena_invalida' USING ERRCODE = 'TC422';
  END IF;
  INSERT INTO dev.credencial (usuario_id, hash) VALUES (p_usuario, crypt(p_contrasena, gen_salt('bf', 6)));
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION dev.crear_credencial(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dev.crear_credencial(uuid, text) TO app_gateway;
