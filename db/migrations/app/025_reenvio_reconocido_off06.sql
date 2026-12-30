-- OFF-06 · Reenvío reconocido. La huella de idempotencia incluye la versión; un evento aceptado sobre un cambio ajeno se aplicó con otra versión, así que al
-- reenviarlo (respuesta perdida o envíos simultáneos) la clave parecía reutilizada y un gol ya aplicado volvía como rechazado. `verificar` informa además
-- con qué versión se aplicó ESA clave del propio usuario en ese partido. Mismos permisos y misma firma; no aplica nada ni muestra operaciones ajenas.
-- Registrar la misma secuencia desde dos envíos simultáneos es idempotente.
SET ROLE app_owner;

CREATE OR REPLACE FUNCTION app.serie_sin_conexion(p_partido uuid, p_serie uuid, p_secuencia integer, p_clave uuid, p_accion text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); r app.secuencia_sin_conexion%ROWTYPE; v_max integer; v_rech integer; v_apl integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  IF p_partido IS NULL OR p_serie IS NULL OR p_clave IS NULL OR p_secuencia IS NULL OR p_secuencia < 1 OR p_accion IS NULL OR p_accion NOT IN ('verificar', 'aplicada', 'rechazada')
     OR NOT EXISTS (SELECT 1 FROM app.partido WHERE id = p_partido) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  SELECT * INTO r FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND secuencia = p_secuencia;
  IF p_accion = 'verificar' THEN
    IF r.clave = p_clave OR r.clave IS NULL THEN
      -- La respuesta guardada lleva la versión posterior: la versión con que se aplicó es la anterior.
      SELECT (o.respuesta -> 'partido' ->> 'version')::integer - 1 INTO v_apl FROM (
        SELECT respuesta FROM app.operacion_evento  WHERE usuario_id = v_uid AND clave = p_clave AND partido_id = p_partido
        UNION ALL
        SELECT respuesta FROM app.operacion_partido WHERE usuario_id = v_uid AND clave = p_clave AND partido_id = p_partido) o LIMIT 1;
    END IF;
    IF r.clave IS NOT NULL THEN
      IF r.clave <> p_clave THEN RETURN jsonb_build_object('estado', 'secuencia_reutilizada'); END IF;
      RETURN jsonb_build_object('estado', CASE WHEN r.resultado = 'aplicada' THEN 'duplicada' ELSE 'rechazada_previa' END, 'version_aplicada', v_apl);
    END IF;
    IF EXISTS (SELECT 1 FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND clave = p_clave) THEN
      RETURN jsonb_build_object('estado', 'secuencia_reutilizada');   -- la misma clave con otra secuencia
    END IF;
    SELECT min(secuencia) INTO v_rech FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND resultado = 'rechazada';
    IF v_rech IS NOT NULL AND p_secuencia > v_rech THEN RETURN jsonb_build_object('estado', 'bloqueada_por_rechazo'); END IF;
    SELECT COALESCE(max(secuencia), 0) INTO v_max FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND resultado = 'aplicada';
    RETURN jsonb_build_object('estado', CASE WHEN p_secuencia = v_max + 1 THEN 'siguiente' WHEN p_secuencia > v_max THEN 'hueco' ELSE 'secuencia_reutilizada' END, 'version_aplicada', v_apl);
  END IF;
  IF r.clave IS NULL THEN
    INSERT INTO app.secuencia_sin_conexion (usuario_id, partido_id, serie, secuencia, clave, resultado) VALUES (v_uid, p_partido, p_serie, p_secuencia, p_clave, p_accion)
    ON CONFLICT DO NOTHING;
    IF FOUND THEN RETURN jsonb_build_object('estado', p_accion); END IF;
    SELECT * INTO r FROM app.secuencia_sin_conexion WHERE usuario_id = v_uid AND partido_id = p_partido AND serie = p_serie AND secuencia = p_secuencia;   -- otro envío simultáneo la registró
  END IF;
  IF r.clave IS DISTINCT FROM p_clave OR r.resultado <> p_accion THEN RAISE EXCEPTION 'secuencia_reutilizada' USING ERRCODE = 'TC409'; END IF;
  RETURN jsonb_build_object('estado', p_accion);                      -- ya registrada (idempotente)
END $$;

RESET ROLE;
