/**
 * Types aligned with services/api OpenAPI + route response mappers.
 * Client visits and labor-rule screens are intentionally omitted (no API yet).
 */

export type PunchClient = "mobile" | "pc" | "api";

export type GeofenceResult = "inside" | "outside" | "unknown" | "skipped";

export interface Coords {
  lat: number;
  lng: number;
}

export interface WorkerSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export interface LoginResponse {
  token: string;
  worker: WorkerSummary;
}

export interface TimeEntry {
  id: string;
  workerId: string;
  locationId: string;
  punchedInAt: string;
  punchedOutAt: string | null;
  punchInGeofenceId?: string | null;
  punchInGeofenceResult?: GeofenceResult | null;
  punchOutGeofenceId?: string | null;
  punchOutGeofenceResult?: GeofenceResult | null;
  notes?: string | null;
  geofenceMessage?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface LunchBreak {
  id: string;
  timeEntryId: string;
  startedAt: string;
  endedAt: string | null;
  isPaid: boolean;
  startedSource: "manual" | "auto" | string;
  endedSource?: "manual" | "auto" | string | null;
  scheduledEndAt?: string | null;
  notificationSentAt?: string | null;
  endedEarly?: boolean | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CurrentPunchState {
  timeEntry: TimeEntry | null;
  lunchBreak: LunchBreak | null;
}

export interface Location {
  id: string;
  name: string;
  locationType: "store" | "property" | string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
  timezone?: string;
  isActive?: boolean;
  breadcrumbsEnabled?: boolean;
  breadcrumbIntervalSeconds?: number | null;
  autoLunchEnabled?: boolean;
  autoLunchTriggerType?: string;
  autoLunchOffsetMinutes?: number;
  autoLunchTriggerTime?: string | null;
  autoLunchDurationMinutes?: number;
  autoLunchIsPaid?: boolean;
  allowPunchWithoutGps?: boolean;
  geofenceEnforcement?: "block" | "warn" | "off" | string;
  lat?: number | null;
  lng?: number | null;
}

export interface VehicleSession {
  id: string;
  workerId: string;
  locationId: string;
  timeEntryId: string | null;
  vehicleIdentifier: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductivityMetric {
  id: string;
  vehicleSessionId: string;
  timeEntryId: string;
  locationId: string;
  metricKey: string;
  metricValue: number;
  unit: string;
  attributableWorkSeconds: number;
}

export interface WorkerNotification {
  id: string;
  workerId: string;
  kind: string;
  title: string;
  body: string;
  payload?: unknown;
  createdAt: string;
  readAt: string | null;
}

export interface BreadcrumbPoint {
  lat: number;
  lng: number;
  recordedAt?: string;
  accuracyMeters?: number | null;
  speedMps?: number | null;
}

export interface BreadcrumbIngestResult {
  count: number;
  ids: string[];
  intervalSeconds: number | null;
}

/** Row from worker_location_breadcrumb_settings view (snake_case from API). */
export interface BreadcrumbSettingRow {
  worker_id: string;
  location_id: string;
  effective_breadcrumbs_enabled: boolean;
  effective_breadcrumb_interval_seconds: number | null;
  [key: string]: unknown;
}

export interface WorkerSettings {
  breadcrumbs: BreadcrumbSettingRow[];
  autoLunch: Record<string, unknown>[];
}

export interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
  message?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(
    status: number,
    message: string,
    code?: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
