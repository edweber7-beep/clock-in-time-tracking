import type { AppConfig } from "./config.js";
import type { HubSpotClient } from "./hubspot/client.js";
import type {
  CreateCallInput,
  HubSpotCallDirection,
  HubSpotCallStatus,
} from "./hubspot/types.js";
import {
  applyMultiContactPolicy,
  resolveHubSpotMatch,
} from "./matching/resolve.js";
import type { PodiumClient } from "./podium/client.js";
import type { PodiumCall } from "./podium/types.js";
import type { JsonStore } from "./storage/jsonStore.js";

export interface IdempotencyRecord {
  podiumCallUid: string;
  hubspotCallId: string;
  portalLabel: string;
  portalId: string;
  createdAt: string;
}

export interface UnmatchedCallRecord {
  podiumCallUid: string;
  customerPhoneNumber: string | null;
  locationPhoneNumber: string | null;
  direction: string;
  durationSeconds: number | null;
  startedAt: string | null;
  endedAt: string | null;
  phoneDetailsUrl: string | null;
  reason: string;
  queuedAt: string;
}

export type ProcessOutcome =
  | { status: "logged"; hubspotCallId: string; portalLabel: string }
  | { status: "duplicate"; hubspotCallId: string; portalLabel: string }
  | { status: "unmatched"; reason: string }
  | { status: "skipped"; reason: string };

function mapDirection(direction: PodiumCall["direction"]): HubSpotCallDirection {
  return direction === "outbound" ? "OUTBOUND" : "INBOUND";
}

function mapStatus(
  call: PodiumCall,
  eventType?: string,
): HubSpotCallStatus {
  if (eventType === "call.missed" || call.status === "missed") {
    return "NO_ANSWER";
  }
  if (call.status === "busy") return "BUSY";
  if (call.status === "failed") return "FAILED";
  return "COMPLETED";
}

function callTimestampMs(call: PodiumCall): number {
  const raw = call.startedAt ?? call.endedAt;
  if (raw) {
    const ms = Date.parse(raw);
    if (!Number.isNaN(ms)) return ms;
  }
  return Date.now();
}

function buildTitle(call: PodiumCall): string {
  const dir = call.direction === "outbound" ? "Outbound" : "Inbound";
  return `Podium ${dir} call`;
}

function buildBody(call: PodiumCall): string {
  const lines = [
    `Logged from Podium call ${call.uid}.`,
    call.phoneDetailsUrl ? `Podium details: ${call.phoneDetailsUrl}` : null,
    call.hasVoicemail ? "Voicemail was left." : null,
  ].filter(Boolean);
  return lines.join("\n");
}

async function resolveRecordingUrl(
  podium: PodiumClient,
  call: PodiumCall,
): Promise<string | null> {
  if (call.recordingUrl) return call.recordingUrl;
  if (call.hasVoicemail) {
    try {
      return await podium.getVoicemailRecordingUrl(call.uid);
    } catch {
      // Recording is best-effort; still log the call.
      return null;
    }
  }
  return null;
}

