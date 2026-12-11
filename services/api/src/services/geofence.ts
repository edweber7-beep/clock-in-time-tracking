import type { Db } from "../db/pool.js";
import { badRequest, forbidden } from "../errors.js";
import type { CoordsInput, GeofenceEnforcement, GeofenceResult } from "../types.js";

export type GeofenceCheck = {
  result: GeofenceResult;
  geofenceId: string | null;
  message?: string;
};

export async function checkGeofence(
  db: Db,
  locationId: string,
  coords: CoordsInput,
  options: {
    allowWithoutGps: boolean;
    enforcement: GeofenceEnforcement;
    clientHint?: "mobile" | "pc" | "api";
  },
): Promise<GeofenceCheck> {
  if (options.enforcement === "off") {
    return { result: "skipped", geofenceId: null };
  }

  if (!coords) {
    // GPS skip is only for explicit PC/browser punches when the location
    // allows it. Mobile/api/unspecified clients must send coordinates so
    // geofencing cannot be bypassed by omitting coords.
    const pcWithoutGps =
      options.clientHint === "pc" && options.allowWithoutGps;
    if (!pcWithoutGps) {
      throw forbidden(
        options.clientHint === "pc"
          ? "This location requires GPS coordinates for punches (PC punches disabled)"
          : "GPS coordinates are required for this punch (set client to pc only for desk/browser punches without GPS)",
      );
    }
    return {
      result: "skipped",
      geofenceId: null,
      message: "No coordinates provided; recorded as skipped per location policy",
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

  const { rows } = await db.query<{
    id: string;
    name: string;
    inside: boolean;
  }>(
    `SELECT g.id, g.name,
            ST_Covers(
              g.geom,
              ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography
            ) AS inside
     FROM geofences g
     WHERE g.location_id = $3
       AND g.is_active = true
     ORDER BY g.created_at`,
    [coords.lat, coords.lng, locationId],
  );

  if (rows.length === 0) {
    return {
      result: "unknown",
      geofenceId: null,
      message: "No active geofences for location",
    };
  }

  const match = rows.find((r) => r.inside);
  if (match) {
    return { result: "inside", geofenceId: match.id };
  }

  const nearest = rows[0];
  if (options.enforcement === "block") {
    throw forbidden("Punch rejected: outside active geofence(s)", {
      geofenceId: nearest?.id ?? null,
      result: "outside",
    });
  }

  return {
    result: "outside",
    geofenceId: nearest?.id ?? null,
    message: "Outside geofence; allowed under warn policy",
  };
}

export function pointSql(coords: CoordsInput): string | null {
  if (!coords) return null;
  return `ST_SetSRID(ST_MakePoint(${coords.lng}, ${coords.lat}), 4326)::geography`;
}
