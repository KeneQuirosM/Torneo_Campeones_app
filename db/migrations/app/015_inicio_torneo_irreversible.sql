-- 5D · RD-REG-02 confirmada: el torneo está iniciado cuando el primer partido del calendario vigente sale de «programado» mediante una
-- transición deportiva válida. El inicio es un HECHO HISTÓRICO IRREVERSIBLE: aunque después se corrija el estado de un partido (o vuelva a
-- «programado»), el torneo no regresa a «no iniciado». Hasta ahora `torneo_iniciado` se DERIVABA del estado actual de los partidos (reversible);
-- esta migración añade el registro inmutable. En 5D ninguna transición es posible (el CHECK de estado y `partido_antes_actualizar` lo impiden):
-- el disparador queda listo para activarse en 5E sin más cambios de esquema (5E amplía el CHECK y la guarda de columnas, no esta tabla).
SET ROLE app_owner;
CREATE TABLE app.inicio_torneo (
  torneo_id    uuid PRIMARY KEY REFERENCES app.torneo (id),          -- un único inicio por torneo
  partido_id   uuid NOT NULL,
  calendario_id uuid NOT NULL,
  estado_nuevo text NOT NULL,
  iniciado_en  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inicio_torneo_partido_fk FOREIGN KEY (torneo_id, partido_id) REFERENCES app.partido (torneo_id, id)
);
CREATE TRIGGER inicio_torneo_solo_anexado BEFORE UPDATE OR DELETE ON app.inicio_torneo FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER inicio_torneo_sin_truncar  BEFORE TRUNCATE ON app.inicio_torneo FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();
REVOKE ALL ON app.inicio_torneo FROM PUBLIC;
ALTER TABLE app.inicio_torneo ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.inicio_torneo FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.inicio_torneo FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- Registra el inicio la primera vez que un partido sale de «programado» (idempotente; nunca se borra ni se revierte).
CREATE FUNCTION app.registrar_inicio_torneo() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.estado = 'programado' AND NEW.estado <> 'programado' THEN
    INSERT INTO app.inicio_torneo (torneo_id, partido_id, calendario_id, estado_nuevo) VALUES (NEW.torneo_id, NEW.id, NEW.calendario_id, NEW.estado)
    ON CONFLICT (torneo_id) DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER partido_registra_inicio AFTER UPDATE OF estado ON app.partido FOR EACH ROW EXECUTE FUNCTION app.registrar_inicio_torneo();

-- torneo_iniciado: verdadero si existe el registro histórico (irreversible) o, además, si algún partido vigente ya no está «programado».
CREATE OR REPLACE FUNCTION app.torneo_iniciado(p_torneo uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.inicio_torneo WHERE torneo_id = p_torneo)
      OR EXISTS (SELECT 1 FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id
                  WHERE p.torneo_id = p_torneo AND c.estado = 'vigente' AND p.estado <> 'programado')
$$;

-- Regenerar solo con todos los partidos «programado» (RD-CAL-07) Y el torneo no iniciado: un inicio pasado no se «deshace» corrigiendo estados.
CREATE OR REPLACE FUNCTION app.consecuencias_regeneracion_5d(p_torneo uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'jornadas_publicadas', (SELECT count(*) FROM app.jornada j JOIN app.calendario c ON c.id = j.calendario_id WHERE c.torneo_id = p_torneo AND c.estado = 'vigente' AND j.estado = 'publicada'),
    'partidos_ajustados',  (SELECT count(*) FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id WHERE c.torneo_id = p_torneo AND c.estado = 'vigente' AND p.version > 1),
    'editores_asignados',  (SELECT count(*) FROM app.asignacion_editor_partido a JOIN app.partido p ON p.id = a.partido_id JOIN app.calendario c ON c.id = p.calendario_id
                             WHERE c.torneo_id = p_torneo AND c.estado = 'vigente' AND a.estado = 'activa'),
    'partidos',            (SELECT count(*) FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id WHERE c.torneo_id = p_torneo AND c.estado = 'vigente'),
    'todos_programados',   NOT app.torneo_iniciado(p_torneo))
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
