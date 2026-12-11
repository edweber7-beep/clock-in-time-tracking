import { useCallback, useEffect, useMemo, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Stack, router } from "expo-router";
import { useAuth } from "@/auth/AuthContext";
import type {
  BreadcrumbSettingRow,
  Location,
  LunchBreak,
  TimeEntry,
  VehicleSession,
} from "@/api/types";
import { LocationPicker } from "@/components/LocationPicker";
import { PrimaryButton } from "@/components/PrimaryButton";
import { StatusPanel } from "@/components/StatusPanel";
import { useBreadcrumbs } from "@/hooks/useBreadcrumbs";
import { useDeviceCoords } from "@/hooks/useDeviceCoords";
import { useNotificationsPoll } from "@/hooks/useNotificationsPoll";
import { errorMessage } from "@/utils/format";
import { punchClientHint } from "@/utils/platform";

export default function HomeScreen() {
  const { api, worker, logout } = useAuth();
  const { getCoordsForPunch } = useDeviceCoords();

  const [locations, setLocations] = useState<Location[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(
    null,
  );
  const [timeEntry, setTimeEntry] = useState<TimeEntry | null>(null);
  const [lunchBreak, setLunchBreak] = useState<LunchBreak | null>(null);
  const [vehicleSession, setVehicleSession] = useState<VehicleSession | null>(
    null,
  );
  const [breadcrumbSettings, setBreadcrumbSettings] = useState<
    BreadcrumbSettingRow[]
  >([]);
  const [vehicleId, setVehicleId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === selectedLocationId) ?? null,
    [locations, selectedLocationId],
  );

  const breadcrumbsActive = useMemo(() => {
    if (!selectedLocationId) return false;
    const row = breadcrumbSettings.find(
      (r) => r.location_id === selectedLocationId,
    );
    return row?.effective_breadcrumbs_enabled === true;
  }, [breadcrumbSettings, selectedLocationId]);

  const refreshStatus = useCallback(async () => {
    const [current, vehicle, locs] = await Promise.all([
      api.getCurrentPunch(),
      api.getCurrentVehicle(),
      api.listLocations(),
    ]);
    setTimeEntry(current.timeEntry);
    setLunchBreak(current.lunchBreak);
    setVehicleSession(vehicle);
    setLocations(locs);

    if (current.timeEntry?.locationId) {
      setSelectedLocationId(current.timeEntry.locationId);
    } else if (vehicle?.locationId) {
      setSelectedLocationId(vehicle.locationId);
    } else {
      setSelectedLocationId((prev) => {
        if (prev) return prev;
        const primary = locs.find((l) => l.isActive !== false) ?? locs[0];
        return primary?.id ?? null;
      });
    }

    if (worker?.id) {
      const settings = await api.getWorkerSettings(worker.id);
      setBreadcrumbSettings(settings.breadcrumbs ?? []);
    }
  }, [api, worker?.id]);

  useEffect(() => {
    void refreshStatus().catch((err) => setError(errorMessage(err)));
  }, [refreshStatus]);

  const { notifications, dismiss } = useNotificationsPoll(
    api,
    true,
    () => {
      void refreshStatus().catch(() => undefined);
    },
  );

  useBreadcrumbs({
    api,
    enabledSettings: breadcrumbSettings,
    timeEntry,
    vehicleSession,
  });

  async function runAction(
    key: string,
    action: () => Promise<void>,
  ): Promise<void> {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      await action();
      await refreshStatus();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const onClock = Boolean(timeEntry && !timeEntry.punchedOutAt);
  const onLunch = Boolean(lunchBreak && !lunchBreak.endedAt);
  const inVehicle = Boolean(vehicleSession && !vehicleSession.checkedOutAt);

  return (
    <>
      <Stack.Screen
        options={{
          title: "Clock In",
          headerRight: () => (
            <Text
              onPress={() => {
                void logout().then(() => router.replace("/login"));
              }}
              style={styles.logout}
            >
              Log out
            </Text>
          ),
        }}
      />
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void refreshStatus()
                .catch((err) => setError(errorMessage(err)))
                .finally(() => setRefreshing(false));
            }}
            tintColor="#0B3D2E"
          />
        }
      >
        <Text style={styles.greeting}>
          Hi{worker ? `, ${worker.firstName}` : ""}
        </Text>

        <StatusPanel
          timeEntry={timeEntry}
          lunchBreak={lunchBreak}
          vehicleSession={vehicleSession}
          location={selectedLocation}
          breadcrumbsActive={breadcrumbsActive}
        />

        {notifications.length > 0 ? (
          <View style={styles.notes}>
            <Text style={styles.notesTitle}>Notifications</Text>
            {notifications.map((n) => (
              <View key={n.id} style={styles.note}>
                <Text style={styles.noteTitle}>{n.title}</Text>
                <Text style={styles.noteBody}>{n.body}</Text>
                <PrimaryButton
                  label="Dismiss"
                  variant="muted"
                  onPress={() => {
                    void dismiss(n.id);
                  }}
                  style={styles.noteBtn}
                />
              </View>
            ))}
          </View>
        ) : null}

        <LocationPicker
          locations={locations}
          selectedId={selectedLocationId}
          onSelect={setSelectedLocationId}
          disabled={onClock}
        />

        <View style={styles.actions}>
          {!onClock ? (
            <PrimaryButton
              label="Punch in"
              loading={busy === "in"}
              disabled={!selectedLocationId}
              onPress={() => {
                void runAction("in", async () => {
                  if (!selectedLocationId) {
                    throw new Error("Select a location first");
                  }
                  const coords = await getCoordsForPunch();
                  const entry = await api.punchIn({
                    locationId: selectedLocationId,
                    coords,
                    client: punchClientHint(),
                  });
                  setMessage(
                    entry.geofenceMessage ??
                      `Punched in (${entry.punchInGeofenceResult ?? "ok"})`,
                  );
                });
              }}
            />
          ) : (
            <PrimaryButton
              label="Punch out"
              variant="danger"
              loading={busy === "out"}
              disabled={onLunch}
              onPress={() => {
                void runAction("out", async () => {
                  const coords = await getCoordsForPunch();
                  const entry = await api.punchOut({
                    coords,
                    client: punchClientHint(),
                  });
                  setMessage(
                    entry.geofenceMessage ??
                      `Punched out (${entry.punchOutGeofenceResult ?? "ok"})`,
                  );
                });
              }}
            />
          )}

          {onClock && !onLunch ? (
            <PrimaryButton
              label="Start lunch"
              variant="secondary"
              loading={busy === "lunch-start"}
              onPress={() => {
                void runAction("lunch-start", async () => {
                  await api.startLunch();
                  setMessage("Lunch started");
                });
              }}
            />
          ) : null}

          {onLunch ? (
            <PrimaryButton
              label={
                lunchBreak?.startedSource === "auto"
                  ? "End lunch early"
                  : "End lunch"
              }
              variant="secondary"
              loading={busy === "lunch-end"}
              onPress={() => {
                void runAction("lunch-end", async () => {
                  await api.endLunch();
                  setMessage("Back from lunch");
                });
              }}
            />
          ) : null}
        </View>

        <View style={styles.vehicleBlock}>
          <Text style={styles.sectionTitle}>Vehicle</Text>
          {!inVehicle ? (
            <>
              <TextInput
                value={vehicleId}
                onChangeText={setVehicleId}
                placeholder="Vehicle ID (e.g. VAN-12)"
                style={styles.input}
                autoCapitalize="characters"
              />
              <PrimaryButton
                label="Check in vehicle"
                variant="secondary"
                loading={busy === "vehicle-in"}
                disabled={!selectedLocationId || !vehicleId.trim()}
                onPress={() => {
                  void runAction("vehicle-in", async () => {
                    if (!selectedLocationId) {
                      throw new Error("Select a location first");
                    }
                    let coords = null;
                    try {
                      coords = await getCoordsForPunch();
                    } catch {
                      coords = null;
                    }
                    await api.vehicleCheckIn({
                      locationId: selectedLocationId,
                      vehicleIdentifier: vehicleId.trim(),
                      coords,
                      linkOpenTimeEntry: true,
                    });
                    setMessage(`Checked in ${vehicleId.trim()}`);
                    setVehicleId("");
                  });
                }}
              />
            </>
          ) : (
            <PrimaryButton
              label={`Check out ${vehicleSession!.vehicleIdentifier}`}
              variant="danger"
              loading={busy === "vehicle-out"}
              onPress={() => {
                void runAction("vehicle-out", async () => {
                  let coords = null;
                  try {
                    coords = await getCoordsForPunch();
                  } catch {
                    coords = null;
                  }
                  const result = await api.vehicleCheckOut({
                    sessionId: vehicleSession!.id,
                    coords,
                  });
                  const hours = result.productivityMetric?.metricValue;
                  setMessage(
                    hours != null
                      ? `Vehicle checked out · ${hours}h recorded`
                      : "Vehicle checked out",
                  );
                });
              }}
            />
          )}
        </View>

        {message ? <Text style={styles.message}>{message}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {onLunch && onClock ? (
          <Text style={styles.hint}>
            End lunch before punching out. Auto lunch also ends on the server
            after the configured length.
          </Text>
        ) : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F7FAF8" },
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 48,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  greeting: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0B3D2E",
  },
  logout: {
    color: "#fff",
    fontWeight: "600",
    paddingHorizontal: 8,
  },
  actions: { gap: 10 },
  vehicleBlock: { gap: 10 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#5A6B63",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  input: {
    borderWidth: 1,
    borderColor: "#C5D4CC",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: "#fff",
  },
  message: { color: "#0B3D2E", fontWeight: "600" },
  error: { color: "#8A3B2C" },
  hint: { color: "#5A6B63", fontSize: 13 },
  notes: {
    gap: 8,
    backgroundColor: "#FFF8E8",
    borderRadius: 12,
    padding: 12,
  },
  notesTitle: { fontWeight: "700", color: "#6A4B12" },
  note: { gap: 4 },
  noteTitle: { fontWeight: "700", color: "#122018" },
  noteBody: { color: "#3D4F47" },
  noteBtn: { alignSelf: "flex-start", minHeight: 36, paddingHorizontal: 12 },
});
