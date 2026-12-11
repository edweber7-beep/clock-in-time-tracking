export type PodiumCallDirection = "inbound" | "outbound";

export type PodiumCallStatus =
  | "completed"
  | "missed"
  | "voicemail"
  | "busy"
  | "failed"
  | string;

export interface PodiumCall {
  uid: string;
  direction: PodiumCallDirection;
  durationSeconds: number | null;
  status: PodiumCallStatus;
  customerPhoneNumber: string | null;
  locationPhoneNumber: string | null;
  startedAt: string | null;
  endedAt: string | null;
  contact?: { uid?: string | null } | null;
  hasVoicemail?: boolean;
  phoneDetailsUrl?: string | null;
  isPrivate?: boolean;
  /** Not always present in the public call object; may appear on some payloads. */
  recordingUrl?: string | null;
}

export interface PodiumWebhookEvent {
  data: Record<string, unknown>;
  metadata: {
    event_type: string;
    version?: string;
  };
}

export const CALL_EVENT_TYPES = new Set([
  "call.completed",
  "call.missed",
  "call.voicemail_left",
  // call.received is intentionally ignored for logging (incomplete)
]);
