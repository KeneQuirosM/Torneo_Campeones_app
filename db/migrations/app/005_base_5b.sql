-- 5B · Hito 1 · Base común: parámetros de plataforma, normalización de texto y validaciones puras.
-- Contrato: 04-diseno-tecnico.md §18. No hay funciones públicas: nada de este archivo es ejecutable por anon, authenticated ni app_gateway.
SET ROLE app_owner;

-- Parámetros provisionales y configurables. Sin interfaz de administración en 5B: cambian solo por migración autorizada.
CREATE TABLE app.parametro_plataforma (
  clave         text PRIMARY KEY CHECK (clave ~ '^[a-z][a-z0-9_]{2,63}$'),
  valor_entero  integer NOT NULL,
  minimo        integer NOT NULL,
  maximo        integer NOT NULL,
  provisional   boolean NOT NULL DEFAULT true,
  descripcion   text NOT NULL,
  CONSTRAINT parametro_rango CHECK (minimo <= maximo AND valor_entero BETWEEN minimo AND maximo)
);
INSERT INTO app.parametro_plataforma (clave, valor_entero, minimo, maximo, provisional, descripcion) VALUES
  ('max_equipos_por_torneo',      20,  2,   64,   true, 'Máximo de inscripciones por torneo. PROVISIONAL: no es una decisión definitiva de producto.'),
  ('idempotencia_retencion_dias', 90,  1,   3650, true, 'Retención de las claves de idempotencia. PROVISIONAL.'),
  ('mfa_reciente_segundos',       300, 30,  3600, true, 'Ventana de segundo factor reciente para asignar y revocar organizadores. PROVISIONAL; no acredita la integración real con el proveedor.');

REVOKE ALL ON app.parametro_plataforma FROM PUBLIC;
ALTER TABLE app.parametro_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.parametro_plataforma FORCE ROW LEVEL SECURITY;
CREATE POLICY propietario ON app.parametro_plataforma FOR ALL TO app_owner USING (true) WITH CHECK (true);

-- Lector interno (falla cerrado si el parámetro no existe).
CREATE FUNCTION app.parametro_entero(p_clave text) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v integer;
BEGIN
  SELECT valor_entero INTO v FROM app.parametro_plataforma WHERE clave = p_clave;
  IF NOT FOUND THEN RAISE EXCEPTION 'parametro_inexistente' USING ERRCODE = 'TC422'; END IF;
  RETURN v;
END $$;

-- Normalización para unicidad: NFC, minúsculas, sin tildes en vocales, espacios colapsados.
-- La ñ se CONSERVA (Peña ≠ Pena). No depende de extensiones ni de la configuración regional (Ñ→ñ explícito).
-- CONGELADA: cambiarla altera los índices únicos que la usan.
CREATE FUNCTION app.normalizar_texto(p_texto text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT btrim(regexp_replace(lower(translate(normalize(p_texto, NFC),
           'áàäâÁÀÄÂéèëêÉÈËÊíìïîÍÌÏÎóòöôÓÒÖÔúùüûÚÙÜÛÑ',
           'aaaaaaaaeeeeeeeeiiiiiiiioooooooouuuuuuuuñ')), '\s+', ' ', 'g'))
$$;

-- Temporada: AAAA o AAAA-AAAA con años consecutivos (2000–2100).
CREATE FUNCTION app.temporada_valida(p_temporada text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN p_temporada ~ '^[0-9]{4}$' THEN p_temporada::integer BETWEEN 2000 AND 2100
    WHEN p_temporada ~ '^[0-9]{4}-[0-9]{4}$' THEN substr(p_temporada, 1, 4)::integer BETWEEN 2000 AND 2100
                                              AND substr(p_temporada, 6, 4)::integer = substr(p_temporada, 1, 4)::integer + 1
    ELSE false END
$$;

-- Criterios de desempate (RD-REG-04): del catálogo, sin duplicados, «resolución manual» siempre último y presente.
-- Catálogo provisional (Q-03); lo amplían las decisiones posteriores (por ejemplo Q-28).
CREATE FUNCTION app.criterios_validos(p_criterios text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT COALESCE(
    p_criterios IS NOT NULL
    AND array_ndims(p_criterios) = 1 AND array_lower(p_criterios, 1) = 1
    AND cardinality(p_criterios) BETWEEN 1 AND 5
    AND p_criterios <@ ARRAY['puntos', 'diferencia_goles', 'goles_favor', 'enfrentamiento_directo', 'resolucion_manual']
    AND (SELECT count(DISTINCT x) FROM unnest(p_criterios) AS x) = cardinality(p_criterios)
    AND p_criterios[cardinality(p_criterios)] = 'resolucion_manual', false)
$$;

-- Guardas centinela (RD-REG-02 sigue «por confirmar»). NO se basan en el estado del torneo.
-- En 5B no existen partidos ni jornadas, por lo que devuelven falso; si aparecen las tablas de 5D/5E sin reemplazar estas
-- funciones, FALLAN CERRADAS y bloquean la edición (contrato_pendiente).
-- Código interno propio TC501 (dependencia contractual pendiente): NO es una denegación de autorización (TC403), no genera
-- evento de seguridad y la pasarela lo trata como error interno (500 error_interno), sin filtrar detalle.
CREATE FUNCTION app.torneo_iniciado(p_torneo uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF to_regclass('app.partido') IS NOT NULL THEN
    RAISE EXCEPTION 'contrato_pendiente' USING ERRCODE = 'TC501', DETAIL = 'torneo_iniciado debe reemplazarse al introducir app.partido (5D/5E)';
  END IF;
  RETURN false;
END $$;

CREATE FUNCTION app.calendario_generado(p_torneo uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF to_regclass('app.jornada') IS NOT NULL THEN
    RAISE EXCEPTION 'contrato_pendiente' USING ERRCODE = 'TC501', DETAIL = 'calendario_generado debe reemplazarse al introducir app.jornada (5D)';
  END IF;
  RETURN false;
END $$;

-- Bloqueo de borrado físico (torneos e inscripciones no se eliminan en 5B).
CREATE FUNCTION app.impedir_eliminacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'eliminacion_no_permitida' USING ERRCODE = 'TC403';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
