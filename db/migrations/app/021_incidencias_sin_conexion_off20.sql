-- OFF-20 / D-9 / RF-ADM-04 · Incidencias de sincronización sin conexión en el servidor. Solo metadatos mínimos (sin nombres, sin contenido de la captura)
-- de las operaciones EN CONFLICTO o RECHAZADAS que el servidor efectivamente recibió. El organizador (o el dueño) solo consulta las de sus torneos.
-- No publica ni reaplica nada. Las filas son solo anexadas; su política de retención (PRV-10) queda pendiente de definición jurídica.
SET ROLE app_owner;

CREATE TABLE app.incidencia_sin_conexion (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  torneo_id  uuid NOT NULL,
  partido_id uuid NOT NULL,
  usuario_id uuid NOT NULL REFERENCES app.usuario (id),
  clave      uuid NOT NULL,
  secuencia  integer NOT NULL CHECK (secuencia >= 1),
  tipo       text NOT NULL CHECK (tipo IN ('partido', 'evento')),
  operacion  text NOT NULL CHECK (operacion IN ('iniciar', 'marcador', 'registrar', 'suspender', 'reanudar', 'finalizar')),
  estado     text NOT NULL CHECK (estado IN ('en_conflicto', 'rechazada')),
  codigo     text NOT NULL CHECK (codigo ~ '^[a-z0-9_]{1,60}$'),
  creado_en  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incidencia_partido_fk FOREIGN KEY (torneo_id, partido_id) REFERENCES app.partido (torneo_id, id),
  CONSTRAINT incidencia_reenvio_uq UNIQUE (usuario_id, clave, estado, codigo)
);
CREATE INDEX incidencia_torneo_idx ON app.incidencia_sin_conexion (torneo_id, id);
REVOKE ALL ON app.incidencia_sin_conexion FROM PUBLIC;
ALTER TABLE app.incidencia_sin_conexion ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.incidencia_sin_conexion FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.incidencia_sin_conexion FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE FUNCTION app.incidencia_sin_conexion_solo_anexado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC409'; END $$;
CREATE TRIGGER incidencia_sin_conexion_anexado BEFORE UPDATE OR DELETE ON app.incidencia_sin_conexion
  FOR EACH ROW EXECUTE FUNCTION app.incidencia_sin_conexion_solo_anexado();

-- Registro (lo llama la pasarela tras clasificar una operación recibida). Solo para quien tiene o tuvo una relación con el partido: editor asignado
-- (vigente o retirado: la reasignación debe poder dejar rastro, CL-47), o dueño/organizador del torneo. Reenvíos: idempotente.
CREATE FUNCTION app.registrar_incidencia_sin_conexion(p_torneo uuid, p_partido uuid, p_clave uuid, p_secuencia integer, p_tipo text, p_operacion text, p_estado text, p_codigo text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); v_n integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  IF p_torneo IS NULL OR p_partido IS NULL OR p_clave IS NULL OR p_secuencia IS NULL OR p_secuencia < 1 OR p_tipo IS NULL OR p_tipo NOT IN ('partido', 'evento')
     OR p_operacion IS NULL OR p_operacion NOT IN ('iniciar', 'marcador', 'registrar', 'suspender', 'reanudar', 'finalizar')
     OR p_estado IS NULL OR p_estado NOT IN ('en_conflicto', 'rechazada') OR p_codigo IS NULL OR p_codigo !~ '^[a-z0-9_]{1,60}$'
     OR NOT EXISTS (SELECT 1 FROM app.partido WHERE id = p_partido AND torneo_id = p_torneo) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  IF NOT (EXISTS (SELECT 1 FROM app.asignacion_editor_partido WHERE torneo_id = p_torneo AND partido_id = p_partido AND editor_id = v_uid)
          OR app.rol_efectivo_en_torneo(p_torneo) IS NOT NULL) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = 'TC403';
  END IF;
  INSERT INTO app.incidencia_sin_conexion (torneo_id, partido_id, usuario_id, clave, secuencia, tipo, operacion, estado, codigo)
    VALUES (p_torneo, p_partido, v_uid, p_clave, p_secuencia, p_tipo, p_operacion, p_estado, p_codigo) ON CONFLICT ON CONSTRAINT incidencia_reenvio_uq DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'registrada', v_n = 1);
END $$;

-- Consulta del organizador/dueño (con panel AAL2): solo su torneo; sin contenido de la captura; el editor se identifica por correo (como el historial 5E).
CREATE FUNCTION app.listar_incidencias_sin_conexion(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); a jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  a := app.autorizar_5b(p_torneo);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  RETURN jsonb_build_object('ok', true,
    'resumen', jsonb_build_object('en_conflicto', (SELECT count(*) FROM app.incidencia_sin_conexion WHERE torneo_id = p_torneo AND estado = 'en_conflicto'),
                                  'rechazadas', (SELECT count(*) FROM app.incidencia_sin_conexion WHERE torneo_id = p_torneo AND estado = 'rechazada')),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'creado_en', i.creado_en, 'partido_id', i.partido_id, 'tipo', i.tipo, 'operacion', i.operacion,
                'secuencia', i.secuencia, 'estado', i.estado, 'codigo', i.codigo, 'editor', (SELECT u.correo FROM app.usuario u WHERE u.id = i.usuario_id)) ORDER BY i.id DESC)
        FROM (SELECT * FROM app.incidencia_sin_conexion WHERE torneo_id = p_torneo ORDER BY id DESC LIMIT 200) i), '[]'::jsonb));
END $$;

RESET ROLE;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.registrar_incidencia_sin_conexion(uuid, uuid, uuid, integer, text, text, text, text), app.listar_incidencias_sin_conexion(uuid) TO authenticated;
