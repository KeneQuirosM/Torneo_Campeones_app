-- RF-ADM-05 · Reenviar una invitación pendiente o vencida. El token es inmutable y de un solo uso: reenviar cierra la anterior y crea otra con el
-- mismo correo, rol y ámbito, en una sola transacción. Reutiliza «invitar» (misma autorización, mismas reglas); quien reenvía pasa a ser quien invita.
SET ROLE app_owner;

INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('invitacion.reenviada', '5C', true, 'Invitación reemplazada por una nueva con el mismo destinatario, rol y ámbito (sin correo ni token)');

CREATE FUNCTION app.reenviar_invitacion(p_invitacion uuid, p_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; i app.invitacion; v_antes text; r jsonb;
BEGIN
  SELECT * INTO i FROM app.invitacion WHERE id = p_invitacion;
  -- De dueño u organizador (o inexistente): solo el dueño, con segundo factor reciente si designa a otro dueño. De editor o delegado: también el organizador del torneo.
  IF NOT FOUND THEN a := app.autorizar_5c(NULL, true, true, false);
  ELSIF i.rol IN ('dueno', 'organizador') THEN a := app.autorizar_5c(NULL, true, true, i.rol = 'dueno');
  ELSE a := app.autorizar_5c(i.torneo_id, false, false, false); END IF;
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid;
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  SELECT * INTO i FROM app.invitacion WHERE id = p_invitacion FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  v_antes := app.estado_invitacion_5c(i);
  IF v_antes NOT IN ('pendiente', 'vencida') THEN RAISE EXCEPTION 'invitacion_no_pendiente' USING ERRCODE = 'TC409'; END IF;
  -- Antes de cerrar la anterior: el rechazo se devuelve como valor y no debe dejar cambios a medias.
  IF i.correo = (SELECT correo FROM app.usuario WHERE id = v_uid) THEN
    RETURN app.rechazo_5c('escalada.denegada', 'autoinvitacion', 'invitacion_rechazada', 'autoinvitacion');
  END IF;
  IF v_antes = 'pendiente' THEN
    UPDATE app.invitacion SET estado = 'revocada', revocada_por = v_uid, revocada_en = now() WHERE id = i.id;
  END IF;
  r := app.invitar(p_hash, i.correo, i.rol, i.torneo_id, i.inscripcion_id, i.motivo);
  IF NOT COALESCE((r ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'conflicto' USING ERRCODE = 'TC409'; END IF;   -- deshace el cierre de la anterior
  PERFORM app.registrar_auditoria('invitacion.reenviada', v_uid, a ->> 'rol', 'invitacion', i.id, i.torneo_id, jsonb_build_object('estado', v_antes),
                                  jsonb_build_object('estado', CASE v_antes WHEN 'pendiente' THEN 'revocada' ELSE 'vencida' END, 'rol', i.rol,
                                                     'reemplazada_por', r #>> '{invitacion,id}'), NULL, 'api', (app.claims() ->> 'sid')::uuid);
  RETURN r;
END $$;

RESET ROLE;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.reenviar_invitacion(uuid, text) TO authenticated;
