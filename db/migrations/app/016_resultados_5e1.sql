-- 5E-1 · Captura y corrección de resultados EN LÍNEA (sin eventos de jugador, sin modo sin conexión). Solo desarrollo, datos sintéticos.
-- Migración ADITIVA. Los cambios sobre objetos de 5D son los mínimos que habilita 5E y quedan dentro de esta migración:
--   · el CHECK de estado del partido (partido_estado_5d → partido_estado_5e) y la guarda de columnas partido_antes_actualizar,
--   · cerrar_intento (P-A) reconoce al editor al registrar el rechazo por conflicto.
-- No cambia app.inicio_torneo ni su disparador (migración 015): el primer partido que sale de «programado» registra el inicio.
-- No cambia torneo.estado. No modifica migraciones históricas.
-- Autorización definitiva SIEMPRE en PostgreSQL: SECURITY DEFINER, search_path = pg_catalog, RLS forzado, lista blanca de EXECUTE.
SET ROLE app_owner;

-- ============ 1. Operaciones sujetas a RT-14 (P-A: intento confirmado antes de evaluar) ============
INSERT INTO app.operacion_sujeta_rt14 (operacion, descripcion) VALUES
  ('partido.iniciar',     'Iniciar un partido (programado → en juego)'),
  ('partido.marcador',    'Registrar el marcador de un partido en juego'),
  ('partido.suspender',   'Suspender un partido en juego'),
  ('partido.reanudar',    'Reanudar un partido suspendido'),
  ('partido.finalizar',   'Finalizar un partido con confirmación explícita'),
  ('partido.wo',          'Declarar W.O. individual o doble W.O.'),
  ('partido.revertir_wo', 'Revertir un W.O. (wo → programado)'),
  ('partido.corregir',    'Corregir el resultado de un partido finalizado');

-- ============ 2. Estado, marcador y W.O. asociados al partido (compatibles con 5D) ============
ALTER TABLE app.partido
  ADD COLUMN goles_local     smallint,
  ADD COLUMN goles_visitante smallint,
  ADD COLUMN wo_tipo         text;
ALTER TABLE app.partido DROP CONSTRAINT partido_estado_5d;
ALTER TABLE app.partido ADD CONSTRAINT partido_estado_5e CHECK (estado IN ('programado', 'en_juego', 'finalizado', 'wo', 'suspendido'));
-- Coherencia: un partido «programado» no tiene marcador; todos los demás sí (RD-RES-03: no existe finalizado con marcador nulo).
-- El W.O. exige tipo; el marcador va de 0 a 99 por equipo (RD-RES-02).
ALTER TABLE app.partido ADD CONSTRAINT partido_resultado_5e CHECK (
      (goles_local IS NULL) = (goles_visitante IS NULL)
  AND (goles_local IS NULL OR (goles_local BETWEEN 0 AND 99 AND goles_visitante BETWEEN 0 AND 99))
  AND (wo_tipo IS NULL OR wo_tipo IN ('local_ausente', 'visitante_ausente', 'doble'))
  AND ((estado = 'programado') = (goles_local IS NULL))
  AND ((estado = 'wo') = (wo_tipo IS NOT NULL)));

-- Guarda de columnas: las identidades no cambian; solo existen las transiciones de la tabla de RD-RES-01 que 5E-1 habilita
-- (`suspendido → finalizado` y `finalizado → en_juego` NO están habilitadas); la estructura solo se toca en «programado».
CREATE OR REPLACE FUNCTION app.partido_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_vuelta smallint;
BEGIN
  IF (NEW.id, NEW.torneo_id, NEW.calendario_id, NEW.creado_en) IS DISTINCT FROM (OLD.id, OLD.torneo_id, OLD.calendario_id, OLD.creado_en) THEN
    RAISE EXCEPTION 'columna_inmutable' USING ERRCODE = 'TC403';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.calendario c WHERE c.id = OLD.calendario_id AND c.estado = 'vigente') THEN
    RAISE EXCEPTION 'calendario_archivado' USING ERRCODE = 'TC409';          -- un calendario archivado no se modifica
  END IF;
  IF NEW.estado <> OLD.estado AND (OLD.estado, NEW.estado) NOT IN
     (('programado', 'en_juego'), ('programado', 'finalizado'), ('programado', 'wo'), ('en_juego', 'finalizado'),
      ('en_juego', 'suspendido'), ('suspendido', 'en_juego'), ('wo', 'programado')) THEN
    RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409';
  END IF;
  IF (NEW.jornada_id, NEW.vuelta, NEW.local_id, NEW.visitante_id) IS DISTINCT FROM (OLD.jornada_id, OLD.vuelta, OLD.local_id, OLD.visitante_id)
     AND NOT (OLD.estado = 'programado' AND NEW.estado = 'programado') THEN
    RAISE EXCEPTION 'partido_no_programado' USING ERRCODE = 'TC409';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409'; END IF;
  IF NEW.actualizado_por IS NULL THEN RAISE EXCEPTION 'actualizado_por_obligatorio' USING ERRCODE = 'TC422'; END IF;
  SELECT j.vuelta INTO v_vuelta FROM app.jornada j WHERE j.id = NEW.jornada_id AND j.calendario_id = OLD.calendario_id;
  IF v_vuelta IS DISTINCT FROM NEW.vuelta THEN RAISE EXCEPTION 'jornada_otra_vuelta' USING ERRCODE = 'TC409'; END IF;
  NEW.actualizado_en := now();
  RETURN NEW;
