import type { Db } from "../db/pool.js";
import { forbidden, notFound } from "../errors.js";

export async function assertWorkerAssigned(
  db: Db,
  workerId: string,
  locationId: string,
  onDate: Date = new Date(),
): Promise<void> {
  const day = onDate.toISOString().slice(0, 10);
  const { rows } = await db.query(
    `SELECT 1
     FROM worker_location_assignments
     WHERE worker_id = $1
       AND location_id = $2
       AND starts_on <= $3::date
       AND (ends_on IS NULL OR ends_on >= $3::date)
     LIMIT 1`,
    [workerId, locationId, day],
  );
  if (!rows.length) {
    throw forbidden("Worker is not assigned to this location");
  }
}

export async function getLocationPolicy(
  db: Db,
  locationId: string,
): Promise<{
  id: string;
  name: string;
  timezone: string;
  allow_punch_without_gps: boolean;
  geofence_enforcement: "block" | "warn" | "off";
  is_active: boolean;
}> {
  const { rows } = await db.query(
    `SELECT id, name, timezone, allow_punch_without_gps, geofence_enforcement, is_active
     FROM locations WHERE id = $1`,
    [locationId],
  );
  if (!rows[0]) throw notFound("Location not found");
  if (!rows[0].is_active) throw forbidden("Location is inactive");
  return rows[0];
}

export async function getOpenTimeEntry(db: Db, workerId: string) {
  const { rows } = await db.query(
    `SELECT * FROM time_entries
     WHERE worker_id = $1 AND punched_out_at IS NULL
     ORDER BY punched_in_at DESC
     LIMIT 1`,
    [workerId],
  );
  return rows[0] ?? null;
}

export async function getOpenLunch(db: Db, timeEntryId: string) {
  const { rows } = await db.query(
    `SELECT * FROM lunch_breaks
     WHERE time_entry_id = $1 AND ended_at IS NULL
     ORDER BY started_at DESC
     LIMIT 1`,
    [timeEntryId],
  );
  return rows[0] ?? null;
}

export async function getOpenClientVisit(db: Db, workerId: string) {
  const { rows } = await db.query(
    `SELECT * FROM client_visits
     WHERE worker_id = $1 AND checked_out_at IS NULL
     ORDER BY checked_in_at DESC
     LIMIT 1`,
    [workerId],
  );
  return rows[0] ?? null;
}
