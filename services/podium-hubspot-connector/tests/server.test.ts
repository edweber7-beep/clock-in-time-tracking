import { describe, expect, it } from "vitest";
import { buildConfig } from "../src/config.js";
import { createConnectorServer } from "../src/server.js";
import { JsonStore } from "../src/storage/jsonStore.js";

async function getJson(
  port: number,
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers });
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
  };
}

describe("createConnectorServer", () => {
  it("requires admin bearer for /unmatched", async () => {
    const unmatched = new JsonStore<{ phone: string }>("unmatched-test", true);
    await unmatched.set("c1", { phone: "+15551234567" });

    const server = createConnectorServer({
      config: buildConfig({ adminToken: "ops-secret" }),
      podium: {
        getCall: async () => {
          throw new Error("unused");
        },
        getVoicemailRecordingUrl: async () => null,
      },
      hubspot: {
        searchContactsByPhone: async () => [],
        searchCompaniesByPhone: async () => [],
        findCallByPodiumUid: async () => null,
        createCall: async () => ({ id: "x" }),
      },
      idempotency: new JsonStore("idemp-test", true),
      unmatched,
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("no port");
    const port = addr.port;

    try {
      const denied = await getJson(port, "/unmatched");
      expect(denied.status).toBe(401);

      const wrong = await getJson(port, "/unmatched", {
        Authorization: "Bearer wrong",
      });
      expect(wrong.status).toBe(401);

      const ok = await getJson(port, "/unmatched", {
        Authorization: "Bearer ops-secret",
      });
      expect(ok.status).toBe(200);
      expect(ok.body.count).toBe(1);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it("hides /unmatched when admin token is empty", async () => {
    const server = createConnectorServer({
      config: buildConfig({ adminToken: "" }),
      podium: {
        getCall: async () => {
          throw new Error("unused");
        },
        getVoicemailRecordingUrl: async () => null,
      },
      hubspot: {
        searchContactsByPhone: async () => [],
        searchCompaniesByPhone: async () => [],
        findCallByPodiumUid: async () => null,
        createCall: async () => ({ id: "x" }),
      },
      idempotency: new JsonStore("idemp-empty", true),
      unmatched: new JsonStore("unmatched-empty", true),
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("no port");
    const port = addr.port;

    try {
      const res = await getJson(port, "/unmatched", {
        Authorization: "Bearer anything",
      });
      expect(res.status).toBe(404);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
