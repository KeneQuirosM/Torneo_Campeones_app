-- 5E-3 · Secuencia sin conexión en el servidor (OFF-25, OFF-07, D-11). Registra, por usuario, partido y «serie» de la cola del dispositivo, qué secuencias
-- se aplicaron y cuáles fueron rechazadas, para que (a) un lote posterior no se aplique si falta una operación anterior (hueco o lote fuera de orden),
-- (b) nada posterior a una operación rechazada se aplique, y (c) una operación rechazada no pueda volverse válida reenviándola (sin recuperación
-- automática, D-11). No sustituye la idempotencia de `operar_partido`/`operar_evento` (que sigue siendo la garantía OFF-06) ni la autorización (OFF-22).
-- No contiene datos personales: solo identificadores, secuencia y clave de la operación.
SET ROLE app_owner;

CREATE TABLE app.secuencia_sin_conexion (
  usuario_id  uuid NOT NULL REFERENCES app.usuario (id),
  partido_id  uuid NOT NULL REFERENCES app.partido (id),
  serie       uuid NOT NULL,
  secuencia   integer NOT NULL CHECK (secuencia >= 1),
  clave       uuid NOT NULL,
  resultado   text NOT NULL CHECK (resultado IN ('aplicada', 'rechazada')),
  creado_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, partido_id, serie, secuencia),
  CONSTRAINT secuencia_sin_conexion_clave_uq UNIQUE (usuario_id, partido_id, serie, clave)
);
REVOKE ALL ON app.secuencia_sin_conexion FROM PUBLIC;
ALTER TABLE app.secuencia_sin_conexion ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.secuencia_sin_conexion FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.secuencia_sin_conexion FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- Anexado: el registro de una secuencia no se modifica ni se borra desde la aplicación.
CREATE FUNCTION app.secuencia_sin_conexion_solo_anexado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC409'; END $$;
CREATE TRIGGER secuencia_sin_conexion_anexado BEFORE UPDATE OR DELETE ON app.secuencia_sin_conexion
  FOR EACH ROW EXECUTE FUNCTION app.secuencia_sin_conexion_solo_anexado();

-- p_accion: 'verificar' (antes de aplicar), 'aplicada' | 'rechazada' (después). Solo opera sobre la propia cola del usuario autenticado.
-- Estados de verificar: siguiente | duplicada | hueco | rechazada_previa | bloqueada_por_rechazo | secuencia_reutilizada.
CREATE FUNCTION app.serie_sin_conexion(p_partido uuid, p_serie uuid, p_secuencia integer, p_clave uuid, p_accion text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); r app.secuencia_sin_conexion%ROWTYPE; v_max integer; v_rech integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  IF p_partido IS NULL OR p_serie IS NULL OR p_clave IS NULL OR p_secuencia IS NULL OR p_secuencia < 1 OR p_accion IS NULL OR p_accion NOT IN ('verificar', 'aplicada', 'rechazada')
     OR NOT EXISTS (SELECT 1 FROM app.partido WHERE id = p_partido) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  SELECT * INTO r FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND secuencia = p_secuencia;
  IF p_accion = 'verificar' THEN
    IF FOUND THEN
      IF r.clave <> p_clave THEN RETURN jsonb_build_object('estado', 'secuencia_reutilizada'); END IF;
      RETURN jsonb_build_object('estado', CASE WHEN r.resultado = 'aplicada' THEN 'duplicada' ELSE 'rechazada_previa' END);
    END IF;
    IF EXISTS (SELECT 1 FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND clave = p_clave) THEN
      RETURN jsonb_build_object('estado', 'secuencia_reutilizada');   -- la misma clave con otra secuencia
    END IF;
    SELECT min(secuencia) INTO v_rech FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND resultado = 'rechazada';
    IF v_rech IS NOT NULL AND p_secuencia > v_rech THEN RETURN jsonb_build_object('estado', 'bloqueada_por_rechazo'); END IF;
    SELECT COALESCE(max(secuencia), 0) INTO v_max FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND resultado = 'aplicada';
    RETURN jsonb_build_object('estado', CASE WHEN p_secuencia = v_max + 1 THEN 'siguiente' WHEN p_secuencia > v_max THEN 'hueco' ELSE 'secuencia_reutilizada' END);
  END IF;
  IF FOUND THEN
    IF r.clave <> p_clave OR r.resultado <> p_accion THEN RAISE EXCEPTION 'secuencia_reutilizada' USING ERRCODE = 'TC409'; END IF;
    RETURN jsonb_build_object('estado', p_accion);                    -- ya registrada (idempotente)
  END IF;
  INSERT INTO app.secuencia_sin_conexion (usuario_id, partido_id, serie, secuencia, clave, resultado) VALUES (v_uid, p_partido, p_serie, p_secuencia, p_clave, p_accion);
  RETURN jsonb_build_object('estado', p_accion);
END $$;

RESET ROLE;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.serie_sin_conexion(uuid, uuid, integer, uuid, text) TO authenticated;
