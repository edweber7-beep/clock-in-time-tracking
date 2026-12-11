import { useCallback, useState } from "react";
import * as Location from "expo-location";
import type { Coords } from "@/api/types";
import { supportsDeviceGps } from "@/utils/platform";

export function useDeviceCoords() {
  const [lastCoords, setLastCoords] = useState<Coords | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);

  const getCoordsForPunch = useCallback(async (): Promise<Coords | null> => {
    if (!supportsDeviceGps()) {
      return null;
    }

    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      setPermissionDenied(true);
      throw new Error(
        "Location permission is required to punch on a phone. Enable location and try again.",
      );
    }
    setPermissionDenied(false);

    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const coords: Coords = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
    };
    setLastCoords(coords);
    return coords;
  }, []);

  return { getCoordsForPunch, lastCoords, permissionDenied };
}
