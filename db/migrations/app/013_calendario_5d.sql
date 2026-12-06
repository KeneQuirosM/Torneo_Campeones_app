-- 5D · Calendario de liga y jornadas (SOLO desarrollo, datos sintéticos). Contrato: 04-diseno-tecnico.md §20.
-- Migración ADITIVA: no reescribe migraciones históricas. Depende de P-A (012): toda operación deportiva sujeta a RT-14 consume un intento.
--   D4-03  Híbrido acotado: el algoritmo (círculo, sorteo con semilla) vive en TypeScript y corre en el servidor controlado; PostgreSQL
--          NO confía en él: valida permisos, RT-14 y cada propiedad estructural, y persiste TODO o NADA en una transacción.
--   RD-REG-02  «por confirmar»: generar o publicar el calendario NO inicia el torneo. torneo_iniciado() sigue FALLANDO CERRADO (TC501)
--          mientras exista un calendario vigente cuyos partidos aún no salieron de «programado» (zona ambigua).
SET ROLE app_owner;

-- ============ 1. Tablas ============
CREATE TABLE app.calendario (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id               uuid NOT NULL REFERENCES app.torneo (id),
  version                 integer NOT NULL CHECK (version >= 1),
  estado                  text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'archivado')),
  algoritmo               text NOT NULL CHECK (algoritmo = 'circulo-v1'),
  modo_orden              text NOT NULL CHECK (modo_orden IN ('manual', 'sorteo')),
  semilla                 bigint CHECK (semilla BETWEEN 0 AND 4294967295),
  orden                   uuid[] NOT NULL CHECK (cardinality(orden) BETWEEN 2 AND 16),
  vueltas                 smallint NOT NULL CHECK (vueltas IN (1, 2)),
  jornadas                integer NOT NULL CHECK (jornadas BETWEEN 1 AND 62),
  partidos                integer NOT NULL CHECK (partidos BETWEEN 1 AND 240),
  modificado_manualmente  boolean NOT NULL DEFAULT false,
  motivo_regeneracion     text CHECK (motivo_regeneracion IS NULL OR char_length(btrim(motivo_regeneracion)) BETWEEN 1 AND 200),
  creado_por              uuid NOT NULL REFERENCES app.usuario (id),
  creado_en               timestamptz NOT NULL DEFAULT now(),
  archivado_por           uuid REFERENCES app.usuario (id),
  archivado_en            timestamptz,
  CONSTRAINT calendario_torneo_version_uq UNIQUE (torneo_id, version),
  CONSTRAINT calendario_torneo_id_uq UNIQUE (torneo_id, id),
  CONSTRAINT calendario_semilla_coherente CHECK ((modo_orden = 'sorteo') = (semilla IS NOT NULL)),      -- el sorteo siempre consta con su semilla
  CONSTRAINT calendario_archivo_coherente CHECK ((estado = 'archivado') = (archivado_en IS NOT NULL AND archivado_por IS NOT NULL))
);
CREATE UNIQUE INDEX calendario_vigente_uq ON app.calendario (torneo_id) WHERE estado = 'vigente';

CREATE TABLE app.jornada (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id           uuid NOT NULL,
  calendario_id       uuid NOT NULL,
  numero              integer NOT NULL CHECK (numero >= 1),
  vuelta              smallint NOT NULL CHECK (vuelta IN (1, 2)),
  estado              text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'publicada')),
  publicada_en        timestamptz,
  publicada_por       uuid REFERENCES app.usuario (id),
  despublicada_en     timestamptz,
  despublicada_por    uuid REFERENCES app.usuario (id),
  motivo_despublicacion text CHECK (motivo_despublicacion IS NULL OR char_length(btrim(motivo_despublicacion)) BETWEEN 1 AND 200),
  CONSTRAINT jornada_calendario_fk FOREIGN KEY (torneo_id, calendario_id) REFERENCES app.calendario (torneo_id, id),   -- RT-08
  CONSTRAINT jornada_calendario_numero_uq UNIQUE (calendario_id, numero),
  CONSTRAINT jornada_torneo_id_uq UNIQUE (torneo_id, id),
  CONSTRAINT jornada_publicacion_coherente CHECK ((estado = 'publicada') = (publicada_en IS NOT NULL AND publicada_por IS NOT NULL))
);

CREATE TABLE app.partido (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id        uuid NOT NULL,
  calendario_id    uuid NOT NULL,
  jornada_id       uuid NOT NULL,
  vuelta           smallint NOT NULL CHECK (vuelta IN (1, 2)),
  local_id         uuid NOT NULL,
  visitante_id     uuid NOT NULL,
  estado           text NOT NULL DEFAULT 'programado' CONSTRAINT partido_estado_5d CHECK (estado = 'programado'),   -- 5E amplía con migración controlada
  fecha            date,
  hora             time(0) without time zone,
  sede             text CHECK (sede IS NULL OR (sede = btrim(sede) AND char_length(sede) BETWEEN 1 AND 80 AND sede !~ '[[:cntrl:]]')),
  version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  creado_en        timestamptz NOT NULL DEFAULT now(),
  actualizado_en   timestamptz,
  actualizado_por  uuid REFERENCES app.usuario (id),
  CONSTRAINT partido_calendario_fk FOREIGN KEY (torneo_id, calendario_id) REFERENCES app.calendario (torneo_id, id),
  CONSTRAINT partido_jornada_fk    FOREIGN KEY (torneo_id, jornada_id)    REFERENCES app.jornada (torneo_id, id),
  CONSTRAINT partido_local_fk      FOREIGN KEY (torneo_id, local_id)      REFERENCES app.inscripcion (torneo_id, id),   -- RT-08: equipos del mismo torneo
  CONSTRAINT partido_visitante_fk  FOREIGN KEY (torneo_id, visitante_id)  REFERENCES app.inscripcion (torneo_id, id),
  CONSTRAINT partido_torneo_id_uq UNIQUE (torneo_id, id),
  CONSTRAINT partido_equipos_distintos CHECK (local_id <> visitante_id),
  CONSTRAINT partido_hora_con_fecha CHECK (hora IS NULL OR fecha IS NOT NULL)
);
-- Cada pareja se enfrenta una sola vez por vuelta (RD-CAL-01 a) también como defensa de la base ante cualquier escritor.
CREATE UNIQUE INDEX partido_pareja_vuelta_uq ON app.partido (calendario_id, vuelta, LEAST(local_id, visitante_id), GREATEST(local_id, visitante_id));
CREATE INDEX partido_jornada_idx ON app.partido (jornada_id);
CREATE INDEX partido_fecha_idx ON app.partido (calendario_id, fecha, hora) WHERE fecha IS NOT NULL;

