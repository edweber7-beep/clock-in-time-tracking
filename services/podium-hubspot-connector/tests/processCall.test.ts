import { describe, expect, it, vi } from "vitest";
import { buildConfig } from "../src/config.js";
import type { HubSpotClient } from "../src/hubspot/client.js";
import type { CreateCallInput } from "../src/hubspot/types.js";
import type { PodiumClient } from "../src/podium/client.js";
import type { PodiumCall } from "../src/podium/types.js";
import { processPodiumCall } from "../src/processCall.js";
import { JsonStore } from "../src/storage/jsonStore.js";

function sampleCall(overrides: Partial<PodiumCall> = {}): PodiumCall {
  return {
    uid: "podium-call-1",
    direction: "inbound",
    durationSeconds: 95,
    status: "completed",
    customerPhoneNumber: "+12065550100",
    locationPhoneNumber: "+12065550000",
    startedAt: "2026-03-01T15:00:00Z",
    endedAt: "2026-03-01T15:01:35Z",
    hasVoicemail: false,
    phoneDetailsUrl: "https://app.podium.test/calls/podium-call-1",
    isPrivate: false,
    ...overrides,
  };
}

function memoryStores() {
  return {
    idempotency: new JsonStore<
      import("../src/processCall.js").IdempotencyRecord
    >("unused", true),
    unmatched: new JsonStore<
      import("../src/processCall.js").UnmatchedCallRecord
    >("unused", true),
  };
}

