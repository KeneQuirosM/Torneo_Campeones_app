SET ROLE app_owner;

-- Interfaz del adaptador de identidad. Estos stubs FALLAN CERRADOS: sin una implementación del entorno,
-- ninguna sesión es vigente y ningún factor está enrolado. La implementación de desarrollo vive en db/migrations/dev.
CREATE FUNCTION app_adapter.sesion_info(p_sid uuid)
RETURNS TABLE (vigente boolean, usuario_id uuid, aal text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'adaptador_no_configurado' USING ERRCODE = 'TC401';
END $$;

CREATE FUNCTION app_adapter.mfa_enrolado(p_usuario uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'adaptador_no_configurado' USING ERRCODE = 'TC401';
END $$;

REVOKE ALL ON FUNCTION app_adapter.sesion_info(uuid), app_adapter.mfa_enrolado(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_adapter.sesion_info(uuid) TO app_gateway;
