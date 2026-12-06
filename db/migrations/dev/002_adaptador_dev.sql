SET ROLE app_owner;

-- Implementación de desarrollo del adaptador de identidad (reemplaza los stubs que fallan cerrados).
CREATE OR REPLACE FUNCTION app_adapter.sesion_info(p_sid uuid)
RETURNS TABLE (vigente boolean, usuario_id uuid, aal text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT (s.revocada_en IS NULL AND s.expira_en > now() AND u.estado = 'activo'), s.usuario_id, s.aal
  FROM dev.sesion s JOIN app.usuario u ON u.id = s.usuario_id
  WHERE s.sid = p_sid
$$;

CREATE OR REPLACE FUNCTION app_adapter.mfa_enrolado(p_usuario uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM dev.factor_totp WHERE usuario_id = p_usuario AND confirmado)
$$;