describe("processPodiumCall", () => {
  it("logs an inbound call to the matched HubSpot portal with ms duration", async () => {
    const config = buildConfig({});
    const stores = memoryStores();
    let created: CreateCallInput | null = null;

    const podium: PodiumClient = {
      getCall: vi.fn(async () => sampleCall()),
      getVoicemailRecordingUrl: vi.fn(async () => null),
    };

    const hubspot: HubSpotClient = {
      searchContactsByPhone: vi.fn(async (portal) =>
        portal.label === "distribution" ? [{ id: "contact-1" }] : [],
      ),
      searchCompaniesByPhone: vi.fn(async (portal) =>
        portal.label === "distribution" ? [{ id: "company-1" }] : [],
      ),
      findCallByPodiumUid: vi.fn(async () => null),
      createCall: vi.fn(async (_portal, input) => {
        created = input;
        return { id: "hs-call-99" };
      }),
    };

    const outcome = await processPodiumCall({
      config,
      podium,
      hubspot,
      ...stores,
      callUid: "podium-call-1",
      eventType: "call.completed",
    });

    expect(outcome).toEqual({
      status: "logged",
      hubspotCallId: "hs-call-99",
      portalLabel: "distribution",
    });
    expect(created).toMatchObject({
      direction: "INBOUND",
      durationMs: 95000,
      fromNumber: "+12065550100",
      toNumber: "+12065550000",
      contactIds: ["contact-1"],
      companyIds: ["company-1"],
      podiumCallUid: "podium-call-1",
    });
  });

  it("is idempotent on Podium call uid for retries", async () => {
    const config = buildConfig({});
    const stores = memoryStores();
    const createCall = vi.fn(async () => ({ id: "hs-call-1" }));

    const podium: PodiumClient = {
      getCall: vi.fn(async () => sampleCall()),
      getVoicemailRecordingUrl: vi.fn(async () => null),
    };
    const hubspot: HubSpotClient = {
      searchContactsByPhone: vi.fn(async () => [{ id: "c1" }]),
      searchCompaniesByPhone: vi.fn(async () => []),
      findCallByPodiumUid: vi.fn(async () => null),
      createCall,
    };

    const first = await processPodiumCall({
      config,
      podium,
      hubspot,
      ...stores,
      callUid: "podium-call-1",
    });
    const second = await processPodiumCall({
      config,
      podium,
      hubspot,
      ...stores,
      callUid: "podium-call-1",
    });

    expect(first.status).toBe("logged");
    expect(second).toEqual({
      status: "duplicate",
      hubspotCallId: "hs-call-1",
      portalLabel: "distribution",
    });
    expect(createCall).toHaveBeenCalledTimes(1);
  });

  it("detects HubSpot-side duplicates when local store is empty", async () => {
    const config = buildConfig({});
    const stores = memoryStores();
    const createCall = vi.fn(async () => ({ id: "should-not-create" }));

    const outcome = await processPodiumCall({
      config,
      podium: {
        getCall: vi.fn(async () => sampleCall()),
        getVoicemailRecordingUrl: vi.fn(async () => null),
      },
      hubspot: {
        searchContactsByPhone: vi.fn(async () => [{ id: "c1" }]),
        searchCompaniesByPhone: vi.fn(async () => []),
        findCallByPodiumUid: vi.fn(async () => "hs-existing"),
        createCall,
      },
      ...stores,
      callUid: "podium-call-1",
    });

    expect(outcome).toEqual({
      status: "duplicate",
      hubspotCallId: "hs-existing",
      portalLabel: "distribution",
    });
    expect(createCall).not.toHaveBeenCalled();
    expect(await stores.idempotency.get("podium-call-1")).toMatchObject({
      hubspotCallId: "hs-existing",
    });
  });

  it("queues unmatched numbers without creating HubSpot calls", async () => {
    const config = buildConfig({ unmatchedPolicy: "queue" });
    const stores = memoryStores();
    const createCall = vi.fn(async () => ({ id: "x" }));

    const outcome = await processPodiumCall({
      config,
      podium: {
        getCall: vi.fn(async () => sampleCall({ customerPhoneNumber: "2065559999" })),
        getVoicemailRecordingUrl: vi.fn(async () => null),
      },
      hubspot: {
        searchContactsByPhone: vi.fn(async () => []),
        searchCompaniesByPhone: vi.fn(async () => []),
        findCallByPodiumUid: vi.fn(async () => null),
        createCall,
      },
      ...stores,
      callUid: "podium-call-1",
    });

    expect(outcome.status).toBe("unmatched");
    expect(createCall).not.toHaveBeenCalled();
    expect(await stores.unmatched.size()).toBe(1);
    expect(await stores.unmatched.get("podium-call-1")).toMatchObject({
      customerPhoneNumber: "2065559999",
      reason: "no_hubspot_match",
    });
  });

  it("attaches voicemail recording URL when available", async () => {
    const config = buildConfig({});
    const stores = memoryStores();
    let created: CreateCallInput | null = null;

    await processPodiumCall({
      config,
      podium: {
        getCall: vi.fn(async () =>
          sampleCall({ hasVoicemail: true, status: "voicemail" }),
        ),
        getVoicemailRecordingUrl: vi.fn(
          async () => "https://cdn.podium.test/vm/podium-call-1.mp3",
        ),
      },
      hubspot: {
        searchContactsByPhone: vi.fn(async () => [{ id: "c1" }]),
        searchCompaniesByPhone: vi.fn(async () => []),
        findCallByPodiumUid: vi.fn(async () => null),
        createCall: vi.fn(async (_p, input) => {
          created = input;
          return { id: "hs-1" };
        }),
      },
      ...stores,
      callUid: "podium-call-1",
      eventType: "call.voicemail_left",
    });

    expect(created?.recordingUrl).toBe(
      "https://cdn.podium.test/vm/podium-call-1.mp3",
    );
  });

  it("skips private calls", async () => {
    const stores = memoryStores();
    const outcome = await processPodiumCall({
      config: buildConfig({}),
      podium: {
        getCall: vi.fn(async () => sampleCall({ isPrivate: true })),
        getVoicemailRecordingUrl: vi.fn(async () => null),
      },
      hubspot: {
        searchContactsByPhone: vi.fn(async () => []),
        searchCompaniesByPhone: vi.fn(async () => []),
        findCallByPodiumUid: vi.fn(async () => null),
        createCall: vi.fn(async () => ({ id: "x" })),
      },
      ...stores,
      callUid: "podium-call-1",
    });
    expect(outcome).toEqual({ status: "skipped", reason: "private_call" });
  });
});
