-- 5E-2 · Jugadores, plantillas y eventos deportivos EN LÍNEA (interno: sin vistas públicas, sin goleadores ni tarjetas públicos). Solo desarrollo, datos sintéticos.
-- Migración ADITIVA (017). No modifica migraciones históricas; los cambios sobre objetos de 5E-1 se hacen con CREATE OR REPLACE dentro de esta migración.
-- Datos de jugador (RD-JUG-01, B1): nombre y apellidos (internos), dorsal opcional, posición opcional e indicador «es menor» (sí/no; información INTERNA,
-- no es una autorización de publicación: PRV-02…PRV-06 siguen condicionados). Sin documento, correo, teléfono, dirección, foto ni fecha de nacimiento.
-- Auditoría, historial e idempotencia guardan SOLO identificadores y estados: nunca nombres (T-04).
-- Autorización definitiva SIEMPRE en PostgreSQL: SECURITY DEFINER, search_path = pg_catalog, RLS forzado, lista blanca de EXECUTE, P-A para toda operación.
SET ROLE app_owner;

-- ============ 1. Operaciones con intento previo (P-A) ============
-- La tabla conserva su nombre histórico; el catálogo incluye también operaciones que P-A registra aunque RT-14 no las restrinja (jugador.alta/editar/baja).
INSERT INTO app.operacion_sujeta_rt14 (operacion, descripcion) VALUES
  ('jugador.alta',     'Alta de un jugador en la plantilla de un equipo (P-A; RT-14 no la restringe)'),
  ('jugador.editar',   'Edición de un jugador (P-A; RT-14 no la restringe)'),
  ('jugador.baja',     'Baja lógica de un jugador, sin pérdida de historial (P-A; RT-14 no la restringe)'),
  ('jugador.verificar','Resolución de un posible duplicado: homónimo o misma persona (RT-14 por efecto sobre los equipos de ambos registros)');

-- ============ 2. Jugadores por inscripción ============
CREATE FUNCTION app.nombre_normalizado_jugador(p_nombre text, p_apellidos text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  -- Mayúsculas/minúsculas, tildes, espacios y signos (RD-JUG-02): «José  Pérez-Mora.» ≡ «jose perezmora».
  SELECT btrim(regexp_replace(app.normalizar_texto(regexp_replace(p_nombre || ' ' || p_apellidos, '[^[:alnum:][:space:]]', '', 'g')), '\s+', ' ', 'g'))
$$;

CREATE TABLE app.jugador (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id          uuid NOT NULL,
  inscripcion_id     uuid NOT NULL,
  nombre             text NOT NULL CONSTRAINT jugador_nombre_formato CHECK (nombre = btrim(nombre) AND char_length(nombre) BETWEEN 1 AND 60 AND nombre !~ '[[:cntrl:]]'),
  apellidos          text NOT NULL CONSTRAINT jugador_apellidos_formato CHECK (apellidos = btrim(apellidos) AND char_length(apellidos) BETWEEN 1 AND 80 AND apellidos !~ '[[:cntrl:]]'),
  nombre_normalizado text NOT NULL CHECK (nombre_normalizado <> ''),
  dorsal             smallint CONSTRAINT jugador_dorsal_rango CHECK (dorsal BETWEEN 0 AND 99),
  posicion           text CONSTRAINT jugador_posicion_valida CHECK (posicion IN ('portero', 'defensa', 'mediocampista', 'delantero')),
  es_menor           boolean NOT NULL,
  estado             text NOT NULL CONSTRAINT jugador_estado_valido CHECK (estado IN ('activo', 'pendiente_verificacion', 'baja', 'rechazado')),
  homonimo_aprobado  boolean NOT NULL DEFAULT false,
  version            integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  creado_por         uuid NOT NULL REFERENCES app.usuario (id),
  creado_en          timestamptz NOT NULL DEFAULT now(),
  actualizado_por    uuid REFERENCES app.usuario (id),
  actualizado_en     timestamptz,
  CONSTRAINT jugador_inscripcion_fk FOREIGN KEY (torneo_id, inscripcion_id) REFERENCES app.inscripcion (torneo_id, id),   -- aislamiento por torneo
  CONSTRAINT jugador_torneo_id_uq UNIQUE (torneo_id, id),
  CONSTRAINT jugador_torneo_inscripcion_id_uq UNIQUE (torneo_id, inscripcion_id, id)                                       -- destino de los eventos (RD-EVT-03)
);
-- RD-JUG-03: dorsal único por equipo mientras el jugador ocupa plaza (activo o pendiente).
CREATE UNIQUE INDEX jugador_dorsal_uq ON app.jugador (inscripcion_id, dorsal) WHERE dorsal IS NOT NULL AND estado IN ('activo', 'pendiente_verificacion');
-- RD-JUG-08: la base impide dos activos sin decisión con la misma identidad normalizada en el torneo; solo un homónimo aprobado por el organizador queda exento.
CREATE UNIQUE INDEX jugador_identidad_uq ON app.jugador (torneo_id, nombre_normalizado) WHERE estado = 'activo' AND NOT homonimo_aprobado;
CREATE INDEX jugador_torneo_nombre_idx ON app.jugador (torneo_id, nombre_normalizado);

-- Coincidencias de nombre normalizado: un registro pendiente frente a cada registro previo del torneo. Se resuelven una sola vez.
CREATE TABLE app.coincidencia_jugador (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  torneo_id     uuid NOT NULL,
  jugador_id    uuid NOT NULL,
  otro_id       uuid NOT NULL,
  estado        text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'homonimo', 'misma_persona')),
  resuelta_por  uuid REFERENCES app.usuario (id),
  resuelta_en   timestamptz,
  creada_en     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coincidencia_distintos CHECK (jugador_id <> otro_id),
  CONSTRAINT coincidencia_par_uq UNIQUE (jugador_id, otro_id),
  CONSTRAINT coincidencia_jugador_fk FOREIGN KEY (torneo_id, jugador_id) REFERENCES app.jugador (torneo_id, id),
  CONSTRAINT coincidencia_otro_fk    FOREIGN KEY (torneo_id, otro_id)    REFERENCES app.jugador (torneo_id, id),
  CONSTRAINT coincidencia_resolucion CHECK ((estado = 'abierta') = (resuelta_por IS NULL AND resuelta_en IS NULL))
);
CREATE INDEX coincidencia_abierta_idx ON app.coincidencia_jugador (torneo_id, jugador_id) WHERE estado = 'abierta';
-- Solo se puede resolver una coincidencia abierta; nada más cambia y no se borra.
CREATE FUNCTION app.coincidencia_antes_actualizar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.estado <> 'abierta' OR NEW.estado = 'abierta'
     OR (NEW.id, NEW.torneo_id, NEW.jugador_id, NEW.otro_id, NEW.creada_en) IS DISTINCT FROM (OLD.id, OLD.torneo_id, OLD.jugador_id, OLD.otro_id, OLD.creada_en) THEN
    RAISE EXCEPTION 'modificacion_no_permitida' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER coincidencia_guarda BEFORE UPDATE OR DELETE ON app.coincidencia_jugador FOR EACH ROW EXECUTE FUNCTION app.coincidencia_antes_actualizar();
