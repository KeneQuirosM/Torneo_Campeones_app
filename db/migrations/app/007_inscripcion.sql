-- 5B · Hito 1 · Inscripciones de equipos. Sin bajas ni retiros (Q-26); sin jugadores ni plantillas (Q-20, Q-31, Q-41); sin escudos.
SET ROLE app_owner;

CREATE TABLE app.inscripcion (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id         uuid NOT NULL REFERENCES app.torneo (id),
  nombre            text NOT NULL,
  abreviatura       text NOT NULL,
  color_principal   text NOT NULL,
  color_secundario  text NOT NULL,
  estado            text NOT NULL DEFAULT 'inscrito' CONSTRAINT inscripcion_estado_5b CHECK (estado = 'inscrito'),   -- 'retirado' reservado por Q-26; se amplía con migración controlada (DROP/ADD CONSTRAINT) sin tocar datos
  version           integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  creado_por        uuid NOT NULL REFERENCES app.usuario (id),
  creado_en         timestamptz NOT NULL DEFAULT now(),
  actualizado_por   uuid REFERENCES app.usuario (id),
  actualizado_en    timestamptz,
  CONSTRAINT inscripcion_torneo_id_uq UNIQUE (torneo_id, id),                     -- destino de claves foráneas compuestas (RT-08)
  CONSTRAINT inscripcion_nombre_formato CHECK (nombre = btrim(nombre) AND char_length(nombre) BETWEEN 2 AND 60 AND nombre !~ '[[:cntrl:]]'),
  CONSTRAINT inscripcion_abreviatura_formato CHECK (abreviatura ~ '^[A-ZÑ0-9]{3,4}$'),
  CONSTRAINT inscripcion_color_principal_formato CHECK (color_principal ~ '^#[0-9A-F]{6}$'),
  CONSTRAINT inscripcion_color_secundario_formato CHECK (color_secundario ~ '^#[0-9A-F]{6}$')
);
CREATE UNIQUE INDEX inscripcion_nombre_uq      ON app.inscripcion (torneo_id, app.normalizar_texto(nombre));
CREATE UNIQUE INDEX inscripcion_abreviatura_uq ON app.inscripcion (torneo_id, app.normalizar_texto(abreviatura));

-- Cupo: se valida bajo bloqueo de la fila del torneo, de modo que la concurrencia no lo sobrepase.
CREATE FUNCTION app.inscripcion_antes_insertar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM app.torneo WHERE id = NEW.torneo_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'torneo_inexistente' USING ERRCODE = 'TC422'; END IF;
  IF (SELECT count(*) FROM app.inscripcion WHERE torneo_id = NEW.torneo_id) >= app.parametro_entero('max_equipos_por_torneo') THEN
    RAISE EXCEPTION 'cupo_equipos_agotado' USING ERRCODE = 'TC409';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER inscripcion_antes_insertar BEFORE INSERT ON app.inscripcion FOR EACH ROW EXECUTE FUNCTION app.inscripcion_antes_insertar();

-- Correcciones: solo mientras no exista calendario generado; control de versión optimista.
CREATE FUNCTION app.inscripcion_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF (NEW.id, NEW.torneo_id, NEW.estado, NEW.creado_por, NEW.creado_en)
     IS DISTINCT FROM (OLD.id, OLD.torneo_id, OLD.estado, OLD.creado_por, OLD.creado_en) THEN
    RAISE EXCEPTION 'columna_inmutable' USING ERRCODE = 'TC403';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
  IF NEW.actualizado_por IS NULL THEN RAISE EXCEPTION 'actualizado_por_obligatorio' USING ERRCODE = 'TC422'; END IF;
  IF app.calendario_generado(OLD.torneo_id) THEN RAISE EXCEPTION 'inscripcion_bloqueada_por_calendario' USING ERRCODE = 'TC409'; END IF;
  NEW.actualizado_en := now();
  RETURN NEW;
END $$;
CREATE TRIGGER inscripcion_antes_actualizar BEFORE UPDATE ON app.inscripcion FOR EACH ROW EXECUTE FUNCTION app.inscripcion_antes_actualizar();
CREATE TRIGGER inscripcion_sin_borrar BEFORE DELETE ON app.inscripcion FOR EACH ROW EXECUTE FUNCTION app.impedir_eliminacion();
CREATE TRIGGER inscripcion_sin_truncar BEFORE TRUNCATE ON app.inscripcion FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_eliminacion();

REVOKE ALL ON app.inscripcion FROM PUBLIC;
ALTER TABLE app.inscripcion ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.inscripcion FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.inscripcion FOR ALL TO app_owner USING (true) WITH CHECK (true);

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