END $$;

-- ============ 3. Historial inmutable de resultados e idempotencia de operaciones ============
CREATE TABLE app.historial_resultado (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  torneo_id           uuid NOT NULL,
  partido_id          uuid NOT NULL,
  version_resultante  integer NOT NULL CHECK (version_resultante >= 2),
  operacion           text NOT NULL CHECK (operacion IN ('iniciar', 'marcador', 'suspender', 'reanudar', 'finalizar', 'wo', 'revertir_wo', 'corregir')),
  estado_anterior     text NOT NULL,
  estado_nuevo        text NOT NULL,
  goles_local_antes       smallint,
  goles_visitante_antes   smallint,
  goles_local_despues     smallint,
  goles_visitante_despues smallint,
  wo_tipo             text,
  motivo              text CHECK (motivo IS NULL OR char_length(btrim(motivo)) BETWEEN 1 AND 200),
  actor_id            uuid NOT NULL REFERENCES app.usuario (id),
  rol_actor           text NOT NULL CHECK (rol_actor IN ('dueno', 'organizador', 'editor')),
  clave_operacion     uuid NOT NULL,
  origen              text NOT NULL DEFAULT 'en_linea' CHECK (origen = 'en_linea'),
  creado_en           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT historial_partido_fk FOREIGN KEY (torneo_id, partido_id) REFERENCES app.partido (torneo_id, id),   -- aislamiento por torneo
  CONSTRAINT historial_version_uq UNIQUE (partido_id, version_resultante),                                      -- una fila por versión del partido
  CONSTRAINT historial_motivo_obligatorio CHECK (operacion NOT IN ('wo', 'revertir_wo', 'corregir') OR (motivo IS NOT NULL AND char_length(btrim(motivo)) >= 10))
);
CREATE INDEX historial_resultado_partido_idx ON app.historial_resultado (torneo_id, partido_id, id);

-- Una operación por (usuario, clave): reenviarla devuelve la respuesta original sin repetir efectos, historial ni auditoría.
CREATE TABLE app.operacion_partido (
  usuario_id  uuid NOT NULL REFERENCES app.usuario (id),
  clave       uuid NOT NULL,
  operacion   text NOT NULL,
  torneo_id   uuid NOT NULL,
  partido_id  uuid NOT NULL,
  huella      bytea NOT NULL CHECK (octet_length(huella) = 32),          -- sha256 de la solicitud canónica (sin datos personales)
  respuesta   jsonb NOT NULL CHECK (jsonb_typeof(respuesta) = 'object'),
  creada_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, clave),
  CONSTRAINT operacion_partido_fk FOREIGN KEY (torneo_id, partido_id) REFERENCES app.partido (torneo_id, id)
);

CREATE TRIGGER historial_resultado_solo_anexado BEFORE UPDATE OR DELETE ON app.historial_resultado FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER historial_resultado_sin_truncar  BEFORE TRUNCATE ON app.historial_resultado FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER operacion_partido_solo_anexado   BEFORE UPDATE OR DELETE ON app.operacion_partido FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER operacion_partido_sin_truncar    BEFORE TRUNCATE ON app.operacion_partido FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

