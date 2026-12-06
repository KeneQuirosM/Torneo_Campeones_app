-- 5D · Bloque 1 · P-A (ADR-09.C, CAP-09-P-A): registro de rechazos en una UNIDAD INDEPENDIENTE de la operación.
-- Contrato: 04-diseno-tecnico.md §20. Migración ADITIVA (no toca 5A, 5B ni 5C). Solo desarrollo, datos sintéticos.
--
-- Mecanismo (sin permisos temporales ni controles omitidos):
--   Unidad 1  iniciar_intento(): registra el INTENTO (quién, qué operación, qué torneo, huella de la solicitud) y CONFIRMA.
--   Unidad 2  la operación deportiva se ejecuta consumiendo ese intento. Si cualquier control la deniega (permiso, 2FA, RT-14),
--             la función LANZA una excepción: la transacción entera se revierte, sin cambios parciales. Si prospera, el
--             resultado 'ejecutada' se escribe en la MISMA transacción que los cambios (atómico).
--   Unidad 3  cerrar_intento(): tras el rechazo, la pasarela confirma en una transacción nueva el resultado ('denegada' o
--             'fallida'), el evento de seguridad y la auditoría del rechazo. Un rollback de la unidad 2 NUNCA elimina el rastro,
--             porque el intento ya estaba confirmado en la unidad 1.
--   Verificación: un intento sin resultado (la pasarela cayó entre la unidad 2 y la 3) es detectable (intentos_sin_resultado).
-- Límite documentado: la pasarela es la que transmite a la unidad 3 el código del rechazo recibido de la base; la base impide que un
-- intento ejecutado se reclasifique como rechazado (clave primaria de resultado) y que otro usuario cierre intentos ajenos.
SET ROLE app_owner;

CREATE TABLE app.operacion_sujeta_rt14 (
  operacion    text PRIMARY KEY CHECK (operacion ~ '^[a-z]+\.[a-z_]+$'),
  descripcion  text NOT NULL
);
INSERT INTO app.operacion_sujeta_rt14 (operacion, descripcion) VALUES
  ('calendario.confirmar',  'Generación inicial del calendario (modifica los partidos de todos los equipos)'),
  ('calendario.regenerar',  'Regeneración del calendario (archiva y crea partidos de todos los equipos)'),
  ('partido.ajustar',       'Ajuste manual de un partido (jornada, localía, fecha, hora o sede)'),
  ('editor.asignar',        'Asignación o reasignación de editor a un partido'),
  ('editor.quitar',         'Desasignación de editor de un partido');

