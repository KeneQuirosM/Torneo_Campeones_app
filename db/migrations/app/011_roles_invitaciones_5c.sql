-- 5C · Roles, permisos e invitaciones (SOLO desarrollo; invitaciones SIMULADAS). Contrato: 04-diseno-tecnico.md §19.
-- Migración ADITIVA: no reescribe migraciones históricas de 5A ni de 5B. Decisiones: D-C1 a D-C4 (aprobadas 2026-12-06).
--   D-C1  La decisión de autorización de negocio la toman las funciones de PostgreSQL DENTRO de la transacción que aplica la
--         operación («servidor» = pasarela + funciones de la base). La pasarela valida identidad, sesión, nivel y esquema.
--         RLS, restricciones y disparadores quedan como defensas independientes.
--   D-C2  P-B (denegación devuelta como valor que confirma la unidad) y M1 (solo anexado por permisos y disparadores).
--   D-C3  Editor y delegado tienen ámbito SOLO en rol_torneo; rol_usuario conserva únicamente roles globales sin ámbito.
--   D-C4  auditoria.rol_actor admite editor, delegado y sistema.
SET ROLE app_owner;

-- ============ 1. rol_usuario: solo roles globales (D-C3) + historial de revocación ============
ALTER TABLE app.rol_usuario DROP CONSTRAINT rol_ambito_reservado_5a;
ALTER TABLE app.rol_usuario ADD CONSTRAINT rol_usuario_sin_ambito CHECK (ambito_tipo IS NULL AND ambito_id IS NULL);
COMMENT ON CONSTRAINT rol_usuario_sin_ambito ON app.rol_usuario IS
  '5C (D-C3): rol_usuario conserva SOLO roles globales. El ámbito de editor, delegado y organizador por torneo vive únicamente en app.rol_torneo; así ninguna consulta puede confundir un rol con ámbito con un rol global.';
ALTER TABLE app.rol_usuario
  ADD COLUMN hasta             timestamptz,
  ADD COLUMN concedido_por     uuid REFERENCES app.usuario (id),
  ADD COLUMN revocado_por      uuid REFERENCES app.usuario (id),
  ADD COLUMN motivo_revocacion text CHECK (motivo_revocacion IS NULL OR char_length(btrim(motivo_revocacion)) BETWEEN 1 AND 200);
ALTER TABLE app.rol_usuario ADD CONSTRAINT rol_usuario_estado_coherente CHECK (
  (estado = 'vigente' AND hasta IS NULL AND revocado_por IS NULL AND motivo_revocacion IS NULL) OR
  (estado = 'revocado' AND hasta IS NOT NULL));

CREATE FUNCTION app.rol_usuario_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  -- Solo anexado con cierre: la única modificación es vigente → revocado.
  IF NOT (OLD.estado = 'vigente' AND NEW.estado = 'revocado')
     OR (to_jsonb(NEW) - 'estado' - 'hasta' - 'revocado_por' - 'motivo_revocacion')
        IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'hasta' - 'revocado_por' - 'motivo_revocacion') THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  NEW.hasta := COALESCE(NEW.hasta, now());
  IF OLD.rol = 'dueno' THEN
    -- Último dueño activo (RT-06): serializado con un bloqueo, también ante revocaciones simultáneas.
    PERFORM pg_advisory_xact_lock(hashtext('5c:ultimo_dueno'));
    IF NOT EXISTS (SELECT 1 FROM app.rol_usuario r JOIN app.usuario u ON u.id = r.usuario_id
                    WHERE r.rol = 'dueno' AND r.estado = 'vigente' AND u.estado = 'activo' AND r.id <> OLD.id) THEN
      RAISE EXCEPTION 'ultimo_dueno_activo' USING ERRCODE = 'TC409';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rol_usuario_antes_actualizar BEFORE UPDATE ON app.rol_usuario FOR EACH ROW EXECUTE FUNCTION app.rol_usuario_antes_actualizar();
CREATE TRIGGER rol_usuario_sin_borrar BEFORE DELETE ON app.rol_usuario FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();

-- ============ 2. Invitaciones simuladas (solo el HASH del token; el token nunca se almacena) ============
INSERT INTO app.parametro_plataforma (clave, valor_entero, minimo, maximo, provisional, descripcion) VALUES
  ('invitacion_vigencia_dias', 7, 1, 30, true, 'Vigencia de una invitación simulada. PROVISIONAL (RF-ACC-02: 7 días propuestos).');

