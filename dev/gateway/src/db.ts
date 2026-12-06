// SOLO DESARROLLO. Acceso a la base con el rol de la pasarela (app_gateway): único que conecta a PostgreSQL.
import pg from "pg";
import type { ConfigPasarela } from "./config.ts";
import type { Reclamos } from "./jwt.ts";

export class BaseDatos {
  readonly pool: pg.Pool;
  constructor(cfg: ConfigPasarela) {
    this.pool = new pg.Pool({
      host: cfg.pgHost, port: cfg.pgPuerto, user: "app_gateway", password: cfg.pgPassword, database: cfg.bd, max: 5,
    });
  }

  async consulta<T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, valores: unknown[] = []): Promise<pg.QueryResult<T>> {
    return this.pool.query<T>(sql, valores);
  }

  /**
   * Ejecuta `fn` dentro de una transacción con una identidad YA VALIDADA por la pasarela:
   * fija los reclamos confiables y asume el rol mínimo (anon o authenticated). El cliente nunca fija estos valores.
   */
  async conIdentidad<T>(reclamos: Reclamos | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.claims', $1, true)", [reclamos ? JSON.stringify(reclamos) : ""]);
      await c.query(`SET LOCAL ROLE ${reclamos ? "authenticated" : "anon"}`);
      const r = await fn(c);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  /**
   * Transacción con el rol de la pasarela (sin SET ROLE) y la identidad YA validada: solo para funciones reservadas a la pasarela,
   * como el registro del rechazo de P-A (`app.cerrar_intento`). Es siempre una transacción NUEVA, independiente de la operación.
   */
  async conPasarela<T>(reclamos: Reclamos, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.claims', $1, true)", [JSON.stringify(reclamos)]);
      const r = await fn(c);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  async cerrar(): Promise<void> { await this.pool.end(); }
}