CREATE TABLE app.asignacion_editor_partido (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id      uuid NOT NULL,
  partido_id     uuid NOT NULL,
  editor_id      uuid NOT NULL REFERENCES app.usuario (id),
  estado         text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'retirada')),
  desde          timestamptz NOT NULL DEFAULT now(),
  hasta          timestamptz,
  asignado_por   uuid NOT NULL REFERENCES app.usuario (id),
  retirado_por   uuid REFERENCES app.usuario (id),
  motivo_retiro  text CHECK (motivo_retiro IS NULL OR char_length(btrim(motivo_retiro)) BETWEEN 1 AND 200),
  CONSTRAINT asignacion_editor_partido_fk FOREIGN KEY (torneo_id, partido_id) REFERENCES app.partido (torneo_id, id),
  CONSTRAINT asignacion_editor_estado_coherente CHECK (
    (estado = 'activa'   AND hasta IS NULL AND retirado_por IS NULL AND motivo_retiro IS NULL) OR
    (estado = 'retirada' AND hasta IS NOT NULL AND retirado_por IS NOT NULL AND motivo_retiro IS NOT NULL))
);
-- Un único editor vigente por partido (RF-ACC-06): la base lo garantiza también ante reasignaciones simultáneas.
CREATE UNIQUE INDEX asignacion_editor_activa_uq ON app.asignacion_editor_partido (partido_id) WHERE estado = 'activa';
CREATE INDEX asignacion_editor_torneo_idx ON app.asignacion_editor_partido (torneo_id, desde, id);

-- ============ 2. Disparadores: solo anexado con transiciones acotadas ============
CREATE FUNCTION app.calendario_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF (to_jsonb(NEW) - 'estado' - 'archivado_por' - 'archivado_en' - 'modificado_manualmente')
     IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'archivado_por' - 'archivado_en' - 'modificado_manualmente')
     OR OLD.estado = 'archivado'
     OR (NEW.estado <> OLD.estado AND NOT (OLD.estado = 'vigente' AND NEW.estado = 'archivado'))
     OR (NEW.modificado_manualmente = false AND OLD.modificado_manualmente = true) THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER calendario_antes_actualizar BEFORE UPDATE ON app.calendario FOR EACH ROW EXECUTE FUNCTION app.calendario_antes_actualizar();

CREATE FUNCTION app.jornada_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF (to_jsonb(NEW) - 'estado' - 'publicada_en' - 'publicada_por' - 'despublicada_en' - 'despublicada_por' - 'motivo_despublicacion')
     IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'publicada_en' - 'publicada_por' - 'despublicada_en' - 'despublicada_por' - 'motivo_despublicacion')
     OR NEW.estado = OLD.estado
     OR NOT EXISTS (SELECT 1 FROM app.calendario c WHERE c.id = OLD.calendario_id AND c.estado = 'vigente') THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER jornada_antes_actualizar BEFORE UPDATE ON app.jornada FOR EACH ROW EXECUTE FUNCTION app.jornada_antes_actualizar();

-- RD-CAL-06: un equipo juega a lo sumo un partido por jornada (también como defensa de la base).
CREATE FUNCTION app.partido_equipo_unico_en_jornada() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.partido x
              WHERE x.jornada_id = NEW.jornada_id AND x.id <> NEW.id
                AND (x.local_id IN (NEW.local_id, NEW.visitante_id) OR x.visitante_id IN (NEW.local_id, NEW.visitante_id))) THEN
    RAISE EXCEPTION 'equipo_repetido_en_jornada' USING ERRCODE = 'TC409';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER partido_equipo_unico BEFORE INSERT OR UPDATE ON app.partido FOR EACH ROW EXECUTE FUNCTION app.partido_equipo_unico_en_jornada();

CREATE FUNCTION app.partido_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_vuelta smallint;
BEGIN
  IF (NEW.id, NEW.torneo_id, NEW.calendario_id, NEW.estado, NEW.creado_en) IS DISTINCT FROM (OLD.id, OLD.torneo_id, OLD.calendario_id, OLD.estado, OLD.creado_en) THEN
    RAISE EXCEPTION 'columna_inmutable' USING ERRCODE = 'TC403';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.calendario c WHERE c.id = OLD.calendario_id AND c.estado = 'vigente') THEN
    RAISE EXCEPTION 'calendario_archivado' USING ERRCODE = 'TC409';          -- un calendario archivado no se modifica
  END IF;
  IF NEW.version <> OLD.version + 1 THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
  IF NEW.actualizado_por IS NULL THEN RAISE EXCEPTION 'actualizado_por_obligatorio' USING ERRCODE = 'TC422'; END IF;
  SELECT j.vuelta INTO v_vuelta FROM app.jornada j WHERE j.id = NEW.jornada_id AND j.calendario_id = OLD.calendario_id;
  IF v_vuelta IS DISTINCT FROM NEW.vuelta THEN RAISE EXCEPTION 'jornada_otra_vuelta' USING ERRCODE = 'TC409'; END IF;   -- solo dentro de la misma vuelta
  NEW.actualizado_en := now();
  RETURN NEW;
END $$;
CREATE TRIGGER partido_antes_actualizar BEFORE UPDATE ON app.partido FOR EACH ROW EXECUTE FUNCTION app.partido_antes_actualizar();

CREATE FUNCTION app.asignacion_editor_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.estado <> 'activa' OR NEW.estado <> 'retirada'
     OR (to_jsonb(NEW) - 'estado' - 'hasta' - 'retirado_por' - 'motivo_retiro') IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'hasta' - 'retirado_por' - 'motivo_retiro') THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER asignacion_editor_antes_actualizar BEFORE UPDATE ON app.asignacion_editor_partido FOR EACH ROW EXECUTE FUNCTION app.asignacion_editor_antes_actualizar();

