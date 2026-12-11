import bcrypt from "bcryptjs";
import { pool } from "../src/db/pool.js";
import { applyMigrations } from "../src/db/migrate.js";
import { signAdminToken, signWorkerToken } from "../src/middleware/auth.js";

export async function resetDatabase(): Promise<void> {
  await pool.query(`
    DROP SCHEMA public CASCADE;
    CREATE SCHEMA public;
    GRANT ALL ON SCHEMA public TO clock_in;
    GRANT ALL ON SCHEMA public TO public;
  `);
  await pool.query(`CREATE EXTENSION IF NOT EXISTS postgis`);
  await applyMigrations();
}

export async function seedBase() {
  const adminHash = await bcrypt.hash("adminpass1", 4);
  const workerHash = await bcrypt.hash("workerpass1", 4);

  const admin = await pool.query(
    `INSERT INTO admin_users (email, password_hash, display_name, role)
     VALUES ('admin@example.com', $1, 'Admin', 'admin')
     RETURNING id, email, role`,
    [adminHash],
  );

  const location = await pool.query(
    `INSERT INTO locations (
       name, location_type, timezone, breadcrumbs_enabled,
       breadcrumb_interval_seconds, auto_lunch_enabled,
       auto_lunch_offset_minutes, auto_lunch_duration_minutes,
       allow_punch_without_gps, geofence_enforcement,
       labor_jurisdiction_code,
       geo_point
     ) VALUES (
       'Main Store', 'store', 'America/New_York', true, 60, true,
       240, 30, true, 'block', 'CO',
       ST_SetSRID(ST_MakePoint(-74.006, 40.7128), 4326)::geography
     )
     RETURNING id, name, labor_jurisdiction_code`,
  );

  const worker = await pool.query(
    `INSERT INTO workers (first_name, last_name, email, password_hash, external_payroll_id)
     VALUES ('Ada', 'Lovelace', 'ada@example.com', $1, 'PR-001')
     RETURNING id, email`,
    [workerHash],
  );

  await pool.query(
    `INSERT INTO worker_location_assignments (worker_id, location_id, is_primary)
     VALUES ($1, $2, true)`,
    [worker.rows[0].id, location.rows[0].id],
  );

  const fence = await pool.query(
    `INSERT INTO geofences (
       location_id, name, fence_type, center, radius_meters, geom
     ) VALUES (
       $1, 'Store radius', 'radius',
       ST_SetSRID(ST_MakePoint(-74.006, 40.7128), 4326)::geography,
       150,
       ST_Buffer(ST_SetSRID(ST_MakePoint(-74.006, 40.7128), 4326)::geography, 150)
     )
     RETURNING id`,
    [location.rows[0].id],
  );

  return {
    admin: admin.rows[0],
    worker: worker.rows[0],
    location: location.rows[0],
    geofenceId: fence.rows[0].id,
    adminToken: signAdminToken(
      admin.rows[0].id,
      admin.rows[0].email,
      admin.rows[0].role,
    ),
    workerToken: signWorkerToken(worker.rows[0].id, worker.rows[0].email),
  };
}
