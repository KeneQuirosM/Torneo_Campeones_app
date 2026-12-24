-- RF-ACC-17 / RT-14 / Q-45 C · Levantamiento de la restricción HISTÓRICA de conflicto de interés. Solo otro dueño activo, sin conflicto respecto del mismo
-- equipo y torneo, con motivo y auditoría; sin autoaprobación. No concede roles ni permisos: solo deja de contar una asignación de delegado ya revocada.
-- El levantamiento se vincula a cada asignación revocada, así que una asignación nueva del mismo equipo vuelve a restringir por sí sola.
SET ROLE app_owner;

INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('conflicto.levantado', '5C', true, 'Restricción histórica de conflicto de interés levantada por otro dueño, con motivo');

CREATE TABLE app.levantamiento_conflicto (
  asignacion_id  uuid PRIMARY KEY REFERENCES app.rol_torneo (id),
  torneo_id      uuid NOT NULL,
  usuario_id     uuid NOT NULL REFERENCES app.usuario (id),
  inscripcion_id uuid NOT NULL,
  aprobado_por   uuid NOT NULL REFERENCES app.usuario (id),
  motivo         text NOT NULL CHECK (char_length(btrim(motivo)) BETWEEN 1 AND 200),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT levantamiento_inscripcion_fk FOREIGN KEY (torneo_id, inscripcion_id) REFERENCES app.inscripcion (torneo_id, id),
  CONSTRAINT levantamiento_sin_autoaprobacion CHECK (aprobado_por <> usuario_id)
);
CREATE INDEX levantamiento_torneo_idx ON app.levantamiento_conflicto (torneo_id, usuario_id);
REVOKE ALL ON app.levantamiento_conflicto FROM PUBLIC;
ALTER TABLE app.levantamiento_conflicto ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.levantamiento_conflicto FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.levantamiento_conflicto FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE TRIGGER levantamiento_solo_anexado BEFORE UPDATE OR DELETE ON app.levantamiento_conflicto FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER levantamiento_sin_truncar BEFORE TRUNCATE ON app.levantamiento_conflicto FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

