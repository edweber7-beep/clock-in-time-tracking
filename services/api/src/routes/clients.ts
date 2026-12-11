import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { badRequest, notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import { hubspotRecordUrl } from "../services/laborCompliance.js";

export const clientsRouter = Router();

const clientBody = z.object({
  name: z.string().min(1),
  segmentCode: z.string().min(1),
  locationId: z.string().uuid(),
  addressLine1: z.string().nullable().optional(),
  addressLine2: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  region: z.string().nullable().optional(),
  postalCode: z.string().nullable().optional(),
  countryCode: z.string().length(2).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  geofenceRadiusMeters: z.number().positive().nullable().optional(),
  crmProvider: z.string().nullable().optional(),
  crmPortalId: z.string().nullable().optional(),
  crmExternalId: z.string().nullable().optional(),
  crmUrl: z.string().url().nullable().optional(),
  isActive: z.boolean().optional(),
  notes: z.string().nullable().optional(),
});

const clientPatch = clientBody.partial();

clientsRouter.get(
  "/clients/segments",
  requireAuth("admin", "worker", "api_key"),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT code, label, description, sort_order, is_active
         FROM client_segments
         WHERE is_active = true
         ORDER BY sort_order, code`,
      );
      res.json({
        segments: rows.map((r) => ({
          code: r.code,
          label: r.label,
          description: r.description,
          sortOrder: r.sort_order,
          isActive: r.is_active,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

clientsRouter.get(
  "/clients",
  requireAuth("admin", "worker", "api_key"),
  async (req, res, next) => {
    try {
      const q = z
        .object({
          locationId: z.string().uuid().optional(),
          segmentCode: z.string().optional(),
          activeOnly: z
            .enum(["true", "false"])
            .optional()
            .transform((v) => v !== "false"),
        })
        .parse(req.query);

      const { rows } = await pool.query(
        `SELECT c.*,
                ST_Y(c.geo_point::geometry) AS lat,
                ST_X(c.geo_point::geometry) AS lng,
                cs.label AS segment_label
         FROM clients c
         JOIN client_segments cs ON cs.code = c.segment_code
         WHERE ($1::uuid IS NULL OR c.location_id = $1)
           AND ($2::text IS NULL OR c.segment_code = $2)
           AND ($3::boolean IS FALSE OR c.is_active = true)
         ORDER BY c.name`,
        [q.locationId ?? null, q.segmentCode ?? null, q.activeOnly ?? true],
      );
      res.json({ clients: rows.map(mapClient) });
    } catch (err) {
      next(err);
    }
  },
);

clientsRouter.post(
  "/clients",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = clientBody.parse(req.body);
      await assertSegment(body.segmentCode);
      validateCrm(body);

      const { rows } = await pool.query(
        `INSERT INTO clients (
           name, segment_code, location_id,
           address_line1, address_line2, city, region, postal_code, country_code,
           geo_point, geofence_radius_meters,
           crm_provider, crm_portal_id, crm_external_id, crm_url,
           is_active, notes
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,
           CASE WHEN $10::float8 IS NULL OR $11::float8 IS NULL THEN NULL
                ELSE ST_SetSRID(ST_MakePoint($11, $10), 4326)::geography END,
           $12,$13,$14,$15,$16,COALESCE($17,true),$18
         )
         RETURNING id`,
        [
          body.name,
          body.segmentCode,
          body.locationId,
          body.addressLine1 ?? null,
          body.addressLine2 ?? null,
          body.city ?? null,
          body.region ?? null,
          body.postalCode ?? null,
          body.countryCode ?? null,
          body.lat ?? null,
          body.lng ?? null,
          body.geofenceRadiusMeters ?? null,
          body.crmProvider ?? null,
          body.crmPortalId ?? null,
          body.crmExternalId ?? null,
          body.crmUrl ?? null,
          body.isActive ?? true,
          body.notes ?? null,
        ],
      );
      const client = await fetchClient(rows[0].id);
      res.status(201).json({ client });
    } catch (err) {
      next(err);
    }
  },
);

clientsRouter.get(
  "/clients/:clientId",
  requireAuth("admin", "worker", "api_key"),
  async (req, res, next) => {
    try {
      const client = await fetchClient(req.params.clientId);
      if (!client) throw notFound("Client not found");
      res.json({ client });
    } catch (err) {
      next(err);
    }
  },
);

clientsRouter.patch(
  "/clients/:clientId",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = clientPatch.parse(req.body);
      const existing = await fetchClientRow(req.params.clientId);
      if (!existing) throw notFound("Client not found");

      const segmentCode = body.segmentCode ?? existing.segment_code;
      if (body.segmentCode) await assertSegment(body.segmentCode);

      const merged = {
        crmProvider:
          body.crmProvider !== undefined
            ? body.crmProvider
            : existing.crm_provider,
        crmPortalId:
          body.crmPortalId !== undefined
            ? body.crmPortalId
            : existing.crm_portal_id,
        crmExternalId:
          body.crmExternalId !== undefined
            ? body.crmExternalId
            : existing.crm_external_id,
      };
      validateCrm(merged);

      const lat =
        body.lat !== undefined ? body.lat : existing.lat != null
          ? Number(existing.lat)
          : null;
      const lng =
        body.lng !== undefined ? body.lng : existing.lng != null
          ? Number(existing.lng)
          : null;

      await pool.query(
        `UPDATE clients SET
           name = COALESCE($2, name),
           segment_code = $3,
           location_id = COALESCE($4, location_id),
           address_line1 = CASE WHEN $5::boolean THEN $6 ELSE address_line1 END,
           address_line2 = CASE WHEN $7::boolean THEN $8 ELSE address_line2 END,
           city = CASE WHEN $9::boolean THEN $10 ELSE city END,
           region = CASE WHEN $11::boolean THEN $12 ELSE region END,
           postal_code = CASE WHEN $13::boolean THEN $14 ELSE postal_code END,
           country_code = CASE WHEN $15::boolean THEN $16 ELSE country_code END,
           geo_point = CASE
             WHEN $17::float8 IS NULL OR $18::float8 IS NULL THEN
               CASE WHEN $19::boolean THEN NULL ELSE geo_point END
             ELSE ST_SetSRID(ST_MakePoint($18, $17), 4326)::geography
           END,
           geofence_radius_meters = CASE WHEN $20::boolean THEN $21 ELSE geofence_radius_meters END,
           crm_provider = CASE WHEN $22::boolean THEN $23 ELSE crm_provider END,
           crm_portal_id = CASE WHEN $24::boolean THEN $25 ELSE crm_portal_id END,
           crm_external_id = CASE WHEN $26::boolean THEN $27 ELSE crm_external_id END,
           crm_url = CASE WHEN $28::boolean THEN $29 ELSE crm_url END,
           is_active = COALESCE($30, is_active),
           notes = CASE WHEN $31::boolean THEN $32 ELSE notes END,
           updated_at = now()
         WHERE id = $1`,
        [
          req.params.clientId,
          body.name ?? null,
          segmentCode,
          body.locationId ?? null,
          body.addressLine1 !== undefined,
          body.addressLine1 ?? null,
          body.addressLine2 !== undefined,
          body.addressLine2 ?? null,
          body.city !== undefined,
          body.city ?? null,
          body.region !== undefined,
          body.region ?? null,
          body.postalCode !== undefined,
          body.postalCode ?? null,
          body.countryCode !== undefined,
          body.countryCode ?? null,
          lat,
          lng,
          body.lat === null || body.lng === null,
          body.geofenceRadiusMeters !== undefined,
          body.geofenceRadiusMeters ?? null,
          body.crmProvider !== undefined,
          body.crmProvider ?? null,
          body.crmPortalId !== undefined,
          body.crmPortalId ?? null,
          body.crmExternalId !== undefined,
          body.crmExternalId ?? null,
          body.crmUrl !== undefined,
          body.crmUrl ?? null,
          body.isActive ?? null,
          body.notes !== undefined,
          body.notes ?? null,
        ],
      );

      const client = await fetchClient(req.params.clientId);
      res.json({ client });
    } catch (err) {
      next(err);
    }
  },
);

clientsRouter.delete(
  "/clients/:clientId",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const { rowCount } = await pool.query(
        `UPDATE clients SET is_active = false, updated_at = now()
         WHERE id = $1 AND is_active = true`,
        [req.params.clientId],
      );
      if (!rowCount) throw notFound("Client not found or already inactive");
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

/**
 * HubSpot / CRM deep link for the mobile app to open the customer record.
 */
clientsRouter.get(
  "/clients/:clientId/crm-url",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, name, crm_provider, crm_portal_id, crm_external_id, crm_url
         FROM clients WHERE id = $1`,
        [req.params.clientId],
      );
      if (!rows[0]) throw notFound("Client not found");
      const row = rows[0];
      const url =
        row.crm_provider === "hubspot" || !row.crm_provider
          ? hubspotRecordUrl(
              row.crm_portal_id,
              row.crm_external_id,
              row.crm_url,
            )
          : row.crm_url;

      if (!url) {
        throw notFound("No CRM URL configured for this client");
      }

      res.json({
        clientId: row.id,
        name: row.name,
        crmProvider: row.crm_provider,
        crmPortalId: row.crm_portal_id,
        crmExternalId: row.crm_external_id,
        url,
      });
    } catch (err) {
      next(err);
    }
  },
);

