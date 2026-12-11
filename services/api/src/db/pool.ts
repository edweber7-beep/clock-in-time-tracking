import pg from "pg";
import { config } from "../config.js";

const { Pool } = pg;

export type Db = pg.Pool | pg.PoolClient;

export const pool = new Pool({
  connectionString: config.databaseUrl,
});

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