CREATE TRIGGER coincidencia_sin_truncar BEFORE TRUNCATE ON app.coincidencia_jugador FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

-- Guarda del jugador: las identidades no cambian; solo existen las transiciones de estado definidas; la versión avanza de uno en uno; no se borra.
CREATE FUNCTION app.jugador_antes_actualizar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'modificacion_no_permitida' USING ERRCODE = 'TC403'; END IF;
  IF (NEW.id, NEW.torneo_id, NEW.inscripcion_id, NEW.creado_por, NEW.creado_en) IS DISTINCT FROM (OLD.id, OLD.torneo_id, OLD.inscripcion_id, OLD.creado_por, OLD.creado_en) THEN
    RAISE EXCEPTION 'columna_inmutable' USING ERRCODE = 'TC403';
  END IF;
  IF NEW.estado <> OLD.estado AND (OLD.estado, NEW.estado) NOT IN
     (('activo', 'pendiente_verificacion'), ('activo', 'baja'), ('pendiente_verificacion', 'activo'), ('pendiente_verificacion', 'rechazado'), ('pendiente_verificacion', 'baja')) THEN
    RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
  IF NEW.actualizado_por IS NULL THEN RAISE EXCEPTION 'actualizado_por_obligatorio' USING ERRCODE = 'TC422'; END IF;
  NEW.actualizado_en := now();
  RETURN NEW;
END $$;
CREATE TRIGGER jugador_guarda BEFORE UPDATE OR DELETE ON app.jugador FOR EACH ROW EXECUTE FUNCTION app.jugador_antes_actualizar();
CREATE TRIGGER jugador_sin_truncar BEFORE TRUNCATE ON app.jugador FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

