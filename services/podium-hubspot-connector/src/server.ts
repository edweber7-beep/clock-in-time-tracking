import { createServer, type IncomingMessage, type Server } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { AppConfig } from "./config.js";
import type { HubSpotClient } from "./hubspot/client.js";
import type { PodiumClient } from "./podium/client.js";
import type {
  IdempotencyRecord,
  UnmatchedCallRecord,
} from "./processCall.js";
import type { JsonStore } from "./storage/jsonStore.js";
import { handlePodiumWebhook } from "./webhook/handler.js";

const MAX_BODY_BYTES = 1_048_576; // 1 MiB

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new BodyTooLargeError();
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

class BodyTooLargeError extends Error {
  constructor() {
    super("request_body_too_large");
    this.name = "BodyTooLargeError";
  }
}

function sendJson(
  res: import("node:http").ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function bearerAuthorized(
  authorization: string | string[] | undefined,
  expectedToken: string,
): boolean {
  if (!expectedToken) return false;
  const header = Array.isArray(authorization)
    ? authorization[0]
    : authorization;
  if (!header || !header.startsWith("Bearer ")) return false;
  const provided = header.slice("Bearer ".length).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(expectedToken);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function createConnectorServer(params: {
  config: AppConfig;
  podium: PodiumClient;
  hubspot: HubSpotClient;
  idempotency: JsonStore<IdempotencyRecord>;
  unmatched: JsonStore<UnmatchedCallRecord>;
}): Server {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

      if (req.method === "GET" && url.pathname === "/healthz") {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === "GET" && url.pathname === "/unmatched") {
        if (!params.config.adminToken) {
          sendJson(res, 404, { error: "not_found" });
          return;
        }
        if (!bearerAuthorized(req.headers.authorization, params.config.adminToken)) {
          sendJson(res, 401, { error: "unauthorized" });
          return;
        }
        const items = await params.unmatched.values();
        sendJson(res, 200, { count: items.length, items });
        return;
      }

      if (req.method === "POST" && url.pathname === "/webhooks/podium") {
        let rawBody: Buffer;
        try {
          rawBody = await readRawBody(req);
        } catch (err) {
          if (err instanceof BodyTooLargeError) {
            sendJson(res, 413, { error: "request_body_too_large" });
            return;
          }
          throw err;
        }
        const result = await handlePodiumWebhook({
          config: params.config,
          rawBody,
          signature: req.headers["podium-signature"] as string | undefined,
          timestamp: req.headers["podium-timestamp"] as string | undefined,
          podium: params.podium,
          hubspot: params.hubspot,
          idempotency: params.idempotency,
          unmatched: params.unmatched,
        });
        sendJson(res, result.httpStatus, result.body);
        return;
      }

      sendJson(res, 404, { error: "not_found" });
    } catch (err) {
      sendJson(res, 500, {
        error: "internal_error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
