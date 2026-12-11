import { createHmac, timingSafeEqual } from "node:crypto";

const HEX_64 = /^[0-9a-f]{64}$/i;

/**
 * Verify a Podium webhook signature.
 * signed_payload = `${podium-timestamp}.${rawBody}`
 * signature = HMAC-SHA256(secret, signed_payload) as hex
 */
export function verifyPodiumSignature(params: {
  rawBody: Buffer | string;
  signature: string | null | undefined;
  timestamp: string | null | undefined;
  secret: string;
  nowMs?: number;
  toleranceSeconds?: number;
}): { ok: true } | { ok: false; reason: string } {
  const { signature, timestamp, secret } = params;
  if (!signature || !timestamp || !secret) {
    return { ok: false, reason: "missing_signature_or_timestamp_or_secret" };
  }
  if (!HEX_64.test(signature)) {
    return { ok: false, reason: "invalid_signature_format" };
  }
  if (!/^\d+$/.test(timestamp)) {
    return { ok: false, reason: "invalid_timestamp" };
  }

  const tolerance = params.toleranceSeconds ?? 0;
  if (tolerance > 0) {
    const now = params.nowMs ?? Date.now();
    const ageSeconds = Math.abs(now - Number(timestamp)) / 1000;
    if (ageSeconds > tolerance) {
      return { ok: false, reason: "timestamp_outside_tolerance" };
    }
  }

  const rawBody =
    typeof params.rawBody === "string"
      ? Buffer.from(params.rawBody, "utf8")
      : params.rawBody;

  const signed = Buffer.concat([
    Buffer.from(`${timestamp}.`, "utf8"),
    rawBody,
  ]);
  const expected = createHmac("sha256", secret).update(signed).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, "hex");
  } catch {
    return { ok: false, reason: "invalid_signature_encoding" };
  }

  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    return { ok: false, reason: "signature_mismatch" };
  }

  return { ok: true };
}

export function signPodiumPayload(params: {
  rawBody: string | Buffer;
  timestamp: string;
  secret: string;
}): string {
  const rawBody =
    typeof params.rawBody === "string"
      ? Buffer.from(params.rawBody, "utf8")
      : params.rawBody;
  const signed = Buffer.concat([
    Buffer.from(`${params.timestamp}.`, "utf8"),
    rawBody,
  ]);
  return createHmac("sha256", params.secret).update(signed).digest("hex");
}
