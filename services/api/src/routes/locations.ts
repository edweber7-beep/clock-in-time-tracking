import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { badRequest, notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";

export const locationsRouter = Router();

const locationBody = z.object({
  name: z.string().min(1),
  locationType: z.enum(["store", "property"]),
  addressLine1: z.string().nullable().optional(),
  addressLine2: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  region: z.string().nullable().optional(),
  postalCode: z.string().nullable().optional(),
  countryCode: z.string().length(2).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  timezone: z.string().optional(),
  isActive: z.boolean().optional(),
  breadcrumbsEnabled: z.boolean().optional(),
  breadcrumbIntervalSeconds: z.number().int().positive().nullable().optional(),
  autoLunchEnabled: z.boolean().optional(),
  autoLunchTriggerType: z
    .enum(["offset_from_shift_start", "scheduled_time"])
    .optional(),
  autoLunchOffsetMinutes: z.number().int().positive().optional(),
  autoLunchTriggerTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .nullable()
    .optional(),
  autoLunchDurationMinutes: z.number().int().positive().optional(),
  autoLunchIsPaid: z.boolean().optional(),
  allowPunchWithoutGps: z.boolean().optional(),
  geofenceEnforcement: z.enum(["block", "warn", "off"]).optional(),
  laborJurisdictionCode: z.string().nullable().optional(),
});

locationsRouter.get(
  "/locations",
  requireAuth("admin", "worker", "api_key"),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, name, location_type, address_line1, address_line2, city, region,
                postal_code, country_code, timezone, is_active,
                breadcrumbs_enabled, breadcrumb_interval_seconds,
                auto_lunch_enabled, auto_lunch_trigger_type, auto_lunch_offset_minutes,
                auto_lunch_trigger_time, auto_lunch_duration_minutes, auto_lunch_is_paid,
                allow_punch_without_gps, geofence_enforcement,
                labor_jurisdiction_code,
                ST_Y(geo_point::geometry) AS lat,
                ST_X(geo_point::geometry) AS lng,
                created_at, updated_at
         FROM locations
         ORDER BY name`,
      );
      res.json({ locations: rows.map(mapLocation) });
    } catch (err) {
      next(err);
    }
  },
);

locationsRouter.post(
  "/locations",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = locationBody.parse(req.body);
      if (
        body.breadcrumbsEnabled &&
        body.breadcrumbIntervalSeconds == null
      ) {
        throw badRequest(
          "breadcrumbIntervalSeconds required when breadcrumbsEnabled is true",
        );
      }
      const { rows } = await pool.query(
        `INSERT INTO locations (
           name, location_type, address_line1, address_line2, city, region,
           postal_code, country_code, timezone, is_active,
           breadcrumbs_enabled, breadcrumb_interval_seconds,
           auto_lunch_enabled, auto_lunch_trigger_type, auto_lunch_offset_minutes,
           auto_lunch_trigger_time, auto_lunch_duration_minutes, auto_lunch_is_paid,
           allow_punch_without_gps, geofence_enforcement, labor_jurisdiction_code, geo_point
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,'America/New_York'),COALESCE($10,true),
           COALESCE($11,false),$12,
           COALESCE($13,false),COALESCE($14,'offset_from_shift_start'),COALESCE($15,240),
           $16,COALESCE($17,30),COALESCE($18,false),
           COALESCE($19,true),COALESCE($20,'block'),$21,
           CASE WHEN $22::float8 IS NULL OR $23::float8 IS NULL THEN NULL
                ELSE ST_SetSRID(ST_MakePoint($23, $22), 4326)::geography END
         )
         RETURNING id`,
        [
          body.name,
          body.locationType,
          body.addressLine1 ?? null,
          body.addressLine2 ?? null,
          body.city ?? null,
          body.region ?? null,
          body.postalCode ?? null,
          body.countryCode ?? null,
          body.timezone ?? null,
          body.isActive ?? true,
          body.breadcrumbsEnabled ?? false,
          body.breadcrumbIntervalSeconds ?? null,
          body.autoLunchEnabled ?? false,
          body.autoLunchTriggerType ?? "offset_from_shift_start",
          body.autoLunchOffsetMinutes ?? 240,
          body.autoLunchTriggerTime ?? null,
          body.autoLunchDurationMinutes ?? 30,
          body.autoLunchIsPaid ?? false,
          body.allowPunchWithoutGps ?? true,
          body.geofenceEnforcement ?? "block",
          body.laborJurisdictionCode ?? null,
          body.lat ?? null,
          body.lng ?? null,
        ],
      );
      const full = await fetchLocation(rows[0].id);
      res.status(201).json({ location: full });
    } catch (err) {
      next(err);
    }
  },
);

locationsRouter.get(
  "/locations/:locationId",
  requireAuth("admin", "worker", "api_key"),
  async (req, res, next) => {
    try {
      const location = await fetchLocation(req.params.locationId);
      if (!location) throw notFound("Location not found");
      res.json({ location });
    } catch (err) {
      next(err);
    }
  },
);

const geofenceBody = z.discriminatedUnion("fenceType", [
  z.object({
    name: z.string().min(1),
    fenceType: z.literal("radius"),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    radiusMeters: z.number().positive(),
    isActive: z.boolean().optional(),
  }),
  z.object({
    name: z.string().min(1),
    fenceType: z.literal("polygon"),
    // Array of [lng, lat] rings; outer ring required.
    coordinates: z
      .array(z.tuple([z.number(), z.number()]))
      .min(4),
    isActive: z.boolean().optional(),
  }),
]);

locationsRouter.post(
  "/locations/:locationId/geofences",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = geofenceBody.parse(req.body);
      if (body.fenceType === "radius") {
        const { rows } = await pool.query(
          `INSERT INTO geofences (
             location_id, name, fence_type, center, radius_meters, geom, is_active
           ) VALUES (
             $1, $2, 'radius',
             ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography,
             $5,
             ST_Buffer(ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography, $5),
             COALESCE($6, true)
           )
           RETURNING id, location_id, name, fence_type, radius_meters, is_active,
                     ST_Y(center::geometry) AS lat, ST_X(center::geometry) AS lng,
                     created_at, updated_at`,
          [
            req.params.locationId,
            body.name,
            body.lat,
            body.lng,
            body.radiusMeters,
            body.isActive ?? true,
          ],
        );
        res.status(201).json({ geofence: rows[0] });
        return;
      }

      const ring = body.coordinates;
      const first = ring[0];
      const last = ring[ring.length - 1];
      const closed =
        first[0] === last[0] && first[1] === last[1]
          ? ring
          : [...ring, first];
      const wkt = `POLYGON((${closed.map(([lng, lat]) => `${lng} ${lat}`).join(", ")}))`;
      const { rows } = await pool.query(
        `INSERT INTO geofences (
           location_id, name, fence_type, geom, is_active
         ) VALUES (
           $1, $2, 'polygon',
           ST_GeogFromText($3),
           COALESCE($4, true)
         )
         RETURNING id, location_id, name, fence_type, is_active, created_at, updated_at`,
        [req.params.locationId, body.name, wkt, body.isActive ?? true],
      );
      res.status(201).json({ geofence: rows[0] });
    } catch (err) {
      next(err);
    }
  },
);

locationsRouter.get(
  "/locations/:locationId/geofences",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, location_id, name, fence_type, radius_meters, is_active,
                ST_Y(center::geometry) AS lat, ST_X(center::geometry) AS lng,
                created_at, updated_at
         FROM geofences
         WHERE location_id = $1
         ORDER BY created_at`,
        [req.params.locationId],
      );
      res.json({ geofences: rows });
    } catch (err) {
      next(err);
    }
  },
);