CREATE TABLE app.invitacion (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash         bytea NOT NULL CONSTRAINT invitacion_token_hash_uq UNIQUE CHECK (octet_length(token_hash) = 32),
  correo             text NOT NULL CONSTRAINT invitacion_correo_formato CHECK (correo = lower(correo) AND correo = btrim(correo)
                                                    AND char_length(correo) <= 254 AND correo ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  rol                text NOT NULL CHECK (rol IN ('dueno', 'organizador', 'editor', 'delegado')),
  torneo_id          uuid REFERENCES app.torneo (id),
  inscripcion_id     uuid,
  invitado_por       uuid NOT NULL REFERENCES app.usuario (id),
  motivo             text CHECK (motivo IS NULL OR char_length(btrim(motivo)) BETWEEN 1 AND 200),
  creada_en          timestamptz NOT NULL DEFAULT now(),
  vence_en           timestamptz NOT NULL,
  estado             text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aceptada', 'revocada', 'vencida')),
  aceptada_por       uuid REFERENCES app.usuario (id),
  aceptada_en        timestamptz,
  revocada_por       uuid REFERENCES app.usuario (id),
  revocada_en        timestamptz,
  CONSTRAINT invitacion_inscripcion_del_torneo FOREIGN KEY (torneo_id, inscripcion_id) REFERENCES app.inscripcion (torneo_id, id),
  CONSTRAINT invitacion_ambito_por_rol CHECK (
    (rol = 'dueno'       AND torneo_id IS NULL AND inscripcion_id IS NULL) OR
    (rol = 'organizador' AND inscripcion_id IS NULL) OR
    (rol = 'editor'      AND torneo_id IS NOT NULL AND inscripcion_id IS NULL) OR
    (rol = 'delegado'    AND torneo_id IS NOT NULL AND inscripcion_id IS NOT NULL)),
  CONSTRAINT invitacion_vence_despues CHECK (vence_en > creada_en),
  CONSTRAINT invitacion_estado_coherente CHECK (
    (estado = 'pendiente' AND aceptada_por IS NULL AND aceptada_en IS NULL AND revocada_por IS NULL AND revocada_en IS NULL) OR
    (estado = 'aceptada'  AND aceptada_por IS NOT NULL AND aceptada_en IS NOT NULL AND revocada_por IS NULL) OR
    (estado = 'revocada'  AND revocada_por IS NOT NULL AND revocada_en IS NOT NULL AND aceptada_por IS NULL) OR
    (estado = 'vencida'   AND aceptada_por IS NULL AND revocada_por IS NULL))
);
-- Una pendiente por correo, rol y torneo (un segundo equipo del mismo torneo para el mismo delegado se rechaza: Q-38 b).
CREATE UNIQUE INDEX invitacion_pendiente_uq ON app.invitacion
  (correo, rol, COALESCE(torneo_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE estado = 'pendiente';
CREATE INDEX invitacion_torneo_idx ON app.invitacion (torneo_id, creada_en DESC, id);

CREATE FUNCTION app.invitacion_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.estado <> 'pendiente' OR NEW.estado = 'pendiente'
     OR (to_jsonb(NEW) - 'estado' - 'aceptada_por' - 'aceptada_en' - 'revocada_por' - 'revocada_en')
        IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'aceptada_por' - 'aceptada_en' - 'revocada_por' - 'revocada_en') THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invitacion_antes_actualizar BEFORE UPDATE ON app.invitacion FOR EACH ROW EXECUTE FUNCTION app.invitacion_antes_actualizar();
CREATE TRIGGER invitacion_sin_borrar BEFORE DELETE ON app.invitacion FOR EACH ROW EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER invitacion_sin_truncar BEFORE TRUNCATE ON app.invitacion FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

-- ============ 3. rol_torneo: ámbito por torneo (organizador, editor, delegado). Mismas columnas que asignacion_organizador ============
CREATE TABLE app.rol_torneo (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  torneo_id          uuid NOT NULL REFERENCES app.torneo (id),
  usuario_id         uuid NOT NULL REFERENCES app.usuario (id),
  rol                text NOT NULL CHECK (rol IN ('organizador', 'editor', 'delegado')),
  inscripcion_id     uuid,
  estado             text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'revocada')),
  desde              timestamptz NOT NULL DEFAULT now(),
  hasta              timestamptz,
  origen             text NOT NULL CHECK (origen IN ('creacion', 'dueno', 'invitacion')),
  asignado_por       uuid NOT NULL REFERENCES app.usuario (id),
  motivo_alta        text NOT NULL CHECK (char_length(btrim(motivo_alta)) BETWEEN 1 AND 200),
  revocado_por       uuid REFERENCES app.usuario (id),
  motivo_revocacion  text CHECK (motivo_revocacion IS NULL OR char_length(btrim(motivo_revocacion)) BETWEEN 1 AND 200),
  invitacion_id      uuid REFERENCES app.invitacion (id),
  CONSTRAINT rol_torneo_inscripcion_del_torneo FOREIGN KEY (torneo_id, inscripcion_id) REFERENCES app.inscripcion (torneo_id, id),
  CONSTRAINT rol_torneo_delegado_con_equipo CHECK ((rol = 'delegado') = (inscripcion_id IS NOT NULL)),
  CONSTRAINT rol_torneo_origen_invitacion CHECK ((origen = 'invitacion') = (invitacion_id IS NOT NULL)),
  CONSTRAINT rol_torneo_estado_coherente CHECK (
    (estado = 'activa'   AND hasta IS NULL AND revocado_por IS NULL AND motivo_revocacion IS NULL) OR
    (estado = 'revocada' AND hasta IS NOT NULL AND revocado_por IS NOT NULL AND motivo_revocacion IS NOT NULL AND hasta >= desde)),
  CONSTRAINT rol_torneo_creacion_es_autoasignacion_del_creador CHECK (origen <> 'creacion' OR (rol = 'organizador' AND asignado_por = usuario_id))
);
CREATE UNIQUE INDEX rol_torneo_activa_uq           ON app.rol_torneo (torneo_id, usuario_id, rol) WHERE estado = 'activa';
-- Un delegado lo es de un solo equipo por torneo, también con altas simultáneas (RF-ACC-13, IN-02-21); un delegado activo por equipo (valor por defecto).
CREATE UNIQUE INDEX rol_torneo_delegado_uq         ON app.rol_torneo (torneo_id, usuario_id) WHERE rol = 'delegado' AND estado = 'activa';
CREATE UNIQUE INDEX rol_torneo_delegado_equipo_uq  ON app.rol_torneo (inscripcion_id) WHERE rol = 'delegado' AND estado = 'activa';
CREATE INDEX rol_torneo_usuario_idx                ON app.rol_torneo (usuario_id) WHERE estado = 'activa';
CREATE INDEX rol_torneo_torneo_idx                 ON app.rol_torneo (torneo_id, desde, id);

-- Migración de las asignaciones de 5B (misma transacción, con conteo y suma de control). Después la tabla antigua queda de solo lectura.
DO $$
DECLARE v_antes integer; v_despues integer; v_sum_antes text; v_sum_despues text;
BEGIN
  SELECT count(*), md5(COALESCE(string_agg(concat_ws('|', id, torneo_id, usuario_id, estado, desde, hasta, origen, asignado_por, motivo_alta, revocado_por, motivo_revocacion), ';' ORDER BY id), ''))
    INTO v_antes, v_sum_antes FROM app.asignacion_organizador;
  INSERT INTO app.rol_torneo (id, torneo_id, usuario_id, rol, estado, desde, hasta, origen, asignado_por, motivo_alta, revocado_por, motivo_revocacion)
  SELECT id, torneo_id, usuario_id, 'organizador', estado, desde, hasta, origen, asignado_por, motivo_alta, revocado_por, motivo_revocacion FROM app.asignacion_organizador;
  SELECT count(*), md5(COALESCE(string_agg(concat_ws('|', id, torneo_id, usuario_id, estado, desde, hasta, origen, asignado_por, motivo_alta, revocado_por, motivo_revocacion), ';' ORDER BY id), ''))
    INTO v_despues, v_sum_despues FROM app.rol_torneo;
  IF v_antes <> v_despues OR v_sum_antes <> v_sum_despues THEN
    RAISE EXCEPTION 'migracion_asignaciones_inconsistente (% filas antes, % después)', v_antes, v_despues;
  END IF;
END $$;

-- La tabla de 5B queda como HISTORIAL de solo lectura: una prueba centinela verifica que no haya dos fuentes escribibles.
DROP TRIGGER asignacion_antes_insertar ON app.asignacion_organizador;
DROP TRIGGER asignacion_antes_actualizar ON app.asignacion_organizador;
DROP TRIGGER asignacion_sin_borrar ON app.asignacion_organizador;
DROP FUNCTION app.asignacion_antes_insertar();
DROP FUNCTION app.asignacion_antes_actualizar();
CREATE FUNCTION app.asignacion_historica_solo_lectura() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN RAISE EXCEPTION 'tabla_historica_solo_lectura' USING ERRCODE = 'TC403'; END $$;
CREATE TRIGGER asignacion_solo_lectura BEFORE INSERT OR UPDATE OR DELETE ON app.asignacion_organizador FOR EACH ROW EXECUTE FUNCTION app.asignacion_historica_solo_lectura();
COMMENT ON TABLE app.asignacion_organizador IS '5C: historial de solo lectura de las asignaciones de 5B. La fuente de verdad es app.rol_torneo.';

