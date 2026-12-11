import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { requireAuth, requireScope } from "../middleware/auth.js";

/**
 * Versioned payroll-facing API under /v1.
 * Auth: admin JWT or API key with payroll:read scope.
 */
export const payrollRouter = Router();

const rangeSchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  locationId: z.string().uuid().optional(),
  workerId: z.string().uuid().optional(),
});

payrollRouter.use(requireAuth("admin", "api_key"), requireScope("payroll:read"));

payrollRouter.get("/hours", async (req, res, next) => {
  try {
    const q = rangeSchema.parse(req.query);
    const { rows } = await pool.query(
      `SELECT
          l.id AS location_id,
          l.name AS location_name,
          l.location_type,
          te.worker_id,
          w.first_name,
          w.last_name,
          w.external_payroll_id,
          te.id AS time_entry_id,
          te.punched_in_at,
          te.punched_out_at,
          te.punch_in_geofence_result,
          te.punch_out_geofence_result,
          EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) / 3600.0
              AS gross_hours,
          COALESCE(SUM(
              CASE
                  WHEN lb.is_paid THEN 0
                  WHEN lb.ended_at IS NULL THEN 0
                  ELSE EXTRACT(EPOCH FROM (lb.ended_at - lb.started_at)) / 3600.0
              END
          ), 0) AS unpaid_lunch_hours,
          EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) / 3600.0
              - COALESCE(SUM(
                  CASE
                      WHEN lb.is_paid THEN 0
                      WHEN lb.ended_at IS NULL THEN 0
                      ELSE EXTRACT(EPOCH FROM (lb.ended_at - lb.started_at)) / 3600.0
                  END
              ), 0) AS net_hours
       FROM time_entries te
       JOIN locations l ON l.id = te.location_id
       JOIN workers w ON w.id = te.worker_id
       LEFT JOIN lunch_breaks lb ON lb.time_entry_id = te.id
       WHERE te.punched_out_at IS NOT NULL
         AND te.punched_in_at >= $1::timestamptz
         AND te.punched_in_at < $2::timestamptz
         AND ($3::uuid IS NULL OR te.location_id = $3)
         AND ($4::uuid IS NULL OR te.worker_id = $4)
       GROUP BY
          l.id, l.name, l.location_type,
          te.worker_id, w.first_name, w.last_name, w.external_payroll_id,
          te.id, te.punched_in_at, te.punched_out_at,
          te.punch_in_geofence_result, te.punch_out_geofence_result
       ORDER BY l.name, te.punched_in_at`,
      [q.from, q.to, q.locationId ?? null, q.workerId ?? null],
    );

    res.json({
      apiVersion: "v1",
      from: q.from,
      to: q.to,
      locationId: q.locationId ?? null,
      hours: rows.map((r) => ({
        locationId: r.location_id,
        locationName: r.location_name,
        locationType: r.location_type,
        workerId: r.worker_id,
        firstName: r.first_name,
        lastName: r.last_name,
        externalPayrollId: r.external_payroll_id,
        timeEntryId: r.time_entry_id,
        punchedInAt: r.punched_in_at,
        punchedOutAt: r.punched_out_at,
        punchInGeofenceResult: r.punch_in_geofence_result,
        punchOutGeofenceResult: r.punch_out_geofence_result,
        grossHours: Number(r.gross_hours),
        unpaidLunchHours: Number(r.unpaid_lunch_hours),
        netHours: Number(r.net_hours),
      })),
    });
  } catch (err) {
    next(err);
  }
});

payrollRouter.get("/vehicle-productivity", async (req, res, next) => {
  try {
    const q = rangeSchema.parse(req.query);
    const { rows } = await pool.query(
      `SELECT
          te.id AS time_entry_id,
          te.location_id,
          l.name AS location_name,
          te.worker_id,
          w.first_name,
          w.last_name,
          w.external_payroll_id,
          te.punched_in_at,
          te.punched_out_at,
          vs.id AS vehicle_session_id,
          vs.vehicle_identifier,
          vs.checked_in_at,
          vs.checked_out_at,
          vpm.id AS metric_id,
          vpm.metric_key,
          vpm.metric_value,
          vpm.unit,
          vpm.attributable_work_seconds
       FROM time_entries te
       JOIN locations l ON l.id = te.location_id
       JOIN workers w ON w.id = te.worker_id
       JOIN vehicle_productivity_metrics vpm ON vpm.time_entry_id = te.id
       JOIN vehicle_sessions vs ON vs.id = vpm.vehicle_session_id
       WHERE te.punched_in_at >= $1::timestamptz
         AND te.punched_in_at < $2::timestamptz
         AND ($3::uuid IS NULL OR te.location_id = $3)
         AND ($4::uuid IS NULL OR te.worker_id = $4)
       ORDER BY te.punched_in_at, vs.vehicle_identifier, vpm.metric_key`,
      [q.from, q.to, q.locationId ?? null, q.workerId ?? null],
    );

    res.json({
      apiVersion: "v1",
      from: q.from,
      to: q.to,
      locationId: q.locationId ?? null,
      metrics: rows.map((r) => ({
        timeEntryId: r.time_entry_id,
        locationId: r.location_id,
        locationName: r.location_name,
        workerId: r.worker_id,
        firstName: r.first_name,
        lastName: r.last_name,
        externalPayrollId: r.external_payroll_id,
        punchedInAt: r.punched_in_at,
        punchedOutAt: r.punched_out_at,
        vehicleSessionId: r.vehicle_session_id,
        vehicleIdentifier: r.vehicle_identifier,
        checkedInAt: r.checked_in_at,
        checkedOutAt: r.checked_out_at,
        metricId: r.metric_id,
        metricKey: r.metric_key,
        metricValue: Number(r.metric_value),
        unit: r.unit,
        attributableWorkSeconds: r.attributable_work_seconds,
      })),
    });
  } catch (err) {
    next(err);
  }
});

payrollRouter.get("/time-entries/:timeEntryId/lunches", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT lb.*, te.location_id, te.worker_id
       FROM lunch_breaks lb
       JOIN time_entries te ON te.id = lb.time_entry_id
       WHERE lb.time_entry_id = $1
       ORDER BY lb.started_at`,
      [req.params.timeEntryId],
    );
    res.json({
      apiVersion: "v1",
      lunchBreaks: rows.map((r) => ({
        id: r.id,
        timeEntryId: r.time_entry_id,
        locationId: r.location_id,
        workerId: r.worker_id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        isPaid: r.is_paid,
        startedSource: r.started_source,
        endedSource: r.ended_source,
        scheduledEndAt: r.scheduled_end_at,
        endedEarly: r.ended_early,
      })),
    });
  } catch (err) {
    next(err);
  }
});
