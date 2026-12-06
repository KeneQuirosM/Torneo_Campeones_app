-- 5B · Hito 1 · Torneos y reglamento versionado. Aislamiento por torneo: toda tabla hija lleva torneo_id (RT-08).
SET ROLE app_owner;

CREATE TABLE app.torneo (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre         text NOT NULL,
  temporada      text NOT NULL,
  descripcion    text,
  tipo           text NOT NULL DEFAULT 'liga' CONSTRAINT torneo_tipo_5b CHECK (tipo = 'liga'),
  estado         text NOT NULL DEFAULT 'borrador' CONSTRAINT torneo_estado_5b CHECK (estado = 'borrador'),
  -- 5B: solo 'borrador'. Ampliación futura (módulo que introduzca estados): migración controlada nueva, en una transacción:
  --   ALTER TABLE app.torneo DROP CONSTRAINT torneo_estado_5b;
  --   ALTER TABLE app.torneo ADD CONSTRAINT torneo_estado_5c CHECK (estado IN ('borrador', ...));
  -- Solo amplía el conjunto permitido: las filas existentes ('borrador') siguen cumpliéndolo; no se reescriben datos.
  vueltas        smallint NOT NULL CHECK (vueltas IN (1, 2)),
  creado_por     uuid NOT NULL REFERENCES app.usuario (id),                       -- informativo: NUNCA concede autoridad
  creado_en      timestamptz NOT NULL DEFAULT now(),
  txid_creacion  xid8 NOT NULL DEFAULT pg_current_xact_id(),                      -- permite probar «asignación solo al crear»
  CONSTRAINT torneo_nombre_formato CHECK (nombre = btrim(nombre) AND char_length(nombre) BETWEEN 3 AND 80 AND nombre !~ '[[:cntrl:]]'),
  CONSTRAINT torneo_temporada_formato CHECK (app.temporada_valida(temporada)),
  CONSTRAINT torneo_descripcion_largo CHECK (descripcion IS NULL OR char_length(descripcion) <= 500)
);
CREATE UNIQUE INDEX torneo_temporada_nombre_uq ON app.torneo (temporada, app.normalizar_texto(nombre));

CREATE FUNCTION app.torneo_proteger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF (NEW.id, NEW.tipo, NEW.creado_por, NEW.creado_en, NEW.txid_creacion)
     IS DISTINCT FROM (OLD.id, OLD.tipo, OLD.creado_por, OLD.creado_en, OLD.txid_creacion) THEN
    RAISE EXCEPTION 'columna_inmutable' USING ERRCODE = 'TC403';
  END IF;
  IF NEW.vueltas <> OLD.vueltas AND (app.torneo_iniciado(OLD.id) OR app.calendario_generado(OLD.id)) THEN
    RAISE EXCEPTION 'vueltas_bloqueadas' USING ERRCODE = 'TC409';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER torneo_proteger BEFORE UPDATE ON app.torneo FOR EACH ROW EXECUTE FUNCTION app.torneo_proteger();
CREATE TRIGGER torneo_sin_borrar BEFORE DELETE ON app.torneo FOR EACH ROW EXECUTE FUNCTION app.impedir_eliminacion();
CREATE TRIGGER torneo_sin_truncar BEFORE TRUNCATE ON app.torneo FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_eliminacion();

-- Reglamento versionado: solo anexado; una única versión vigente; versiones consecutivas; siempre existe una vigente.
CREATE TABLE app.reglamento_version (
  torneo_id            uuid NOT NULL REFERENCES app.torneo (id),
  version              integer NOT NULL CHECK (version >= 1),
  puntos_victoria      smallint NOT NULL DEFAULT 3 CHECK (puntos_victoria = 3),   -- Q-33: puntos fijos 3/1/0
  puntos_empate        smallint NOT NULL DEFAULT 1 CHECK (puntos_empate = 1),
  puntos_derrota       smallint NOT NULL DEFAULT 0 CHECK (puntos_derrota = 0),
  criterios            text[] NOT NULL CHECK (app.criterios_validos(criterios)),
  wo_activo            boolean NOT NULL DEFAULT true,
  wo_marcador_ganador  smallint NOT NULL DEFAULT 3 CHECK (wo_marcador_ganador >= 0),
  wo_marcador_perdedor smallint NOT NULL DEFAULT 0 CHECK (wo_marcador_perdedor >= 0),
  motivo               text NOT NULL CHECK (char_length(btrim(motivo)) BETWEEN 1 AND 200),
  actor_id             uuid NOT NULL REFERENCES app.usuario (id),
  creado_en            timestamptz NOT NULL DEFAULT now(),
  vigente              boolean NOT NULL,
  PRIMARY KEY (torneo_id, version),
  CONSTRAINT reglamento_wo_ganador_mayor CHECK (wo_marcador_ganador > wo_marcador_perdedor)
);
CREATE UNIQUE INDEX reglamento_vigente_uq ON app.reglamento_version (torneo_id) WHERE vigente;