CREATE TRIGGER calendario_sin_borrar  BEFORE DELETE   ON app.calendario FOR EACH ROW       EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER calendario_sin_truncar BEFORE TRUNCATE ON app.calendario FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER jornada_sin_borrar     BEFORE DELETE   ON app.jornada    FOR EACH ROW       EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER jornada_sin_truncar    BEFORE TRUNCATE ON app.jornada    FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER partido_sin_borrar     BEFORE DELETE   ON app.partido    FOR EACH ROW       EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER partido_sin_truncar    BEFORE TRUNCATE ON app.partido    FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER asignacion_editor_sin_borrar  BEFORE DELETE   ON app.asignacion_editor_partido FOR EACH ROW       EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER asignacion_editor_sin_truncar BEFORE TRUNCATE ON app.asignacion_editor_partido FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

REVOKE ALL ON app.calendario, app.jornada, app.partido, app.asignacion_editor_partido FROM PUBLIC;
ALTER TABLE app.calendario ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.calendario FORCE ROW LEVEL SECURITY;
ALTER TABLE app.jornada    ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.jornada    FORCE ROW LEVEL SECURITY;
ALTER TABLE app.partido    ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.partido    FORCE ROW LEVEL SECURITY;
ALTER TABLE app.asignacion_editor_partido ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.asignacion_editor_partido FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.calendario FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.jornada    FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.partido    FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.asignacion_editor_partido FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- ============ 3. Catálogo de auditoría de 5D ============
INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('calendario.generado',   '5D', true, 'Calendario generado y confirmado (con orden y semilla)'),
  ('calendario.regenerado', '5D', true, 'Calendario regenerado: el anterior se archiva'),
  ('partido.ajustado',      '5D', true, 'Ajuste manual de un partido programado'),
  ('jornada.publicada',     '5D', true, 'Jornada publicada'),
  ('jornada.despublicada',  '5D', true, 'Jornada despublicada con motivo'),
  ('editor.asignado',       '5D', true, 'Editor asignado o reasignado a un partido'),
  ('editor.desasignado',    '5D', true, 'Editor desasignado de un partido');

-- ============ 4. Guardas centinela (RD-REG-02) ============
-- calendario_generado: definición real (existe un calendario vigente). NO equivale a «torneo iniciado».
CREATE OR REPLACE FUNCTION app.calendario_generado(p_torneo uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.calendario WHERE torneo_id = p_torneo AND estado = 'vigente')
$$;
-- torneo_iniciado: RD-REG-02 sigue «por confirmar». Propuesta mínima (literal de RD-REG-02: «el primer partido sale de programado»):
--   sin calendario vigente → falso; algún partido fuera de «programado» → verdadero; calendario vigente con todos los partidos
--   «programado» → ZONA AMBIGUA: falla cerrado (TC501) hasta que el responsable confirme la definición. En 5D ningún partido puede salir
--   de «programado», por lo que, con calendario, toda operación que dependa de «torneo iniciado» (p. ej. editar el reglamento) queda bloqueada.
CREATE OR REPLACE FUNCTION app.torneo_iniciado(p_torneo uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.calendario WHERE torneo_id = p_torneo AND estado = 'vigente') THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id
              WHERE p.torneo_id = p_torneo AND c.estado = 'vigente' AND p.estado <> 'programado') THEN RETURN true; END IF;
  RAISE EXCEPTION 'contrato_pendiente' USING ERRCODE = 'TC501', DETAIL = 'RD-REG-02 por confirmar: torneo_iniciado con calendario vigente';
END $$;

-- ============ 5. Ayudantes internos ============
CREATE FUNCTION app.error_restriccion_5d(p_restriccion text, p_estado text) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_estado = '23505' THEN
    RAISE EXCEPTION '%', CASE p_restriccion
      WHEN 'calendario_vigente_uq'        THEN 'calendario_existente'
      WHEN 'partido_pareja_vuelta_uq'     THEN 'pareja_repetida'
      WHEN 'asignacion_editor_activa_uq'  THEN 'partido_con_editor'
      ELSE 'conflicto' END USING ERRCODE = 'TC409';
  END IF;
  RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
END $$;

CREATE FUNCTION app.json_partido_5d(p app.partido, p_numero integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', p.id, 'jornada_id', p.jornada_id, 'jornada', p_numero, 'vuelta', p.vuelta,
    'local', (SELECT jsonb_build_object('id', i.id, 'nombre', i.nombre, 'abreviatura', i.abreviatura, 'color_principal', i.color_principal, 'color_secundario', i.color_secundario) FROM app.inscripcion i WHERE i.id = p.local_id),
    'visitante', (SELECT jsonb_build_object('id', i.id, 'nombre', i.nombre, 'abreviatura', i.abreviatura, 'color_principal', i.color_principal, 'color_secundario', i.color_secundario) FROM app.inscripcion i WHERE i.id = p.visitante_id),
    'estado', p.estado, 'fecha', p.fecha, 'hora', to_char(p.hora, 'HH24:MI'), 'sede', p.sede, 'version', p.version,
    'editor', (SELECT jsonb_build_object('usuario_id', u.id, 'correo', u.correo) FROM app.asignacion_editor_partido a JOIN app.usuario u ON u.id = a.editor_id
                WHERE a.partido_id = p.id AND a.estado = 'activa'))
$$;

