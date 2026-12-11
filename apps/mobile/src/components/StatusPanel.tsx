import { StyleSheet, Text, View } from "react-native";
import type {
  Location,
  LunchBreak,
  TimeEntry,
  VehicleSession,
} from "@/api/types";
import { formatDateTime, formatElapsed } from "@/utils/format";
import { supportsDeviceGps } from "@/utils/platform";

interface Props {
  timeEntry: TimeEntry | null;
  lunchBreak: LunchBreak | null;
  vehicleSession: VehicleSession | null;
  location: Location | null;
  breadcrumbsActive: boolean;
}

export function StatusPanel({
  timeEntry,
  lunchBreak,
  vehicleSession,
  location,
  breadcrumbsActive,
}: Props) {
  const onClock = Boolean(timeEntry && !timeEntry.punchedOutAt);
  const onLunch = Boolean(lunchBreak && !lunchBreak.endedAt);
  const inVehicle = Boolean(vehicleSession && !vehicleSession.checkedOutAt);

  return (
    <View style={styles.wrap}>
      <Text style={styles.heading}>Current status</Text>

      <View style={styles.row}>
        <Text style={styles.label}>Clock</Text>
        <Text style={styles.value}>
          {onClock ? `On the clock · ${formatElapsed(timeEntry!.punchedInAt)}` : "Off the clock"}
        </Text>
      </View>
      {onClock ? (
        <Text style={styles.meta}>
          In at {formatDateTime(timeEntry!.punchedInAt)}
          {location ? ` · ${location.name}` : ""}
          {timeEntry?.punchInGeofenceResult
            ? ` · geofence ${timeEntry.punchInGeofenceResult}`
            : ""}
        </Text>
      ) : null}

      <View style={styles.row}>
        <Text style={styles.label}>Lunch</Text>
        <Text style={styles.value}>
          {onLunch
            ? `On lunch · ${formatElapsed(lunchBreak!.startedAt)}${
                lunchBreak?.startedSource === "auto" ? " (auto)" : ""
              }`
            : "Not on lunch"}
        </Text>
      </View>
      {onLunch && lunchBreak?.scheduledEndAt ? (
        <Text style={styles.meta}>
          Scheduled end {formatDateTime(lunchBreak.scheduledEndAt)}
        </Text>
      ) : null}

      <View style={styles.row}>
        <Text style={styles.label}>Vehicle</Text>
        <Text style={styles.value}>
          {inVehicle
            ? `Checked in · ${vehicleSession!.vehicleIdentifier}`
            : "No vehicle session"}
        </Text>
      </View>
      {inVehicle ? (
        <Text style={styles.meta}>
          Since {formatDateTime(vehicleSession!.checkedInAt)}
          {vehicleSession?.timeEntryId ? " · linked to time entry" : ""}
        </Text>
      ) : null}

      <View style={styles.row}>
        <Text style={styles.label}>GPS</Text>
        <Text style={styles.value}>
          {!supportsDeviceGps()
            ? "PC browser · no device GPS (server location policy)"
            : breadcrumbsActive
              ? "Breadcrumbs on for this location"
              : "Device GPS for punches · breadcrumbs off"}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: "#F3F7F5",
    borderRadius: 12,
    padding: 16,
    gap: 8,
  },
  heading: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0B3D2E",
    marginBottom: 4,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    alignItems: "flex-start",
  },
  label: {
    width: 72,
    fontSize: 13,
    fontWeight: "600",
    color: "#5A6B63",
  },
  value: {
    flex: 1,
    fontSize: 15,
    color: "#122018",
    fontWeight: "600",
    textAlign: "right",
  },
  meta: {
    fontSize: 12,
    color: "#5A6B63",
    textAlign: "right",
    marginTop: -4,
  },
});
