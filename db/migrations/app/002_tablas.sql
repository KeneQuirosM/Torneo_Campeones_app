SET ROLE app_owner;

-- Usuarios (en 5A solo identidades sintéticas; sin datos personales reales).
CREATE TABLE app.usuario (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correo     text NOT NULL,
  estado     text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'desactivado')),
  creado_en  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT usuario_correo_formato CHECK (correo = lower(correo) AND position('@' IN correo) > 1)
);
CREATE UNIQUE INDEX usuario_correo_uq ON app.usuario (correo);

-- Roles de la cuenta. En 5A el ámbito (torneo/equipo) está RESERVADO: ambito_tipo/ambito_id deben ser nulos,
-- de modo que ningún rol concede permisos sobre torneos inexistentes. 5B/5C lo ampliarán con claves foráneas.
CREATE TABLE app.rol_usuario (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id   uuid NOT NULL REFERENCES app.usuario (id),
  rol          text NOT NULL CHECK (rol IN ('dueno', 'organizador', 'editor', 'delegado')),
  ambito_tipo  text,
  ambito_id    uuid,
  estado       text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'revocado')),
  desde        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rol_ambito_reservado_5a CHECK (ambito_tipo IS NULL AND ambito_id IS NULL)
);
CREATE UNIQUE INDEX rol_usuario_vigente_uq ON app.rol_usuario (usuario_id, rol) WHERE estado = 'vigente';

-- Catálogo de eventos de seguridad (H-08 / RF-AUD-05). Los tipos con activo = false están RESERVADOS para 5C.
CREATE TABLE app.tipo_evento_seguridad (
  tipo         text PRIMARY KEY,
  modulo       text NOT NULL CHECK (modulo IN ('5A', '5C')),
  activo       boolean NOT NULL,
  descripcion  text NOT NULL
);

-- Registro de seguridad: SOLO ANEXADO. Sin contraseñas, tokens, códigos de segundo factor ni correos.
CREATE TABLE app.evento_seguridad (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ocurrido_en  timestamptz NOT NULL DEFAULT now(),
  tipo         text NOT NULL REFERENCES app.tipo_evento_seguridad (tipo),
  usuario_id   uuid REFERENCES app.usuario (id),
  sid          uuid,
  resultado    text NOT NULL CHECK (resultado IN ('exito', 'fallo', 'denegado')),
  detalle      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detalle) = 'object')
);

CREATE FUNCTION app.impedir_modificacion() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
END $$;

CREATE TRIGGER evento_seguridad_solo_anexado
  BEFORE UPDATE OR DELETE ON app.evento_seguridad
  FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER evento_seguridad_sin_truncar
  BEFORE TRUNCATE ON app.evento_seguridad
  FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

INSERT INTO app.tipo_evento_seguridad (tipo, modulo, activo, descripcion) VALUES
  ('autenticacion.exitosa',  '5A', true,  'Inicio de sesión aceptado'),
  ('autenticacion.fallida',  '5A', true,  'Credenciales inválidas'),
  ('autenticacion.bloqueada','5A', true,  'Límite de intentos alcanzado'),
  ('mfa.enrolado',           '5A', true,  'Segundo factor enrolado'),
  ('mfa.verificado',         '5A', true,  'Segundo factor verificado'),
  ('mfa.fallido',            '5A', true,  'Código de segundo factor inválido o repetido'),
  ('sesion.cerrada',         '5A', true,  'Cierre de sesión'),
  ('sesion.rechazada',       '5A', true,  'Token o sesión rechazados (inválido, vencido, revocado)'),
  ('acceso.denegado',        '5A', true,  'Acceso denegado por rol o nivel de garantía'),
  ('registro.rechazado',     '5A', true,  'Intento de autorregistro rechazado'),
  ('escalada.denegada',      '5C', false, 'RESERVADO 5C: intento de escalada o acceso cruzado'),
  ('invitacion.rechazada',   '5C', false, 'RESERVADO 5C: invitación rechazada');

-- Privilegios mínimos y RLS: ningún rol público ni autenticado accede a las tablas.
REVOKE ALL ON app.usuario, app.rol_usuario, app.tipo_evento_seguridad, app.evento_seguridad FROM PUBLIC;
ALTER TABLE app.usuario                ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.rol_usuario            ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.tipo_evento_seguridad  ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.evento_seguridad       ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.usuario                FORCE ROW LEVEL SECURITY;
ALTER TABLE app.rol_usuario            FORCE ROW LEVEL SECURITY;
ALTER TABLE app.tipo_evento_seguridad  FORCE ROW LEVEL SECURITY;
ALTER TABLE app.evento_seguridad       FORCE ROW LEVEL SECURITY;
-- Solo el propietario (funciones SECURITY DEFINER) opera; no hay política para anon ni authenticated.
CREATE POLICY propietario ON app.usuario               FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.rol_usuario           FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.tipo_evento_seguridad FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.evento_seguridad      FOR ALL TO app_owner USING (true) WITH CHECK (true);
