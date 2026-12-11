import { getApiBaseUrl } from "@/config/env";
import type {
  BreadcrumbIngestResult,
  BreadcrumbPoint,
  Coords,
  CurrentPunchState,
  Location,
  LoginResponse,
  LunchBreak,
  ProductivityMetric,
  PunchClient,
  TimeEntry,
  VehicleSession,
  WorkerNotification,
  WorkerSettings,
} from "./types";
import { ApiError, type ApiErrorBody } from "./types";

export type TokenProvider = () => string | null | Promise<string | null>;

export interface ApiClientOptions {
  baseUrl?: string;
  getToken?: TokenProvider;
  fetchImpl?: typeof fetch;
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const token = options.getToken ? await options.getToken() : null;
    const headers = new Headers(init.headers);
    if (!headers.has("Content-Type") && init.body) {
      headers.set("Content-Type", "application/json");
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const res = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (res.status === 204) {
      return undefined as T;
    }

    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text) as unknown;
      } catch {
        data = { message: text };
      }
    }

    if (!res.ok) {
      const body = (data ?? {}) as ApiErrorBody;
      throw new ApiError(
        res.status,
        body.error?.message ?? body.message ?? res.statusText,
        body.error?.code,
        body.error?.details,
      );
    }

    return data as T;
  }

  return {
    baseUrl,

    loginWorker(email: string, password: string) {
      return request<LoginResponse>("/auth/worker/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
    },

    listLocations() {
      return request<{ locations: Location[] }>("/locations").then(
        (r) => r.locations,
      );
    },

    getCurrentPunch() {
      return request<CurrentPunchState>("/punches/current");
    },

    punchIn(input: {
      locationId: string;
      coords?: Coords | null;
      client?: PunchClient;
      notes?: string | null;
    }) {
      return request<{ timeEntry: TimeEntry }>("/punches/in", {
        method: "POST",
        body: JSON.stringify(input),
      }).then((r) => r.timeEntry);
    },

    punchOut(input: {
      coords?: Coords | null;
      client?: PunchClient;
      notes?: string | null;
    } = {}) {
      return request<{ timeEntry: TimeEntry }>("/punches/out", {
        method: "POST",
        body: JSON.stringify(input),
      }).then((r) => r.timeEntry);
    },

    startLunch(input: { isPaid?: boolean } = {}) {
      return request<{ lunchBreak: LunchBreak }>("/lunch/start", {
        method: "POST",
        body: JSON.stringify(input),
      }).then((r) => r.lunchBreak);
    },

    endLunch() {
      return request<{ lunchBreak: LunchBreak }>("/lunch/end", {
        method: "POST",
        body: JSON.stringify({}),
      }).then((r) => r.lunchBreak);
    },

    getCurrentVehicle() {
      return request<{ vehicleSession: VehicleSession | null }>(
        "/vehicles/current",
      ).then((r) => r.vehicleSession);
    },

    vehicleCheckIn(input: {
      locationId: string;
      vehicleIdentifier: string;
      coords?: Coords | null;
      linkOpenTimeEntry?: boolean;
      notes?: string | null;
    }) {
      return request<{ vehicleSession: VehicleSession }>(
        "/vehicles/check-in",
        {
          method: "POST",
          body: JSON.stringify(input),
        },
      ).then((r) => r.vehicleSession);
    },

    vehicleCheckOut(input: {
      sessionId?: string;
      coords?: Coords | null;
      notes?: string | null;
      recordProductivity?: boolean;
    } = {}) {
      return request<{
        vehicleSession: VehicleSession;
        productivityMetric: ProductivityMetric | null;
      }>("/vehicles/check-out", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },

    getWorkerSettings(workerId: string) {
      return request<WorkerSettings>(`/workers/${workerId}/settings`);
    },

    postBreadcrumbs(input: {
      locationId: string;
      timeEntryId?: string | null;
      vehicleSessionId?: string | null;
      points: BreadcrumbPoint[];
    }) {
      return request<{ breadcrumbs: BreadcrumbIngestResult }>(
        "/breadcrumbs",
        {
          method: "POST",
          body: JSON.stringify(input),
        },
      ).then((r) => r.breadcrumbs);
    },

    listNotifications(unreadOnly = false) {
      const q = unreadOnly ? "?unreadOnly=true" : "";
      return request<{ notifications: WorkerNotification[] }>(
        `/notifications${q}`,
      ).then((r) => r.notifications);
    },

    markNotificationRead(id: string) {
      return request<{ notification: { id: string; readAt: string } }>(
        `/notifications/${id}/read`,
        { method: "POST" },
      );
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