-- Defensas independientes de la capa de datos (D-C1): reimponen quién puede conceder y revocar sin confiar en las funciones.
CREATE FUNCTION app.rol_torneo_antes_insertar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_inscrito boolean;
BEGIN
  IF NEW.estado <> 'activa' THEN RAISE EXCEPTION 'alta_debe_ser_activa' USING ERRCODE = 'TC422'; END IF;
  -- El destinatario debe ser una cuenta activa; el bloqueo FOR SHARE serializa con una desactivación o revocación concurrente.
  PERFORM 1 FROM app.usuario WHERE id = NEW.usuario_id AND estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'destino_inactivo' USING ERRCODE = 'TC403'; END IF;
  IF NEW.rol = 'organizador' THEN
    PERFORM 1 FROM app.rol_usuario r WHERE r.usuario_id = NEW.usuario_id AND r.rol = 'organizador' AND r.estado = 'vigente' FOR SHARE OF r;
    IF NOT FOUND THEN RAISE EXCEPTION 'destino_sin_rol_organizador' USING ERRCODE = 'TC403'; END IF;
  END IF;
  IF NEW.origen = 'creacion' THEN
    -- Solo el creador, en la MISMA transacción que creó el torneo, y como primera asignación del torneo (D-3).
    IF NOT EXISTS (SELECT 1 FROM app.torneo t WHERE t.id = NEW.torneo_id AND t.creado_por = NEW.usuario_id AND t.txid_creacion = pg_current_xact_id())
       OR EXISTS (SELECT 1 FROM app.rol_torneo a WHERE a.torneo_id = NEW.torneo_id) THEN
      RAISE EXCEPTION 'autoasignacion_no_permitida' USING ERRCODE = 'TC403';
    END IF;
  ELSE
    IF NEW.asignado_por = NEW.usuario_id THEN RAISE EXCEPTION 'autoasignacion_no_permitida' USING ERRCODE = 'TC403'; END IF;
    IF EXISTS (SELECT 1 FROM app.rol_usuario r JOIN app.usuario u ON u.id = r.usuario_id
                WHERE r.usuario_id = NEW.asignado_por AND r.rol = 'dueno' AND r.estado = 'vigente' AND u.estado = 'activo') THEN
      NULL;                                                        -- el dueño concede cualquiera de los tres roles
    ELSIF NEW.rol IN ('editor', 'delegado') AND EXISTS (
            SELECT 1 FROM app.rol_usuario r JOIN app.rol_torneo a ON a.usuario_id = r.usuario_id
              JOIN app.usuario u ON u.id = r.usuario_id
             WHERE r.usuario_id = NEW.asignado_por AND r.rol = 'organizador' AND r.estado = 'vigente' AND u.estado = 'activo'
               AND a.torneo_id = NEW.torneo_id AND a.rol = 'organizador' AND a.estado = 'activa') THEN
      NULL;                                                        -- el organizador solo concede editor y delegado, solo en sus torneos
    ELSE
      RAISE EXCEPTION 'concesion_sin_autoridad' USING ERRCODE = 'TC403';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rol_torneo_antes_insertar BEFORE INSERT ON app.rol_torneo FOR EACH ROW EXECUTE FUNCTION app.rol_torneo_antes_insertar();

CREATE FUNCTION app.rol_torneo_antes_actualizar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT (OLD.estado = 'activa' AND NEW.estado = 'revocada')
     OR (to_jsonb(NEW) - 'estado' - 'hasta' - 'revocado_por' - 'motivo_revocacion')
        IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'hasta' - 'revocado_por' - 'motivo_revocacion') THEN
    RAISE EXCEPTION 'registro_solo_anexado' USING ERRCODE = 'TC403';
  END IF;
  IF EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = NEW.revocado_por AND r.rol = 'dueno' AND r.estado = 'vigente') THEN
    NULL;                                                          -- el dueño revoca cualquier rol por torneo
  ELSIF NEW.rol IN ('editor', 'delegado') AND EXISTS (
          SELECT 1 FROM app.rol_usuario r JOIN app.rol_torneo a ON a.usuario_id = r.usuario_id
           WHERE r.usuario_id = NEW.revocado_por AND r.rol = 'organizador' AND r.estado = 'vigente'
             AND a.torneo_id = NEW.torneo_id AND a.rol = 'organizador' AND a.estado = 'activa' AND a.id <> NEW.id) THEN
    NULL;                                                          -- el organizador revoca editor/delegado de sus torneos
  ELSE
    RAISE EXCEPTION 'revocacion_sin_autoridad' USING ERRCODE = 'TC403';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rol_torneo_antes_actualizar BEFORE UPDATE ON app.rol_torneo FOR EACH ROW EXECUTE FUNCTION app.rol_torneo_antes_actualizar();
CREATE TRIGGER rol_torneo_sin_borrar  BEFORE DELETE   ON app.rol_torneo FOR EACH ROW       EXECUTE FUNCTION app.impedir_modificacion();
CREATE TRIGGER rol_torneo_sin_truncar BEFORE TRUNCATE ON app.rol_torneo FOR EACH STATEMENT EXECUTE FUNCTION app.impedir_modificacion();

-- Privilegios y RLS: ningún rol de API accede a las tablas (solo funciones públicas).
REVOKE ALL ON app.invitacion, app.rol_torneo FROM PUBLIC;
ALTER TABLE app.invitacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.rol_torneo ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.invitacion FORCE ROW LEVEL SECURITY;
ALTER TABLE app.rol_torneo FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.invitacion FOR ALL TO app_owner USING (true) WITH CHECK (true);
CREATE POLICY propietario ON app.rol_torneo FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- ============ 4. Auditoría (D-C4) y catálogos RF-AUD-02 de 5C ============
ALTER TABLE app.auditoria DROP CONSTRAINT auditoria_rol_actor_check;
ALTER TABLE app.auditoria ADD CONSTRAINT auditoria_rol_actor_5c CHECK (rol_actor IN ('dueno', 'organizador', 'editor', 'delegado', 'sistema'));
INSERT INTO app.tipo_auditoria (accion, modulo, activo, descripcion) VALUES
  ('invitacion.creada',   '5C', true, 'Invitación simulada creada (sin correo ni token)'),
  ('invitacion.aceptada', '5C', true, 'Invitación aceptada y rol concedido'),
  ('invitacion.revocada', '5C', true, 'Invitación pendiente revocada'),
  ('rol.concedido',       '5C', true, 'Rol global o por torneo concedido'),
  ('rol.revocado',        '5C', true, 'Rol global o por torneo revocado'),
  ('dueno.designado',     '5C', true, 'Segundo dueño designado'),
  ('dueno.revocado',      '5C', true, 'Rol de dueño revocado (con protección del último dueño)');
UPDATE app.tipo_evento_seguridad SET activo = true WHERE tipo IN ('escalada.denegada', 'invitacion.rechazada');