-- Historial inmutable: solo identificadores, estados y los NOMBRES de los campos cambiados (nunca valores personales).
CREATE TABLE app.historial_jugador (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  torneo_id          uuid NOT NULL,
  jugador_id         uuid NOT NULL,
  version_resultante integer NOT NULL CHECK (version_resultante >= 1),
  operacion          text NOT NULL CHECK (operacion IN ('alta', 'editar', 'baja', 'verificar_homonimo', 'verificar_misma_persona')),
  estado_anterior    text,
  estado_nuevo       text NOT NULL,
  campos_cambiados   text[] NOT NULL DEFAULT '{}',
  motivo             text CHECK (motivo IS NULL OR char_length(btrim(motivo)) BETWEEN 1 AND 200),
  actor_id           uuid NOT NULL REFERENCES app.usuario (id),
  rol_actor          text NOT NULL CHECK (rol_actor IN ('dueno', 'organizador', 'delegado')),
  clave_operacion    uuid NOT NULL,
  creado_en          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT historial_jugador_fk FOREIGN KEY (torneo_id, jugador_id) REFERENCES app.jugador (torneo_id, id),
  CONSTRAINT historial_jugador_version_uq UNIQUE (jugador_id, version_resultante)
);
CREATE INDEX historial_jugador_idx ON app.historial_jugador (torneo_id, jugador_id, id);

CREATE TABLE app.operacion_jugador (
  usuario_id  uuid NOT NULL REFERENCES app.usuario (id),
  clave       uuid NOT NULL,
  operacion   text NOT NULL,
  torneo_id   uuid NOT NULL REFERENCES app.torneo (id),
  huella      bytea NOT NULL CHECK (octet_length(huella) = 32),
  respuesta   jsonb NOT NULL CHECK (jsonb_typeof(respuesta) = 'object'),   -- solo identificadores y estado: sin nombres
  creada_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, clave)
);

CREATE TRIGGER historial_jugador_solo_anexado BEFORE UPDATE OR DELETE ON app.historial_jugador FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER historial_jugador_sin_truncar  BEFORE TRUNCATE ON app.historial_jugador FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER operacion_jugador_solo_anexado BEFORE UPDATE OR DELETE ON app.operacion_jugador FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER operacion_jugador_sin_truncar  BEFORE TRUNCATE ON app.operacion_jugador FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

REVOKE ALL ON app.jugador, app.coincidencia_jugador, app.historial_jugador, app.operacion_jugador FROM PUBLIC;
ALTER TABLE app.jugador              ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.jugador              FORCE ROW LEVEL SECURITY;
ALTER TABLE app.coincidencia_jugador ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.coincidencia_jugador FORCE ROW LEVEL SECURITY;
ALTER TABLE app.historial_jugador    ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.historial_jugador    FORCE ROW LEVEL SECURITY;
ALTER TABLE app.operacion_jugador    ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.operacion_jugador    FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.jugador              FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.coincidencia_jugador FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.historial_jugador    FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.operacion_jugador    FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- ============ 3. Catálogo de auditoría ============
INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('jugador.alta',               '5E', true, 'Alta de un jugador (activo o pendiente de verificación); solo identificadores'),
  ('jugador.editado',            '5E', true, 'Edición de un jugador; solo nombres de campos, nunca valores personales'),
  ('jugador.baja',               '5E', true, 'Baja lógica de un jugador; el historial y los eventos se conservan'),
  ('jugador.duplicado_resuelto', '5E', true, 'Resolución de un posible duplicado: homónimo o misma persona (actor, decisión, fecha)');

-- ============ 4. Ayudantes ============
CREATE FUNCTION app.error_restriccion_5e2(p_restriccion text, p_estado text) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_estado = '23505' THEN
    RAISE EXCEPTION '%', CASE p_restriccion
      WHEN 'operacion_jugador_pkey'      THEN 'clave_idempotencia_reutilizada'
      WHEN 'operacion_evento_pkey'       THEN 'clave_idempotencia_reutilizada'
      WHEN 'jugador_dorsal_uq'           THEN 'dorsal_duplicado'
      WHEN 'historial_jugador_version_uq' THEN 'version_desactualizada'
      WHEN 'historial_evento_orden_uq'   THEN 'version_desactualizada'
      ELSE 'conflicto' END USING ERRCODE = 'TC409';
  END IF;
  RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
END $$;

CREATE FUNCTION app.json_jugador_5e2(j app.jugador) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', j.id, 'inscripcion_id', j.inscripcion_id, 'nombre', j.nombre, 'apellidos', j.apellidos, 'dorsal', j.dorsal,
                            'posicion', j.posicion, 'es_menor', j.es_menor, 'estado', j.estado, 'version', j.version)
$$;

