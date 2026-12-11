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

  it("supports client CRUD, HubSpot CRM URL, and visit check-in/out with geofence", async () => {
    const created = await request(app)
      .post("/clients")
      .set("Authorization", `Bearer ${seed.adminToken}`)
      .send({
        name: "Acme Distribution",
        segmentCode: "distribution",
        locationId: seed.location.id,
        lat: 40.713,
        lng: -74.006,
        geofenceRadiusMeters: 200,
        crmProvider: "hubspot",
        crmPortalId: "12345",
        crmExternalId: "67890",
      })
      .expect(201);

    expect(created.body.client.segmentCode).toBe("distribution");
    expect(created.body.client.crmPortalId).toBe("12345");
    expect(created.body.client.hubspotUrl).toContain("12345");

    const crm = await request(app)
      .get(`/clients/${created.body.client.id}/crm-url`)
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .expect(200);
    expect(crm.body.url).toContain("app.hubspot.com");
    expect(crm.body.url).toContain("67890");

    await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({ locationId: seed.location.id, client: "pc" })
      .expect(201);

    const visitIn = await request(app)
      .post("/visits/check-in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        clientId: created.body.client.id,
        coords: { lat: 40.713, lng: -74.006 },
      })
      .expect(201);
    expect(visitIn.body.visit.geofenceVerified).toBe(true);
    expect(visitIn.body.crmUrl).toContain("67890");

    // One open visit per worker
    await request(app)
      .post("/visits/check-in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({ clientId: created.body.client.id })
      .expect(409);

    // Cannot punch out with open visit
    await request(app)
      .post("/punches/out")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({ client: "pc" })
      .expect(409);

    await request(app)
      .post("/visits/check-out")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({})
      .expect(200);

    await request(app)
      .post("/punches/out")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({ client: "pc" })
      .expect(200);
  });

  it("rejects visit check-in outside client geofence when required", async () => {
    const client = await request(app)
      .post("/clients")
      .set("Authorization", `Bearer ${seed.adminToken}`)
      .send({
        name: "Far Client",
        segmentCode: "cartoys_wholesale",
        locationId: seed.location.id,
        lat: 40.713,
        lng: -74.006,
        geofenceRadiusMeters: 50,
        crmProvider: "hubspot",
        crmPortalId: "1",
        crmExternalId: "2",
      })
      .expect(201);

    await request(app)
      .post("/punches/in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({ locationId: seed.location.id, client: "pc" })
      .expect(201);

    await request(app)
      .post("/visits/check-in")
      .set("Authorization", `Bearer ${seed.workerToken}`)
      .send({
        clientId: client.body.client.id,
        coords: { lat: 40.8, lng: -74.1 },
        requireGeofence: true,
      })
      .expect(403);
  });

  it("records missed_meal compliance and exposes payroll visit/compliance/OT endpoints", async () => {
    const rawKey = "ck_testcompliancekey0000000000";
    const keyHash = await bcrypt.hash(rawKey, 4);
    await pool.query(
      `INSERT INTO api_keys (name, key_prefix, key_hash, scopes)
       VALUES ('payroll2', $1, $2, ARRAY['payroll:read'])`,
      [rawKey.slice(0, 11), keyHash],
    );

    const client = await pool.query(
      `INSERT INTO clients (
         name, segment_code, location_id, crm_provider, crm_portal_id, crm_external_id
       ) VALUES ('Visit Co', 'distribution', $1, 'hubspot', '99', '88')
       RETURNING id`,
      [seed.location.id],
    );

    const te = await pool.query(
      `INSERT INTO time_entries (
         worker_id, location_id, punched_in_at, punched_out_at,
         punch_in_geofence_result, punch_out_geofence_result
       ) VALUES (
         $1, $2,
         now() - interval '6 hours',
         now() - interval '30 minutes',
         'skipped', 'skipped'
       )
       RETURNING id`,
      [seed.worker.id, seed.location.id],
    );

    // No lunch on a >5h CO shift → missed_meal
    const evaluated = await request(app)
      .post(`/v1/payroll/compliance/evaluate/${te.rows[0].id}`)
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);
    expect(evaluated.body.recordedEventIds.length).toBeGreaterThan(0);

    const from = new Date(Date.now() - 24 * 3600_000).toISOString();
    const to = new Date(Date.now() + 3600_000).toISOString();

    const compliance = await request(app)
      .get("/v1/payroll/compliance")
      .query({ from, to, locationId: seed.location.id, eventType: "missed_meal" })
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);
    expect(compliance.body.events.length).toBeGreaterThanOrEqual(1);
    expect(compliance.body.events[0].jurisdictionCode).toBe("CO");
    expect(
      compliance.body.events[0].overtimeThresholds.weeklyThresholdHours,
    ).toBe(40);
    expect(
      compliance.body.events[0].overtimeThresholds.dailyThresholdHours,
    ).toBe(12);

    await pool.query(
      `INSERT INTO client_visits (
         worker_id, time_entry_id, client_id, location_id,
         checked_in_at, checked_out_at, geofence_verified, source
       ) VALUES (
         $1, $2, $3, $4,
         now() - interval '5 hours',
         now() - interval '4 hours',
         true, 'manual'
       )`,
      [
        seed.worker.id,
        te.rows[0].id,
        client.rows[0].id,
        seed.location.id,
      ],
    );

    const visits = await request(app)
      .get("/v1/payroll/visits")
      .query({
        from,
        to,
        locationId: seed.location.id,
        segmentCode: "distribution",
        groupBy: "segment",
      })
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);
    expect(visits.body.visits).toHaveLength(1);
    expect(visits.body.summary[0].key).toBe("distribution");
    expect(visits.body.visits[0].visitHours).toBeCloseTo(1, 1);

    const ot = await request(app)
      .get("/v1/payroll/overtime-thresholds")
      .query({ locationId: seed.location.id })
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);
    expect(ot.body.thresholds.weeklyThresholdHours).toBe(40);
    expect(ot.body.thresholds.dailyThresholdHours).toBe(12);
    expect(ot.body.thresholds.consecutiveHoursThreshold).toBe(12);
    expect(ot.body.autoLunchReconcile.status).toBeTruthy();

    const rules = await request(app)
      .get("/v1/payroll/labor-rule-sets")
      .query({ jurisdictionCode: "WA" })
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);
    expect(rules.body.ruleSets).toHaveLength(1);
    expect(rules.body.ruleSets[0].overtime.weeklyThresholdHours).toBe(40);
    expect(rules.body.ruleSets[0].overtime.dailyThresholdHours).toBeNull();
  });

  it("flags unpaid auto lunch without duty-free attestation", async () => {
    await pool.query(
      `UPDATE workers
       SET auto_lunch_enabled = true,
           auto_lunch_offset_minutes = 1,
           auto_lunch_duration_minutes = 1,
           auto_lunch_is_paid = false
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

    await processAutoLunchTick(pool, new Date());
    const afterLunch = new Date(Date.now() + 2 * 60_000);
    await processAutoLunchTick(pool, afterLunch);

    // Close a long enough shift for meal rules (>5h CO)
    const { rows: entries } = await pool.query(
      `SELECT id FROM time_entries WHERE worker_id = $1 AND punched_out_at IS NULL`,
      [seed.worker.id],
    );
    await pool.query(
      `UPDATE time_entries
       SET punched_in_at = now() - interval '6 hours',
           punched_out_at = now(),
           punch_out_geofence_result = 'skipped'
       WHERE id = $1`,
      [entries[0].id],
    );

    const rawKey = "ck_testautolunchkey00000000000";
    const keyHash = await bcrypt.hash(rawKey, 4);
    await pool.query(
      `INSERT INTO api_keys (name, key_prefix, key_hash, scopes)
       VALUES ('payroll3', $1, $2, ARRAY['payroll:read'])`,
      [rawKey.slice(0, 11), keyHash],
    );

    await request(app)
      .post(`/v1/payroll/compliance/evaluate/${entries[0].id}`)
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);

    const from = new Date(Date.now() - 24 * 3600_000).toISOString();
    const to = new Date(Date.now() + 3600_000).toISOString();
    const compliance = await request(app)
      .get("/v1/payroll/compliance")
      .query({
        from,
        to,
        eventType: "auto_lunch_without_relief",
      })
      .set("Authorization", `Bearer ${rawKey}`)
      .expect(200);
    expect(compliance.body.events.length).toBeGreaterThanOrEqual(1);
  });
});
