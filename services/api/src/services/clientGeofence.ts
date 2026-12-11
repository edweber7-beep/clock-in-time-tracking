import type { Db } from "../db/pool.js";
import { badRequest } from "../errors.js";
import type { CoordsInput } from "../types.js";

export type ClientGeofenceCheck = {
  verified: boolean;
  distanceMeters: number | null;
  radiusMeters: number | null;
  message?: string;
};

/**
 * Verify visit coords against the client's geo_point + geofence_radius_meters.
 * If the client has no geofence configured, verification is skipped (not verified).
 */
export async function checkClientGeofence(
  db: Db,
  clientId: string,
  coords: CoordsInput,
): Promise<ClientGeofenceCheck> {
  const { rows } = await db.query<{
    has_point: boolean;
    radius_meters: string | null;
  }>(
    `SELECT
       (geo_point IS NOT NULL) AS has_point,
       geofence_radius_meters::text AS radius_meters
     FROM clients
     WHERE id = $1`,
    [clientId],
  );
  if (!rows[0]) {
    throw badRequest("Client not found for geofence check");
  }

  const radius =
    rows[0].radius_meters != null ? Number(rows[0].radius_meters) : null;

  if (!rows[0].has_point || radius == null) {
    return {
      verified: false,
      distanceMeters: null,
      radiusMeters: radius,
      message: "Client has no visit geofence configured",
    };
  }

  if (!coords) {
    return {
      verified: false,
      distanceMeters: null,
      radiusMeters: radius,
      message: "No coordinates provided for visit geofence check",
    };
  }

  if (
    !Number.isFinite(coords.lat) ||
    !Number.isFinite(coords.lng) ||
    coords.lat < -90 ||
    coords.lat > 90 ||
    coords.lng < -180 ||
    coords.lng > 180
  ) {
    throw badRequest("Invalid coordinates");
  }

  const { rows: distRows } = await db.query<{ distance_meters: number }>(
    `SELECT ST_Distance(
       geo_point,
       ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography
     ) AS distance_meters
     FROM clients
     WHERE id = $3`,
    [coords.lat, coords.lng, clientId],
  );

  const distance = Number(distRows[0]?.distance_meters ?? NaN);
  const verified = Number.isFinite(distance) && distance <= radius;

  return {
    verified,
    distanceMeters: Number.isFinite(distance) ? distance : null,
    radiusMeters: radius,
    message: verified
      ? undefined
      : "Outside client geofence radius",
  };
}