-- ============ 5. Autorización (P-A; LANZA ante cualquier denegación) ============
-- Dueño y organizador autorizado (2FA) operan toda la plantilla del torneo; el delegado ACTIVO solo la de su equipo y nunca verifica duplicados;
-- el editor no edita plantillas. RT-14 restringe únicamente `jugador.verificar` (por efecto sobre los equipos de ambos registros).
CREATE FUNCTION app.autorizar_jugador(p_intento uuid, p_operacion text, p_torneo uuid, p_inscripcion uuid, p_jugador uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_mot text; v_rol text; v_conf uuid[]; v_afect uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  PERFORM app.consumir_intento(p_intento, p_operacion, p_torneo);
  v_mot := app.motivo_denegacion_panel();
  IF v_mot IS NULL THEN
    v_rol := app.rol_efectivo_en_torneo(p_torneo);
    IF v_rol IS NULL THEN v_mot := 'sin_permiso'; END IF;
  ELSIF v_mot = 'sin_rol_administrativo' THEN
    v_mot := 'sin_permiso';
    IF p_operacion <> 'jugador.verificar' AND EXISTS (
         SELECT 1 FROM app.rol_torneo r JOIN app.usuario u ON u.id = r.usuario_id AND u.estado = 'activo'
          WHERE r.torneo_id = p_torneo AND r.usuario_id = v_uid AND r.rol = 'delegado' AND r.estado = 'activa' AND r.inscripcion_id = p_inscripcion) THEN
      v_rol := 'delegado'; v_mot := NULL;
    END IF;
  END IF;
  IF v_mot IS NOT NULL THEN RAISE EXCEPTION 'acceso_denegado' USING ERRCODE = 'TC403', DETAIL = v_mot; END IF;
  IF p_operacion = 'jugador.verificar' THEN
    v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
    IF cardinality(v_conf) > 0 THEN
      v_afect := ARRAY[p_inscripcion] || ARRAY(SELECT o.inscripcion_id FROM app.coincidencia_jugador c JOIN app.jugador o ON o.id = c.otro_id AND o.torneo_id = c.torneo_id
                                                WHERE c.torneo_id = p_torneo AND c.jugador_id = p_jugador);
      IF v_afect && v_conf THEN RAISE EXCEPTION 'conflicto_interes' USING ERRCODE = 'TC403', DETAIL = 'rt14'; END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('rol', v_rol, 'uid', v_uid);
END $$;

-- P-A (unidad 3): el origen del rechazo también reconoce las operaciones de jugador.
CREATE OR REPLACE FUNCTION app.cerrar_intento(p_intento uuid, p_resultado text, p_codigo text, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); i app.intento_operacion; v_rol text; v_sid uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  IF p_resultado NOT IN ('denegada', 'fallida') OR p_codigo IS NULL OR p_codigo !~ '^[a-z0-9_]{1,64}$'
     OR (p_motivo IS NOT NULL AND p_motivo !~ '^[a-z0-9_]{1,64}$') THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  SELECT * INTO i FROM app.intento_operacion WHERE id = p_intento FOR UPDATE;
  IF NOT FOUND OR i.usuario_id <> v_uid OR i.sid IS DISTINCT FROM (app.claims() ->> 'sid')::uuid THEN
    RAISE EXCEPTION 'intento_invalido' USING ERRCODE = 'TC403';
  END IF;
  IF EXISTS (SELECT 1 FROM app.resultado_intento WHERE intento_id = p_intento) THEN
    RAISE EXCEPTION 'intento_ya_resuelto' USING ERRCODE = 'TC409';
  END IF;
  INSERT INTO app.resultado_intento (intento_id, resultado, codigo, motivo) VALUES (p_intento, p_resultado, p_codigo, p_motivo);
  v_sid := i.sid;
  IF p_resultado = 'denegada' THEN
    PERFORM app.registrar_evento(CASE WHEN p_codigo = 'conflicto_interes' THEN 'escalada.denegada' ELSE 'acceso.denegado' END,
                                 v_uid, v_sid, 'denegado', jsonb_build_object('motivo', COALESCE(p_motivo, p_codigo),
                                   'origen', CASE WHEN (i.operacion LIKE 'partido.%' AND i.operacion <> 'partido.ajustar') OR i.operacion LIKE 'jugador.%' THEN '5e' ELSE '5d' END));
    IF p_codigo = 'conflicto_interes' THEN
      v_rol := COALESCE(app.rol_efectivo_en_torneo(i.torneo_id),
                        CASE WHEN EXISTS (SELECT 1 FROM app.rol_torneo r WHERE r.torneo_id = i.torneo_id AND r.usuario_id = v_uid AND r.rol = 'editor' AND r.estado = 'activa') THEN 'editor' END);
      IF v_rol IS NOT NULL THEN
        PERFORM app.registrar_auditoria('conflicto.rechazado', v_uid, v_rol, 'intento_operacion', i.id, i.torneo_id,
                                        NULL, jsonb_build_object('operacion', i.operacion), 'Conflicto de interés RT-14', 'api', v_sid);
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'intento', p_intento, 'resultado', p_resultado);
END $$;

