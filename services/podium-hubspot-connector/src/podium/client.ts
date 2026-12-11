import type { PodiumCall } from "./types.js";

export interface PodiumClient {
  getCall(uid: string): Promise<PodiumCall>;
  getVoicemailRecordingUrl(uid: string): Promise<string | null>;
}

export class HttpPodiumClient implements PodiumClient {
  constructor(
    private readonly baseUrl: string,
    private readonly accessToken: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private headers(): HeadersInit {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      Accept: "application/json",
    };
  }

  async getCall(uid: string): Promise<PodiumCall> {
    const res = await this.fetchFn(
      `${this.baseUrl}/v4/calls/${encodeURIComponent(uid)}`,
      { headers: this.headers() },
    );
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Podium getCall ${uid} failed: ${res.status} ${body}`);
    }
    const json = (await res.json()) as { data?: PodiumCall } & PodiumCall;
    // Podium responses often wrap in { data }; tolerate both shapes.
    return (json.data ?? json) as PodiumCall;
  }

  /**
   * Voicemail recording URLs are short-lived. Fetch only when logging;
   * do not persist the URL beyond the HubSpot engagement create.
   */
  async getVoicemailRecordingUrl(uid: string): Promise<string | null> {
    const res = await this.fetchFn(
      `${this.baseUrl}/v4/calls/${encodeURIComponent(uid)}/voicemail`,
      { headers: this.headers() },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Podium getVoicemail ${uid} failed: ${res.status} ${body}`,
      );
    }
    const json = (await res.json()) as {
      data?: { recordingUrl?: string | null };
      recordingUrl?: string | null;
    };
    return json.data?.recordingUrl ?? json.recordingUrl ?? null;
  }
}