-- RD-CAL-05: advertencias de programación (no bloquean; requieren confirmación del organizador).
CREATE FUNCTION app.advertencias_partido_5d(p_calendario uuid, p_partido uuid, p_fecha date, p_hora time, p_sede text, p_local uuid, p_visitante uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT COALESCE(jsonb_agg(x ORDER BY x ->> 'tipo', x ->> 'partido_id'), '[]'::jsonb) FROM (
    SELECT jsonb_build_object('tipo', 'equipo_misma_fecha_hora', 'partido_id', o.id) AS x
      FROM app.partido o
     WHERE p_fecha IS NOT NULL AND p_hora IS NOT NULL AND o.calendario_id = p_calendario AND o.id <> p_partido
       AND o.fecha = p_fecha AND o.hora = p_hora
       AND (o.local_id IN (p_local, p_visitante) OR o.visitante_id IN (p_local, p_visitante))
    UNION ALL
    SELECT jsonb_build_object('tipo', 'sede_misma_hora', 'partido_id', o.id)
      FROM app.partido o
     WHERE p_fecha IS NOT NULL AND p_hora IS NOT NULL AND p_sede IS NOT NULL AND o.calendario_id = p_calendario AND o.id <> p_partido
       AND o.fecha = p_fecha AND o.hora = p_hora AND o.sede IS NOT NULL AND app.normalizar_texto(o.sede) = app.normalizar_texto(p_sede)) t
$$;

-- Consecuencias de regenerar (RD-CAL-07): se listan antes de confirmar.
CREATE FUNCTION app.consecuencias_regeneracion_5d(p_torneo uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'jornadas_publicadas', (SELECT count(*) FROM app.jornada j JOIN app.calendario c ON c.id = j.calendario_id WHERE c.torneo_id = p_torneo AND c.estado = 'vigente' AND j.estado = 'publicada'),
    'partidos_ajustados',  (SELECT count(*) FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id WHERE c.torneo_id = p_torneo AND c.estado = 'vigente' AND p.version > 1),
    'editores_asignados',  (SELECT count(*) FROM app.asignacion_editor_partido a JOIN app.partido p ON p.id = a.partido_id JOIN app.calendario c ON c.id = p.calendario_id
                             WHERE c.torneo_id = p_torneo AND c.estado = 'vigente' AND a.estado = 'activa'),
    'partidos',            (SELECT count(*) FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id WHERE c.torneo_id = p_torneo AND c.estado = 'vigente'),
    'todos_programados',   NOT EXISTS (SELECT 1 FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id WHERE c.torneo_id = p_torneo AND c.estado = 'vigente' AND p.estado <> 'programado'))
$$;

CREATE FUNCTION app.json_calendario_5d(c app.calendario) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', c.id, 'version', c.version, 'estado', c.estado, 'algoritmo', c.algoritmo, 'modo_orden', c.modo_orden,
    'semilla', c.semilla, 'orden', to_jsonb(c.orden), 'vueltas', c.vueltas, 'jornadas', c.jornadas, 'partidos', c.partidos,
    'modificado_manualmente', c.modificado_manualmente, 'creado_en', c.creado_en)
$$;

-- ============ 6. Lecturas (autorización de 5B: dueño u organizador del torneo; previsualizar y consultar no se restringen por RT-14) ============
-- Contexto para generar o previsualizar: equipos (orden canónico por id), calendario vigente, consecuencias y conflicto RT-14 del actor.
CREATE FUNCTION app.contexto_calendario(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; t app.torneo; c app.calendario; v_conf uuid[];
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid;
  SELECT * INTO t FROM app.torneo WHERE id = p_torneo;
  SELECT * INTO c FROM app.calendario WHERE torneo_id = p_torneo AND estado = 'vigente';
  v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  RETURN jsonb_build_object('ok', true,
    'torneo', jsonb_build_object('id', t.id, 'nombre', t.nombre, 'vueltas', t.vueltas, 'estado', t.estado),
    'equipos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'nombre', i.nombre, 'abreviatura', i.abreviatura,
                          'color_principal', i.color_principal, 'color_secundario', i.color_secundario) ORDER BY i.id) FROM app.inscripcion i WHERE i.torneo_id = p_torneo), '[]'::jsonb),
    'minimo_equipos', 2, 'maximo_equipos', 16,
    'calendario', CASE WHEN c.id IS NOT NULL THEN app.json_calendario_5d(c) END,
    'consecuencias', CASE WHEN c.id IS NOT NULL THEN app.consecuencias_regeneracion_5d(p_torneo) END,
    'conflicto', jsonb_build_object('equipos', to_jsonb(v_conf), 'puede_ejecutar', cardinality(v_conf) = 0),
    'rol_efectivo', a ->> 'rol');
END $$;

CREATE FUNCTION app.obtener_calendario(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; c app.calendario; v_conf uuid[]; v_jornadas jsonb; v_sin integer; v_total integer;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid;
  SELECT * INTO c FROM app.calendario WHERE torneo_id = p_torneo AND estado = 'vigente';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'calendario', NULL, 'jornadas', '[]'::jsonb, 'sin_editor', 0, 'partidos', 0, 'rol_efectivo', a ->> 'rol');
  END IF;
  v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', j.id, 'numero', j.numero, 'vuelta', j.vuelta, 'estado', j.estado, 'publicada_en', j.publicada_en,
           'partidos', (SELECT COALESCE(jsonb_agg(app.json_partido_5d(p, j.numero) ORDER BY p.fecha NULLS LAST, p.hora NULLS LAST, p.id), '[]'::jsonb)
                          FROM app.partido p WHERE p.jornada_id = j.id)) ORDER BY j.numero), '[]'::jsonb)
    INTO v_jornadas FROM app.jornada j WHERE j.calendario_id = c.id;
  SELECT count(*), count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM app.asignacion_editor_partido e WHERE e.partido_id = p.id AND e.estado = 'activa'))
    INTO v_total, v_sin FROM app.partido p WHERE p.calendario_id = c.id;
  RETURN jsonb_build_object('ok', true, 'calendario', app.json_calendario_5d(c), 'jornadas', v_jornadas, 'partidos', v_total,
    'sin_editor', v_sin,                                                             -- Q-10 (A): indicador en el panel
    'consecuencias', app.consecuencias_regeneracion_5d(p_torneo),
    'conflicto', jsonb_build_object('equipos', to_jsonb(v_conf), 'puede_ejecutar', cardinality(v_conf) = 0),
    'rol_efectivo', a ->> 'rol');
END $$;

-- Editores del torneo (para asignar): rol de editor vigente en rol_torneo.
CREATE FUNCTION app.listar_editores_torneo(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('usuario_id', u.id, 'correo', u.correo) ORDER BY u.correo)
      FROM app.rol_torneo r JOIN app.usuario u ON u.id = r.usuario_id
     WHERE r.torneo_id = p_torneo AND r.rol = 'editor' AND r.estado = 'activa' AND u.estado = 'activo'), '[]'::jsonb));
END $$;