REVOKE ALL ON app.historial_resultado, app.operacion_partido FROM PUBLIC;
ALTER TABLE app.historial_resultado ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.historial_resultado FORCE ROW LEVEL SECURITY;
ALTER TABLE app.operacion_partido   ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.operacion_partido   FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.historial_resultado FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.operacion_partido   FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- ============ 4. Catálogo de auditoría ============
INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('torneo.iniciado',            '5E', true, 'Primer partido que sale de programado: inicio histórico e irreversible del torneo (RD-REG-02)'),
  ('partido.iniciado',           '5E', true, 'Partido iniciado'),
  ('partido.marcador_registrado','5E', true, 'Marcador registrado en un partido en juego'),
  ('partido.suspendido',         '5E', true, 'Partido suspendido'),
  ('partido.reanudado',          '5E', true, 'Partido reanudado'),
  ('partido.finalizado',         '5E', true, 'Partido finalizado con confirmación explícita'),
  ('partido.wo_declarado',       '5E', true, 'W.O. individual o doble declarado con motivo'),
  ('partido.wo_revertido',       '5E', true, 'W.O. revertido a programado con motivo'),
  ('resultado.corregido',        '5E', true, 'Resultado de un partido finalizado corregido con motivo');

-- ============ 5. Ayudantes internos ============
CREATE FUNCTION app.error_restriccion_5e(p_restriccion text, p_estado text) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_estado = '23505' THEN
    RAISE EXCEPTION '%', CASE p_restriccion
      WHEN 'operacion_partido_pkey' THEN 'clave_idempotencia_reutilizada'
      WHEN 'historial_version_uq'   THEN 'version_desactualizada'
      ELSE 'conflicto' END USING ERRCODE = 'TC409';
  END IF;
  RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
END $$;