-- ============ 6. Operación única sobre jugadores (idempotente, con versión, todo o nada) ============
-- p_operacion ∈ alta, editar, baja, verificar. p_datos (esquema cerrado por operación):
--   alta: nombre, apellidos, es_menor (obligatorios), dorsal, posicion · editar: nombre, apellidos, es_menor, dorsal, posicion (dorsal/posicion = null los limpian)
--   baja: motivo · verificar: decision ∈ homonimo | misma_persona.
CREATE FUNCTION app.operar_jugador(p_intento uuid, p_torneo uuid, p_inscripcion uuid, p_operacion text, p_jugador uuid, p_version integer, p_clave uuid, p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; j app.jugador; jn app.jugador; v_datos jsonb := COALESCE(p_datos, '{}'::jsonb); v_permitidas text[];
        v_huella bytea; v_prev app.operacion_jugador; v_nom text; v_ape text; v_men boolean; v_dor smallint; v_pos text; v_norm text; v_est text;
        v_coinc uuid[]; v_cambios text[] := '{}'; v_motivo text; v_decision text; v_hist text; v_accion text; v_resp jsonb; v_estado text; v_cn text;
BEGIN
  IF p_operacion IS NULL OR p_operacion NOT IN ('alta', 'editar', 'baja', 'verificar') THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  a := app.autorizar_jugador(p_intento, 'jugador.' || p_operacion, p_torneo, p_inscripcion, p_jugador);
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  v_permitidas := CASE p_operacion WHEN 'alta' THEN ARRAY['nombre', 'apellidos', 'es_menor', 'dorsal', 'posicion']
                                   WHEN 'editar' THEN ARRAY['nombre', 'apellidos', 'es_menor', 'dorsal', 'posicion']
                                   WHEN 'baja' THEN ARRAY['motivo'] ELSE ARRAY['decision'] END;
  IF p_clave IS NULL OR jsonb_typeof(v_datos) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_datos) k WHERE k <> ALL (v_permitidas))
     OR (p_operacion = 'alta' AND (p_jugador IS NOT NULL OR p_version IS NOT NULL))
     OR (p_operacion <> 'alta' AND (p_jugador IS NULL OR p_version IS NULL OR p_version < 1)) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  PERFORM 1 FROM app.torneo WHERE id = p_torneo FOR SHARE;
  IF NOT EXISTS (SELECT 1 FROM app.inscripcion WHERE id = p_inscripcion AND torneo_id = p_torneo) THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  -- Idempotencia: misma clave y misma solicitud → la respuesta original, sin efectos nuevos. Se evalúa ANTES de la versión.
  v_huella := sha256(convert_to(p_operacion || '|' || p_inscripcion::text || '|' || COALESCE(p_jugador::text, '-') || '|' || COALESCE(p_version::text, '-') || '|' || v_datos::text, 'UTF8'));
  SELECT * INTO v_prev FROM app.operacion_jugador WHERE usuario_id = v_uid AND clave = p_clave;
  IF FOUND THEN
    IF v_prev.huella <> v_huella OR v_prev.torneo_id <> p_torneo THEN RAISE EXCEPTION 'clave_idempotencia_reutilizada' USING ERRCODE = 'TC409'; END IF;
    PERFORM app.registrar_ejecucion(p_intento);
    RETURN v_prev.respuesta || jsonb_build_object('repetida', true);
  END IF;

  IF p_operacion = 'alta' THEN
    IF jsonb_typeof(v_datos -> 'nombre') IS DISTINCT FROM 'string' OR jsonb_typeof(v_datos -> 'apellidos') IS DISTINCT FROM 'string' OR jsonb_typeof(v_datos -> 'es_menor') IS DISTINCT FROM 'boolean'
       OR (v_datos ? 'posicion' AND jsonb_typeof(v_datos -> 'posicion') NOT IN ('string', 'null'))
       OR (v_datos ? 'dorsal' AND jsonb_typeof(v_datos -> 'dorsal') <> 'null' AND app.marcador_valido_5e(v_datos -> 'dorsal') IS NULL) THEN
      RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
    END IF;
    v_nom := btrim(v_datos ->> 'nombre'); v_ape := btrim(v_datos ->> 'apellidos'); v_men := (v_datos ->> 'es_menor')::boolean;
    v_dor := app.marcador_valido_5e(v_datos -> 'dorsal'); v_pos := CASE WHEN jsonb_typeof(v_datos -> 'posicion') = 'string' THEN v_datos ->> 'posicion' END;
    v_norm := app.nombre_normalizado_jugador(v_nom, v_ape);
    IF v_norm = '' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
    -- Serializa las altas del mismo nombre normalizado en el torneo: de dos altas simultáneas, la segunda ve a la primera y queda pendiente (RD-JUG-08).
    PERFORM pg_advisory_xact_lock(hashtextextended(p_torneo::text || '|' || v_norm, 0));
    v_coinc := ARRAY(SELECT id FROM app.jugador WHERE torneo_id = p_torneo AND nombre_normalizado = v_norm AND estado IN ('activo', 'pendiente_verificacion', 'baja'));
    v_est := CASE WHEN cardinality(v_coinc) > 0 THEN 'pendiente_verificacion' ELSE 'activo' END;
    INSERT INTO app.jugador (torneo_id, inscripcion_id, nombre, apellidos, nombre_normalizado, dorsal, posicion, es_menor, estado, creado_por, actualizado_por)
    VALUES (p_torneo, p_inscripcion, v_nom, v_ape, v_norm, v_dor, v_pos, v_men, v_est, v_uid, v_uid) RETURNING * INTO jn;
    INSERT INTO app.coincidencia_jugador (torneo_id, jugador_id, otro_id) SELECT p_torneo, jn.id, x FROM unnest(v_coinc) x;
    v_hist := 'alta'; v_accion := 'jugador.alta'; v_cambios := ARRAY['nombre', 'apellidos', 'es_menor', 'dorsal', 'posicion'];
    j := NULL;
  ELSE
    SELECT * INTO j FROM app.jugador WHERE id = p_jugador AND torneo_id = p_torneo AND inscripcion_id = p_inscripcion FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
    IF j.version <> p_version THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
    IF p_operacion = 'editar' THEN
      IF j.estado NOT IN ('activo', 'pendiente_verificacion') THEN RAISE EXCEPTION 'jugador_no_editable' USING ERRCODE = 'TC409'; END IF;
      IF (v_datos ? 'nombre' AND jsonb_typeof(v_datos -> 'nombre') <> 'string') OR (v_datos ? 'apellidos' AND jsonb_typeof(v_datos -> 'apellidos') <> 'string')
         OR (v_datos ? 'es_menor' AND jsonb_typeof(v_datos -> 'es_menor') <> 'boolean') OR (v_datos ? 'posicion' AND jsonb_typeof(v_datos -> 'posicion') NOT IN ('string', 'null'))
         OR (v_datos ? 'dorsal' AND jsonb_typeof(v_datos -> 'dorsal') <> 'null' AND app.marcador_valido_5e(v_datos -> 'dorsal') IS NULL) THEN
        RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
      END IF;
      v_nom := COALESCE(btrim(v_datos ->> 'nombre'), j.nombre); v_ape := COALESCE(btrim(v_datos ->> 'apellidos'), j.apellidos);
      v_men := COALESCE((v_datos ->> 'es_menor')::boolean, j.es_menor);
      v_dor := CASE WHEN v_datos ? 'dorsal' THEN app.marcador_valido_5e(v_datos -> 'dorsal') ELSE j.dorsal END;
      v_pos := CASE WHEN v_datos ? 'posicion' THEN CASE WHEN jsonb_typeof(v_datos -> 'posicion') = 'string' THEN v_datos ->> 'posicion' END ELSE j.posicion END;
      IF v_nom IS DISTINCT FROM j.nombre THEN v_cambios := v_cambios || 'nombre'::text; END IF;
      IF v_ape IS DISTINCT FROM j.apellidos THEN v_cambios := v_cambios || 'apellidos'::text; END IF;
      IF v_men IS DISTINCT FROM j.es_menor THEN v_cambios := v_cambios || 'es_menor'::text; END IF;
      IF v_dor IS DISTINCT FROM j.dorsal THEN v_cambios := v_cambios || 'dorsal'::text; END IF;
      IF v_pos IS DISTINCT FROM j.posicion THEN v_cambios := v_cambios || 'posicion'::text; END IF;
      IF cardinality(v_cambios) = 0 THEN RAISE EXCEPTION 'sin_cambios' USING ERRCODE = 'TC409'; END IF;
      v_norm := app.nombre_normalizado_jugador(v_nom, v_ape);
      IF v_norm = '' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
      v_est := j.estado; v_coinc := '{}';
      IF v_norm <> j.nombre_normalizado THEN
        IF j.estado = 'pendiente_verificacion' THEN RAISE EXCEPTION 'jugador_pendiente_verificacion' USING ERRCODE = 'TC409'; END IF;   -- el nombre de un pendiente no cambia: lo resuelve el organizador
        PERFORM pg_advisory_xact_lock(hashtextextended(p_torneo::text || '|' || v_norm, 0));
        -- Parejas ya resueltas como homónimos no vuelven a avisar.
        v_coinc := ARRAY(SELECT o.id FROM app.jugador o WHERE o.torneo_id = p_torneo AND o.id <> j.id AND o.nombre_normalizado = v_norm AND o.estado IN ('activo', 'pendiente_verificacion', 'baja')
                           AND NOT EXISTS (SELECT 1 FROM app.coincidencia_jugador c WHERE c.estado = 'homonimo' AND ((c.jugador_id = j.id AND c.otro_id = o.id) OR (c.jugador_id = o.id AND c.otro_id = j.id))));
        IF cardinality(v_coinc) > 0 THEN v_est := 'pendiente_verificacion'; END IF;
      END IF;
      UPDATE app.jugador SET nombre = v_nom, apellidos = v_ape, nombre_normalizado = v_norm, es_menor = v_men, dorsal = v_dor, posicion = v_pos, estado = v_est,
             version = j.version + 1, actualizado_por = v_uid WHERE id = j.id RETURNING * INTO jn;
      INSERT INTO app.coincidencia_jugador (torneo_id, jugador_id, otro_id) SELECT p_torneo, jn.id, x FROM unnest(v_coinc) x ON CONFLICT DO NOTHING;
      v_hist := 'editar'; v_accion := 'jugador.editado';
    ELSIF p_operacion = 'baja' THEN
      IF j.estado NOT IN ('activo', 'pendiente_verificacion') THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      v_motivo := NULLIF(btrim(v_datos ->> 'motivo'), '');
      IF v_datos ? 'motivo' AND (jsonb_typeof(v_datos -> 'motivo') <> 'string' OR v_motivo IS NULL OR char_length(v_motivo) > 200 OR v_motivo ~ '[[:cntrl:]]') THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
      UPDATE app.jugador SET estado = 'baja', version = j.version + 1, actualizado_por = v_uid WHERE id = j.id RETURNING * INTO jn;
      v_hist := 'baja'; v_accion := 'jugador.baja';
    ELSE   -- verificar
      IF j.estado <> 'pendiente_verificacion' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      v_decision := v_datos ->> 'decision';
      IF jsonb_typeof(v_datos -> 'decision') IS DISTINCT FROM 'string' OR v_decision NOT IN ('homonimo', 'misma_persona') THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
      UPDATE app.coincidencia_jugador SET estado = v_decision, resuelta_por = v_uid, resuelta_en = now() WHERE torneo_id = p_torneo AND jugador_id = j.id AND estado = 'abierta';
      IF v_decision = 'homonimo' THEN
        UPDATE app.jugador SET estado = 'activo', homonimo_aprobado = true, version = j.version + 1, actualizado_por = v_uid WHERE id = j.id RETURNING * INTO jn;
      ELSE
        UPDATE app.jugador SET estado = 'rechazado', version = j.version + 1, actualizado_por = v_uid WHERE id = j.id RETURNING * INTO jn;   -- ya pertenece a otro registro del torneo: se rechaza (RD-JUG-02 c)
      END IF;
      v_hist := 'verificar_' || v_decision; v_accion := 'jugador.duplicado_resuelto'; v_motivo := NULL;
    END IF;
  END IF;
  INSERT INTO app.historial_jugador (torneo_id, jugador_id, version_resultante, operacion, estado_anterior, estado_nuevo, campos_cambiados, motivo, actor_id, rol_actor, clave_operacion)
  VALUES (p_torneo, jn.id, jn.version, v_hist, j.estado, jn.estado, v_cambios, v_motivo, v_uid, v_rol, p_clave);
  PERFORM app.registrar_auditoria(v_accion, v_uid, v_rol, 'jugador', jn.id, p_torneo,
    CASE WHEN j.id IS NULL THEN NULL ELSE jsonb_build_object('estado', j.estado, 'version', j.version) END,
    jsonb_build_object('estado', jn.estado, 'version', jn.version, 'inscripcion_id', jn.inscripcion_id, 'campos', to_jsonb(v_cambios), 'decision', v_decision), v_motivo, 'api', v_sid);
  v_resp := jsonb_build_object('ok', true, 'repetida', false, 'jugador_id', jn.id, 'estado', jn.estado, 'version', jn.version, 'requiere_verificacion', jn.estado = 'pendiente_verificacion');
  INSERT INTO app.operacion_jugador (usuario_id, clave, operacion, torneo_id, huella, respuesta) VALUES (v_uid, p_clave, p_operacion, p_torneo, v_huella, v_resp);
  PERFORM app.registrar_ejecucion(p_intento);
  RETURN v_resp;
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cn = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5e2(v_cn, v_estado);
END $$;