-- Única fuente de RT-14: todas las operaciones la consultan. Cuenta toda asignación de delegado, salvo la REVOCADA que además fue levantada.
CREATE OR REPLACE FUNCTION app.equipos_en_conflicto_rt14(p_torneo uuid, p_usuario uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT COALESCE(array_agg(DISTINCT r.inscripcion_id), ARRAY[]::uuid[])
    FROM app.rol_torneo r
   WHERE r.torneo_id = p_torneo AND r.usuario_id = p_usuario AND r.rol = 'delegado' AND r.inscripcion_id IS NOT NULL
     AND NOT (r.estado = 'revocada' AND EXISTS (SELECT 1 FROM app.levantamiento_conflicto l WHERE l.asignacion_id = r.id))
$$;

-- ¿La persona es hoy dueña, u organizadora de este torneo? (solo a ellas las restringe RT-14)
CREATE FUNCTION app.administra_torneo_5c(p_torneo uuid, p_usuario uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.rol_usuario g WHERE g.usuario_id = p_usuario AND g.estado = 'vigente' AND (g.rol = 'dueno' OR (g.rol = 'organizador'
           AND EXISTS (SELECT 1 FROM app.rol_torneo a WHERE a.torneo_id = p_torneo AND a.usuario_id = p_usuario AND a.rol = 'organizador' AND a.estado = 'activa'))))
$$;

CREATE FUNCTION app.levantar_conflicto(p_torneo uuid, p_usuario uuid, p_equipo uuid, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid := app.usuario_actual(); v_rol text; v_sid uuid := (app.claims() ->> 'sid')::uuid; v_motivo text; v_neg text; v_n integer;
BEGIN
  a := app.autorizar_5c(p_torneo, false, true, false);
  IF NOT a ? 'rol' THEN v_neg := 'sin_autoridad';
  ELSIF p_usuario = v_uid THEN v_neg := 'autoaprobacion';
  ELSIF p_equipo = ANY (app.equipos_en_conflicto_rt14(p_torneo, v_uid)) THEN v_neg := 'aprobador_en_conflicto'; END IF;
  IF v_neg IS NOT NULL THEN
    -- RF-AUD-06: el intento sin autoridad de quien administra el torneo queda auditado con el equipo; el rechazo se devuelve como valor para que persista.
    v_rol := app.rol_efectivo_en_torneo(p_torneo);
    IF v_rol IS NOT NULL AND EXISTS (SELECT 1 FROM app.inscripcion WHERE id = p_equipo AND torneo_id = p_torneo) THEN
      PERFORM app.registrar_auditoria('conflicto.rechazado', v_uid, v_rol, 'inscripcion', p_equipo, p_torneo, NULL,
                                      jsonb_build_object('operacion', 'levantar_conflicto', 'razon', v_neg, 'usuario_id', p_usuario), 'Levantamiento sin autoridad', 'api', v_sid);
    END IF;
    IF v_neg = 'sin_autoridad' THEN RETURN a; END IF;
    RETURN app.rechazo_5c('escalada.denegada', v_neg, 'levantamiento_rechazado', v_neg);
  END IF;
  v_rol := a ->> 'rol';
  v_motivo := app.motivo_valido_5c(p_motivo, true);
  IF p_usuario IS NULL OR p_equipo IS NULL OR NOT EXISTS (SELECT 1 FROM app.inscripcion WHERE id = p_equipo AND torneo_id = p_torneo)
     OR NOT app.administra_torneo_5c(p_torneo, p_usuario) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  -- Serializa levantamientos y revocaciones simultáneos sobre las mismas asignaciones; lo que sigue ya ve lo confirmado.
  PERFORM 1 FROM app.rol_torneo WHERE torneo_id = p_torneo AND usuario_id = p_usuario AND inscripcion_id = p_equipo AND rol = 'delegado' ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM app.rol_torneo WHERE torneo_id = p_torneo AND usuario_id = p_usuario AND inscripcion_id = p_equipo AND rol = 'delegado' AND estado = 'activa') THEN
    RAISE EXCEPTION 'delegado_vigente' USING ERRCODE = 'TC409';
  END IF;
  INSERT INTO app.levantamiento_conflicto (asignacion_id, torneo_id, usuario_id, inscripcion_id, aprobado_por, motivo)
  SELECT r.id, r.torneo_id, r.usuario_id, r.inscripcion_id, v_uid, v_motivo FROM app.rol_torneo r
   WHERE r.torneo_id = p_torneo AND r.usuario_id = p_usuario AND r.inscripcion_id = p_equipo AND r.rol = 'delegado' AND r.estado = 'revocada'
     AND NOT EXISTS (SELECT 1 FROM app.levantamiento_conflicto l WHERE l.asignacion_id = r.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE EXCEPTION 'sin_restriccion' USING ERRCODE = 'TC409'; END IF;
  PERFORM app.registrar_auditoria('conflicto.levantado', v_uid, v_rol, 'inscripcion', p_equipo, p_torneo, jsonb_build_object('usuario_id', p_usuario, 'restriccion', 'historica'),
                                  jsonb_build_object('usuario_id', p_usuario, 'restriccion', 'levantada'), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Dueño y organizador del torneo ven quién está restringido y por qué. `puede_levantar` es informativo: la decisión la repite `levantar_conflicto`.
CREATE FUNCTION app.listar_conflictos(p_torneo uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid := app.usuario_actual(); v_propios uuid[];
BEGIN
  a := app.autorizar_5c(p_torneo, false, false, false);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_propios := app.equipos_en_conflicto_rt14(p_torneo, v_uid);
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('usuario_id', x.usuario_id, 'correo', u.correo, 'equipo_id', x.inscripcion_id, 'equipo', n.nombre, 'estado', x.estado,
             'levantado_por', CASE WHEN x.estado = 'levantado' THEN l.correo END, 'motivo', CASE WHEN x.estado = 'levantado' THEN l.motivo END,
             'levantado_en', CASE WHEN x.estado = 'levantado' THEN l.creado_en END,
             'puede_levantar', x.estado = 'historico' AND a ->> 'rol' = 'dueno' AND x.usuario_id <> v_uid AND NOT x.inscripcion_id = ANY (v_propios))
             ORDER BY u.correo, n.nombre)
      FROM (SELECT r.usuario_id, r.inscripcion_id,
                   CASE WHEN bool_or(r.estado = 'activa') THEN 'vigente' WHEN r.inscripcion_id = ANY (app.equipos_en_conflicto_rt14(p_torneo, r.usuario_id)) THEN 'historico' ELSE 'levantado' END AS estado
              FROM app.rol_torneo r WHERE r.torneo_id = p_torneo AND r.rol = 'delegado' AND app.administra_torneo_5c(p_torneo, r.usuario_id)
             GROUP BY r.usuario_id, r.inscripcion_id) x
      JOIN app.usuario u ON u.id = x.usuario_id JOIN app.inscripcion n ON n.id = x.inscripcion_id
      LEFT JOIN LATERAL (SELECT z.motivo, z.creado_en, q.correo FROM app.levantamiento_conflicto z JOIN app.usuario q ON q.id = z.aprobado_por
                          WHERE z.torneo_id = p_torneo AND z.usuario_id = x.usuario_id AND z.inscripcion_id = x.inscripcion_id ORDER BY z.creado_en DESC LIMIT 1) l ON true), '[]'::jsonb));
END $$;

RESET ROLE;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.levantar_conflicto(uuid, uuid, uuid, text), app.listar_conflictos(uuid) TO authenticated;