CREATE FUNCTION app.json_equipo_5e(p_inscripcion uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', i.id, 'nombre', i.nombre, 'abreviatura', i.abreviatura, 'color_principal', i.color_principal, 'color_secundario', i.color_secundario)
    FROM app.inscripcion i WHERE i.id = p_inscripcion
$$;

-- Sin datos personales: no incluye al editor (el correo no puede entrar en auditoría ni en el historial).
CREATE FUNCTION app.json_resultado_5e(p app.partido, p_numero integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', p.id, 'jornada_id', p.jornada_id, 'jornada', p_numero, 'vuelta', p.vuelta,
    'local', app.json_equipo_5e(p.local_id), 'visitante', app.json_equipo_5e(p.visitante_id),
    'estado', p.estado, 'goles_local', p.goles_local, 'goles_visitante', p.goles_visitante, 'wo_tipo', p.wo_tipo,
    'fecha', p.fecha, 'hora', to_char(p.hora, 'HH24:MI'), 'sede', p.sede, 'version', p.version)
$$;

-- Acciones que la interfaz puede ofrecer (la autorización real la repite siempre operar_partido). El editor no declara W.O. ni corrige (§8.7).
CREATE FUNCTION app.acciones_partido_5e(p_estado text, p_editor boolean, p_conflicto boolean) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN p_conflicto THEN '[]'::jsonb ELSE to_jsonb(ARRAY(
    SELECT a FROM unnest(CASE p_estado
      WHEN 'programado' THEN ARRAY['iniciar', 'finalizar', 'wo']
      WHEN 'en_juego'   THEN ARRAY['marcador', 'suspender', 'finalizar']
      WHEN 'suspendido' THEN ARRAY['reanudar']
      WHEN 'wo'         THEN ARRAY['revertir_wo']
      WHEN 'finalizado' THEN ARRAY['corregir']
      ELSE ARRAY[]::text[] END) AS a
     WHERE NOT p_editor OR a NOT IN ('wo', 'revertir_wo', 'corregir'))) END
$$;

-- ¿Es el usuario el editor ASIGNADO y vigente de este partido?
CREATE FUNCTION app.es_editor_asignado_5e(p_torneo uuid, p_partido uuid, p_usuario uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM app.asignacion_editor_partido a
      JOIN app.rol_torneo r ON r.torneo_id = a.torneo_id AND r.usuario_id = a.editor_id AND r.rol = 'editor' AND r.estado = 'activa'
      JOIN app.usuario u ON u.id = a.editor_id AND u.estado = 'activo'
     WHERE a.torneo_id = p_torneo AND a.partido_id = p_partido AND a.editor_id = p_usuario AND a.estado = 'activa')
$$;

-- Marcador entero 0–99 dentro de un objeto JSON (RD-RES-02).
CREATE FUNCTION app.marcador_valido_5e(p_valor jsonb) RETURNS smallint
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN p_valor IS NOT NULL AND jsonb_typeof(p_valor) = 'number' AND (p_valor #>> '{}') ~ '^[0-9]{1,2}$' THEN (p_valor #>> '{}')::smallint END
$$;

-- ============ 6. Autorización de las operaciones deportivas (P-A + RT-14; LANZA ante cualquier denegación) ============
-- Orden: intento válido → panel (2FA/AAL2) para dueño y organizador, o editor asignado al partido (sin panel) → permiso por operación →
-- RT-14 sobre los DOS equipos del partido (el dueño no está exento). Un administrador global nunca usa la vía del editor para saltar el 2FA.
CREATE FUNCTION app.autorizar_5e(p_intento uuid, p_operacion text, p_torneo uuid, p_partido uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_mot text; v_rol text; v_conf uuid[]; v_afect uuid[]; pa app.partido; v_hay boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  PERFORM app.consumir_intento(p_intento, p_operacion, p_torneo);
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo;
  v_hay := FOUND;
  v_mot := app.motivo_denegacion_panel();
  IF v_mot IS NULL THEN
    v_rol := app.rol_efectivo_en_torneo(p_torneo);
    IF v_rol IS NULL THEN v_mot := 'sin_permiso'; END IF;
  ELSIF v_mot = 'sin_rol_administrativo' THEN
    v_mot := 'sin_permiso';
    IF v_hay AND app.es_editor_asignado_5e(p_torneo, p_partido, v_uid) THEN
      v_rol := 'editor'; v_mot := NULL;
      IF p_operacion IN ('partido.wo', 'partido.revertir_wo', 'partido.corregir') THEN v_mot := 'sin_permiso'; END IF;
    END IF;
  END IF;
  IF v_mot IS NOT NULL THEN RAISE EXCEPTION 'acceso_denegado' USING ERRCODE = 'TC403', DETAIL = v_mot; END IF;
  v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  IF cardinality(v_conf) > 0 THEN
    v_afect := CASE WHEN v_hay THEN ARRAY[pa.local_id, pa.visitante_id] ELSE ARRAY(SELECT id FROM app.inscripcion WHERE torneo_id = p_torneo) END;
    IF v_afect && v_conf THEN RAISE EXCEPTION 'conflicto_interes' USING ERRCODE = 'TC403', DETAIL = 'rt14'; END IF;
  END IF;
  RETURN jsonb_build_object('rol', v_rol, 'uid', v_uid);
END $$;

-- P-A (unidad 3): el rechazo por conflicto también se audita para el editor (rol_efectivo_en_torneo solo conoce dueño y organizador).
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
                                 v_uid, v_sid, 'denegado', jsonb_build_object('motivo', COALESCE(p_motivo, p_codigo), 'origen', CASE WHEN i.operacion LIKE 'partido.%' AND i.operacion <> 'partido.ajustar' THEN '5e' ELSE '5d' END));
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

-- ============ 7. Operación deportiva única (idempotente, con control de versión, todo o nada) ============
-- p_operacion ∈ iniciar, marcador, suspender, reanudar, finalizar, wo, revertir_wo, corregir.
-- p_datos (esquema cerrado por operación): goles_local, goles_visitante, confirma, tipo, motivo.
CREATE FUNCTION app.operar_partido(p_intento uuid, p_torneo uuid, p_partido uuid, p_operacion text, p_version integer, p_clave uuid, p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; pa app.partido; pn app.partido; v_numero integer; v_huella bytea; v_prev app.operacion_partido;
        v_permitidas text[]; v_gl smallint; v_gv smallint; v_est text; v_wo text; v_motivo text; v_reg app.reglamento_version;
        v_resp jsonb; v_accion text; v_antes jsonb; v_inicio boolean; v_ya_iniciado boolean; v_estado text; v_cn text; v_datos jsonb := COALESCE(p_datos, '{}'::jsonb);
BEGIN
  IF p_operacion IS NULL OR p_operacion NOT IN ('iniciar', 'marcador', 'suspender', 'reanudar', 'finalizar', 'wo', 'revertir_wo', 'corregir') THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  a := app.autorizar_5e(p_intento, 'partido.' || p_operacion, p_torneo, p_partido);
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  -- Esquema cerrado por operación.
  v_permitidas := CASE p_operacion
    WHEN 'iniciar' THEN ARRAY[]::text[]
    WHEN 'marcador' THEN ARRAY['goles_local', 'goles_visitante']
    WHEN 'suspender' THEN ARRAY['motivo']
    WHEN 'reanudar' THEN ARRAY['motivo']
    WHEN 'finalizar' THEN ARRAY['goles_local', 'goles_visitante', 'confirma']
    WHEN 'wo' THEN ARRAY['tipo', 'motivo']
    WHEN 'revertir_wo' THEN ARRAY['motivo']
    ELSE ARRAY['goles_local', 'goles_visitante', 'motivo'] END;
  IF p_version IS NULL OR p_version < 1 OR p_clave IS NULL OR jsonb_typeof(v_datos) <> 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_datos) k WHERE k <> ALL (v_permitidas)) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  PERFORM 1 FROM app.torneo WHERE id = p_torneo FOR SHARE;                       -- serializa con la regeneración del calendario (FOR UPDATE)
  SELECT * INTO pa FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  -- Idempotencia (OFF-06): misma clave y misma solicitud → la respuesta original, sin efectos ni registros nuevos. Se evalúa ANTES de la versión.
  v_huella := sha256(convert_to(p_operacion || '|' || p_partido::text || '|' || p_version::text || '|' || v_datos::text, 'UTF8'));
  SELECT * INTO v_prev FROM app.operacion_partido WHERE usuario_id = v_uid AND clave = p_clave;
  IF FOUND THEN
    IF v_prev.huella <> v_huella OR v_prev.partido_id <> p_partido OR v_prev.torneo_id <> p_torneo THEN
      RAISE EXCEPTION 'clave_idempotencia_reutilizada' USING ERRCODE = 'TC409';
    END IF;
    PERFORM app.registrar_ejecucion(p_intento);
    RETURN v_prev.respuesta || jsonb_build_object('repetida', true);
  END IF;
  -- Sin sobrescritura silenciosa (RD-RES-04). La autorización ya se resolvió arriba: el DETAIL lleva solo el estado vigente de ESTE partido
  -- (mismo JSON que las lecturas; sin correo del editor) para que el cliente recupere la versión vigente sin otra consulta.
  IF pa.version <> p_version THEN
    RAISE EXCEPTION 'version_desactualizada' USING ERRCODE = 'TC409',
      DETAIL = app.json_resultado_5e(pa, (SELECT numero FROM app.jornada WHERE id = pa.jornada_id))::text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.calendario c WHERE c.id = pa.calendario_id AND c.estado = 'vigente') THEN RAISE EXCEPTION 'calendario_archivado' USING ERRCODE = 'TC409'; END IF;
  -- Motivo: obligatorio (10–200) en W.O., reversión y corrección; opcional (1–200) al suspender y reanudar.
  v_motivo := NULLIF(btrim(v_datos ->> 'motivo'), '');
  IF v_datos ? 'motivo' AND (jsonb_typeof(v_datos -> 'motivo') <> 'string' OR v_motivo IS NULL OR char_length(v_motivo) > 200 OR v_motivo ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  IF p_operacion IN ('wo', 'revertir_wo', 'corregir') AND (v_motivo IS NULL OR char_length(v_motivo) < 10) THEN RAISE EXCEPTION 'motivo_obligatorio' USING ERRCODE = 'TC422'; END IF;
  IF (v_datos ? 'goles_local') <> (v_datos ? 'goles_visitante') THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  IF v_datos ? 'goles_local' THEN
    v_gl := app.marcador_valido_5e(v_datos -> 'goles_local'); v_gv := app.marcador_valido_5e(v_datos -> 'goles_visitante');
    IF v_gl IS NULL OR v_gv IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  END IF;
  v_ya_iniciado := EXISTS (SELECT 1 FROM app.inicio_torneo WHERE torneo_id = p_torneo);
  v_antes := jsonb_build_object('estado', pa.estado, 'goles_local', pa.goles_local, 'goles_visitante', pa.goles_visitante, 'wo_tipo', pa.wo_tipo, 'version', pa.version);
  v_est := pa.estado; v_wo := NULL;
  CASE p_operacion
    WHEN 'iniciar' THEN
      IF pa.estado <> 'programado' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      v_est := 'en_juego'; v_gl := 0; v_gv := 0; v_accion := 'partido.iniciado';
    WHEN 'marcador' THEN
      IF pa.estado <> 'en_juego' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;     -- suspendido: sin cambios de marcador (RD-EVT-12, lectura estricta)
      IF v_gl IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
      IF (v_gl, v_gv) IS NOT DISTINCT FROM (pa.goles_local, pa.goles_visitante) THEN RAISE EXCEPTION 'sin_cambios' USING ERRCODE = 'TC409'; END IF;
      v_accion := 'partido.marcador_registrado';
    WHEN 'suspender' THEN
      IF pa.estado <> 'en_juego' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      v_est := 'suspendido'; v_gl := pa.goles_local; v_gv := pa.goles_visitante; v_accion := 'partido.suspendido';
    WHEN 'reanudar' THEN
      IF pa.estado <> 'suspendido' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      v_est := 'en_juego'; v_gl := pa.goles_local; v_gv := pa.goles_visitante; v_accion := 'partido.reanudado';
    WHEN 'finalizar' THEN
      IF pa.estado NOT IN ('programado', 'en_juego') THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;   -- suspendido → finalizado NO habilitada (Q-29)
      IF v_datos -> 'confirma' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'confirmacion_requerida' USING ERRCODE = 'TC409'; END IF;
      IF v_gl IS NULL THEN v_gl := pa.goles_local; v_gv := pa.goles_visitante; END IF;
      IF v_gl IS NULL THEN RAISE EXCEPTION 'marcador_obligatorio' USING ERRCODE = 'TC422'; END IF;                                        -- RD-RES-03
      v_est := 'finalizado'; v_accion := 'partido.finalizado';
    WHEN 'wo' THEN
      IF pa.estado <> 'programado' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      SELECT * INTO v_reg FROM app.reglamento_version WHERE torneo_id = p_torneo AND vigente;
      IF NOT FOUND OR NOT v_reg.wo_activo THEN RAISE EXCEPTION 'wo_no_habilitado' USING ERRCODE = 'TC409'; END IF;
      IF v_datos ? 'goles_local' OR jsonb_typeof(v_datos -> 'tipo') IS DISTINCT FROM 'string'
         OR (v_datos ->> 'tipo') NOT IN ('local_ausente', 'visitante_ausente', 'doble') THEN
        RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
      END IF;
      v_wo := v_datos ->> 'tipo'; v_est := 'wo';
      -- Q-21: individual → marcador del reglamento a favor del equipo presente; doble → marcador administrativo 0-0 (0 puntos para ambos).
      v_gl := CASE v_wo WHEN 'local_ausente' THEN v_reg.wo_marcador_perdedor WHEN 'visitante_ausente' THEN v_reg.wo_marcador_ganador ELSE 0 END;
      v_gv := CASE v_wo WHEN 'local_ausente' THEN v_reg.wo_marcador_ganador WHEN 'visitante_ausente' THEN v_reg.wo_marcador_perdedor ELSE 0 END;
      v_accion := 'partido.wo_declarado';
      -- RD-WO-06: sin eventos activos. 5E-1 no tiene eventos; 5E-2 deberá añadir aquí el rechazo cuando existan (ver contrato).
    WHEN 'revertir_wo' THEN
      IF pa.estado <> 'wo' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      v_est := 'programado'; v_gl := NULL; v_gv := NULL; v_accion := 'partido.wo_revertido';
    WHEN 'corregir' THEN
      IF pa.estado <> 'finalizado' THEN RAISE EXCEPTION 'transicion_no_permitida' USING ERRCODE = 'TC409'; END IF;
      IF v_gl IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
      IF (v_gl, v_gv) IS NOT DISTINCT FROM (pa.goles_local, pa.goles_visitante) THEN RAISE EXCEPTION 'sin_cambios' USING ERRCODE = 'TC409'; END IF;
      v_accion := 'resultado.corregido';
  END CASE;
  UPDATE app.partido SET estado = v_est, goles_local = v_gl, goles_visitante = v_gv, wo_tipo = v_wo, version = pa.version + 1, actualizado_por = v_uid
   WHERE id = pa.id RETURNING * INTO pn;
  INSERT INTO app.historial_resultado (torneo_id, partido_id, version_resultante, operacion, estado_anterior, estado_nuevo,
                                       goles_local_antes, goles_visitante_antes, goles_local_despues, goles_visitante_despues, wo_tipo, motivo, actor_id, rol_actor, clave_operacion)
  VALUES (p_torneo, pa.id, pn.version, p_operacion, pa.estado, pn.estado, pa.goles_local, pa.goles_visitante, pn.goles_local, pn.goles_visitante, pn.wo_tipo, v_motivo, v_uid, v_rol, p_clave);
  SELECT numero INTO v_numero FROM app.jornada WHERE id = pn.jornada_id;
  -- Inicio histórico: el disparador de la migración 015 lo registra al primer paso fuera de «programado»; aquí solo se audita.
  v_inicio := NOT v_ya_iniciado AND EXISTS (SELECT 1 FROM app.inicio_torneo WHERE torneo_id = p_torneo AND partido_id = pa.id);   -- exacto también ante inicios concurrentes
  PERFORM app.registrar_auditoria(v_accion, v_uid, v_rol, 'partido', pn.id, p_torneo, v_antes,
    jsonb_build_object('estado', pn.estado, 'goles_local', pn.goles_local, 'goles_visitante', pn.goles_visitante, 'wo_tipo', pn.wo_tipo, 'version', pn.version), v_motivo, 'api', v_sid);
  IF v_inicio THEN
    PERFORM app.registrar_auditoria('torneo.iniciado', v_uid, v_rol, 'torneo', p_torneo, p_torneo, NULL,
      jsonb_build_object('partido_id', pn.id, 'estado_nuevo', pn.estado), NULL, 'api', v_sid);
  END IF;
  v_resp := jsonb_build_object('ok', true, 'repetida', false, 'torneo_iniciado', v_inicio OR app.torneo_iniciado(p_torneo), 'inicio_registrado', v_inicio,
                               'partido', app.json_resultado_5e(pn, v_numero));
  INSERT INTO app.operacion_partido (usuario_id, clave, operacion, torneo_id, partido_id, huella, respuesta) VALUES (v_uid, p_clave, p_operacion, p_torneo, pn.id, v_huella, v_resp);
  PERFORM app.registrar_ejecucion(p_intento);
  RETURN v_resp;
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cn = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5e(v_cn, v_estado);
END $$;

-- ============ 8. Lecturas ============
-- Vista administrativa (dueño u organizador, 2FA): resultados por jornada con las acciones disponibles según estado, rol y RT-14.
CREATE FUNCTION app.obtener_resultados(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; c app.calendario; v_conf uuid[]; v_jornadas jsonb; v_res jsonb; ini app.inicio_torneo;
BEGIN
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid;
  SELECT * INTO c FROM app.calendario WHERE torneo_id = p_torneo AND estado = 'vigente';
  SELECT * INTO ini FROM app.inicio_torneo WHERE torneo_id = p_torneo;
  v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  IF c.id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'calendario', NULL, 'jornadas', '[]'::jsonb, 'resumen', NULL, 'torneo_iniciado', ini.torneo_id IS NOT NULL,
      'inicio', CASE WHEN ini.torneo_id IS NOT NULL THEN jsonb_build_object('partido_id', ini.partido_id, 'iniciado_en', ini.iniciado_en) END,
      'conflicto', jsonb_build_object('equipos', to_jsonb(v_conf), 'puede_ejecutar', cardinality(v_conf) = 0), 'rol_efectivo', a ->> 'rol');
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', j.id, 'numero', j.numero, 'vuelta', j.vuelta, 'estado', j.estado,
           'partidos', (SELECT COALESCE(jsonb_agg(app.json_resultado_5e(p, j.numero) || jsonb_build_object(
                          'editor', (SELECT jsonb_build_object('usuario_id', u.id, 'correo', u.correo) FROM app.asignacion_editor_partido e JOIN app.usuario u ON u.id = e.editor_id
                                      WHERE e.partido_id = p.id AND e.estado = 'activa'),
                          'acciones', app.acciones_partido_5e(p.estado, false, ARRAY[p.local_id, p.visitante_id] && v_conf))
                        ORDER BY p.fecha NULLS LAST, p.hora NULLS LAST, p.id), '[]'::jsonb) FROM app.partido p WHERE p.jornada_id = j.id)) ORDER BY j.numero), '[]'::jsonb)
    INTO v_jornadas FROM app.jornada j WHERE j.calendario_id = c.id;
  SELECT jsonb_build_object('total', count(*), 'programados', count(*) FILTER (WHERE estado = 'programado'), 'en_juego', count(*) FILTER (WHERE estado = 'en_juego'),
           'suspendidos', count(*) FILTER (WHERE estado = 'suspendido'), 'finalizados', count(*) FILTER (WHERE estado = 'finalizado'), 'wo', count(*) FILTER (WHERE estado = 'wo'))
    INTO v_res FROM app.partido WHERE calendario_id = c.id;
  RETURN jsonb_build_object('ok', true, 'calendario', jsonb_build_object('id', c.id, 'version', c.version, 'vueltas', c.vueltas), 'jornadas', v_jornadas, 'resumen', v_res,
    'torneo_iniciado', app.torneo_iniciado(p_torneo),
    'inicio', CASE WHEN ini.torneo_id IS NOT NULL THEN jsonb_build_object('partido_id', ini.partido_id, 'iniciado_en', ini.iniciado_en) END,
    'conflicto', jsonb_build_object('equipos', to_jsonb(v_conf), 'puede_ejecutar', cardinality(v_conf) = 0), 'rol_efectivo', a ->> 'rol');
