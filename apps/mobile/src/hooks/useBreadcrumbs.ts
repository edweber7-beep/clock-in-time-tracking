import { useEffect, useRef } from "react";
import * as Location from "expo-location";
import type { ApiClient } from "@/api/client";
import type {
  BreadcrumbSettingRow,
  TimeEntry,
  VehicleSession,
} from "@/api/types";
import { supportsDeviceGps } from "@/utils/platform";

const DEFAULT_INTERVAL_MS = 60_000;

function settingForLocation(
  rows: BreadcrumbSettingRow[] | undefined,
  locationId: string,
): BreadcrumbSettingRow | undefined {
  return rows?.find((r) => r.location_id === locationId);
}

/**
 * Sends GPS breadcrumbs only when device GPS is available and the effective
 * worker/location setting enables capture.
 */
export function useBreadcrumbs(options: {
  api: ApiClient;
  enabledSettings: BreadcrumbSettingRow[] | undefined;
  timeEntry: TimeEntry | null;
  vehicleSession: VehicleSession | null;
}) {
  const { api, enabledSettings, timeEntry, vehicleSession } = options;
  const apiRef = useRef(api);
  apiRef.current = api;

  useEffect(() => {
    if (!supportsDeviceGps()) return;
    if (!timeEntry && !vehicleSession) return;

    const locationId = timeEntry?.locationId ?? vehicleSession?.locationId;
    if (!locationId) return;

    const setting = settingForLocation(enabledSettings, locationId);
    if (!setting?.effective_breadcrumbs_enabled) return;

    const intervalMs =
      (setting.effective_breadcrumb_interval_seconds ?? 60) * 1000 ||
      DEFAULT_INTERVAL_MS;

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function tick() {
      if (cancelled) return;
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status !== "granted") return;
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (cancelled) return;
        await apiRef.current.postBreadcrumbs({
          locationId: locationId!,
          timeEntryId: timeEntry?.id ?? null,
          vehicleSessionId: vehicleSession?.id ?? null,
          points: [
            {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
              recordedAt: new Date().toISOString(),
              accuracyMeters: position.coords.accuracy,
              speedMps: position.coords.speed,
            },
          ],
        });
      } catch {
        // Soft-fail: settings may flip off, network may drop.
      }
    }

    void tick();
    timer = setInterval(() => {
      void tick();
    }, intervalMs);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [
    enabledSettings,
    timeEntry?.id,
    timeEntry?.locationId,
    vehicleSession?.id,
    vehicleSession?.locationId,
  ]);
}