-- ============ 5. Lector y escritor únicos de la autoridad por torneo (5B → 5C: solo cambian sus cuerpos) ============
CREATE OR REPLACE FUNCTION app.rol_efectivo_en_torneo(p_torneo uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual();
BEGIN
  IF v_uid IS NULL OR p_torneo IS NULL OR NOT EXISTS (SELECT 1 FROM app.torneo WHERE id = p_torneo) THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = v_uid AND rol = 'dueno' AND estado = 'vigente') THEN RETURN 'dueno'; END IF;
  IF EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = v_uid AND r.rol = 'organizador' AND r.estado = 'vigente')
     AND EXISTS (SELECT 1 FROM app.rol_torneo a WHERE a.torneo_id = p_torneo AND a.usuario_id = v_uid AND a.rol = 'organizador' AND a.estado = 'activa') THEN
    RETURN 'organizador';
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION app.escribir_asignacion_5b(p_operacion text, p_torneo uuid, p_usuario uuid, p_origen text, p_actor uuid, p_motivo text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  IF p_operacion = 'alta' THEN
    INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta)
    VALUES (p_torneo, p_usuario, 'organizador', p_origen, p_actor, p_motivo) RETURNING id INTO v_id;
  ELSIF p_operacion = 'revocacion' THEN
    UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = p_actor, motivo_revocacion = p_motivo
     WHERE torneo_id = p_torneo AND usuario_id = p_usuario AND rol = 'organizador' AND estado = 'activa' RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  ELSE
    RAISE EXCEPTION 'operacion_invalida' USING ERRCODE = 'TC422';
  END IF;
  RETURN v_id;
END $$;

-- Las dos lecturas de organizadores de 5B pasan a la fuente única rol_torneo (solo filas con rol = 'organizador').
CREATE OR REPLACE FUNCTION app.listar_asignaciones(p_torneo uuid, p_limite integer DEFAULT NULL, p_cursor text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_lim integer; v_c record; v_items jsonb := '[]'::jsonb; v_n integer := 0; v_sig text := NULL; s record;
BEGIN
  a := app.autorizar_5b(p_torneo, false, true);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_lim := app.limite_pagina_5b(p_limite); v_c := app.leer_cursor_5b(p_cursor);
  FOR s IN SELECT x.id, x.usuario_id, u.correo, x.estado, x.origen, x.desde, x.hasta, x.motivo_alta, x.motivo_revocacion
             FROM app.rol_torneo x JOIN app.usuario u ON u.id = x.usuario_id
            WHERE x.torneo_id = p_torneo AND x.rol = 'organizador' AND (v_c.id IS NULL OR (x.desde, x.id) < (v_c.ts, v_c.id))
            ORDER BY x.desde DESC, x.id DESC LIMIT v_lim + 1
  LOOP
    v_n := v_n + 1;
    IF v_n > v_lim THEN EXIT; END IF;
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', s.id, 'usuario_id', s.usuario_id, 'correo', s.correo, 'estado', s.estado,
                'origen', s.origen, 'desde', s.desde, 'hasta', s.hasta, 'motivo_alta', s.motivo_alta, 'motivo_revocacion', s.motivo_revocacion));
    v_sig := app.codificar_cursor_5b(s.desde, s.id);
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'items', v_items, 'siguiente', CASE WHEN v_n > v_lim THEN v_sig END);
END $$;

CREATE OR REPLACE FUNCTION app.listar_candidatos_organizador(p_torneo uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb;
BEGIN
  a := app.autorizar_5b(p_torneo, false, true);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  RETURN jsonb_build_object('ok', true, 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('usuario_id', u.id, 'correo', u.correo) ORDER BY u.correo)
      FROM (SELECT x.id, x.correo FROM app.usuario x
             WHERE x.estado = 'activo'
               AND EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = x.id AND r.rol = 'organizador' AND r.estado = 'vigente')
               AND NOT EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = x.id AND r.rol = 'dueno' AND r.estado = 'vigente')
               AND NOT EXISTS (SELECT 1 FROM app.rol_torneo s WHERE s.torneo_id = p_torneo AND s.usuario_id = x.id AND s.rol = 'organizador' AND s.estado = 'activa')
             ORDER BY x.correo LIMIT 100) u), '[]'::jsonb));
END $$;

-- Traducción de restricciones (reemplaza el cuerpo de 5B conservando todos sus códigos y añadiendo los de 5C).
CREATE OR REPLACE FUNCTION app.error_restriccion_5b(p_restriccion text, p_estado text) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_estado = '23505' THEN
    RAISE EXCEPTION '%', CASE p_restriccion
      WHEN 'torneo_temporada_nombre_uq'    THEN 'torneo_duplicado'
      WHEN 'inscripcion_nombre_uq'         THEN 'equipo_nombre_duplicado'
      WHEN 'inscripcion_abreviatura_uq'    THEN 'equipo_abreviatura_duplicada'
      WHEN 'asignacion_activa_uq'          THEN 'asignacion_duplicada'
      WHEN 'rol_torneo_activa_uq'          THEN 'asignacion_duplicada'
      WHEN 'rol_torneo_delegado_uq'        THEN 'delegado_en_otro_equipo'
      WHEN 'rol_torneo_delegado_equipo_uq' THEN 'equipo_con_delegado'
      WHEN 'invitacion_pendiente_uq'       THEN 'invitacion_duplicada'
      WHEN 'rol_usuario_vigente_uq'        THEN 'acceso_existente'
      ELSE 'conflicto' END USING ERRCODE = 'TC409';
  END IF;
  RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
END $$;

-- ============ 6. Ayudantes internos de 5C ============
-- Denegación de 5C: igual que autorizar_5b (valor + evento) y, además, evento de escalada ante un intento sin facultad.
CREATE FUNCTION app.autorizar_5c(p_torneo uuid, p_global boolean, p_solo_dueno boolean, p_mfa_reciente boolean) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid;
BEGIN
  a := app.autorizar_5b(p_torneo, p_global, p_solo_dueno, p_mfa_reciente);
  IF NOT a ? 'rol' AND (a ->> 'motivo') IN ('sin_permiso', 'sin_rol_administrativo') THEN
    v_uid := app.usuario_actual();
    PERFORM app.registrar_evento('escalada.denegada', v_uid, (app.claims() ->> 'sid')::uuid, 'denegado',
                                 jsonb_build_object('motivo', a ->> 'motivo', 'origen', '5c'));
  END IF;
  RETURN a;
END $$;

CREATE FUNCTION app.rechazo_5c(p_tipo text, p_motivo text, p_codigo text, p_publico text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.registrar_evento(p_tipo, app.usuario_actual(), NULLIF(app.claims() ->> 'sid', '')::uuid, 'denegado',
                               jsonb_build_object('motivo', p_motivo, 'origen', '5c'));
  RETURN jsonb_build_object('ok', false, 'codigo', p_codigo, 'motivo', p_publico);
END $$;

CREATE FUNCTION app.motivo_valido_5c(p_motivo text, p_obligatorio boolean) RETURNS text
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v text := btrim(p_motivo);
BEGIN
  IF v IS NULL OR v = '' THEN
    IF p_obligatorio THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
    RETURN NULL;
  END IF;
  IF char_length(v) > 200 OR v ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  RETURN v;
END $$;

-- Estado efectivo de una invitación (el vencimiento se evalúa al leer).
CREATE FUNCTION app.estado_invitacion_5c(i app.invitacion) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN i.estado = 'pendiente' AND i.vence_en <= now() THEN 'vencida' ELSE i.estado END
$$;

CREATE FUNCTION app.json_invitacion_5c(i app.invitacion) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', i.id, 'correo', i.correo, 'rol', i.rol, 'torneo_id', i.torneo_id, 'inscripcion_id', i.inscripcion_id,
                            'estado', app.estado_invitacion_5c(i), 'creada_en', i.creada_en, 'vence_en', i.vence_en,
                            'torneo', (SELECT t.nombre FROM app.torneo t WHERE t.id = i.torneo_id),
                            'equipo', (SELECT n.nombre FROM app.inscripcion n WHERE n.id = i.inscripcion_id))
