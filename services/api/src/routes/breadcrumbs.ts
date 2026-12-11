import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { badRequest, forbidden } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";

export const breadcrumbsRouter = Router();

const pointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  recordedAt: z.string().datetime().optional(),
  accuracyMeters: z.number().nonnegative().nullable().optional(),
  speedMps: z.number().nonnegative().nullable().optional(),
});

const ingestSchema = z.object({
  workerId: z.string().uuid().optional(),
  locationId: z.string().uuid(),
  timeEntryId: z.string().uuid().nullable().optional(),
  vehicleSessionId: z.string().uuid().nullable().optional(),
  points: z.array(pointSchema).min(1).max(500),
});

breadcrumbsRouter.post(
  "/breadcrumbs",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const body = ingestSchema.parse(req.body);
      const workerId =
        req.auth?.kind === "worker"
          ? req.auth.workerId
          : body.workerId;
      if (!workerId) throw forbidden("workerId required");
      if (
        req.auth?.kind === "worker" &&
        body.workerId &&
        body.workerId !== req.auth.workerId
      ) {
        throw forbidden();
      }
      if (!body.timeEntryId && !body.vehicleSessionId) {
        throw badRequest(
          "At least one of timeEntryId or vehicleSessionId is required",
        );
      }

      const inserted = await withTransaction(async (db) => {
        const { rows: settings } = await db.query(
          `SELECT effective_breadcrumbs_enabled, effective_breadcrumb_interval_seconds
           FROM worker_location_breadcrumb_settings
           WHERE worker_id = $1 AND location_id = $2
             AND starts_on <= CURRENT_DATE
             AND (ends_on IS NULL OR ends_on >= CURRENT_DATE)
           LIMIT 1`,
          [workerId, body.locationId],
        );
        const enabled = settings[0]?.effective_breadcrumbs_enabled === true;
        if (!enabled) {
          throw forbidden(
            "Breadcrumb capture is disabled for this worker/location",
          );
        }

        if (body.timeEntryId) {
          const te = await db.query(
            `SELECT id FROM time_entries
             WHERE id = $1 AND worker_id = $2 AND location_id = $3`,
            [body.timeEntryId, workerId, body.locationId],
          );
          if (!te.rowCount) {
            throw badRequest("timeEntryId does not match worker/location");
          }
        }
        if (body.vehicleSessionId) {
          const vs = await db.query(
            `SELECT id FROM vehicle_sessions
             WHERE id = $1 AND worker_id = $2 AND location_id = $3`,
            [body.vehicleSessionId, workerId, body.locationId],
          );
          if (!vs.rowCount) {
            throw badRequest(
              "vehicleSessionId does not match worker/location",
            );
          }
        }

        const ids: string[] = [];
        for (const point of body.points) {
          const recordedAt = point.recordedAt
            ? new Date(point.recordedAt)
            : new Date();
          const { rows } = await db.query<{ id: string }>(
            `INSERT INTO location_breadcrumbs (
               worker_id, location_id, time_entry_id, vehicle_session_id,
               geom, recorded_at, accuracy_meters, speed_mps
             ) VALUES (
               $1,$2,$3,$4,
               ST_SetSRID(ST_MakePoint($6, $5), 4326)::geography,
               $7,$8,$9
             )
             RETURNING id`,
            [
              workerId,
              body.locationId,
              body.timeEntryId ?? null,
              body.vehicleSessionId ?? null,
              point.lat,
              point.lng,
              recordedAt.toISOString(),
              point.accuracyMeters ?? null,
              point.speedMps ?? null,
            ],
          );
          ids.push(rows[0].id);
        }

        return {
          count: ids.length,
          ids,
          intervalSeconds:
            settings[0]?.effective_breadcrumb_interval_seconds ?? null,
        };
      });

      res.status(201).json({ breadcrumbs: inserted });
    } catch (err) {
      next(err);
    }
  },
);

breadcrumbsRouter.get(
  "/breadcrumbs",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const query = z
        .object({
          locationId: z.string().uuid().optional(),
          workerId: z.string().uuid().optional(),
          timeEntryId: z.string().uuid().optional(),
          from: z.string().datetime(),
          to: z.string().datetime(),
          limit: z.coerce.number().int().positive().max(5000).optional(),
        })
        .parse(req.query);

      const { rows } = await pool.query(
        `SELECT id, worker_id, location_id, time_entry_id, vehicle_session_id,
                ST_Y(geom::geometry) AS lat, ST_X(geom::geometry) AS lng,
                recorded_at, accuracy_meters, speed_mps, created_at
         FROM location_breadcrumbs
         WHERE recorded_at >= $1 AND recorded_at < $2
           AND ($3::uuid IS NULL OR location_id = $3)
           AND ($4::uuid IS NULL OR worker_id = $4)
           AND ($5::uuid IS NULL OR time_entry_id = $5)
         ORDER BY recorded_at
         LIMIT $6`,
        [
          query.from,
          query.to,
          query.locationId ?? null,
          query.workerId ?? null,
          query.timeEntryId ?? null,
          query.limit ?? 1000,
        ],
      );
      res.json({ breadcrumbs: rows });
    } catch (err) {
      next(err);
    }
  },
);