CREATE FUNCTION app.reglamento_antes_insertar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_max integer;
BEGIN
  PERFORM 1 FROM app.torneo WHERE id = NEW.torneo_id FOR UPDATE;      -- serializa las ediciones del mismo torneo
  IF NOT FOUND THEN RAISE EXCEPTION 'torneo_inexistente' USING ERRCODE = 'TC422'; END IF;
  SELECT COALESCE(max(version), 0) INTO v_max FROM app.reglamento_version WHERE torneo_id = NEW.torneo_id;
  IF NEW.version <> v_max + 1 THEN RAISE EXCEPTION 'version_fuera_de_secuencia' USING ERRCODE = 'TC409'; END IF;
  IF NOT NEW.vigente THEN RAISE EXCEPTION 'version_nueva_debe_ser_vigente' USING ERRCODE = 'TC422'; END IF;
  IF NEW.version > 1 AND app.torneo_iniciado(NEW.torneo_id) THEN
    RAISE EXCEPTION 'reglamento_bloqueado_torneo_iniciado' USING ERRCODE = 'TC409';
  END IF;
  UPDATE app.reglamento_version SET vigente = false WHERE torneo_id = NEW.torneo_id AND vigente;
  RETURN NEW;
END $$;
CREATE TRIGGER reglamento_antes_insertar BEFORE INSERT ON app.reglamento_version FOR EACH ROW EXECUTE FUNCTION app.reglamento_antes_insertar();

CREATE FUNCTION app.reglamento_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT (OLD.vigente AND NOT NEW.vigente) OR (to_jsonb(NEW) - 'vigente') IS DISTINCT FROM (to_jsonb(OLD) - 'vigente') THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reglamento_antes_actualizar BEFORE UPDATE ON app.reglamento_version FOR EACH ROW EXECUTE FUNCTION app.reglamento_antes_actualizar();
CREATE TRIGGER reglamento_sin_borrar BEFORE DELETE ON app.reglamento_version FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER reglamento_sin_truncar BEFORE TRUNCATE ON app.reglamento_version FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

-- Todo torneo tiene siempre un reglamento vigente (RF-TOR-03): se comprueba al cerrar la transacción.
CREATE FUNCTION app.verificar_reglamento_vigente() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_torneo uuid := CASE TG_TABLE_NAME WHEN 'torneo' THEN (to_jsonb(NEW) ->> 'id')::uuid ELSE (to_jsonb(NEW) ->> 'torneo_id')::uuid END;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.reglamento_version WHERE torneo_id = v_torneo AND vigente) THEN
    RAISE EXCEPTION 'torneo_sin_reglamento_vigente' USING ERRCODE = 'TC409';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER torneo_con_reglamento AFTER INSERT ON app.torneo DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.verificar_reglamento_vigente();
CREATE CONSTRAINT TRIGGER reglamento_con_vigente AFTER UPDATE ON app.reglamento_version DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.verificar_reglamento_vigente();

REVOKE ALL ON app.torneo, app.reglamento_version FROM PUBLIC;
ALTER TABLE app.torneo             ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.reglamento_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.torneo             FORCE ROW LEVEL SECURITY;
ALTER TABLE app.reglamento_version FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.torneo             FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.reglamento_version FOR ALL TO app_owner USING (true) WITH CHECK (true);

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
