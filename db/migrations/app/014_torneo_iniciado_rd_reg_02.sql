-- 5D · Observación de revisión: definición de «torneo iniciado» conforme a RD-REG-02 (literal, provisional hasta su confirmación).
-- RD-REG-02: el torneo se inicia cuando el PRIMER PARTIDO SALE DE «programado». Calendario generado, jornada publicada y torneo iniciado
-- NO son equivalentes: con calendario generado y todos los partidos «programado», el reglamento sigue siendo libremente editable
-- (matriz fila 11, confirmada). La versión anterior (013) fallaba cerrada con TC501 en ese caso, lo que bloqueaba una operación
-- confirmada; se sustituye por la lectura literal. Sin nuevas transiciones: en 5D ningún partido sale de «programado» (lo hará 5E).
-- RD-REG-03 / Q-23 (cambios con el torneo iniciado) siguen abiertos: cuando el torneo esté iniciado, la guarda sigue bloqueando el cambio libre.
SET ROLE app_owner;
CREATE OR REPLACE FUNCTION app.torneo_iniciado(p_torneo uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.partido p JOIN app.calendario c ON c.id = p.calendario_id
                  WHERE p.torneo_id = p_torneo AND c.estado = 'vigente' AND p.estado <> 'programado')
$$;
