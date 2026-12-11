import type { AppConfig } from "../config.js";
import type { HubSpotClient } from "../hubspot/client.js";
import type { PodiumClient } from "../podium/client.js";
import { verifyPodiumSignature } from "../podium/signature.js";
import {
  CALL_EVENT_TYPES,
  type PodiumWebhookEvent,
} from "../podium/types.js";
import {
  processPodiumCall,
  type IdempotencyRecord,
  type ProcessOutcome,
  type UnmatchedCallRecord,
} from "../processCall.js";
import type { JsonStore } from "../storage/jsonStore.js";

export interface WebhookHandleResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

function extractCallUid(event: PodiumWebhookEvent): string | null {
  const data = event.data ?? {};
  const uid =
    (typeof data.uid === "string" && data.uid) ||
    (typeof data.callUid === "string" && data.callUid) ||
    (typeof data.id === "string" && data.id) ||
    null;
  return uid;
}

export async function handlePodiumWebhook(params: {
  config: AppConfig;
  rawBody: Buffer;
  signature: string | null | undefined;
  timestamp: string | null | undefined;
  podium: PodiumClient;
  hubspot: HubSpotClient;
  idempotency: JsonStore<IdempotencyRecord>;
  unmatched: JsonStore<UnmatchedCallRecord>;
  nowMs?: number;
}): Promise<WebhookHandleResult> {
  const verified = verifyPodiumSignature({
    rawBody: params.rawBody,
    signature: params.signature,
    timestamp: params.timestamp,
    secret: params.config.podium.webhookSecret,
    nowMs: params.nowMs,
    toleranceSeconds: params.config.podium.webhookToleranceSeconds,
  });

  if (!verified.ok) {
    return {
      httpStatus: 401,
      body: { error: "invalid_signature", reason: verified.reason },
    };
  }

  let event: PodiumWebhookEvent;
  try {
    event = JSON.parse(params.rawBody.toString("utf8")) as PodiumWebhookEvent;
  } catch {
    return { httpStatus: 400, body: { error: "invalid_json" } };
  }

  const eventType = event.metadata?.event_type;
  if (!eventType) {
    return { httpStatus: 400, body: { error: "missing_event_type" } };
  }

  if (eventType === "call.received") {
    // Ringing / early event — wait for completed/missed/voicemail to log.
    return {
      httpStatus: 200,
      body: { ok: true, status: "ignored", reason: "call_received_not_logged" },
    };
  }

  if (!CALL_EVENT_TYPES.has(eventType)) {
    return {
      httpStatus: 200,
      body: { ok: true, status: "ignored", reason: "unsupported_event_type", eventType },
    };
  }

  const callUid = extractCallUid(event);
  if (!callUid) {
    return { httpStatus: 400, body: { error: "missing_call_uid" } };
  }

  let outcome: ProcessOutcome;
  try {
    outcome = await processPodiumCall({
      config: params.config,
      podium: params.podium,
      hubspot: params.hubspot,
      idempotency: params.idempotency,
      unmatched: params.unmatched,
      callUid,
      eventType,
    });
  } catch (err) {
    // Return 500 so Podium retries; processing is idempotent on call uid.
    return {
      httpStatus: 500,
      body: {
        error: "processing_failed",
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }

  return {
    httpStatus: 200,
    body: { ok: true, callUid, ...outcome },
  };
}
