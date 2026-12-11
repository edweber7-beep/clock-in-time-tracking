import path from "node:path";
import { loadConfig } from "./config.js";
import { HttpHubSpotClient } from "./hubspot/client.js";
import { HttpPodiumClient } from "./podium/client.js";
import { createConnectorServer } from "./server.js";
import { JsonStore } from "./storage/jsonStore.js";
import type {
  IdempotencyRecord,
  UnmatchedCallRecord,
} from "./processCall.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const podium = new HttpPodiumClient(
    config.podium.apiBaseUrl,
    config.podium.accessToken,
  );
  const hubspot = new HttpHubSpotClient(config.hubspot.apiBaseUrl);

  const idempotency = new JsonStore<IdempotencyRecord>(
    path.join(config.dataDir, "idempotency.json"),
  );
  const unmatched = new JsonStore<UnmatchedCallRecord>(
    path.join(config.dataDir, "unmatched.json"),
  );

  const server = createConnectorServer({
    config,
    podium,
    hubspot,
    idempotency,
    unmatched,
  });

  server.listen(config.port, config.host, () => {
    // Do not log secrets or tokens.
    console.log(
      `podium-hubspot-connector listening on http://${config.host}:${config.port}`,
    );
    console.log(
      `HubSpot portals: ${config.hubspot.portals.map((p) => p.label).join(", ")}`,
    );
    console.log(`Routing: ${config.hubspot.routing}`);
    console.log(`Multi-contact policy: ${config.multiContactPolicy}`);
    console.log(`Unmatched policy: ${config.unmatchedPolicy}`);
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