-- Vista previa de un ajuste: advertencias y si el actor podrá ejecutarlo (RT-14). No persiste nada.
CREATE FUNCTION app.previsualizar_ajuste(p_torneo uuid, p_partido uuid, p_cambios jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; pa app.partido; v_fecha date; v_hora time; v_sede text; v_conf uuid[];
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid;
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo;
  IF NOT FOUND THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  IF p_cambios IS NULL OR jsonb_typeof(p_cambios) <> 'object' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  v_fecha := CASE WHEN p_cambios ? 'fecha' THEN NULLIF(p_cambios ->> 'fecha', '')::date ELSE pa.fecha END;
  v_hora  := CASE WHEN p_cambios ? 'hora'  THEN NULLIF(p_cambios ->> 'hora', '')::time  ELSE pa.hora END;
  v_sede  := CASE WHEN p_cambios ? 'sede'  THEN NULLIF(btrim(p_cambios ->> 'sede'), '') ELSE pa.sede END;
  v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  RETURN jsonb_build_object('ok', true,
    'advertencias', app.advertencias_partido_5d(pa.calendario_id, pa.id, v_fecha, v_hora, v_sede, pa.local_id, pa.visitante_id),
    'puede_ejecutar', NOT (v_conf && ARRAY[pa.local_id, pa.visitante_id]));
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN
  RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
END $$;

-- Validación estructural pura (sin tablas temporales): RD-CAL-01, RD-CAL-02. La base no confía en el cálculo del servidor de aplicación.
CREATE FUNCTION app.estructura_calendario_valida_5d(p_partidos jsonb, p_orden uuid[], p_n integer, p_vueltas integer) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_porvuelta integer := CASE WHEN p_n % 2 = 0 THEN p_n - 1 ELSE p_n END; v_jornadas integer; v_total integer; v_distintas integer;
BEGIN
  v_jornadas := v_porvuelta * p_vueltas;
  v_total := (p_n * (p_n - 1) / 2) * p_vueltas;
  RETURN
    (SELECT count(*) FROM jsonb_to_recordset(p_partidos) AS f(jornada integer, vuelta integer, local uuid, visitante uuid)) = v_total
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_partidos) AS f(jornada integer, vuelta integer, local uuid, visitante uuid)
                     WHERE f.jornada IS NULL OR f.vuelta IS NULL OR f.local IS NULL OR f.visitante IS NULL OR f.local = f.visitante
                        OR f.jornada NOT BETWEEN 1 AND v_jornadas OR f.vuelta NOT BETWEEN 1 AND p_vueltas
                        OR ((f.jornada - 1) / v_porvuelta) + 1 <> f.vuelta
                        OR NOT (f.local = ANY (p_orden)) OR NOT (f.visitante = ANY (p_orden)))
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_partidos) AS f(jornada integer, vuelta integer, local uuid, visitante uuid)
                     GROUP BY f.vuelta, LEAST(f.local, f.visitante), GREATEST(f.local, f.visitante) HAVING count(*) <> 1)
    AND (SELECT count(*) FROM (SELECT 1 FROM jsonb_to_recordset(p_partidos) AS f(jornada integer, vuelta integer, local uuid, visitante uuid)
                                GROUP BY f.vuelta, LEAST(f.local, f.visitante), GREATEST(f.local, f.visitante)) q) = v_total
    AND NOT EXISTS (SELECT 1 FROM (SELECT f.jornada, v.e FROM jsonb_to_recordset(p_partidos) AS f(jornada integer, vuelta integer, local uuid, visitante uuid),
                                    LATERAL (VALUES (f.local), (f.visitante)) AS v(e)) q GROUP BY q.jornada, q.e HAVING count(*) > 1)
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_partidos) AS f(jornada integer, vuelta integer, local uuid, visitante uuid) GROUP BY f.jornada HAVING count(*) <> p_n / 2)
    AND (p_vueltas <> 2 OR NOT EXISTS (
          SELECT 1 FROM jsonb_to_recordset(p_partidos) AS f1(jornada integer, vuelta integer, local uuid, visitante uuid) WHERE f1.vuelta = 1 AND NOT EXISTS (
            SELECT 1 FROM jsonb_to_recordset(p_partidos) AS f2(jornada integer, vuelta integer, local uuid, visitante uuid)
             WHERE f2.vuelta = 2 AND f2.local = f1.visitante AND f2.visitante = f1.local AND f2.jornada = f1.jornada + v_porvuelta)));
END $$;

