export type HubSpotCallDirection = "INBOUND" | "OUTBOUND";

export type HubSpotCallStatus =
  | "COMPLETED"
  | "BUSY"
  | "NO_ANSWER"
  | "FAILED"
  | "CANCELED";

export interface HubSpotSearchHit {
  id: string;
  properties?: Record<string, string | null | undefined>;
}

export interface HubSpotMatch {
  portalLabel: "distribution" | "car_toys_wholesale";
  portalId: string;
  contacts: HubSpotSearchHit[];
  companies: HubSpotSearchHit[];
}

export interface CreateCallInput {
  timestampMs: number;
  direction: HubSpotCallDirection;
  durationMs: number;
  fromNumber?: string | null;
  toNumber?: string | null;
  status: HubSpotCallStatus;
  title: string;
  body?: string;
  recordingUrl?: string | null;
  contactIds: string[];
  companyIds: string[];
  /** Custom property to store Podium uid for idempotency lookups. */
  podiumCallUid: string;
}

export interface CreateCallResult {
  id: string;
}