function validateCrm(body: {
  crmProvider?: string | null;
  crmPortalId?: string | null;
  crmExternalId?: string | null;
}) {
  const provider = body.crmProvider ?? null;
  const external = body.crmExternalId ?? null;
  const portal = body.crmPortalId ?? null;
  if (provider == null && external == null && portal == null) return;
  if (provider != null && external != null) return;
  throw badRequest(
    "crmProvider and crmExternalId must both be set (crmPortalId optional)",
  );
}

async function assertSegment(code: string) {
  const { rows } = await pool.query(
    `SELECT 1 FROM client_segments WHERE code = $1 AND is_active = true`,
    [code],
  );
  if (!rows[0]) throw badRequest(`Unknown or inactive segment: ${code}`);
}

async function fetchClientRow(id: string) {
  const { rows } = await pool.query(
    `SELECT c.*,
            ST_Y(c.geo_point::geometry) AS lat,
            ST_X(c.geo_point::geometry) AS lng
     FROM clients c WHERE c.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

async function fetchClient(id: string) {
  const { rows } = await pool.query(
    `SELECT c.*,
            ST_Y(c.geo_point::geometry) AS lat,
            ST_X(c.geo_point::geometry) AS lng,
            cs.label AS segment_label
     FROM clients c
     JOIN client_segments cs ON cs.code = c.segment_code
     WHERE c.id = $1`,
    [id],
  );
  return rows[0] ? mapClient(rows[0]) : null;
}

function mapClient(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    segmentCode: row.segment_code,
    segmentLabel: row.segment_label,
    locationId: row.location_id,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    region: row.region,
    postalCode: row.postal_code,
    countryCode: row.country_code,
    lat: row.lat != null ? Number(row.lat) : null,
    lng: row.lng != null ? Number(row.lng) : null,
    geofenceRadiusMeters:
      row.geofence_radius_meters != null
        ? Number(row.geofence_radius_meters)
        : null,
    crmProvider: row.crm_provider,
    crmPortalId: row.crm_portal_id,
    crmExternalId: row.crm_external_id,
    crmUrl: row.crm_url,
    hubspotUrl: hubspotRecordUrl(
      (row.crm_portal_id as string | null) ?? null,
      (row.crm_external_id as string | null) ?? null,
      (row.crm_url as string | null) ?? null,
    ),
    isActive: row.is_active,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