$$;

-- ¿Conserva el invitador la autoridad para conceder este rol? (se reevalúa al aceptar: una invitación huérfana no concede nada)
CREATE FUNCTION app.invitador_con_autoridad_5c(i app.invitacion) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.rol_usuario r JOIN app.usuario u ON u.id = r.usuario_id
                  WHERE r.usuario_id = i.invitado_por AND r.rol = 'dueno' AND r.estado = 'vigente' AND u.estado = 'activo')
      OR (i.rol IN ('editor', 'delegado') AND EXISTS (
            SELECT 1 FROM app.rol_usuario r JOIN app.usuario u ON u.id = r.usuario_id
              JOIN app.rol_torneo a ON a.usuario_id = r.usuario_id
             WHERE r.usuario_id = i.invitado_por AND r.rol = 'organizador' AND r.estado = 'vigente' AND u.estado = 'activo'
               AND a.torneo_id = i.torneo_id AND a.rol = 'organizador' AND a.estado = 'activa'))
$$;

CREATE FUNCTION app.rol_actor_5c(p_usuario uuid, p_torneo uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM app.rol_usuario WHERE usuario_id = p_usuario AND rol = 'dueno' AND estado = 'vigente') THEN 'dueno' ELSE 'organizador' END
$$;

-- Concesión por invitación (interna; todo o nada dentro de la transacción de quien la invoca).
CREATE FUNCTION app.conceder_por_invitacion_5c(i app.invitacion, p_usuario uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_rol_inv text := app.rol_actor_5c(i.invitado_por, i.torneo_id); v_id uuid; v_motivo text := COALESCE(i.motivo, 'Invitación aceptada');
BEGIN
  IF i.rol IN ('dueno', 'organizador') THEN
    INSERT INTO app.rol_usuario (usuario_id, rol, concedido_por) VALUES (p_usuario, i.rol, i.invitado_por) RETURNING id INTO v_id;
    PERFORM app.registrar_auditoria(CASE WHEN i.rol = 'dueno' THEN 'dueno.designado' ELSE 'rol.concedido' END, i.invitado_por, v_rol_inv,
                                    'rol_usuario', v_id, NULL, NULL, jsonb_build_object('usuario_id', p_usuario, 'rol', i.rol), v_motivo, 'sistema', NULL);
    IF i.rol = 'organizador' AND i.torneo_id IS NOT NULL THEN
      INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta, invitacion_id)
      VALUES (i.torneo_id, p_usuario, 'organizador', 'invitacion', i.invitado_por, v_motivo, i.id) RETURNING id INTO v_id;
      PERFORM app.registrar_auditoria('torneo.organizador_asignado', i.invitado_por, v_rol_inv, 'rol_torneo', v_id, i.torneo_id, NULL,
                                      jsonb_build_object('usuario_id', p_usuario, 'origen', 'invitacion'), v_motivo, 'sistema', NULL);
    END IF;
  ELSE
    INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta, invitacion_id)
    VALUES (i.torneo_id, p_usuario, i.rol, i.inscripcion_id, 'invitacion', i.invitado_por, v_motivo, i.id) RETURNING id INTO v_id;
    PERFORM app.registrar_auditoria('rol.concedido', i.invitado_por, v_rol_inv, 'rol_torneo', v_id, i.torneo_id, NULL,
                                    jsonb_build_object('usuario_id', p_usuario, 'rol', i.rol, 'inscripcion_id', i.inscripcion_id), v_motivo, 'sistema', NULL);
  END IF;
  UPDATE app.invitacion SET estado = 'aceptada', aceptada_por = p_usuario, aceptada_en = now() WHERE id = i.id;
  RETURN jsonb_build_object('rol', i.rol, 'torneo_id', i.torneo_id, 'inscripcion_id', i.inscripcion_id,
                            'mfa_requerido', i.rol IN ('dueno', 'organizador'));
END $$;

-- ============ 7. Funciones públicas ============
-- 7.1 Invitar. El token lo genera la PASARELA; la base recibe solo su hash (sha256 en hexadecimal).
CREATE FUNCTION app.invitar(p_hash text, p_correo text, p_rol text, p_torneo uuid, p_inscripcion uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_correo text := lower(btrim(p_correo)); v_motivo text; v_id uuid;
        v_inv app.invitacion; v_estado text; v_cons text; v_propio text;
BEGIN
  IF p_rol NOT IN ('dueno', 'organizador', 'editor', 'delegado') THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  -- Autorización: el dueño invita a cualquiera (dueño con segundo factor reciente); el organizador solo editor y delegado de sus torneos.
  IF p_rol IN ('dueno', 'organizador') THEN a := app.autorizar_5c(NULL, true, true, p_rol = 'dueno');
  ELSE a := app.autorizar_5c(p_torneo, false, false, false); END IF;
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  v_motivo := app.motivo_valido_5c(p_motivo, p_rol = 'dueno');
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR v_correo !~ '^[^@[:space:]]+@[^@[:space:]]+$' OR char_length(v_correo) > 254
     OR (p_rol = 'dueno' AND (p_torneo IS NOT NULL OR p_inscripcion IS NOT NULL))
     OR (p_rol = 'organizador' AND p_inscripcion IS NOT NULL)
     OR (p_rol = 'editor' AND (p_torneo IS NULL OR p_inscripcion IS NOT NULL))
     OR (p_rol = 'delegado' AND (p_torneo IS NULL OR p_inscripcion IS NULL))
     OR (p_torneo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.torneo WHERE id = p_torneo))
     OR (p_inscripcion IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.inscripcion WHERE id = p_inscripcion AND torneo_id = p_torneo)) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  -- Nadie se invita a sí mismo (D-3): rechazo devuelto como valor, con evento de escalada.
  SELECT correo INTO v_propio FROM app.usuario WHERE id = v_uid;
  IF v_correo = v_propio THEN
    RETURN app.rechazo_5c('escalada.denegada', 'autoinvitacion', 'invitacion_rechazada', 'autoinvitacion');
  END IF;
  -- Una invitación pendiente vencida de la misma clave se cierra para permitir una nueva.
  UPDATE app.invitacion SET estado = 'vencida'
   WHERE correo = v_correo AND rol = p_rol AND COALESCE(torneo_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(p_torneo, '00000000-0000-0000-0000-000000000000'::uuid)
     AND estado = 'pendiente' AND vence_en <= now();
  -- ¿Ya tiene ese acceso? (la cuenta existe y conserva el rol)
  IF EXISTS (SELECT 1 FROM app.usuario u WHERE u.correo = v_correo AND (
        (p_rol IN ('dueno', 'organizador') AND EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = u.id AND r.rol = p_rol AND r.estado = 'vigente'))
     OR (p_rol IN ('editor', 'delegado') AND EXISTS (SELECT 1 FROM app.rol_torneo t WHERE t.usuario_id = u.id AND t.torneo_id = p_torneo AND t.rol = p_rol AND t.estado = 'activa')))) THEN
    RAISE EXCEPTION 'acceso_existente' USING ERRCODE = 'TC409';
  END IF;
  INSERT INTO app.invitacion (token_hash, correo, rol, torneo_id, inscripcion_id, invitado_por, motivo, vence_en)
  VALUES (decode(p_hash, 'hex'), v_correo, p_rol, p_torneo, p_inscripcion, v_uid, v_motivo,
          now() + make_interval(days => app.parametro_entero('invitacion_vigencia_dias')))
  RETURNING * INTO v_inv;
  PERFORM app.registrar_auditoria('invitacion.creada', v_uid, v_rol, 'invitacion', v_inv.id, p_torneo, NULL,
                                  jsonb_build_object('rol', p_rol, 'inscripcion_id', p_inscripcion, 'vence_en', v_inv.vence_en), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'invitacion', app.json_invitacion_5c(v_inv));
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

