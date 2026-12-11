import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { conflict, forbidden, notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import {
  getOpenClientVisit,
  getOpenLunch,
  getOpenTimeEntry,
} from "../services/assignments.js";
import { checkClientGeofence } from "../services/clientGeofence.js";
import { hubspotRecordUrl } from "../services/laborCompliance.js";

export const visitsRouter = Router();

const coordsSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .nullable()
  .optional();

const checkInSchema = z.object({
  workerId: z.string().uuid().optional(),
  clientId: z.string().uuid(),
  coords: coordsSchema,
  notes: z.string().nullable().optional(),
  source: z.enum(["auto", "manual"]).optional(),
  at: z.string().datetime().optional(),
  requireGeofence: z.boolean().optional(),
});

const checkOutSchema = z.object({
  workerId: z.string().uuid().optional(),
  coords: coordsSchema,
  notes: z.string().nullable().optional(),
  outcome: z.string().nullable().optional(),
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

visitsRouter.post(
  "/visits/check-in",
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

      const visit = await withTransaction(async (db) => {
        const open = await getOpenTimeEntry(db, workerId);
        if (!open) throw notFound("No open time entry — punch in first");

        const openLunch = await getOpenLunch(db, open.id);
        if (openLunch) {
          throw conflict("End lunch before starting a client visit", {
            lunchBreakId: openLunch.id,
          });
        }

        const existingVisit = await getOpenClientVisit(db, workerId);
        if (existingVisit) {
          throw conflict("Worker already has an open client visit", {
            visitId: existingVisit.id,
          });
        }

        const { rows: clients } = await db.query(
          `SELECT id, location_id, is_active, name,
                  crm_provider, crm_portal_id, crm_external_id, crm_url
           FROM clients WHERE id = $1`,
          [body.clientId],
        );
        const client = clients[0];
        if (!client || !client.is_active) throw notFound("Client not found");

        const geo = await checkClientGeofence(db, body.clientId, coords);
        if (body.requireGeofence && !geo.verified) {
          throw forbidden("Visit check-in rejected: outside client geofence", {
            distanceMeters: geo.distanceMeters,
            radiusMeters: geo.radiusMeters,
          });
        }

        const locationId = open.location_id;

        try {
          const { rows } = await db.query(
            `INSERT INTO client_visits (
               worker_id, time_entry_id, client_id, location_id,
               checked_in_at, check_in_coords, geofence_verified, source, notes
             ) VALUES (
               $1,$2,$3,$4,$5,
               CASE WHEN $6::float8 IS NULL THEN NULL
                    ELSE ST_SetSRID(ST_MakePoint($7, $6), 4326)::geography END,
               $8, $9, $10
             )
             RETURNING *`,
            [
              workerId,
              open.id,
              body.clientId,
              locationId,
              at.toISOString(),
              coords?.lat ?? null,
              coords?.lng ?? null,
              geo.verified,
              body.source ?? "manual",
              body.notes ?? null,
            ],
          );
          return {
            ...rows[0],
            client_name: client.name,
            crm_provider: client.crm_provider,
            crm_portal_id: client.crm_portal_id,
            crm_external_id: client.crm_external_id,
            crm_url: client.crm_url,
            geofenceMessage: geo.message ?? null,
            distanceMeters: geo.distanceMeters,
            radiusMeters: geo.radiusMeters,
          };
        } catch (err: unknown) {
          const pgErr = err as { code?: string; constraint?: string };
          if (pgErr.code === "23505") {
            throw conflict("Worker already has an open client visit");
          }
          throw err;
        }
      });

      res.status(201).json({
        visit: mapVisit(visit),
        crmUrl: hubspotRecordUrl(
          visit.crm_portal_id,
          visit.crm_external_id,
          visit.crm_url,
        ),
      });
    } catch (err) {
      next(err);
    }
  },
);

visitsRouter.post(
  "/visits/check-out",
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

      const visit = await withTransaction(async (db) => {
        const open = await getOpenClientVisit(db, workerId);
        if (!open) throw notFound("No open client visit");

        const { rows } = await db.query(
          `UPDATE client_visits SET
             checked_out_at = $2,
             check_out_coords = CASE WHEN $3::float8 IS NULL THEN NULL
               ELSE ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography END,
             notes = COALESCE($5, notes),
             outcome = COALESCE($6, outcome),
             updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [
            open.id,
            at.toISOString(),
            coords?.lat ?? null,
            coords?.lng ?? null,
            body.notes ?? null,
            body.outcome ?? null,
          ],
        );
        return rows[0];
      });

      res.json({ visit: mapVisit(visit) });
    } catch (err) {
      next(err);
    }
  },
);

visitsRouter.get(
  "/visits/current",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const workerId =
        req.auth?.kind === "worker"
          ? req.auth.workerId
          : z.string().uuid().parse(req.query.workerId);
      const visit = await getOpenClientVisit(pool, workerId);
      if (!visit) {
        res.json({ visit: null, crmUrl: null });
        return;
      }
      const { rows } = await pool.query(
        `SELECT crm_provider, crm_portal_id, crm_external_id, crm_url, name
         FROM clients WHERE id = $1`,
        [visit.client_id],
      );
      const client = rows[0];
      res.json({
        visit: mapVisit({
          ...visit,
          client_name: client?.name,
          crm_provider: client?.crm_provider,
          crm_portal_id: client?.crm_portal_id,
          crm_external_id: client?.crm_external_id,
          crm_url: client?.crm_url,
        }),
        crmUrl: hubspotRecordUrl(
          client?.crm_portal_id ?? null,
          client?.crm_external_id ?? null,
          client?.crm_url ?? null,
        ),
      });
    } catch (err) {
      next(err);
    }
  },
);

visitsRouter.get(
  "/visits",
  requireAuth("admin", "api_key"),
  async (req, res, next) => {
    try {
      const q = z
        .object({
          from: z.string().datetime(),
          to: z.string().datetime(),
          workerId: z.string().uuid().optional(),
          clientId: z.string().uuid().optional(),
          locationId: z.string().uuid().optional(),
          segmentCode: z.string().optional(),
        })
        .parse(req.query);

      const { rows } = await pool.query(
        `SELECT *
         FROM client_visit_time_summary
         WHERE checked_in_at >= $1::timestamptz
           AND checked_in_at < $2::timestamptz
           AND ($3::uuid IS NULL OR worker_id = $3)
           AND ($4::uuid IS NULL OR client_id = $4)
           AND ($5::uuid IS NULL OR location_id = $5)
           AND ($6::text IS NULL OR segment_code = $6)
         ORDER BY checked_in_at`,
        [
          q.from,
          q.to,
          q.workerId ?? null,
          q.clientId ?? null,
          q.locationId ?? null,
          q.segmentCode ?? null,
        ],
      );

      res.json({
        visits: rows.map((r) => ({
          visitId: r.client_visit_id,
          workerId: r.worker_id,
          firstName: r.first_name,
          lastName: r.last_name,
          clientId: r.client_id,
          clientName: r.client_name,
          segmentCode: r.segment_code,
          segmentLabel: r.segment_label,
          locationId: r.location_id,
          locationName: r.location_name,
          timeEntryId: r.time_entry_id,
          checkedInAt: r.checked_in_at,
          checkedOutAt: r.checked_out_at,
          visitHours: r.visit_hours != null ? Number(r.visit_hours) : null,
          workedHours: r.worked_hours != null ? Number(r.worked_hours) : null,
          visitShareOfWorkedHours:
            r.visit_share_of_worked_hours != null
              ? Number(r.visit_share_of_worked_hours)
              : null,
          geofenceVerified: r.geofence_verified,
          source: r.source,
          outcome: r.outcome,
          crmUrl: hubspotRecordUrl(
            r.crm_portal_id,
            r.crm_external_id,
            r.crm_url,
          ),
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

function mapVisit(row: Record<string, unknown>) {
  return {
    id: row.id,
    workerId: row.worker_id,
    timeEntryId: row.time_entry_id,
    clientId: row.client_id,
    clientName: row.client_name,
    locationId: row.location_id,
    checkedInAt: row.checked_in_at,
    checkedOutAt: row.checked_out_at,
    geofenceVerified: row.geofence_verified,
    source: row.source,
    notes: row.notes,
    outcome: row.outcome,
    geofenceMessage: row.geofenceMessage ?? undefined,
    distanceMeters:
      row.distanceMeters != null ? Number(row.distanceMeters) : undefined,
    radiusMeters:
      row.radiusMeters != null ? Number(row.radiusMeters) : undefined,
    crmProvider: row.crm_provider,
    crmPortalId: row.crm_portal_id,
    crmExternalId: row.crm_external_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