-- ============ 7. Confirmar y regenerar (P-A + RT-14 sobre TODOS los equipos; el cálculo viene del servidor y se REVALIDA aquí) ============
CREATE FUNCTION app.confirmar_calendario(p_intento uuid, p_torneo uuid, p_regenerar boolean, p_modo text, p_semilla bigint, p_orden uuid[],
                                         p_algoritmo text, p_vueltas integer, p_partidos jsonb, p_acepta boolean, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; t app.torneo; v_ant app.calendario; v_nuevo app.calendario;
        v_n integer; v_porvuelta integer; v_jornadas integer; v_total integer; v_motivo text := btrim(p_motivo); v_cons jsonb;
        v_estado text; v_cn text; v_huella text;
BEGIN
  a := app.autorizar_5d(p_intento, CASE WHEN p_regenerar THEN 'calendario.regenerar' ELSE 'calendario.confirmar' END, p_torneo, NULL);   -- RT-14 sobre todos los equipos
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  PERFORM 1 FROM app.torneo WHERE id = p_torneo FOR UPDATE;                         -- serializa generaciones y ajustes del mismo torneo
  SELECT * INTO t FROM app.torneo WHERE id = p_torneo;
  IF p_regenerar IS NULL OR p_modo IS NULL OR p_modo NOT IN ('manual', 'sorteo') OR p_algoritmo IS DISTINCT FROM 'circulo-v1'
     OR p_vueltas IS DISTINCT FROM t.vueltas::integer OR p_orden IS NULL OR p_partidos IS NULL OR jsonb_typeof(p_partidos) <> 'array'
     OR jsonb_array_length(p_partidos) NOT BETWEEN 1 AND 240 OR (p_modo = 'sorteo') <> (p_semilla IS NOT NULL)
     OR (p_semilla IS NOT NULL AND p_semilla NOT BETWEEN 0 AND 4294967295)
     OR (p_regenerar AND (v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 1 AND 200 OR v_motivo ~ '[[:cntrl:]]'))
     OR (NOT p_regenerar AND p_motivo IS NOT NULL)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_partidos) e WHERE jsonb_typeof(e) <> 'object'
                  OR EXISTS (SELECT 1 FROM jsonb_object_keys(e) k WHERE k NOT IN ('jornada', 'vuelta', 'local', 'visitante'))) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  -- Los equipos son EXACTAMENTE los inscritos del torneo (2…16), sin repetidos, en el orden indicado.
  SELECT count(*) INTO v_n FROM app.inscripcion WHERE torneo_id = p_torneo;
  IF v_n NOT BETWEEN 2 AND 16 THEN RAISE EXCEPTION 'cantidad_equipos_invalida' USING ERRCODE = 'TC409'; END IF;
  IF cardinality(p_orden) <> v_n OR (SELECT count(DISTINCT x) FROM unnest(p_orden) x) <> v_n
     OR EXISTS (SELECT 1 FROM unnest(p_orden) x WHERE NOT EXISTS (SELECT 1 FROM app.inscripcion i WHERE i.id = x AND i.torneo_id = p_torneo)) THEN
    RAISE EXCEPTION 'equipos_no_coinciden' USING ERRCODE = 'TC409';
  END IF;
  SELECT * INTO v_ant FROM app.calendario WHERE torneo_id = p_torneo AND estado = 'vigente';
  IF NOT p_regenerar AND FOUND THEN RAISE EXCEPTION 'calendario_existente' USING ERRCODE = 'TC409'; END IF;
  IF p_regenerar THEN
    IF NOT FOUND THEN RAISE EXCEPTION 'sin_calendario' USING ERRCODE = 'TC409'; END IF;
    v_cons := app.consecuencias_regeneracion_5d(p_torneo);
    IF NOT (v_cons ->> 'todos_programados')::boolean THEN RAISE EXCEPTION 'regeneracion_bloqueada' USING ERRCODE = 'TC409'; END IF;   -- RD-CAL-07
    IF ((v_cons ->> 'jornadas_publicadas')::int + (v_cons ->> 'partidos_ajustados')::int + (v_cons ->> 'editores_asignados')::int) > 0
       AND p_acepta IS NOT TRUE THEN
      RAISE EXCEPTION 'consecuencias_sin_aceptar' USING ERRCODE = 'TC409';
    END IF;
  END IF;
  -- Validación estructural independiente del cálculo (RD-CAL-01, RD-CAL-02): la base no confía en el servidor de aplicación.
  v_porvuelta := CASE WHEN v_n % 2 = 0 THEN v_n - 1 ELSE v_n END;
  v_jornadas := v_porvuelta * p_vueltas;
  v_total := (v_n * (v_n - 1) / 2) * p_vueltas;
  IF NOT app.estructura_calendario_valida_5d(p_partidos, p_orden, v_n, p_vueltas) THEN
    RAISE EXCEPTION 'calendario_invalido' USING ERRCODE = 'TC422';
  END IF;
  IF v_ant.id IS NOT NULL THEN
    UPDATE app.calendario SET estado = 'archivado', archivado_por = v_uid, archivado_en = now() WHERE id = v_ant.id;
  END IF;
  INSERT INTO app.calendario (torneo_id, version, algoritmo, modo_orden, semilla, orden, vueltas, jornadas, partidos, motivo_regeneracion, creado_por)
  VALUES (p_torneo, COALESCE(v_ant.version, 0) + 1, p_algoritmo, p_modo, p_semilla, p_orden, p_vueltas, v_jornadas, v_total, v_motivo, v_uid)
  RETURNING * INTO v_nuevo;
  INSERT INTO app.jornada (torneo_id, calendario_id, numero, vuelta)
  SELECT p_torneo, v_nuevo.id, g, ((g - 1) / v_porvuelta) + 1 FROM generate_series(1, v_jornadas) g;
  INSERT INTO app.partido (torneo_id, calendario_id, jornada_id, vuelta, local_id, visitante_id)
  SELECT p_torneo, v_nuevo.id, j.id, f.vuelta, f.local, f.visitante FROM jsonb_to_recordset(p_partidos) AS f(jornada integer, vuelta integer, local uuid, visitante uuid) JOIN app.jornada j ON j.calendario_id = v_nuevo.id AND j.numero = f.jornada;
  v_huella := encode(sha256(convert_to(p_partidos::text, 'UTF8')), 'hex');
  PERFORM app.registrar_auditoria(CASE WHEN p_regenerar THEN 'calendario.regenerado' ELSE 'calendario.generado' END, v_uid, v_rol, 'calendario', v_nuevo.id, p_torneo,
    CASE WHEN p_regenerar THEN jsonb_build_object('calendario_anterior', v_ant.id, 'version_anterior', v_ant.version, 'consecuencias', v_cons) END,
    jsonb_build_object('version', v_nuevo.version, 'algoritmo', p_algoritmo, 'modo_orden', p_modo, 'semilla', p_semilla, 'orden', to_jsonb(p_orden),
                       'vueltas', p_vueltas, 'jornadas', v_jornadas, 'partidos', v_total, 'huella', v_huella),
    v_motivo, 'api', v_sid);
  PERFORM app.registrar_ejecucion(p_intento);
  RETURN jsonb_build_object('ok', true, 'calendario', app.json_calendario_5d(v_nuevo), 'huella', v_huella);
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cn = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5d(v_cn, v_estado);
END $$;

