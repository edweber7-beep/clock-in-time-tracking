import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { conflict, forbidden, notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import {
  assertWorkerAssigned,
  getOpenTimeEntry,
} from "../services/assignments.js";

export const vehiclesRouter = Router();

const coordsSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .nullable()
  .optional();

const checkInSchema = z.object({
  workerId: z.string().uuid().optional(),
  locationId: z.string().uuid(),
  vehicleIdentifier: z.string().min(1),
  timeEntryId: z.string().uuid().nullable().optional(),
  linkOpenTimeEntry: z.boolean().optional(),
  coords: coordsSchema,
  notes: z.string().nullable().optional(),
  at: z.string().datetime().optional(),
});

const checkOutSchema = z.object({
  workerId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
  coords: coordsSchema,
  notes: z.string().nullable().optional(),
  at: z.string().datetime().optional(),
  recordProductivity: z.boolean().optional(),
});

function resolveWorkerId(req: {
  auth?: Express.Request["auth"];
  bodyWorkerId?: string;
}): string {
  if (req.auth?.kind === "worker") return req.auth.workerId;
  if (req.bodyWorkerId) return req.bodyWorkerId;
  throw forbidden("workerId required");
}

vehiclesRouter.post(
  "/vehicles/check-in",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const body = checkInSchema.parse(req.body);
      const workerId = resolveWorkerId({
        auth: req.auth,
        bodyWorkerId: body.workerId,
      });
      const at = body.at ? new Date(body.at) : new Date();
      const coords = body.coords ?? null;

      const session = await withTransaction(async (db) => {
        const open = await db.query(
          `SELECT id FROM vehicle_sessions
           WHERE worker_id = $1 AND checked_out_at IS NULL
           LIMIT 1`,
          [workerId],
        );
        if (open.rowCount) {
          throw conflict("Worker already has an open vehicle session", {
            sessionId: open.rows[0].id,
          });
        }

        await assertWorkerAssigned(db, workerId, body.locationId, at);

        let timeEntryId = body.timeEntryId ?? null;
        if (body.linkOpenTimeEntry !== false && !timeEntryId) {
          const te = await getOpenTimeEntry(db, workerId);
          if (te && te.location_id === body.locationId) {
            timeEntryId = te.id;
          }
        }

        const { rows } = await db.query(
          `INSERT INTO vehicle_sessions (
             worker_id, location_id, time_entry_id, vehicle_identifier,
             checked_in_at, check_in_coords, notes
           ) VALUES (
             $1,$2,$3,$4,$5,
             CASE WHEN $6::float8 IS NULL THEN NULL
                  ELSE ST_SetSRID(ST_MakePoint($7, $6), 4326)::geography END,
             $8
           )
           RETURNING *`,
          [
            workerId,
            body.locationId,
            timeEntryId,
            body.vehicleIdentifier,
            at.toISOString(),
            coords?.lat ?? null,
            coords?.lng ?? null,
            body.notes ?? null,
          ],
        );
        return rows[0];
      });

      res.status(201).json({ vehicleSession: mapSession(session) });
    } catch (err) {
      next(err);
    }
  },
);

vehiclesRouter.post(
  "/vehicles/check-out",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const body = checkOutSchema.parse(req.body);
      const workerId = resolveWorkerId({
        auth: req.auth,
        bodyWorkerId: body.workerId,
      });
      const at = body.at ? new Date(body.at) : new Date();
      const coords = body.coords ?? null;

      const result = await withTransaction(async (db) => {
        let session;
        if (body.sessionId) {
          const { rows } = await db.query(
            `SELECT * FROM vehicle_sessions WHERE id = $1 FOR UPDATE`,
            [body.sessionId],
          );
          session = rows[0];
          if (!session) throw notFound("Vehicle session not found");
          if (session.worker_id !== workerId && req.auth?.kind === "worker") {
            throw forbidden();
          }
        } else {
          const { rows } = await db.query(
            `SELECT * FROM vehicle_sessions
             WHERE worker_id = $1 AND checked_out_at IS NULL
             ORDER BY checked_in_at DESC LIMIT 1
             FOR UPDATE`,
            [workerId],
          );
          session = rows[0];
        }
        if (!session) throw notFound("No open vehicle session");
        if (session.checked_out_at) {
          throw conflict("Vehicle session already checked out");
        }

        const { rows } = await db.query(
          `UPDATE vehicle_sessions SET
             checked_out_at = $2,
             check_out_coords = CASE WHEN $3::float8 IS NULL THEN NULL
               ELSE ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography END,
             notes = COALESCE($5, notes),
             updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [
            session.id,
            at.toISOString(),
            coords?.lat ?? null,
            coords?.lng ?? null,
            body.notes ?? null,
          ],
        );
        const updated = rows[0];

        let metric = null;
        if (body.recordProductivity !== false && updated.time_entry_id) {
          const hours =
            (new Date(updated.checked_out_at).getTime() -
              new Date(updated.checked_in_at).getTime()) /
            3_600_000;
          const { rows: metricRows } = await db.query(
            `INSERT INTO vehicle_productivity_metrics (
               vehicle_session_id, time_entry_id, location_id,
               metric_key, metric_value, unit, attributable_work_seconds
             ) VALUES ($1,$2,$3,'vehicle_hours',$4,'hours',$5)
             ON CONFLICT (vehicle_session_id, time_entry_id, metric_key)
             DO UPDATE SET
               metric_value = EXCLUDED.metric_value,
               attributable_work_seconds = EXCLUDED.attributable_work_seconds,
               updated_at = now()
             RETURNING *`,
            [
              updated.id,
              updated.time_entry_id,
              updated.location_id,
              Number(hours.toFixed(4)),
              Math.max(0, Math.round(hours * 3600)),
            ],
          );
          metric = metricRows[0];
        }

        return { session: updated, metric };
      });

      res.json({
        vehicleSession: mapSession(result.session),
        productivityMetric: result.metric
          ? mapMetric(result.metric)
          : null,
      });
    } catch (err) {
      next(err);
    }
  },
);

vehiclesRouter.get(
  "/vehicles/current",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const workerId =
        req.auth?.kind === "worker"
          ? req.auth.workerId
          : z.string().uuid().parse(req.query.workerId);
      const { rows } = await pool.query(
        `SELECT * FROM vehicle_sessions
         WHERE worker_id = $1 AND checked_out_at IS NULL
         ORDER BY checked_in_at DESC LIMIT 1`,
        [workerId],
      );
      res.json({
        vehicleSession: rows[0] ? mapSession(rows[0]) : null,
      });
    } catch (err) {
      next(err);
    }
  },
);

function mapSession(row: Record<string, unknown>) {
  return {
    id: row.id,
    workerId: row.worker_id,
    locationId: row.location_id,
    timeEntryId: row.time_entry_id,
    vehicleIdentifier: row.vehicle_identifier,
    checkedInAt: row.checked_in_at,
    checkedOutAt: row.checked_out_at,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMetric(row: Record<string, unknown>) {
  return {
    id: row.id,
    vehicleSessionId: row.vehicle_session_id,
    timeEntryId: row.time_entry_id,
    locationId: row.location_id,
    metricKey: row.metric_key,
    metricValue: Number(row.metric_value),
    unit: row.unit,
    attributableWorkSeconds: row.attributable_work_seconds,
  };
}