-- 7.2 Listar invitaciones (dueño: todas; organizador: editor y delegado de sus torneos).
CREATE FUNCTION app.listar_invitaciones(p_torneo uuid, p_limite integer, p_cursor text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_lim integer := app.limite_pagina_5b(p_limite); c record; v_items jsonb; v_n integer;
BEGIN
  a := app.autorizar_5c(p_torneo, p_torneo IS NULL, p_torneo IS NULL, false);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol';
  SELECT * INTO c FROM app.leer_cursor_5b(p_cursor);
  WITH x AS (
    SELECT i.* FROM app.invitacion i
     WHERE (p_torneo IS NULL OR i.torneo_id = p_torneo)
       AND (v_rol = 'dueno' OR (i.rol IN ('editor', 'delegado') AND app.rol_efectivo_en_torneo(i.torneo_id) IS NOT NULL))
       AND (c.ts IS NULL OR (i.creada_en, i.id) < (c.ts, c.id))
     ORDER BY i.creada_en DESC, i.id DESC LIMIT v_lim + 1)
  SELECT count(*), COALESCE(jsonb_agg(app.json_invitacion_5c(x) ORDER BY x.creada_en DESC, x.id DESC) FILTER (WHERE true), '[]'::jsonb) INTO v_n, v_items FROM x;
  RETURN jsonb_build_object('ok', true,
    'items', CASE WHEN v_n > v_lim THEN v_items - v_lim ELSE v_items END,
    'siguiente', CASE WHEN v_n > v_lim THEN (SELECT app.codificar_cursor_5b((e ->> 'creada_en')::timestamptz, (e ->> 'id')::uuid) FROM jsonb_array_elements(v_items) WITH ORDINALITY t(e, n) WHERE n = v_lim) END,
    'acciones', jsonb_build_object('invitar_organizador', v_rol = 'dueno', 'invitar_dueno', v_rol = 'dueno'));
END $$;

-- 7.3 Revocar una invitación pendiente.
CREATE FUNCTION app.revocar_invitacion(p_invitacion uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_motivo text; i app.invitacion; v_torneo uuid;
BEGIN
  SELECT torneo_id INTO v_torneo FROM app.invitacion WHERE id = p_invitacion;
  -- Invitación de organizador o dueño (o inexistente): solo el dueño; las de editor/delegado: dueño u organizador del torneo.
  IF NOT FOUND THEN a := app.autorizar_5c(NULL, true, true, false);
  ELSIF (SELECT rol FROM app.invitacion WHERE id = p_invitacion) IN ('dueno', 'organizador') THEN a := app.autorizar_5c(NULL, true, true, false);
  ELSE a := app.autorizar_5c(v_torneo, false, false, false); END IF;
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  v_motivo := app.motivo_valido_5c(p_motivo, true);
  SELECT * INTO i FROM app.invitacion WHERE id = p_invitacion FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  IF app.estado_invitacion_5c(i) <> 'pendiente' THEN RAISE EXCEPTION 'invitacion_no_pendiente' USING ERRCODE = 'TC409'; END IF;
  UPDATE app.invitacion SET estado = 'revocada', revocada_por = v_uid, revocada_en = now() WHERE id = i.id RETURNING * INTO i;
  PERFORM app.registrar_auditoria('invitacion.revocada', v_uid, v_rol, 'invitacion', i.id, i.torneo_id, jsonb_build_object('estado', 'pendiente'),
                                  jsonb_build_object('estado', 'revocada', 'rol', i.rol), v_motivo, 'api', v_sid);
  RETURN jsonb_build_object('ok', true, 'invitacion', app.json_invitacion_5c(i));
END $$;

-- 7.4 Aceptar una invitación con una cuenta EXISTENTE (sesión válida). Poseer el enlace no demuestra la identidad:
-- el correo de la sesión debe coincidir con el invitado. Vencida, usada, revocada o ajena: misma respuesta genérica.
CREATE FUNCTION app.aceptar_invitacion(p_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual(); i app.invitacion; v_correo text; r jsonb; v_estado text; v_cons text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  SELECT correo INTO v_correo FROM app.usuario WHERE id = v_uid;
  SELECT * INTO i FROM app.invitacion WHERE token_hash = decode(p_hash, 'hex') FOR UPDATE;
  IF NOT FOUND OR app.estado_invitacion_5c(i) <> 'pendiente' THEN
    RETURN app.rechazo_5c('invitacion.rechazada', 'no_valida', 'invitacion_rechazada', 'invitacion_no_valida');
  END IF;
  IF i.correo <> v_correo THEN
    RETURN app.rechazo_5c('invitacion.rechazada', 'correo_distinto', 'invitacion_rechazada', 'invitacion_no_valida');
  END IF;
  IF NOT app.invitador_con_autoridad_5c(i) THEN
    RETURN app.rechazo_5c('invitacion.rechazada', 'invitador_sin_autoridad', 'invitacion_rechazada', 'invitacion_no_valida');
  END IF;
  r := app.conceder_por_invitacion_5c(i, v_uid);
  PERFORM app.registrar_auditoria('invitacion.aceptada', v_uid, i.rol, 'invitacion', i.id, i.torneo_id, jsonb_build_object('estado', 'pendiente'),
                                  jsonb_build_object('estado', 'aceptada', 'rol', i.rol), NULL, 'api', (app.claims() ->> 'sid')::uuid);
  RETURN jsonb_build_object('ok', true, 'acceso', r);
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

-- 7.5 Canje para una cuenta NUEVA (único camino de alta de cuentas, RF-ACC-01). Solo la pasarela puede invocarla, y crea la
-- credencial de desarrollo en la MISMA transacción. La cuenta se crea con el correo de la invitación.
CREATE FUNCTION app.canjear_invitacion_nueva(p_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE i app.invitacion; v_uid uuid; r jsonb; v_estado text; v_cons text;
BEGIN
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
  SELECT * INTO i FROM app.invitacion WHERE token_hash = decode(p_hash, 'hex') FOR UPDATE;
  IF NOT FOUND OR app.estado_invitacion_5c(i) <> 'pendiente' THEN
    RETURN app.rechazo_5c('invitacion.rechazada', 'no_valida', 'invitacion_rechazada', 'invitacion_no_valida');
  END IF;
  IF EXISTS (SELECT 1 FROM app.usuario WHERE correo = i.correo) THEN
    RETURN app.rechazo_5c('invitacion.rechazada', 'cuenta_existente', 'invitacion_rechazada', 'invitacion_no_valida');
  END IF;
  IF NOT app.invitador_con_autoridad_5c(i) THEN
    RETURN app.rechazo_5c('invitacion.rechazada', 'invitador_sin_autoridad', 'invitacion_rechazada', 'invitacion_no_valida');
  END IF;
  INSERT INTO app.usuario (correo) VALUES (i.correo) RETURNING id INTO v_uid;
  r := app.conceder_por_invitacion_5c(i, v_uid);
  PERFORM app.registrar_auditoria('invitacion.aceptada', v_uid, i.rol, 'invitacion', i.id, i.torneo_id, jsonb_build_object('estado', 'pendiente'),
                                  jsonb_build_object('estado', 'aceptada', 'rol', i.rol, 'cuenta_nueva', true), NULL, 'sistema', NULL);
  RETURN jsonb_build_object('ok', true, 'usuario_id', v_uid, 'acceso', r);
EXCEPTION
  WHEN unique_violation OR check_violation OR not_null_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_cons = CONSTRAINT_NAME;
    PERFORM app.error_restriccion_5b(v_cons, v_estado);
END $$;

-- 7.6 Revocar un acceso (rol global o por torneo). Efecto inmediato: la autoridad se lee en cada operación.
CREATE FUNCTION app.revocar_acceso(p_usuario uuid, p_rol text, p_torneo uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_uid uuid; v_rol text; v_sid uuid; v_motivo text; v_id uuid; v_n integer; r record;
BEGIN
  IF p_usuario IS NULL OR p_rol NOT IN ('dueno', 'organizador', 'editor', 'delegado')
     OR (p_rol = 'dueno' AND p_torneo IS NOT NULL) OR (p_rol IN ('editor', 'delegado') AND p_torneo IS NULL) THEN
    RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422';
  END IF;
  IF p_torneo IS NULL THEN a := app.autorizar_5c(NULL, true, true, p_rol = 'dueno');                -- rol global: solo el dueño
  ELSIF p_rol = 'organizador' THEN a := app.autorizar_5c(p_torneo, false, true, false);              -- asignación de organizador: solo el dueño
  ELSE a := app.autorizar_5c(p_torneo, false, false, false); END IF;                                 -- editor/delegado: dueño u organizador del torneo
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_uid := (a ->> 'uid')::uuid; v_rol := a ->> 'rol'; v_sid := (app.claims() ->> 'sid')::uuid;
  v_motivo := app.motivo_valido_5c(p_motivo, true);
  IF p_torneo IS NULL THEN
    IF p_rol = 'dueno' THEN
      -- Último dueño activo (RT-06): comprobación previa bajo bloqueo (denegación como valor, P-B); el disparador es el respaldo.
      PERFORM pg_advisory_xact_lock(hashtext('5c:ultimo_dueno'));
      IF NOT EXISTS (SELECT 1 FROM app.rol_usuario x JOIN app.usuario u ON u.id = x.usuario_id
                      WHERE x.rol = 'dueno' AND x.estado = 'vigente' AND u.estado = 'activo' AND x.usuario_id <> p_usuario) THEN
        RETURN app.rechazo_5c('acceso.denegado', 'ultimo_dueno', 'operacion_rechazada', 'ultimo_dueno');
      END IF;
    END IF;
    UPDATE app.rol_usuario SET estado = 'revocado', hasta = now(), revocado_por = v_uid, motivo_revocacion = v_motivo
     WHERE usuario_id = p_usuario AND rol = p_rol AND estado = 'vigente' RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
    PERFORM app.registrar_auditoria(CASE WHEN p_rol = 'dueno' THEN 'dueno.revocado' ELSE 'rol.revocado' END, v_uid, v_rol, 'rol_usuario', v_id, NULL,
                                    jsonb_build_object('usuario_id', p_usuario, 'rol', p_rol, 'estado', 'vigente'),
                                    jsonb_build_object('usuario_id', p_usuario, 'rol', p_rol, 'estado', 'revocado'), v_motivo, 'api', v_sid);
    IF p_rol = 'organizador' THEN
      -- Sus asignaciones por torneo quedan cerradas (ya eran inertes sin el rol global); se conserva el historial.
      FOR r IN SELECT id, torneo_id FROM app.rol_torneo WHERE usuario_id = p_usuario AND rol = 'organizador' AND estado = 'activa' ORDER BY id LOOP
        UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = v_uid, motivo_revocacion = 'Revocación del rol global de organizador' WHERE id = r.id;
        PERFORM app.registrar_auditoria('torneo.organizador_revocado', v_uid, v_rol, 'rol_torneo', r.id, r.torneo_id, NULL,
                                        jsonb_build_object('usuario_id', p_usuario, 'estado', 'revocada'), 'Revocación del rol global de organizador', 'api', v_sid);
      END LOOP;
    END IF;
  ELSE
    UPDATE app.rol_torneo SET estado = 'revocada', hasta = now(), revocado_por = v_uid, motivo_revocacion = v_motivo
     WHERE torneo_id = p_torneo AND usuario_id = p_usuario AND rol = p_rol AND estado = 'activa' RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'entrada_invalida' USING ERRCODE = 'TC422'; END IF;
    PERFORM app.registrar_auditoria(CASE WHEN p_rol = 'organizador' THEN 'torneo.organizador_revocado' ELSE 'rol.revocado' END, v_uid, v_rol, 'rol_torneo', v_id, p_torneo,
                                    jsonb_build_object('usuario_id', p_usuario, 'rol', p_rol, 'estado', 'activa'),
                                    jsonb_build_object('usuario_id', p_usuario, 'rol', p_rol, 'estado', 'revocada'), v_motivo, 'api', v_sid);
  END IF;
  RETURN jsonb_build_object('ok', true, 'revocado', jsonb_build_object('usuario_id', p_usuario, 'rol', p_rol, 'torneo_id', p_torneo));
END $$;

-- 7.7 Ver usuarios y roles (matriz 8): el dueño ve los globales y los de cualquier torneo; el organizador, los de sus torneos.
CREATE FUNCTION app.listar_accesos(p_torneo uuid, p_limite integer, p_cursor text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_rol text; v_lim integer := app.limite_pagina_5b(p_limite); c record; v_items jsonb; v_n integer;
BEGIN
  a := app.autorizar_5c(p_torneo, p_torneo IS NULL, p_torneo IS NULL, false);
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_rol := a ->> 'rol';
  SELECT * INTO c FROM app.leer_cursor_5b(p_cursor);
  IF p_torneo IS NULL THEN
    WITH x AS (
      SELECT r.id, r.rol, r.estado, r.desde, u.id AS usuario_id, u.correo FROM app.rol_usuario r JOIN app.usuario u ON u.id = r.usuario_id
       WHERE r.rol IN ('dueno', 'organizador') AND (c.ts IS NULL OR (r.desde, r.id) < (c.ts, c.id))
       ORDER BY r.desde DESC, r.id DESC LIMIT v_lim + 1)
    SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'ambito', 'global', 'usuario_id', x.usuario_id, 'correo', x.correo, 'rol', x.rol,
             'estado', CASE WHEN x.estado = 'vigente' THEN 'activa' ELSE 'revocada' END, 'desde', x.desde, 'torneo_id', NULL, 'equipo', NULL) ORDER BY x.desde DESC, x.id DESC), '[]'::jsonb)
      INTO v_n, v_items FROM x;
  ELSE
    WITH x AS (
      SELECT t.*, u.correo, n.nombre AS equipo FROM app.rol_torneo t JOIN app.usuario u ON u.id = t.usuario_id LEFT JOIN app.inscripcion n ON n.id = t.inscripcion_id
       WHERE t.torneo_id = p_torneo AND (c.ts IS NULL OR (t.desde, t.id) < (c.ts, c.id))
       ORDER BY t.desde DESC, t.id DESC LIMIT v_lim + 1)
    SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'ambito', 'torneo', 'usuario_id', x.usuario_id, 'correo', x.correo, 'rol', x.rol,
             'estado', x.estado, 'desde', x.desde, 'hasta', x.hasta, 'torneo_id', x.torneo_id, 'equipo', x.equipo, 'origen', x.origen,
             'motivo_alta', x.motivo_alta, 'motivo_revocacion', x.motivo_revocacion) ORDER BY x.desde DESC, x.id DESC), '[]'::jsonb)
      INTO v_n, v_items FROM x;
  END IF;
  RETURN jsonb_build_object('ok', true, 'items', CASE WHEN v_n > v_lim THEN v_items - v_lim ELSE v_items END,
    'siguiente', CASE WHEN v_n > v_lim THEN (SELECT app.codificar_cursor_5b((e ->> 'desde')::timestamptz, (e ->> 'id')::uuid) FROM jsonb_array_elements(v_items) WITH ORDINALITY t(e, n) WHERE n = v_lim) END,
    'rol_efectivo', v_rol);
