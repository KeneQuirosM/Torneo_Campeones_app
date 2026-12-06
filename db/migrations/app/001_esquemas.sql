-- 5A · Contrato permanente `app` (independiente del proveedor de identidad).
-- Requiere los roles de clúster: app_owner, anon, authenticated, app_gateway (los crea dev/scripts/preparar-entorno.mjs
-- en desarrollo; en otros entornos los define quien administre la base). Este archivo NO crea roles ni contraseñas.
SET ROLE app_owner;

CREATE SCHEMA app;
-- Frontera de confianza explícita: único punto donde la identidad real o simulada entra a `app`.
CREATE SCHEMA app_adapter;

REVOKE ALL ON SCHEMA app, app_adapter FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO anon, authenticated, app_gateway;
GRANT USAGE ON SCHEMA app_adapter TO app_gateway;

COMMENT ON SCHEMA app IS 'Contrato permanente de la aplicación. No depende de ningún proveedor ni del esquema dev.';
COMMENT ON SCHEMA app_adapter IS 'Adaptador de identidad. En esta migración solo hay stubs que fallan cerrados; cada entorno aporta su implementación.';
