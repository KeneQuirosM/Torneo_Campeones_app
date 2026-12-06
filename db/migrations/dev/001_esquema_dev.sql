-- 5A · Esquema `dev`: EXCLUSIVAMENTE simulaciones locales (credenciales ficticias, sesiones y TOTP sintéticos).
-- NUNCA se aplica fuera del entorno de desarrollo: dev/scripts lo rechaza si el entorno no es «desarrollo»,
-- la base no se llama torneo_dev* / torneo_test* o el servidor no es local.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
REVOKE ALL ON SCHEMA extensions FROM PUBLIC;
GRANT USAGE ON SCHEMA extensions TO app_owner;

-- Resguardo: la base de desarrollo solo admite correos ficticios.
ALTER TABLE app.usuario ADD CONSTRAINT dev_solo_correos_sinteticos CHECK (correo LIKE '%@ejemplo.invalid');

SET ROLE app_owner;
CREATE SCHEMA dev;
COMMENT ON SCHEMA dev IS 'SOLO DESARROLLO. Simulación de identidad. Prohibido en producción.';

-- Marca de entorno: la pasarela y el emisor se niegan a arrancar si no existe.
CREATE TABLE dev.marca_entorno (entorno text PRIMARY KEY CHECK (entorno = 'desarrollo'));
INSERT INTO dev.marca_entorno VALUES ('desarrollo');

-- Parámetros provisionales EXCLUSIVOS DE DESARROLLO (configurables; sin validez como configuración de producción).
CREATE TABLE dev.configuracion (
  clave        text PRIMARY KEY,
  valor        text NOT NULL,
  descripcion  text NOT NULL
);
INSERT INTO dev.configuracion (clave, valor, descripcion) VALUES
  ('token_ttl_segundos',     '900',   'Vida del token de acceso sintético (solo desarrollo)'),
  ('sesion_ttl_segundos',    '28800', 'Vida máxima de la sesión sintética (solo desarrollo)'),
  ('intentos_max',           '5',     'Intentos fallidos antes del bloqueo (solo desarrollo)'),
  ('bloqueo_segundos',       '300',   'Ventana de bloqueo por intentos fallidos (solo desarrollo)'),
  ('totp_periodo_segundos',  '30',    'Periodo del segundo factor de desarrollo'),
  ('totp_digitos',           '6',     'Dígitos del segundo factor de desarrollo'),
  ('totp_tolerancia_pasos',  '1',     'Pasos de tolerancia del segundo factor de desarrollo'),
  ('mfa_reciente_segundos',  '300',   'Ventana de segundo factor reciente (reservado para operaciones sensibles de 5C)');

CREATE TABLE dev.credencial (
  usuario_id  uuid PRIMARY KEY REFERENCES app.usuario (id),
  hash        text NOT NULL
);
CREATE TABLE dev.factor_totp (
  usuario_id   uuid PRIMARY KEY REFERENCES app.usuario (id),
  secreto      bytea NOT NULL,
  confirmado   boolean NOT NULL DEFAULT false,
  ultimo_paso  bigint NOT NULL DEFAULT 0,
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE dev.sesion (
  sid                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id         uuid NOT NULL REFERENCES app.usuario (id),
  creada_en          timestamptz NOT NULL DEFAULT now(),
  expira_en          timestamptz NOT NULL,
  revocada_en        timestamptz,
  aal                text NOT NULL CHECK (aal IN ('aal1', 'aal2')),
  mfa_verificado_en  timestamptz
);
CREATE TABLE dev.intento_login (
  clave_hash   text NOT NULL,
  ocurrido_en  timestamptz NOT NULL DEFAULT now(),
  exitoso      boolean NOT NULL
);
CREATE INDEX intento_login_clave_idx ON dev.intento_login (clave_hash, ocurrido_en);

REVOKE ALL ON ALL TABLES IN SCHEMA dev FROM PUBLIC;
REVOKE ALL ON SCHEMA dev FROM PUBLIC;
GRANT USAGE ON SCHEMA dev TO app_gateway;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['marca_entorno','configuracion','credencial','factor_totp','sesion','intento_login'] LOOP
    EXECUTE format('ALTER TABLE dev.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE dev.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY propietario ON dev.%I FOR ALL TO app_owner USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