export async function processPodiumCall(params: {
  config: AppConfig;
  podium: PodiumClient;
  hubspot: HubSpotClient;
  idempotency: JsonStore<IdempotencyRecord>;
  unmatched: JsonStore<UnmatchedCallRecord>;
  callUid: string;
  eventType?: string;
  /** Optional pre-fetched call (tests). */
  call?: PodiumCall;
}): Promise<ProcessOutcome> {
  const existing = await params.idempotency.get(params.callUid);
  if (existing) {
    return {
      status: "duplicate",
      hubspotCallId: existing.hubspotCallId,
      portalLabel: existing.portalLabel,
    };
  }

  const call =
    params.call ?? (await params.podium.getCall(params.callUid));

  // Respect privacy: do not persist customer numbers for private calls.
  if (call.isPrivate) {
    return { status: "skipped", reason: "private_call" };
  }

  const resolved = await resolveHubSpotMatch({
    config: params.config,
    hubspot: params.hubspot,
    customerPhone: call.customerPhoneNumber,
    isPrivate: call.isPrivate,
  });

  if (resolved.kind !== "matched" || !resolved.match) {
    const reason = resolved.reason ?? resolved.kind;
    if (params.config.unmatchedPolicy === "queue") {
      await params.unmatched.set(call.uid, {
        podiumCallUid: call.uid,
        customerPhoneNumber: call.customerPhoneNumber,
        locationPhoneNumber: call.locationPhoneNumber,
        direction: call.direction,
        durationSeconds: call.durationSeconds,
        startedAt: call.startedAt,
        endedAt: call.endedAt,
        phoneDetailsUrl: call.phoneDetailsUrl ?? null,
        reason,
        queuedAt: new Date().toISOString(),
      });
    }
    return { status: "unmatched", reason };
  }

  const portal = params.config.hubspot.portals.find(
    (p) => p.label === resolved.match!.portalLabel,
  );
  if (!portal) {
    throw new Error(
      `Configured portal missing for label ${resolved.match.portalLabel}`,
    );
  }

  // HubSpot-side idempotency (retries after local store loss / multi-instance).
  const remoteExisting = await params.hubspot.findCallByPodiumUid(
    portal,
    call.uid,
  );
  if (remoteExisting) {
    await params.idempotency.set(call.uid, {
      podiumCallUid: call.uid,
      hubspotCallId: remoteExisting,
      portalLabel: portal.label,
      portalId: portal.id,
      createdAt: new Date().toISOString(),
    });
    return {
      status: "duplicate",
      hubspotCallId: remoteExisting,
      portalLabel: portal.label,
    };
  }

  const { contactIds, companyIds } = applyMultiContactPolicy(
    resolved.match.contacts,
    resolved.match.companies,
    params.config.multiContactPolicy,
  );

  // Prefer company association even when only contacts matched (caller may
  // later enrich company ids via tracker hubspot_record_id). For now we only
  // associate what CRM search returned.
  if (
    params.config.multiContactPolicy === "company_only" &&
    companyIds.length === 0 &&
    contactIds.length === 0 &&
    resolved.match.contacts.length > 0
  ) {
    // company_only with contact hits but no company: still skip contacts per policy
    // and queue for ops so the call is not lost.
    if (params.config.unmatchedPolicy === "queue") {
      await params.unmatched.set(call.uid, {
        podiumCallUid: call.uid,
        customerPhoneNumber: call.customerPhoneNumber,
        locationPhoneNumber: call.locationPhoneNumber,
        direction: call.direction,
        durationSeconds: call.durationSeconds,
        startedAt: call.startedAt,
        endedAt: call.endedAt,
        phoneDetailsUrl: call.phoneDetailsUrl ?? null,
        reason: "company_only_no_company_match",
        queuedAt: new Date().toISOString(),
      });
    }
    return { status: "unmatched", reason: "company_only_no_company_match" };
  }

  if (contactIds.length === 0 && companyIds.length === 0) {
    if (params.config.unmatchedPolicy === "queue") {
      await params.unmatched.set(call.uid, {
        podiumCallUid: call.uid,
        customerPhoneNumber: call.customerPhoneNumber,
        locationPhoneNumber: call.locationPhoneNumber,
        direction: call.direction,
        durationSeconds: call.durationSeconds,
        startedAt: call.startedAt,
        endedAt: call.endedAt,
        phoneDetailsUrl: call.phoneDetailsUrl ?? null,
        reason: "policy_yielded_no_associations",
        queuedAt: new Date().toISOString(),
      });
    }
    return { status: "unmatched", reason: "policy_yielded_no_associations" };
  }

  const recordingUrl = await resolveRecordingUrl(params.podium, call);
  const durationSeconds = call.durationSeconds ?? 0;

  const input: CreateCallInput = {
    timestampMs: callTimestampMs(call),
    direction: mapDirection(call.direction),
    durationMs: Math.max(0, Math.round(durationSeconds * 1000)),
    fromNumber:
      call.direction === "inbound"
        ? call.customerPhoneNumber
        : call.locationPhoneNumber,
    toNumber:
      call.direction === "inbound"
        ? call.locationPhoneNumber
        : call.customerPhoneNumber,
    status: mapStatus(call, params.eventType),
    title: buildTitle(call),
    body: buildBody(call),
    recordingUrl,
    contactIds,
    companyIds,
    podiumCallUid: call.uid,
  };

  const created = await params.hubspot.createCall(portal, input);

  await params.idempotency.set(call.uid, {
    podiumCallUid: call.uid,
    hubspotCallId: created.id,
    portalLabel: portal.label,
    portalId: portal.id,
    createdAt: new Date().toISOString(),
  });

  return {
    status: "logged",
    hubspotCallId: created.id,
    portalLabel: portal.label,
  };
}