-- ============ 7. Lecturas ============
-- Administración (dueño u organizador con 2FA): todas las plantillas, con los pendientes y ambos registros de cada coincidencia (RD-JUG-02).
CREATE FUNCTION app.obtener_plantillas(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_conf uuid[];
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid;
  v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  RETURN jsonb_build_object('ok', true, 'rol_efectivo', a ->> 'rol',
    'equipos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'nombre', i.nombre, 'abreviatura', i.abreviatura, 'color_principal', i.color_principal, 'color_secundario', i.color_secundario,
        'jugadores', COALESCE((SELECT jsonb_agg(app.json_jugador_5e2(j) ORDER BY j.dorsal NULLS LAST, j.apellidos, j.nombre, j.id) FROM app.jugador j
                                WHERE j.inscripcion_id = i.id AND j.torneo_id = p_torneo AND j.estado IN ('activo', 'pendiente_verificacion')), '[]'::jsonb),
        'bajas', (SELECT count(*) FROM app.jugador j WHERE j.inscripcion_id = i.id AND j.torneo_id = p_torneo AND j.estado = 'baja')) ORDER BY i.nombre)
      FROM app.inscripcion i WHERE i.torneo_id = p_torneo), '[]'::jsonb),
    'pendientes', COALESCE((SELECT jsonb_agg(jsonb_build_object('jugador', app.json_jugador_5e2(j), 'equipo', jsonb_build_object('id', e.id, 'nombre', e.nombre, 'abreviatura', e.abreviatura),
        'coincidencias', (SELECT COALESCE(jsonb_agg(jsonb_build_object('jugador', app.json_jugador_5e2(o), 'equipo', jsonb_build_object('id', eo.id, 'nombre', eo.nombre, 'abreviatura', eo.abreviatura)) ORDER BY c.id), '[]'::jsonb)
                          FROM app.coincidencia_jugador c JOIN app.jugador o ON o.id = c.otro_id AND o.torneo_id = c.torneo_id JOIN app.inscripcion eo ON eo.id = o.inscripcion_id
                          WHERE c.jugador_id = j.id AND c.torneo_id = p_torneo AND c.estado = 'abierta'),
        'puede_resolver', NOT ((ARRAY[j.inscripcion_id] || ARRAY(SELECT o.inscripcion_id FROM app.coincidencia_jugador c JOIN app.jugador o ON o.id = c.otro_id AND o.torneo_id = c.torneo_id
                                                                  WHERE c.jugador_id = j.id AND c.torneo_id = p_torneo AND c.estado = 'abierta')) && v_conf)) ORDER BY j.creado_en, j.id)
      FROM app.jugador j JOIN app.inscripcion e ON e.id = j.inscripcion_id WHERE j.torneo_id = p_torneo AND j.estado = 'pendiente_verificacion'), '[]'::jsonb),
    'conflicto', jsonb_build_object('equipos', to_jsonb(v_conf), 'puede_ejecutar', cardinality(v_conf) = 0));