END $$;

-- 7.8 Mis accesos: lo que la propia cuenta puede hacer (cualquier sesión válida, también editor y delegado). No decide nada ajeno.
CREATE FUNCTION app.mis_accesos()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_uid uuid := app.usuario_actual();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'sesion_no_vigente' USING ERRCODE = 'TC401'; END IF;
  RETURN jsonb_build_object('ok', true,
    'globales', COALESCE((SELECT jsonb_agg(jsonb_build_object('rol', r.rol, 'desde', r.desde) ORDER BY r.rol) FROM app.rol_usuario r
                           WHERE r.usuario_id = v_uid AND r.estado = 'vigente' AND r.rol IN ('dueno', 'organizador')), '[]'::jsonb),
    'por_torneo', COALESCE((SELECT jsonb_agg(jsonb_build_object('rol', t.rol, 'torneo_id', t.torneo_id, 'torneo', o.nombre, 'temporada', o.temporada,
                                                             'equipo', n.nombre, 'desde', t.desde) ORDER BY o.nombre, t.rol)
                             FROM app.rol_torneo t JOIN app.torneo o ON o.id = t.torneo_id LEFT JOIN app.inscripcion n ON n.id = t.inscripcion_id
                            WHERE t.usuario_id = v_uid AND t.estado = 'activa'
                              AND (t.rol <> 'organizador' OR EXISTS (SELECT 1 FROM app.rol_usuario r WHERE r.usuario_id = v_uid AND r.rol = 'organizador' AND r.estado = 'vigente'))), '[]'::jsonb));