async function fetchLocation(id: string) {
  const { rows } = await pool.query(
    `SELECT id, name, location_type, address_line1, address_line2, city, region,
            postal_code, country_code, timezone, is_active,
            breadcrumbs_enabled, breadcrumb_interval_seconds,
            auto_lunch_enabled, auto_lunch_trigger_type, auto_lunch_offset_minutes,
            auto_lunch_trigger_time, auto_lunch_duration_minutes, auto_lunch_is_paid,
            allow_punch_without_gps, geofence_enforcement, labor_jurisdiction_code,
            ST_Y(geo_point::geometry) AS lat,
            ST_X(geo_point::geometry) AS lng,
            created_at, updated_at
     FROM locations WHERE id = $1`,
    [id],
  );
  return rows[0] ? mapLocation(rows[0]) : null;
}

function mapLocation(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    locationType: row.location_type,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    region: row.region,
    postalCode: row.postal_code,
    countryCode: row.country_code,
    timezone: row.timezone,
    isActive: row.is_active,
    breadcrumbsEnabled: row.breadcrumbs_enabled,
    breadcrumbIntervalSeconds: row.breadcrumb_interval_seconds,
    autoLunchEnabled: row.auto_lunch_enabled,
    autoLunchTriggerType: row.auto_lunch_trigger_type,
    autoLunchOffsetMinutes: row.auto_lunch_offset_minutes,
    autoLunchTriggerTime: row.auto_lunch_trigger_time,
    autoLunchDurationMinutes: row.auto_lunch_duration_minutes,
    autoLunchIsPaid: row.auto_lunch_is_paid,
    allowPunchWithoutGps: row.allow_punch_without_gps,
    geofenceEnforcement: row.geofence_enforcement,
    laborJurisdictionCode: row.labor_jurisdiction_code,
    lat: row.lat,
    lng: row.lng,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