END $$;

-- Partidos del editor asignado (solo los suyos; sin datos de otros editores ni de otros torneos).
CREATE FUNCTION app.mis_partidos() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('torneo', jsonb_build_object('id', t.id, 'nombre', t.nombre),
             'partido', app.json_resultado_5e(p, j.numero),
             'acciones', CASE WHEN app.es_editor_asignado_5e(p.torneo_id, p.id, v_uid)
                              THEN app.acciones_partido_5e(p.estado, true, ARRAY[p.local_id, p.visitante_id] && app.equipos_en_conflicto_rt14(p.torneo_id, v_uid)) ELSE '[]'::jsonb END)
             ORDER BY t.nombre, p.fecha NULLS LAST, p.hora NULLS LAST, p.id)
      FROM app.asignacion_editor_partido e
      JOIN app.partido p ON p.id = e.partido_id AND p.torneo_id = e.torneo_id
      JOIN app.calendario c ON c.id = p.calendario_id AND c.estado = 'vigente'
      JOIN app.jornada j ON j.id = p.jornada_id
      JOIN app.torneo t ON t.id = p.torneo_id
     WHERE e.editor_id = v_uid AND e.estado = 'activa'
       AND EXISTS (SELECT 1 FROM app.rol_torneo r WHERE r.torneo_id = e.torneo_id AND r.usuario_id = v_uid AND r.rol = 'editor' AND r.estado = 'activa')), '[]'::jsonb));