END $$;

-- 7.9 Consultar la auditoría (matriz 9): el dueño ve todo; el organizador, solo sus torneos; editor y delegado, nada.
CREATE FUNCTION app.listar_auditoria(p_torneo uuid, p_limite integer, p_cursor text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a jsonb; v_rol text; v_lim integer := app.limite_pagina_5b(p_limite); v_cur bigint; v_items jsonb; v_n integer;
BEGIN
  a := app.autorizar_5c(p_torneo, p_torneo IS NULL, p_torneo IS NULL, false);   -- sin torneo: solo el dueño
  IF NOT a ? 'rol' THEN RETURN a; END IF;
  v_rol := a ->> 'rol';
  IF p_cursor IS NOT NULL THEN
    IF p_cursor !~ '^[0-9]{1,18}$' THEN RAISE EXCEPTION 'cursor_invalido' USING ERRCODE = 'TC422'; END IF;
    v_cur := p_cursor::bigint;
  END IF;
  WITH x AS (
    SELECT l.*, u.correo AS actor_correo FROM app.auditoria l JOIN app.usuario u ON u.id = l.actor_id
     WHERE (p_torneo IS NULL OR l.torneo_id = p_torneo) AND (v_cur IS NULL OR l.id < v_cur)
     ORDER BY l.id DESC LIMIT v_lim + 1)
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'ocurrido_en', x.ocurrido_en, 'accion', x.accion, 'actor', x.actor_correo,
           'rol_actor', x.rol_actor, 'entidad', x.entidad, 'torneo_id', x.torneo_id, 'motivo', x.motivo, 'origen', x.origen,
           'antes', x.antes, 'despues', x.despues) ORDER BY x.id DESC), '[]'::jsonb)
    INTO v_n, v_items FROM x;
  RETURN jsonb_build_object('ok', true, 'items', CASE WHEN v_n > v_lim THEN v_items - v_lim ELSE v_items END,
    'siguiente', CASE WHEN v_n > v_lim THEN (SELECT (e ->> 'id') FROM jsonb_array_elements(v_items) WITH ORDINALITY t(e, n) WHERE n = v_lim) END,
    'rol_efectivo', v_rol);
END $$;

-- ============ 8. Lista blanca de EXECUTE (actualizada explícitamente) ============
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.invitar(text, text, text, uuid, uuid, text), app.listar_invitaciones(uuid, integer, text), app.revocar_invitacion(uuid, text),
  app.aceptar_invitacion(text), app.revocar_acceso(uuid, text, uuid, text), app.listar_accesos(uuid, integer, text),
  app.mis_accesos(), app.listar_auditoria(uuid, integer, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION app.canjear_invitacion_nueva(text) TO app_gateway;