-- ============ 8. Ajustes manuales (RD-CAL-06): solo partidos programados; auditados; RT-14 sobre los equipos del partido ============
CREATE FUNCTION app.ajustar_partido(p_intento uuid, p_torneo uuid, p_partido uuid, p_version integer, p_cambios jsonb, p_confirma boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; pa app.partido; pn app.partido; v_antes jsonb; v_jor app.jornada; v_numero integer;
        v_fecha date; v_hora time; v_sede text; v_local uuid; v_visit uuid; v_adv jsonb; v_estructural boolean := false; v_estado text; v_cn text;
BEGIN
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo;
  a := app.autorizar_5d(p_intento, 'partido.ajustar', p_torneo, CASE WHEN FOUND THEN ARRAY[pa.local_id, pa.visitante_id] ELSE NULL END);
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  PERFORM 1 FROM app.torneo WHERE id = p_torneo FOR UPDATE;
  IF p_version IS NULL OR p_cambios IS NULL OR jsonb_typeof(p_cambios) <> 'object' OR p_cambios = '{}'::jsonb OR p_confirma IS NULL
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_cambios) k WHERE k NOT IN ('jornada', 'fecha', 'hora', 'sede', 'intercambiar_localia')) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  IF pa.version <> p_version THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
  IF pa.estado <> 'programado' THEN RAISE EXCEPTION 'partido_no_programado' USING ERRCODE = 'TC409'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.calendario c WHERE c.id = pa.calendario_id AND c.estado = 'vigente') THEN RAISE EXCEPTION 'calendario_archivado' USING ERRCODE = 'TC409'; END IF;
  v_antes := app.json_partido_5d(pa, (SELECT numero FROM app.jornada WHERE id = pa.jornada_id));
  -- Valores nuevos (las claves ausentes no cambian; null limpia fecha, hora o sede → «Por definir»).
  v_fecha := CASE WHEN p_cambios ? 'fecha' THEN NULLIF(p_cambios ->> 'fecha', '')::date ELSE pa.fecha END;
  v_hora  := CASE WHEN p_cambios ? 'hora'  THEN NULLIF(p_cambios ->> 'hora', '')::time  ELSE pa.hora END;
  v_sede  := CASE WHEN p_cambios ? 'sede'  THEN NULLIF(btrim(p_cambios ->> 'sede'), '') ELSE pa.sede END;
  IF (p_cambios ? 'hora' AND p_cambios ->> 'hora' IS NOT NULL AND p_cambios ->> 'hora' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
     OR (p_cambios ? 'fecha' AND p_cambios ->> 'fecha' IS NOT NULL AND p_cambios ->> 'fecha' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
     OR (p_cambios ? 'jornada' AND (jsonb_typeof(p_cambios -> 'jornada') <> 'number' OR p_cambios ->> 'jornada' !~ '^[0-9]{1,3}$'))
     OR (p_cambios ? 'intercambiar_localia' AND jsonb_typeof(p_cambios -> 'intercambiar_localia') <> 'boolean')
     OR (p_cambios ? 'sede' AND p_cambios ->> 'sede' IS NOT NULL AND jsonb_typeof(p_cambios -> 'sede') <> 'string')
     OR (v_fecha IS NOT NULL AND v_fecha NOT BETWEEN DATE '2000-01-01' AND DATE '2100-12-31') THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  v_local := pa.local_id; v_visit := pa.visitante_id;
  IF COALESCE((p_cambios ->> 'intercambiar_localia')::boolean, false) THEN v_local := pa.visitante_id; v_visit := pa.local_id; v_estructural := true; END IF;
  SELECT * INTO v_jor FROM app.jornada WHERE id = pa.jornada_id;
  IF p_cambios ? 'jornada' AND (p_cambios ->> 'jornada')::integer <> v_jor.numero THEN
    SELECT * INTO v_jor FROM app.jornada WHERE calendario_id = pa.calendario_id AND numero = (p_cambios ->> 'jornada')::integer;
    IF NOT FOUND THEN RAISE EXCEPTION 'jornada_inexistente' USING ERRCODE = 'TC409'; END IF;
    v_estructural := true;
  END IF;
  v_numero := v_jor.numero;
  v_adv := app.advertencias_partido_5d(pa.calendario_id, pa.id, v_fecha, v_hora, v_sede, v_local, v_visit);
  IF jsonb_array_length(v_adv) > 0 AND NOT p_confirma THEN RAISE EXCEPTION 'advertencias_sin_confirmar' USING ERRCODE = 'TC409'; END IF;
  UPDATE app.partido SET jornada_id = v_jor.id, vuelta = v_jor.vuelta, local_id = v_local, visitante_id = v_visit, fecha = v_fecha, hora = v_hora, sede = v_sede,
         version = pa.version + 1, actualizado_por = v_uid WHERE id = pa.id RETURNING * INTO pn;
  IF v_estructural THEN UPDATE app.calendario SET modificado_manualmente = true WHERE id = pa.calendario_id AND NOT modificado_manualmente; END IF;
  PERFORM app.registrar_auditoria('partido.ajustado', v_uid, v_rol, 'partido', pn.id, p_torneo, v_antes,
    app.json_partido_5d(pn, v_numero) || jsonb_build_object('advertencias_confirmadas', jsonb_array_length(v_adv)), NULL, 'api', v_sid);
  PERFORM app.registrar_ejecucion(p_intento);
  RETURN jsonb_build_object('ok', true, 'partido', app.json_partido_5d(pn, v_numero), 'advertencias', v_adv);
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation OR invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cn = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5d(v_cn, v_estado);
END $$;

-- ============ 9. Publicación por jornada (RD-CAL-08). No se restringe por RT-14 (A-8): usa la denegación-valor de 5B ============
CREATE FUNCTION app.publicar_jornada(p_jornada uuid, p_publicar boolean, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; j app.jornada; v_motivo text := btrim(p_motivo); v_uid uuid; v_rol text; v_sid uuid; jn app.jornada;
BEGIN
  SELECT * INTO j FROM app.jornada WHERE id = p_jornada;
  a := app.autorizar_5b(j.torneo_id);                        -- jornada inexistente = torneo NULL = misma denegación genérica
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF p_publicar IS NULL OR (NOT p_publicar AND (v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 1 AND 200 OR v_motivo ~ '[[:cntrl:]]'))
     OR (p_publicar AND p_motivo IS NOT NULL) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  PERFORM 1 FROM app.torneo WHERE id = j.torneo_id FOR UPDATE;
  SELECT * INTO j FROM app.jornada WHERE id = p_jornada FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM app.calendario c WHERE c.id = j.calendario_id AND c.estado = 'vigente') THEN RAISE EXCEPTION 'calendario_archivado' USING ERRCODE = 'TC409'; END IF;
  IF (j.estado = 'publicada') = p_publicar THEN RAISE EXCEPTION 'estado_sin_cambio' USING ERRCODE = 'TC409'; END IF;
  IF p_publicar THEN
    UPDATE app.jornada SET estado = 'publicada', publicada_en = now(), publicada_por = v_uid, despublicada_en = NULL, despublicada_por = NULL, motivo_despublicacion = NULL
     WHERE id = p_jornada RETURNING * INTO jn;
  ELSE
    UPDATE app.jornada SET estado = 'borrador', publicada_en = NULL, publicada_por = NULL, despublicada_en = now(), despublicada_por = v_uid, motivo_despublicacion = v_motivo
     WHERE id = p_jornada RETURNING * INTO jn;
  END IF;
  PERFORM app.registrar_auditoria(CASE WHEN p_publicar THEN 'jornada.publicada' ELSE 'jornada.despublicada' END, v_uid, v_rol, 'jornada', jn.id, jn.torneo_id,
    jsonb_build_object('estado', j.estado), jsonb_build_object('estado', jn.estado, 'numero', jn.numero), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'jornada', jsonb_build_object('id', jn.id, 'numero', jn.numero, 'estado', jn.estado, 'publicada_en', jn.publicada_en));
END $$;

-- ============ 10. Asignación de editores (RF-ACC-06): P-A + RT-14 sobre los equipos del partido ============
CREATE FUNCTION app.asignar_editor(p_intento uuid, p_torneo uuid, p_partido uuid, p_editor uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; pa app.partido; v_prev uuid; v_id uuid; v_estado text; v_cn text;
BEGIN
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo;
  a := app.autorizar_5d(p_intento, 'editor.asignar', p_torneo, CASE WHEN FOUND THEN ARRAY[pa.local_id, pa.visitante_id] ELSE NULL END);
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF p_editor IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  PERFORM 1 FROM app.torneo WHERE id = p_torneo FOR UPDATE;
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.calendario c WHERE c.id = pa.calendario_id AND c.estado = 'vigente') THEN RAISE EXCEPTION 'calendario_archivado' USING ERRCODE = 'TC409'; END IF;
  IF p_editor = v_uid THEN RAISE EXCEPTION 'autoasignacion_no_permitida' USING ERRCODE = 'TC409'; END IF;                    -- el actor no se asigna a sí mismo
  IF NOT EXISTS (SELECT 1 FROM app.rol_torneo r JOIN app.usuario u ON u.id = r.usuario_id
                  WHERE r.torneo_id = p_torneo AND r.usuario_id = p_editor AND r.rol = 'editor' AND r.estado = 'activa' AND u.estado = 'activo') THEN
    RAISE EXCEPTION 'editor_invalido' USING ERRCODE = 'TC409';                                                              -- debe ser editor vigente de ESTE torneo
  END IF;
  IF EXISTS (SELECT 1 FROM app.rol_torneo r WHERE r.torneo_id = p_torneo AND r.usuario_id = p_editor AND r.rol = 'delegado'
                AND r.inscripcion_id IN (pa.local_id, pa.visitante_id)) THEN
    RAISE EXCEPTION 'editor_con_conflicto' USING ERRCODE = 'TC409';                                                         -- RT-05: no es delegado de un equipo del partido
  END IF;
  SELECT editor_id INTO v_prev FROM app.asignacion_editor_partido WHERE partido_id = p_partido AND estado = 'activa' FOR UPDATE;
  IF v_prev = p_editor THEN RAISE EXCEPTION 'sin_cambios' USING ERRCODE = 'TC409'; END IF;
  IF v_prev IS NOT NULL THEN                                                                                                -- reasignación atómica: sin ventana con dos editores
    UPDATE app.asignacion_editor_partido SET estado = 'retirada', hasta = now(), retirado_por = v_uid, motivo_retiro = 'reasignación'
     WHERE partido_id = p_partido AND estado = 'activa';
  END IF;
  INSERT INTO app.asignacion_editor_partido (torneo_id, partido_id, editor_id, asignado_por) VALUES (p_torneo, p_partido, p_editor, v_uid) RETURNING id INTO v_id;
  PERFORM app.registrar_auditoria('editor.asignado', v_uid, v_rol, 'partido', p_partido, p_torneo,
    CASE WHEN v_prev IS NOT NULL THEN jsonb_build_object('editor_id', v_prev) END, jsonb_build_object('editor_id', p_editor, 'asignacion_id', v_id), NULL, 'api', v_sid);
  PERFORM app.registrar_ejecucion(p_intento);
  RETURN jsonb_build_object('ok', true, 'asignacion', jsonb_build_object('id', v_id, 'partido_id', p_partido, 'editor_id', p_editor, 'reasignada', v_prev IS NOT NULL));
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cn = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5d(v_cn, v_estado);
END $$;

CREATE FUNCTION app.quitar_editor(p_intento uuid, p_torneo uuid, p_partido uuid, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; pa app.partido; v_prev uuid; v_motivo text := btrim(p_motivo);
BEGIN
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo;
  a := app.autorizar_5d(p_intento, 'editor.quitar', p_torneo, CASE WHEN FOUND THEN ARRAY[pa.local_id, pa.visitante_id] ELSE NULL END);
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  IF v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 1 AND 200 OR v_motivo ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  PERFORM 1 FROM app.torneo WHERE id = p_torneo FOR UPDATE;
  SELECT editor_id INTO v_prev FROM app.asignacion_editor_partido a2 WHERE a2.partido_id = p_partido AND a2.torneo_id = p_torneo AND a2.estado = 'activa' FOR UPDATE;
  IF v_prev IS NULL THEN RAISE EXCEPTION 'sin_cambios' USING ERRCODE = 'TC409'; END IF;
  UPDATE app.asignacion_editor_partido SET estado = 'retirada', hasta = now(), retirado_por = v_uid, motivo_retiro = v_motivo WHERE partido_id = p_partido AND estado = 'activa';
  PERFORM app.registrar_auditoria('editor.desasignado', v_uid, v_rol, 'partido', p_partido, p_torneo, jsonb_build_object('editor_id', v_prev), NULL, v_motivo, 'api', v_sid);
  PERFORM app.registrar_ejecucion(p_intento);
  RETURN jsonb_build_object('ok', true);
END $$;

-- ============ 11. Lista blanca de EXECUTE (actualizada explícitamente) ============
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.contexto_calendario(uuid), app.obtener_calendario(uuid), app.listar_editores_torneo(uuid), app.previsualizar_ajuste(uuid, uuid, jsonb),
  app.confirmar_calendario(uuid, uuid, boolean, text, bigint, uuid[], text, integer, jsonb, boolean, text),
  app.ajustar_partido(uuid, uuid, uuid, integer, jsonb, boolean), app.publicar_jornada(uuid, boolean, text),
  app.asignar_editor(uuid, uuid, uuid, uuid), app.quitar_editor(uuid, uuid, uuid, text)
  TO authenticated;
