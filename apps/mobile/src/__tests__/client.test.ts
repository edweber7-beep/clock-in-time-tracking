import { describe, expect, it, vi } from "vitest";

vi.mock("expo-constants", () => ({
  default: { expoConfig: { extra: { apiUrl: "http://localhost:3000" } } },
}));

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
}));

import { createApiClient } from "@/api/client";
import { ApiError } from "@/api/types";

describe("createApiClient", () => {
  it("logs in a worker and stores Authorization on later calls", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            token: "jwt-token",
            worker: {
              id: "w1",
              email: "ada@example.com",
              firstName: "Ada",
              lastName: "Lovelace",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ timeEntry: null, lunchBreak: null }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    let token: string | null = null;
    const api = createApiClient({
      baseUrl: "http://api.test",
      getToken: () => token,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const login = await api.loginWorker("ada@example.com", "secret");
    expect(login.token).toBe("jwt-token");
    token = login.token;

    await api.getCurrentPunch();

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const loginCall = fetchImpl.mock.calls[0];
    expect(loginCall[0]).toBe("http://api.test/auth/worker/login");
    expect(JSON.parse(loginCall[1].body as string)).toEqual({
      email: "ada@example.com",
      password: "secret",
    });

    const currentCall = fetchImpl.mock.calls[1];
    expect(currentCall[0]).toBe("http://api.test/punches/current");
    const headers = currentCall[1].headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer jwt-token");
  });

  it("punches in with mobile client and coords", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          timeEntry: {
            id: "te1",
            workerId: "w1",
            locationId: "loc1",
            punchedInAt: "2026-03-11T12:00:00.000Z",
            punchedOutAt: null,
            punchInGeofenceResult: "inside",
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    const api = createApiClient({
      baseUrl: "http://api.test",
      getToken: () => "tok",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const entry = await api.punchIn({
      locationId: "loc1",
      coords: { lat: 40.7, lng: -74 },
      client: "mobile",
    });

    expect(entry.punchInGeofenceResult).toBe("inside");
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(body).toEqual({
      locationId: "loc1",
      coords: { lat: 40.7, lng: -74 },
      client: "mobile",
    });
  });

  it("throws ApiError with server message on failure", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "forbidden", message: "Outside geofence" },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );

    const api = createApiClient({
      baseUrl: "http://api.test",
      getToken: () => "tok",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(
      api.punchIn({ locationId: "loc1", client: "mobile" }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      message: "Outside geofence",
      code: "forbidden",
    } satisfies Partial<ApiError>);
  });

  it("posts breadcrumbs payload matching the API contract", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          breadcrumbs: { count: 1, ids: ["b1"], intervalSeconds: 60 },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    const api = createApiClient({
      baseUrl: "http://api.test",
      getToken: () => "tok",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await api.postBreadcrumbs({
      locationId: "loc1",
      timeEntryId: "te1",
      points: [{ lat: 1, lng: 2, recordedAt: "2026-03-11T12:00:00.000Z" }],
    });

    expect(result.count).toBe(1);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(body.locationId).toBe("loc1");
    expect(body.timeEntryId).toBe("te1");
    expect(body.points).toHaveLength(1);
  });
});
