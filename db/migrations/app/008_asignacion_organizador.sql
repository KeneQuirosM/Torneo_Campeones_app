-- 5B · Hito 1 · Asignación de organizadores por torneo, SEPARADA de app.rol_usuario (su CHECK de 5A no se toca).
-- Forma compatible con la futura rol_torneo de 5C. Las invariantes las imponen los disparadores, no solo las funciones.
SET ROLE app_owner;

CREATE TABLE app.asignacion_organizador (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id          uuid NOT NULL REFERENCES app.torneo (id),
  usuario_id         uuid NOT NULL REFERENCES app.usuario (id),
  rol                text NOT NULL DEFAULT 'organizador' CHECK (rol = 'organizador'),
  estado             text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'revocada')),
  desde              timestamptz NOT NULL DEFAULT now(),
  hasta              timestamptz,
  origen             text NOT NULL CHECK (origen IN ('creacion', 'dueno')),
  asignado_por       uuid NOT NULL REFERENCES app.usuario (id),
  motivo_alta        text NOT NULL CHECK (char_length(btrim(motivo_alta)) BETWEEN 1 AND 200),
  revocado_por       uuid REFERENCES app.usuario (id),
  motivo_revocacion  text CHECK (motivo_revocacion IS NULL OR char_length(btrim(motivo_revocacion)) BETWEEN 1 AND 200),
  CONSTRAINT asignacion_estado_coherente CHECK (
    (estado = 'activa'   AND hasta IS NULL AND revocado_por IS NULL AND motivo_revocacion IS NULL) OR
    (estado = 'revocada' AND hasta IS NOT NULL AND revocado_por IS NOT NULL AND motivo_revocacion IS NOT NULL AND hasta >= desde)),
  CONSTRAINT asignacion_creacion_es_autoasignacion_del_creador CHECK (origen <> 'creacion' OR asignado_por = usuario_id)
);
CREATE UNIQUE INDEX asignacion_activa_uq ON app.asignacion_organizador (torneo_id, usuario_id) WHERE estado = 'activa';
CREATE INDEX asignacion_usuario_idx ON app.asignacion_organizador (usuario_id) WHERE estado = 'activa';

CREATE FUNCTION app.asignacion_antes_insertar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.estado <> 'activa' THEN RAISE EXCEPTION 'alta_debe_ser_activa' USING ERRCODE = 'TC422'; END IF;
  -- El destino debe ser un organizador designado y vigente; el bloqueo FOR SHARE serializa con una revocación concurrente.
  PERFORM 1 FROM app.rol_usuario r JOIN app.usuario u ON u.id = r.usuario_id
   WHERE r.usuario_id = NEW.usuario_id AND r.rol = 'organizador' AND r.estado = 'vigente' AND u.estado = 'activo' FOR SHARE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'destino_sin_rol_organizador' USING ERRCODE = 'TC403'; END IF;
  IF NEW.origen = 'creacion' THEN
    -- Solo el creador, en la MISMA transacción que creó el torneo, y como primera asignación del torneo (D-3).
    IF NOT EXISTS (SELECT 1 FROM app.torneo t WHERE t.id = NEW.torneo_id AND t.creado_por = NEW.usuario_id
                      AND t.txid_creacion = pg_current_xact_id())
       OR EXISTS (SELECT 1 FROM app.asignacion_organizador a WHERE a.torneo_id = NEW.torneo_id) THEN
      RAISE EXCEPTION 'autoasignacion_no_permitida' USING ERRCODE = 'TC403';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = NEW.asignado_por AND r.rol = 'dueno' AND r.estado = 'vigente') THEN
      RAISE EXCEPTION 'solo_el_dueno_asigna' USING ERRCODE = 'TC403';
    END IF;
    IF NEW.asignado_por = NEW.usuario_id THEN RAISE EXCEPTION 'autoasignacion_no_permitida' USING ERRCODE = 'TC403'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER asignacion_antes_insertar BEFORE INSERT ON app.asignacion_organizador FOR EACH ROW EXECUTE FUNCTION app.asignacion_antes_insertar();

-- Solo anexado con cierre: la única modificación permitida es activa → revocada, hecha por un dueño.
CREATE FUNCTION app.asignacion_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT (OLD.estado = 'activa' AND NEW.estado = 'revocada')
     OR (to_jsonb(NEW) - 'estado' - 'hasta' - 'revocado_por' - 'motivo_revocacion')
        IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'hasta' - 'revocado_por' - 'motivo_revocacion') THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = NEW.revocado_por AND r.rol = 'dueno' AND r.estado = 'vigente') THEN
    RAISE EXCEPTION 'solo_el_dueno_revoca' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER asignacion_antes_actualizar BEFORE UPDATE ON app.asignacion_organizador FOR EACH ROW EXECUTE FUNCTION app.asignacion_antes_actualizar();
CREATE TRIGGER asignacion_sin_borrar BEFORE DELETE ON app.asignacion_organizador FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER asignacion_sin_truncar BEFORE TRUNCATE ON app.asignacion_organizador FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

REVOKE ALL ON app.asignacion_organizador FROM PUBLIC;
ALTER TABLE app.asignacion_organizador ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.asignacion_organizador FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.asignacion_organizador FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- ÚNICO lector de la autoridad por torneo (5C cambiará solo su cuerpo, a rol_torneo). Es una función interna:
-- la precondición de acceso (sesión, segundo factor, aal2) la verifica quien la invoca con app.motivo_denegacion_panel().
-- Autoridad = rol global vigente (5A) + ámbito por torneo. Un torneo inexistente y uno ajeno son indistinguibles (NULL).
CREATE FUNCTION app.rol_efectivo_en_torneo(p_torneo uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual();
BEGIN
  IF v_uid IS NULL OR p_torneo IS NULL OR NOT EXISTS (SELECT 1 FROM app.torneo WHERE id = p_torneo) THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = v_uid AND rol = 'dueno' AND estado = 'vigente') THEN RETURN 'dueno'; END IF;
  IF EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = v_uid AND r.rol = 'organizador' AND r.estado = 'vigente')
     AND EXISTS (SELECT 1 FROM app.asignacion_organizador a WHERE a.torneo_id = p_torneo AND a.usuario_id = v_uid AND a.estado = 'activa') THEN
    RETURN 'organizador';
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
