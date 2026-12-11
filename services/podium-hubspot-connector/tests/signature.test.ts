import { describe, expect, it } from "vitest";
import {
  signPodiumPayload,
  verifyPodiumSignature,
} from "../src/podium/signature.js";

describe("verifyPodiumSignature", () => {
  const secret = "test-webhook-secret";
  const rawBody =
    '{"data":{"uid":"call-1"},"metadata":{"event_type":"call.completed"}}';
  const timestamp = "1620771659663";

  it("accepts a valid HMAC-SHA256 signature", () => {
    const signature = signPodiumPayload({ rawBody, timestamp, secret });
    const result = verifyPodiumSignature({
      rawBody,
      signature,
      timestamp,
      secret,
      toleranceSeconds: 0,
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects a tampered body", () => {
    const signature = signPodiumPayload({ rawBody, timestamp, secret });
    const result = verifyPodiumSignature({
      rawBody: rawBody.replace("call-1", "call-2"),
      signature,
      timestamp,
      secret,
      toleranceSeconds: 0,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects timestamps outside tolerance", () => {
    const signature = signPodiumPayload({ rawBody, timestamp, secret });
    const result = verifyPodiumSignature({
      rawBody,
      signature,
      timestamp,
      secret,
      nowMs: Number(timestamp) + 10 * 60 * 1000,
      toleranceSeconds: 300,
    });
    expect(result).toEqual({
      ok: false,
      reason: "timestamp_outside_tolerance",
    });
  });

  it("rejects missing headers", () => {
    const result = verifyPodiumSignature({
      rawBody,
      signature: null,
      timestamp,
      secret,
    });
    expect(result.ok).toBe(false);
  });
});
