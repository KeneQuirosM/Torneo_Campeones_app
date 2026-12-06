-- 5B · Hito 1 · Auditoría general extensible (sin cerrar RF-AUD-02) e idempotencia de creación de torneos.
SET ROLE app_owner;

CREATE TABLE app.tipo_auditoria (
  accion       text PRIMARY KEY CHECK (accion ~ '^[a-z]+\.[a-z_]+$'),
  modulo       text NOT NULL CHECK (modulo ~ '^5[A-G]$'),
  activo       boolean NOT NULL,
  descripcion  text NOT NULL
);
-- Eventos mínimos de 5B. El catálogo definitivo (RF-AUD-02) se define en 5C.
INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('torneo.creado',                '5B', true, 'Torneo creado en borrador'),
  ('torneo.organizador_asignado',  '5B', true, 'Organizador asignado a un torneo (al crear o por el dueño)'),
  ('torneo.organizador_revocado',  '5B', true, 'Asignación de organizador revocada por el dueño'),
  ('reglamento.version_creada',    '5B', true, 'Nueva versión del reglamento'),
  ('inscripcion.creada',           '5B', true, 'Equipo inscrito en un torneo'),
  ('inscripcion.modificada',       '5B', true, 'Corrección de nombre, abreviatura o colores de una inscripción');

CREATE TABLE app.auditoria (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ocurrido_en  timestamptz NOT NULL DEFAULT now(),
  actor_id     uuid NOT NULL REFERENCES app.usuario (id),
  rol_actor    text NOT NULL CHECK (rol_actor IN ('dueno', 'organizador')),
  accion       text NOT NULL REFERENCES app.tipo_auditoria (accion),
  entidad      text NOT NULL CHECK (char_length(entidad) BETWEEN 1 AND 64),
  entidad_id   uuid,
  torneo_id    uuid REFERENCES app.torneo (id),
  antes        jsonb CHECK (antes IS NULL OR jsonb_typeof(antes) = 'object'),
  despues      jsonb CHECK (despues IS NULL OR jsonb_typeof(despues) = 'object'),
  motivo       text CHECK (motivo IS NULL OR char_length(motivo) <= 200),
  origen       text NOT NULL DEFAULT 'api' CHECK (origen IN ('api', 'sistema')),
  sid          uuid
);
CREATE INDEX auditoria_torneo_idx ON app.auditoria (torneo_id, id);
CREATE TRIGGER auditoria_solo_anexada BEFORE UPDATE OR DELETE ON app.auditoria FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER auditoria_sin_truncar BEFORE TRUNCATE ON app.auditoria FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

-- Escritura interna (la usarán las funciones públicas dentro de su transacción). Sin secretos ni datos personales.
CREATE FUNCTION app.registrar_auditoria(p_accion text, p_actor uuid, p_rol text, p_entidad text, p_entidad_id uuid, p_torneo uuid,
                                        p_antes jsonb, p_despues jsonb, p_motivo text, p_origen text DEFAULT 'api', p_sid uuid DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.tipo_auditoria WHERE accion = p_accion AND activo) THEN
    RAISE EXCEPTION 'accion_no_activa' USING ERRCODE = 'TC422';
  END IF;
  IF COALESCE(p_antes::text, '') ~* '"(contrasena|password|token|secreto|totp|codigo|correo|email)"\s*:'
     OR COALESCE(p_despues::text, '') ~* '"(contrasena|password|token|secreto|totp|codigo|correo|email)"\s*:'
     OR octet_length(COALESCE(p_antes::text, '')) > 8192 OR octet_length(COALESCE(p_despues::text, '')) > 8192 THEN
    RAISE EXCEPTION 'detalle_no_permitido' USING ERRCODE = 'TC422';
  END IF;
  INSERT INTO app.auditoria (actor_id, rol_actor, accion, entidad, entidad_id, torneo_id, antes, despues, motivo, origen, sid)
  VALUES (p_actor, p_rol, p_accion, p_entidad, p_entidad_id, p_torneo, p_antes, p_despues, p_motivo, p_origen, p_sid)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Idempotencia de la creación de torneos. La respuesta es una instantánea inmutable (`resultado`) más metadatos.
CREATE TABLE app.solicitud_idempotente (
  usuario_id  uuid NOT NULL REFERENCES app.usuario (id),
  operacion   text NOT NULL CHECK (operacion IN ('crear_torneo')),
  clave       uuid NOT NULL,
  huella      bytea NOT NULL CHECK (octet_length(huella) = 32),         -- sha256 de la solicitud canónica
  respuesta   jsonb NOT NULL CHECK (jsonb_typeof(respuesta) = 'object'),
  torneo_id   uuid NOT NULL REFERENCES app.torneo (id),
  creada_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, operacion, clave)
);
CREATE INDEX solicitud_idempotente_creada_idx ON app.solicitud_idempotente (creada_en);

-- Limpieza por retención configurable (D4-09: no se programa ninguna tarea automática en 5B).
-- Salta (SKIP LOCKED) las filas que un reintento concurrente esté leyendo; no toca torneos ni auditoría.
CREATE FUNCTION app.purgar_solicitudes_idempotentes(p_lote integer DEFAULT 1000) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_dias integer := app.parametro_entero('idempotencia_retencion_dias'); v_n integer;
BEGIN
  IF p_lote IS NULL OR p_lote < 1 OR p_lote > 10000 THEN RAISE EXCEPTION 'lote_invalido' USING ERRCODE = 'TC422'; END IF;
  WITH vencidas AS (
    SELECT usuario_id, operacion, clave FROM app.solicitud_idempotente
     WHERE creada_en < now() - make_interval(days => v_dias)
     ORDER BY creada_en LIMIT p_lote FOR UPDATE SKIP LOCKED)
  DELETE FROM app.solicitud_idempotente s USING vencidas v
   WHERE s.usuario_id = v.usuario_id AND s.operacion = v.operacion AND s.clave = v.clave;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

REVOKE ALL ON app.tipo_auditoria, app.auditoria, app.solicitud_idempotente FROM PUBLIC;
ALTER TABLE app.tipo_auditoria       ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.auditoria            ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.solicitud_idempotente ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.tipo_auditoria       FORCE ROW LEVEL SECURITY;
ALTER TABLE app.auditoria            FORCE ROW LEVEL SECURITY;
ALTER TABLE app.solicitud_idempotente FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.tipo_auditoria        FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.auditoria             FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.solicitud_idempotente FOR ALL TO app_owner USING (true) WITH CHECK (true);

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