END $$;

-- Historial de un partido: dueño u organizador (con identidad del actor) o editor asignado (solo el rol del actor).
CREATE FUNCTION app.historial_partido(p_torneo uuid, p_partido uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); a jsonb; v_admin boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  v_admin := app.mfa_requerido(v_uid);
  IF v_admin THEN
    a := app.autorizar_5b(p_torneo);
    IF NOT a ? 'rol' THEN RETURN a; END IF;
  ELSIF NOT app.es_editor_asignado_5e(p_torneo, p_partido, v_uid) THEN
    PERFORM app.registrar_evento('acceso.denegado', v_uid, (app.claims() ->> 'sid')::uuid, 'denegado', jsonb_build_object('motivo', 'sin_permiso', 'origen', '5e'));
    RETURN jsonb_build_object('ok', false, 'codigo', 'acceso_denegado', 'motivo', 'sin_permiso');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo) THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', h.id, 'creado_en', h.creado_en, 'operacion', h.operacion, 'version', h.version_resultante,
             'estado_anterior', h.estado_anterior, 'estado_nuevo', h.estado_nuevo,
             'goles_local_antes', h.goles_local_antes, 'goles_visitante_antes', h.goles_visitante_antes,
             'goles_local_despues', h.goles_local_despues, 'goles_visitante_despues', h.goles_visitante_despues,
             'wo_tipo', h.wo_tipo, 'motivo', h.motivo, 'rol_actor', h.rol_actor, 'origen', h.origen,
             'actor', CASE WHEN v_admin THEN (SELECT u.correo FROM app.usuario u WHERE u.id = h.actor_id) END) ORDER BY h.id DESC)
      FROM app.historial_resultado h WHERE h.torneo_id = p_torneo AND h.partido_id = p_partido), '[]'::jsonb));
END $$;

-- ============ 9. Lista blanca de EXECUTE (solo lo nuevo; lo heredado conserva sus privilegios) ============
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.operar_partido(uuid, uuid, uuid, text, integer, uuid, jsonb), app.obtener_resultados(uuid), app.mis_partidos(), app.historial_partido(uuid, uuid)
  TO authenticated;
