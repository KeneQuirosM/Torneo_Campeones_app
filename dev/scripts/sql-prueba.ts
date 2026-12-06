// SOLO DESARROLLO / PRUEBAS. Ejecuta una sentencia con el rol administrativo de la base de PRUEBA o DESARROLLO para preparar datos sintéticos
// que 5D no crea (roles de editor y delegado por torneo: el alta de roles es de 5C). Nunca imprime credenciales ni se usa en producción.
import pg from "pg";
import { cargarOCrearEnv, exigirEntornoDesarrollo, exigirNombreBdDesarrollo } from "./comun.ts";

export async function sqlPrueba<T extends pg.QueryResultRow = pg.QueryResultRow>(base: string, sql: string, valores: unknown[] = []): Promise<T[]> {
  exigirEntornoDesarrollo();
  exigirNombreBdDesarrollo(base);
  const env = cargarOCrearEnv();
  const c = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: base });
  await c.connect();
  try { return (await c.query<T>(sql, valores)).rows; } finally { await c.end(); }
}

/** Da a `usuario` el rol de torneo indicado (editor o delegado de un equipo) en el torneo de nombre dado. */
export async function darRolTorneo(base: string, torneo: string, correo: string, rol: "editor" | "delegado", equipo?: string): Promise<void> {
  await sqlPrueba(base,
    `INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta)
     SELECT t.id, u.id, $3, i.id, 'dueno', t.creado_por, 'sintético de prueba'
       FROM app.torneo t, app.usuario u LEFT JOIN app.inscripcion i ON i.nombre = $4 AND i.torneo_id IS NOT NULL
      WHERE t.nombre = $1 AND u.correo = $2 AND (i.torneo_id = t.id OR $4::text IS NULL)`,
    [torneo, correo, rol, equipo ?? null]);
}
