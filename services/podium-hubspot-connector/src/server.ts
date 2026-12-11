import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AppConfig } from "./config.js";
import type { HubSpotClient } from "./hubspot/client.js";
import type { PodiumClient } from "./podium/client.js";
import type {
  IdempotencyRecord,
  UnmatchedCallRecord,
} from "./processCall.js";
import type { JsonStore } from "./storage/jsonStore.js";
import { handlePodiumWebhook } from "./webhook/handler.js";

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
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
        const items = await params.unmatched.values();
        sendJson(res, 200, { count: items.length, items });
        return;
      }

      if (req.method === "POST" && url.pathname === "/webhooks/podium") {
        const rawBody = await readRawBody(req);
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