END $$;

-- Delegado: solo la plantilla de SU equipo (vigente). Un pendiente se muestra solo como «requiere verificación»: nunca los datos del otro registro.
CREATE FUNCTION app.mis_plantillas() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('torneo', jsonb_build_object('id', t.id, 'nombre', t.nombre),
        'equipo', jsonb_build_object('id', i.id, 'nombre', i.nombre, 'abreviatura', i.abreviatura, 'color_principal', i.color_principal, 'color_secundario', i.color_secundario),
        'jugadores', COALESCE((SELECT jsonb_agg(app.json_jugador_5e2(j) ORDER BY j.dorsal NULLS LAST, j.apellidos, j.nombre, j.id) FROM app.jugador j
                                WHERE j.inscripcion_id = i.id AND j.torneo_id = i.torneo_id AND j.estado IN ('activo', 'pendiente_verificacion')), '[]'::jsonb),
        'bajas', (SELECT count(*) FROM app.jugador j WHERE j.inscripcion_id = i.id AND j.torneo_id = i.torneo_id AND j.estado = 'baja')) ORDER BY t.nombre, i.nombre)
      FROM app.rol_torneo r JOIN app.usuario u ON u.id = r.usuario_id AND u.estado = 'activo'
      JOIN app.inscripcion i ON i.id = r.inscripcion_id AND i.torneo_id = r.torneo_id JOIN app.torneo t ON t.id = r.torneo_id
     WHERE r.usuario_id = v_uid AND r.rol = 'delegado' AND r.estado = 'activa'), '[]'::jsonb));
END $$;

-- ============ 8. Lista blanca de EXECUTE ============
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.operar_jugador(uuid, uuid, uuid, text, uuid, integer, uuid, jsonb), app.obtener_plantillas(uuid), app.mis_plantillas() TO authenticated;
