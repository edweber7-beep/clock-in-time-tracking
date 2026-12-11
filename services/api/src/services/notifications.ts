import type { Db } from "../db/pool.js";

export async function notifyWorker(
  db: Db,
  workerId: string,
  kind: string,
  title: string,
  body: string,
  payload: Record<string, unknown> = {},
): Promise<{ id: string }> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO worker_notifications (worker_id, kind, title, body, payload)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING id`,
    [workerId, kind, title, body, JSON.stringify(payload)],
  );
  return rows[0];
}
