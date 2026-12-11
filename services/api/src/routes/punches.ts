import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { conflict, forbidden, notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import {
  assertWorkerAssigned,
  getLocationPolicy,
  getOpenClientVisit,
  getOpenLunch,
  getOpenTimeEntry,
} from "../services/assignments.js";
import { checkGeofence } from "../services/geofence.js";
import { evaluateTimeEntryCompliance } from "../services/laborCompliance.js";

export const punchesRouter = Router();

const coordsSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .nullable()
  .optional();

const punchInSchema = z.object({
  workerId: z.string().uuid().optional(),
  locationId: z.string().uuid(),
  coords: coordsSchema,
  notes: z.string().nullable().optional(),
  client: z.enum(["mobile", "pc", "api"]).optional(),
  at: z.string().datetime().optional(),
});

const punchOutSchema = z.object({
  workerId: z.string().uuid().optional(),
  coords: coordsSchema,
  notes: z.string().nullable().optional(),
  client: z.enum(["mobile", "pc", "api"]).optional(),
  at: z.string().datetime().optional(),
});

function resolveWorkerId(req: {
  auth?: Express.Request["auth"];
  bodyWorkerId?: string;
}): string {
  if (req.auth?.kind === "worker") return req.auth.workerId;
  if (req.bodyWorkerId) return req.bodyWorkerId;
  throw forbidden("workerId required");
}

punchesRouter.post(
  "/punches/in",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const body = punchInSchema.parse(req.body);
      const workerId = resolveWorkerId({
        auth: req.auth,
        bodyWorkerId: body.workerId,
      });
      const at = body.at ? new Date(body.at) : new Date();
      const coords = body.coords ?? null;

      const entry = await withTransaction(async (db) => {
        const open = await getOpenTimeEntry(db, workerId);
        if (open) {
          throw conflict("Worker already has an open time entry", {
            timeEntryId: open.id,
          });
        }

        await assertWorkerAssigned(db, workerId, body.locationId, at);
        const location = await getLocationPolicy(db, body.locationId);
        const check = await checkGeofence(db, body.locationId, coords, {
          allowWithoutGps: location.allow_punch_without_gps,
          enforcement: location.geofence_enforcement,
          clientHint: body.client,
        });

        const { rows } = await db.query(
          `INSERT INTO time_entries (
             worker_id, location_id, punched_in_at, punch_in_coords,
             punch_in_geofence_id, punch_in_geofence_result, notes
           ) VALUES (
             $1, $2, $3,
             CASE WHEN $4::float8 IS NULL THEN NULL
                  ELSE ST_SetSRID(ST_MakePoint($5, $4), 4326)::geography END,
             $6, $7, $8
           )
           RETURNING id, worker_id, location_id, punched_in_at, punched_out_at,
                     punch_in_geofence_id, punch_in_geofence_result,
                     punch_out_geofence_id, punch_out_geofence_result, notes,
                     created_at, updated_at`,
          [
            workerId,
            body.locationId,
            at.toISOString(),
            coords?.lat ?? null,
            coords?.lng ?? null,
            check.geofenceId,
            check.result,
            body.notes ?? null,
          ],
        );
        return { ...rows[0], geofenceMessage: check.message ?? null };
      });

      res.status(201).json({ timeEntry: mapEntry(entry) });
    } catch (err) {
      next(err);
    }
  },
);

punchesRouter.post(
  "/punches/out",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const body = punchOutSchema.parse(req.body);
      const workerId = resolveWorkerId({
        auth: req.auth,
        bodyWorkerId: body.workerId,
      });
      const at = body.at ? new Date(body.at) : new Date();
      const coords = body.coords ?? null;

      const entry = await withTransaction(async (db) => {
        const open = await getOpenTimeEntry(db, workerId);
        if (!open) throw notFound("No open time entry");

        const openLunch = await getOpenLunch(db, open.id);
        if (openLunch) {
          throw conflict(
            "End lunch before punching out, or wait for auto lunch to finish",
            { lunchBreakId: openLunch.id },
          );
        }

        const openVisit = await getOpenClientVisit(db, workerId);
        if (openVisit) {
          throw conflict(
            "Check out of the client visit before punching out",
            { visitId: openVisit.id },
          );
        }

        const location = await getLocationPolicy(db, open.location_id);
        const check = await checkGeofence(db, open.location_id, coords, {
          allowWithoutGps: location.allow_punch_without_gps,
          enforcement: location.geofence_enforcement,
          clientHint: body.client,
        });

        const { rows } = await db.query(
          `UPDATE time_entries SET
             punched_out_at = $2,
             punch_out_coords = CASE WHEN $3::float8 IS NULL THEN NULL
               ELSE ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography END,
             punch_out_geofence_id = $5,
             punch_out_geofence_result = $6,
             notes = COALESCE($7, notes),
             updated_at = now()
           WHERE id = $1
           RETURNING id, worker_id, location_id, punched_in_at, punched_out_at,
                     punch_in_geofence_id, punch_in_geofence_result,
                     punch_out_geofence_id, punch_out_geofence_result, notes,
                     created_at, updated_at`,
          [
            open.id,
            at.toISOString(),
            coords?.lat ?? null,
            coords?.lng ?? null,
            check.geofenceId,
            check.result,
            body.notes ?? null,
          ],
        );
        const closed = { ...rows[0], geofenceMessage: check.message ?? null };
        // Evaluate meal/rest/auto-lunch compliance against location rule set.
        const compliance = await evaluateTimeEntryCompliance(db, open.id, {
          now: at,
        });
        return { ...closed, complianceEventIds: compliance.recorded };
      });

      res.json({
        timeEntry: mapEntry(entry),
        complianceEventIds: entry.complianceEventIds ?? [],
      });
    } catch (err) {
      next(err);
    }
  },
);

punchesRouter.get(
  "/punches/current",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const workerId =
        req.auth?.kind === "worker"
          ? req.auth.workerId
          : z.string().uuid().parse(req.query.workerId);
      const entry = await getOpenTimeEntry(pool, workerId);
      if (!entry) {
        res.json({ timeEntry: null, lunchBreak: null, visit: null });
        return;
      }
      const lunch = await getOpenLunch(pool, entry.id);
      const visit = await getOpenClientVisit(pool, workerId);
      res.json({
        timeEntry: mapEntry(entry),
        lunchBreak: lunch ? mapLunch(lunch) : null,
        visit: visit
          ? {
              id: visit.id,
              clientId: visit.client_id,
              checkedInAt: visit.checked_in_at,
              geofenceVerified: visit.geofence_verified,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  },
);

function mapEntry(row: Record<string, unknown>) {
  return {
    id: row.id,
    workerId: row.worker_id,
    locationId: row.location_id,
    punchedInAt: row.punched_in_at,
    punchedOutAt: row.punched_out_at,
    punchInGeofenceId: row.punch_in_geofence_id,
    punchInGeofenceResult: row.punch_in_geofence_result,
    punchOutGeofenceId: row.punch_out_geofence_id,
    punchOutGeofenceResult: row.punch_out_geofence_result,
    notes: row.notes,
    geofenceMessage: row.geofenceMessage ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLunch(row: Record<string, unknown>) {
  return {
    id: row.id,
    timeEntryId: row.time_entry_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    isPaid: row.is_paid,
    startedSource: row.started_source,
    endedSource: row.ended_source,
    scheduledEndAt: row.scheduled_end_at,
    notificationSentAt: row.notification_sent_at,
    endedEarly: row.ended_early,
  };
}
