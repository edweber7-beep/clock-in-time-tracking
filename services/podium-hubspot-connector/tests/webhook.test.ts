import { describe, expect, it, vi } from "vitest";
import { buildConfig } from "../src/config.js";
import type { HubSpotClient } from "../src/hubspot/client.js";
import type { PodiumClient } from "../src/podium/client.js";
import { signPodiumPayload } from "../src/podium/signature.js";
import type { PodiumCall } from "../src/podium/types.js";
import { JsonStore } from "../src/storage/jsonStore.js";
import { handlePodiumWebhook } from "../src/webhook/handler.js";

const secret = "webhook-secret";

function signedEvent(body: object, ts = String(Date.now())) {
  const rawBody = Buffer.from(JSON.stringify(body), "utf8");
  const signature = signPodiumPayload({ rawBody, timestamp: ts, secret });
  return { rawBody, signature, timestamp: ts };
}

describe("handlePodiumWebhook", () => {
  it("rejects invalid signatures with 401", async () => {
    const { rawBody, timestamp } = signedEvent({
      data: { uid: "c1" },
      metadata: { event_type: "call.completed" },
    });

    const result = await handlePodiumWebhook({
      config: buildConfig({ podiumWebhookSecret: secret }),
      rawBody,
      signature: "0".repeat(64),
      timestamp,
      podium: {
        getCall: vi.fn(),
        getVoicemailRecordingUrl: vi.fn(),
      },
      hubspot: {
        searchContactsByPhone: vi.fn(),
        searchCompaniesByPhone: vi.fn(),
        findCallByPodiumUid: vi.fn(),
        createCall: vi.fn(),
      },
      idempotency: new JsonStore("x", true),
      unmatched: new JsonStore("y", true),
    });

    expect(result.httpStatus).toBe(401);
  });

  it("ignores call.received without fetching", async () => {
    const getCall = vi.fn();
    const { rawBody, signature, timestamp } = signedEvent({
      data: { uid: "c1" },
      metadata: { event_type: "call.received" },
    });

    const result = await handlePodiumWebhook({
      config: buildConfig({ podiumWebhookSecret: secret }),
      rawBody,
      signature,
      timestamp,
      podium: { getCall, getVoicemailRecordingUrl: vi.fn() },
      hubspot: {
        searchContactsByPhone: vi.fn(),
        searchCompaniesByPhone: vi.fn(),
        findCallByPodiumUid: vi.fn(),
        createCall: vi.fn(),
      },
      idempotency: new JsonStore("x", true),
      unmatched: new JsonStore("y", true),
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body.status).toBe("ignored");
    expect(getCall).not.toHaveBeenCalled();
  });

  it("processes call.completed end-to-end against mocks", async () => {
    const call: PodiumCall = {
      uid: "call-42",
      direction: "outbound",
      durationSeconds: 30,
      status: "completed",
      customerPhoneNumber: "4255550199",
      locationPhoneNumber: "2065550000",
      startedAt: "2026-03-02T12:00:00Z",
      endedAt: "2026-03-02T12:00:30Z",
      isPrivate: false,
    };

    const podium: PodiumClient = {
      getCall: vi.fn(async () => call),
      getVoicemailRecordingUrl: vi.fn(async () => null),
    };
    const hubspot: HubSpotClient = {
      searchContactsByPhone: vi.fn(async (portal) =>
        portal.label === "car_toys_wholesale" ? [{ id: "toys-contact" }] : [],
      ),
      searchCompaniesByPhone: vi.fn(async () => []),
      findCallByPodiumUid: vi.fn(async () => null),
      createCall: vi.fn(async () => ({ id: "hs-42" })),
    };

    const { rawBody, signature, timestamp } = signedEvent({
      data: { uid: "call-42" },
      metadata: { event_type: "call.completed" },
    });

    const result = await handlePodiumWebhook({
      config: buildConfig({ podiumWebhookSecret: secret }),
      rawBody,
      signature,
      timestamp,
      podium,
      hubspot,
      idempotency: new JsonStore("x", true),
      unmatched: new JsonStore("y", true),
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body).toMatchObject({
      ok: true,
      status: "logged",
      hubspotCallId: "hs-42",
      portalLabel: "car_toys_wholesale",
    });
    expect(hubspot.createCall).toHaveBeenCalledWith(
      expect.objectContaining({ label: "car_toys_wholesale" }),
      expect.objectContaining({
        direction: "OUTBOUND",
        durationMs: 30000,
        contactIds: ["toys-contact"],
      }),
    );
  });
});
