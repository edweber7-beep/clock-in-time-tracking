import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../src/app.js";
import { pool } from "../src/db/pool.js";
import { processAutoLunchTick } from "../src/services/autoLunch.js";
import { resetDatabase, seedBase } from "./setup.js";

const app = createApp();

describe("clock-in API", () => {
  let seed: Awaited<ReturnType<typeof seedBase>>;

  beforeAll(async () => {
    await resetDatabase();
  });

  beforeEach(async () => {
    await resetDatabase();
    seed = await seedBase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it("logs in workers and admins", async () => {
    const workerLogin = await request(app)
      .post("/auth/worker/login")
      .send({ email: "ada@example.com", password: "workerpass1" })
      .expect(200);
    expect(workerLogin.body.token).toBeTruthy();

    const adminLogin = await request(app)
      .post("/auth/admin/login")
      .send({ email: "admin@example.com", password: "adminpass1" })
      .expect(200);
    expect(adminLogin.body.token).toBeTruthy();
  });

  it("punches in/out with geofence inside coords", async () => {
    const punchIn = await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        coords: { lat: 40.7128, lng: -74.006 },
        client: "mobile",
      })
      .expect(201);

    expect(punchIn.body.timeEntry.punchInGeofenceResult).toBe("inside");

    const punchOut = await request(app)
      .post("/punches/out")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        coords: { lat: 40.7128, lng: -74.006 },
        client: "mobile",
      })
      .expect(200);

    expect(punchOut.body.timeEntry.punchOutGeofenceResult).toBe("inside");
    expect(punchOut.body.timeEntry.punchedOutAt).toBeTruthy();
  });

  it("rejects outside geofence when enforcement is block", async () => {
    await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        coords: { lat: 40.8, lng: -74.1 },
        client: "mobile",
      })
      .expect(403);
  });

  it("allows PC punch without GPS when location policy permits", async () => {
    const res = await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        client: "pc",
      })
      .expect(201);

    expect(res.body.timeEntry.punchInGeofenceResult).toBe("skipped");
  });

  it("rejects PC punch when allow_punch_without_gps is false", async () => {
    await pool.query(
      `UPDATE locations SET allow_punch_without_gps = false WHERE id = $1`,
      [seed.location.id],
    );

    await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        client: "pc",
      })
      .expect(403);
  });

  it("rejects mobile punch without GPS even when allow_punch_without_gps is true", async () => {
    await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        client: "mobile",
      })
      .expect(403);
  });

  it("handles manual lunch start/end", async () => {
    await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        client: "pc",
      })
      .expect(201);

    const start = await request(app)
      .post("/lunch/start")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({})
      .expect(201);
    expect(start.body.lunchBreak.startedSource).toBe("manual");

    const end = await request(app)
      .post("/lunch/end")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({})
      .expect(200);
    expect(end.body.lunchBreak.endedSource).toBe("manual");
  });

  it("runs server-driven auto lunch start and end", async () => {
    // Short offset for the test via worker override
    await pool.query(
      `UPDATE workers
       SET auto_lunch_enabled = true,
           auto_lunch_offset_minutes = 1,
           auto_lunch_duration_minutes = 1
       WHERE id = $1`,
      [seed.worker.id],
    );

    const punchedInAt = new Date(Date.now() - 2 * 60_000);
    await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        client: "pc",
        at: punchedInAt.toISOString(),
      })
      .expect(201);

    const started = await processAutoLunchTick(pool, new Date());
    expect(started.started).toBe(1);

    const notes = await request(app)
      .get("/notifications?unreadOnly=true")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .expect(200);
    expect(notes.body.notifications[0].kind).toBe("auto_lunch_start");

    // Advance past scheduled_end_at (duration = 1 minute)
    const afterLunch = new Date(Date.now() + 2 * 60_000);
    const ended = await processAutoLunchTick(pool, afterLunch);
    expect(ended.ended).toBe(1);

    const { rows } = await pool.query(
      `SELECT started_source, ended_source FROM lunch_breaks`,
    );
    expect(rows[0].started_source).toBe("auto");
    expect(rows[0].ended_source).toBe("auto");
  });

  it("checks vehicle sessions and records productivity", async () => {
    const punch = await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({ locationId: seed.location.id, client: "pc" })
      .expect(201);

    const checkIn = await request(app)
      .post("/vehicles/check-in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        vehicleIdentifier: "VAN-12",
      })
      .expect(201);
    expect(checkIn.body.vehicleSession.timeEntryId).toBe(
      punch.body.timeEntry.id,
    );

    const checkOut = await request(app)
      .post("/vehicles/check-out")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({})
      .expect(200);
    expect(checkOut.body.productivityMetric.metricKey).toBe("vehicle_hours");
  });

  it("ingests breadcrumbs only when effective setting is on", async () => {
    const punch = await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({ locationId: seed.location.id, client: "pc" })
      .expect(201);

    await request(app)
      .post("/breadcrumbs")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        timeEntryId: punch.body.timeEntry.id,
        points: [{ lat: 40.7128, lng: -74.006 }],
      })
      .expect(201);

    await pool.query(
      `UPDATE workers SET breadcrumbs_enabled = false WHERE id = $1`,
      [seed.worker.id],
    );

    await request(app)
      .post("/breadcrumbs")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        locationId: seed.location.id,
        timeEntryId: punch.body.timeEntry.id,
        points: [{ lat: 40.7129, lng: -74.0061 }],
      })
      .expect(403);
  });

  it("exposes payroll hours and vehicle productivity with location filter", async () => {
    const rawKey = "ck_testpayrollkey000000000000";
    const keyHash = await bcrypt.hash(rawKey, 4);
    await pool.query(
      `INSERT INTO api_keys (name, key_prefix, key_hash, scopes)
       VALUES ('payroll', $1, $2, ARRAY['payroll:read'])`,
      [rawKey.slice(0, 11), keyHash],
    );

    // Closed shift with unpaid lunch
    const te = await pool.query(
      `INSERT INTO time_entries (
         worker_id, location_id, punched_in_at, punched_out_at,
         punch_in_geofence_result, punch_out_geofence_result
       ) VALUES ($1,$2, now() - interval '5 hours', now() - interval '1 hour', 'skipped', 'skipped')
       RETURNING id`,
      [seed.worker.id, seed.location.id],
    );
    await pool.query(
      `INSERT INTO lunch_breaks (time_entry_id, started_at, ended_at, is_paid, started_source, ended_source)
       VALUES ($1, now() - interval '3 hours', now() - interval '2 hours 30 minutes', false, 'manual', 'manual')`,
      [te.rows[0].id],
    );
    const vs = await pool.query(
      `INSERT INTO vehicle_sessions (
         worker_id, location_id, time_entry_id, vehicle_identifier,
         checked_in_at, checked_out_at
       ) VALUES ($1,$2,$3,'VAN-12', now() - interval '4 hours', now() - interval '2 hours')
       RETURNING id`,
      [seed.worker.id, seed.location.id, te.rows[0].id],
    );
    await pool.query(
      `INSERT INTO vehicle_productivity_metrics (
         vehicle_session_id, time_entry_id, location_id, metric_value, attributable_work_seconds
       ) VALUES ($1,$2,$3,2,7200)`,
      [vs.rows[0].id, te.rows[0].id, seed.location.id],
    );

    const from = new Date(Date.now() - 24 * 3600_000).toISOString();
    const to = new Date(Date.now() + 3600_000).toISOString();

    const hours = await request(app)
      .get("/v1/payroll/hours")
      .query({ from, to, locationId: seed.location.id })
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);

    expect(hours.body.apiVersion).toBe("v1");
    expect(hours.body.hours).toHaveLength(1);
    expect(hours.body.hours[0].netHours).toBeCloseTo(3.5, 1);

    const prod = await request(app)
      .get("/v1/payroll/vehicle-productivity")
      .query({ from, to, locationId: seed.location.id })
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);

    expect(prod.body.metrics).toHaveLength(1);
    expect(prod.body.metrics[0].vehicleIdentifier).toBe("VAN-12");
  });

  it("sets CORS headers for browser origins", async () => {
    const res = await request(app)
      .get("/health")
      .set("Origin", "http://localhost:8081")
      .expect(200);
    expect(res.headers["access-control-allow-origin"]).toBe(
      "http://localhost:8081",
    );
  });
});