CREATE TABLE app.intento_operacion (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id   uuid NOT NULL REFERENCES app.usuario (id),
  sid          uuid,
  operacion    text NOT NULL REFERENCES app.operacion_sujeta_rt14 (operacion),
  torneo_id    uuid,                                       -- sin clave foránea a propósito: el rastro existe aunque el torneo no
  huella       bytea NOT NULL CHECK (octet_length(huella) = 32),   -- sha256 de la solicitud canónica (sin datos personales)
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX intento_operacion_torneo_idx ON app.intento_operacion (torneo_id, creado_en);

CREATE TABLE app.resultado_intento (
  intento_id     uuid PRIMARY KEY REFERENCES app.intento_operacion (id),   -- un solo resultado por intento
  resultado      text NOT NULL CHECK (resultado IN ('ejecutada', 'denegada', 'fallida')),
  codigo         text CHECK (codigo ~ '^[a-z0-9_]{1,64}$'),
  motivo         text CHECK (motivo ~ '^[a-z0-9_]{1,64}$'),
  registrado_en  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resultado_intento_coherente CHECK ((resultado = 'ejecutada') = (codigo IS NULL AND motivo IS NULL))
);
-- Solo anexados (M1): sin UPDATE, DELETE ni TRUNCATE.
CREATE TRIGGER intento_operacion_solo_anexado BEFORE UPDATE OR DELETE ON app.intento_operacion FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER intento_operacion_sin_truncar  BEFORE TRUNCATE ON app.intento_operacion FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER resultado_intento_solo_anexado BEFORE UPDATE OR DELETE ON app.resultado_intento FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER resultado_intento_sin_truncar  BEFORE TRUNCATE ON app.resultado_intento FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

REVOKE ALL ON app.operacion_sujeta_rt14, app.intento_operacion, app.resultado_intento FROM PUBLIC;
ALTER TABLE app.operacion_sujeta_rt14 ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.intento_operacion     ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.resultado_intento     ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.operacion_sujeta_rt14 FORCE ROW LEVEL SECURITY;
ALTER TABLE app.intento_operacion     FORCE ROW LEVEL SECURITY;
ALTER TABLE app.resultado_intento     FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.operacion_sujeta_rt14 FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.intento_operacion     FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.resultado_intento     FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- Catálogo de auditoría de 5D (activo desde esta migración para el rechazo; el resto lo activa la migración 013).
INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('conflicto.rechazado', '5D', true, 'Operación rechazada por conflicto de interés (RT-14); sin cambios persistidos');

-- ============ Unidad 1: registrar el intento (se confirma antes de evaluar nada) ============
CREATE FUNCTION app.iniciar_intento(p_operacion text, p_torneo uuid, p_huella bytea) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  IF p_operacion IS NULL OR NOT EXISTS (SELECT 1 FROM app.operacion_sujeta_rt14 WHERE operacion = p_operacion)
     OR p_huella IS NULL OR octet_length(p_huella) <> 32 THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  INSERT INTO app.intento_operacion (usuario_id, sid, operacion, torneo_id, huella)
  VALUES (v_uid, (app.claims() ->> 'sid')::uuid, p_operacion, p_torneo, p_huella) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ============ Unidad 2 (interno): consumir el intento dentro de la operación ============
-- Bloquea la fila del intento (un intento no se puede ejecutar dos veces ni en paralelo) y exige coincidencia exacta de
-- usuario, sesión, operación y torneo. Cualquier incoherencia es una denegación (TC403) sin cambios.
CREATE FUNCTION app.consumir_intento(p_intento uuid, p_operacion text, p_torneo uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); i app.intento_operacion;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  SELECT * INTO i FROM app.intento_operacion WHERE id = p_intento FOR UPDATE;
  IF NOT FOUND OR i.usuario_id <> v_uid OR i.sid IS DISTINCT FROM (app.claims() ->> 'sid')::uuid
     OR i.operacion <> p_operacion OR i.torneo_id IS DISTINCT FROM p_torneo
     OR i.creado_en < now() - interval '5 minutes'
     OR EXISTS (SELECT 1 FROM app.resultado_intento WHERE intento_id = p_intento) THEN
    RAISE EXCEPTION 'intento_invalido' USING ERRCODE = 'TC403';
  END IF;
END $$;

-- Cierre de la ejecución: el resultado 'ejecutada' se confirma con los cambios, o no existe.
CREATE FUNCTION app.registrar_ejecucion(p_intento uuid) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO app.resultado_intento (intento_id, resultado) VALUES (p_intento, 'ejecutada')
$$;

-- ============ RT-14: conjunto de equipos con conflicto de un actor en un torneo ============
-- Persistencia histórica (Q-45 C): cuentan las asignaciones de delegado vigentes Y las revocadas (historial inmutable de rol_torneo).
-- El levantamiento (RF-ACC-17, prioridad S) no está implementado: sin él, la restricción permanece (falla cerrado).
CREATE FUNCTION app.equipos_en_conflicto_rt14(p_torneo uuid, p_usuario uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT COALESCE(array_agg(DISTINCT r.inscripcion_id), ARRAY[]::uuid[])
    FROM app.rol_torneo r
   WHERE r.torneo_id = p_torneo AND r.usuario_id = p_usuario AND r.rol = 'delegado' AND r.inscripcion_id IS NOT NULL
$$;

-- Autorización de una operación deportiva sujeta a RT-14. LANZA ante cualquier denegación (nunca devuelve un valor que confirme):
--   TC403 'acceso_denegado' (DETAIL = motivo) o TC403 'conflicto_interes'. Se evalúa, en este orden: intento válido, panel (2FA, AAL2),
--   rol efectivo en el torneo y conflicto sobre el conjunto de equipos AFECTADOS (p_equipos NULL = todos los equipos del torneo).
CREATE FUNCTION app.autorizar_5d(p_intento uuid, p_operacion text, p_torneo uuid, p_equipos uuid[] DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_mot text; v_rol text; v_conf uuid[]; v_afect uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  PERFORM app.consumir_intento(p_intento, p_operacion, p_torneo);
  v_mot := app.motivo_denegacion_panel();
  IF v_mot IS NULL THEN
    v_rol := app.rol_efectivo_en_torneo(p_torneo);
    IF v_rol IS NULL THEN v_mot := 'sin_permiso'; END IF;
  END IF;
  IF v_mot IS NULL AND NOT app.mfa_reciente(app.parametro_entero('mfa_reciente_segundos')) THEN v_mot := 'mfa_no_reciente'; END IF;
  IF v_mot IS NOT NULL THEN
    RAISE EXCEPTION 'acceso_denegado' USING ERRCODE = 'TC403', DETAIL = v_mot;
  END IF;
  v_conf := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  IF cardinality(v_conf) > 0 THEN
    v_afect := COALESCE(p_equipos, ARRAY(SELECT id FROM app.inscripcion WHERE torneo_id = p_torneo));
    IF v_afect && v_conf THEN RAISE EXCEPTION 'conflicto_interes' USING ERRCODE = 'TC403', DETAIL = 'rt14'; END IF;
  END IF;
  RETURN jsonb_build_object('rol', v_rol, 'uid', v_uid, 'conflicto', cardinality(v_conf) > 0);
END $$;

-- ============ Unidad 3: registrar el rechazo (transacción nueva, solo la pasarela) ============
CREATE FUNCTION app.cerrar_intento(p_intento uuid, p_resultado text, p_codigo text, p_motivo text) RETURNS jsonb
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
    RAISE EXCEPTION 'intento_ya_resuelto' USING ERRCODE = 'TC409';       -- un intento ejecutado no se reclasifica como rechazado
  END IF;
  INSERT INTO app.resultado_intento (intento_id, resultado, codigo, motivo) VALUES (p_intento, p_resultado, p_codigo, p_motivo);
  v_sid := i.sid;
  IF p_resultado = 'denegada' THEN
    PERFORM app.registrar_evento(CASE WHEN p_codigo = 'conflicto_interes' THEN 'escalada.denegada' ELSE 'acceso.denegado' END,
                                 v_uid, v_sid, 'denegado', jsonb_build_object('motivo', COALESCE(p_motivo, p_codigo), 'origen', '5d'));
    IF p_codigo = 'conflicto_interes' THEN
      v_rol := app.rol_efectivo_en_torneo(i.torneo_id);
      IF v_rol IS NOT NULL THEN
        PERFORM app.registrar_auditoria('conflicto.rechazado', v_uid, v_rol, 'intento_operacion', i.id, i.torneo_id,
                                        NULL, jsonb_build_object('operacion', i.operacion), 'Conflicto de interés RT-14', 'api', v_sid);
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'intento', p_intento, 'resultado', p_resultado);
END $$;

-- Verificación: intentos sin resultado (posible caída de la pasarela entre la unidad 2 y la 3). Solo dueño u organizador del torneo.
CREATE FUNCTION app.intentos_sin_resultado(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb;
BEGIN
  a := app.autorizar_5b(p_torneo, false, false);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('intento', i.id, 'operacion', i.operacion, 'creado_en', i.creado_en) ORDER BY i.creado_en)
      FROM app.intento_operacion i
     WHERE i.torneo_id = p_torneo AND i.creado_en < now() - interval '5 minutes'
       AND NOT EXISTS (SELECT 1 FROM app.resultado_intento r WHERE r.intento_id = i.id)), '[]'::jsonb));
END $$;

-- ============ Lista blanca de EXECUTE ============
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.iniciar_intento(text, uuid, bytea), app.intentos_sin_resultado(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app.cerrar_intento(uuid, text, text, text) TO app_gateway;   -- solo la pasarela, con la identidad ya validada
