import { z } from "zod";

const portalSchema = z.object({
  id: z.string().min(1),
  token: z.string().min(1),
  label: z.enum(["distribution", "car_toys_wholesale"]),
});

export type HubSpotPortal = z.infer<typeof portalSchema>;

export type MultiContactPolicy =
  | "company_only"
  | "all_contacts"
  | "primary_contact";

export type HubSpotRouting =
  | "search_both_first_match"
  | "distribution_only"
  | "car_toys_only";

export type UnmatchedPolicy = "queue" | "skip";

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  /** Bearer token required for GET /unmatched. Empty disables the route. */
  adminToken: string;
  podium: {
    apiBaseUrl: string;
    accessToken: string;
    webhookSecret: string;
    webhookToleranceSeconds: number;
  };
  hubspot: {
    apiBaseUrl: string;
    routing: HubSpotRouting;
    portals: HubSpotPortal[];
  };
  multiContactPolicy: MultiContactPolicy;
  unmatchedPolicy: UnmatchedPolicy;
}

type EnvMap = Record<string, string | undefined>;

function requireEnv(env: EnvMap, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalEnv(env: EnvMap, name: string, fallback: string): string {
  const value = env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

export function loadConfig(env: EnvMap = process.env): AppConfig {
  const distributionToken = requireEnv(env, "HUBSPOT_DISTRIBUTION_TOKEN");
  const carToysToken = requireEnv(env, "HUBSPOT_CAR_TOYS_TOKEN");

  const routing = z
    .enum(["search_both_first_match", "distribution_only", "car_toys_only"])
    .parse(optionalEnv(env, "HUBSPOT_ROUTING", "search_both_first_match"));

  const multiContactPolicy = z
    .enum(["company_only", "all_contacts", "primary_contact"])
    .parse(optionalEnv(env, "MULTI_CONTACT_POLICY", "all_contacts"));

  const unmatchedPolicy = z
    .enum(["queue", "skip"])
    .parse(optionalEnv(env, "UNMATCHED_POLICY", "queue"));

  const portals: HubSpotPortal[] = [
    portalSchema.parse({
      id: optionalEnv(env, "HUBSPOT_DISTRIBUTION_PORTAL_ID", "distribution"),
      token: distributionToken,
      label: "distribution",
    }),
    portalSchema.parse({
      id: optionalEnv(env, "HUBSPOT_CAR_TOYS_PORTAL_ID", "car_toys_wholesale"),
      token: carToysToken,
      label: "car_toys_wholesale",
    }),
  ];

  return {
    port: Number(optionalEnv(env, "PORT", "8787")),
    host: optionalEnv(env, "HOST", "0.0.0.0"),
    dataDir: optionalEnv(env, "DATA_DIR", "./data"),
    adminToken: optionalEnv(env, "CONNECTOR_ADMIN_TOKEN", ""),
    podium: {
      apiBaseUrl: optionalEnv(
        env,
        "PODIUM_API_BASE_URL",
        "https://api.podium.com",
      ).replace(/\/$/, ""),
      accessToken: requireEnv(env, "PODIUM_ACCESS_TOKEN"),
      webhookSecret: requireEnv(env, "PODIUM_WEBHOOK_SECRET"),
      webhookToleranceSeconds: Number(
        optionalEnv(env, "PODIUM_WEBHOOK_TOLERANCE_SECONDS", "300"),
      ),
    },
    hubspot: {
      apiBaseUrl: optionalEnv(
        env,
        "HUBSPOT_API_BASE_URL",
        "https://api.hubapi.com",
      ).replace(/\/$/, ""),
      routing,
      portals,
    },
    multiContactPolicy,
    unmatchedPolicy,
  };
}

/** Test helper: build config without reading process.env. */
export function buildConfig(partial: {
  podiumAccessToken?: string;
  podiumWebhookSecret?: string;
  distributionToken?: string;
  carToysToken?: string;
  routing?: HubSpotRouting;
  multiContactPolicy?: MultiContactPolicy;
  unmatchedPolicy?: UnmatchedPolicy;
  dataDir?: string;
  podiumApiBaseUrl?: string;
  hubspotApiBaseUrl?: string;
  webhookToleranceSeconds?: number;
  adminToken?: string;
}): AppConfig {
  return {
    port: 8787,
    host: "127.0.0.1",
    dataDir: partial.dataDir ?? "./data",
    adminToken: partial.adminToken ?? "test-admin-token",
    podium: {
      apiBaseUrl: (partial.podiumApiBaseUrl ?? "https://api.podium.test").replace(
        /\/$/,
        "",
      ),
      accessToken: partial.podiumAccessToken ?? "podium-token",
      webhookSecret: partial.podiumWebhookSecret ?? "webhook-secret",
      webhookToleranceSeconds: partial.webhookToleranceSeconds ?? 300,
    },
    hubspot: {
      apiBaseUrl: (
        partial.hubspotApiBaseUrl ?? "https://api.hubspot.test"
      ).replace(/\/$/, ""),
      routing: partial.routing ?? "search_both_first_match",
      portals: [
        {
          id: "distribution",
          token: partial.distributionToken ?? "dist-token",
          label: "distribution",
        },
        {
          id: "car_toys_wholesale",
          token: partial.carToysToken ?? "car-toys-token",
          label: "car_toys_wholesale",
        },
      ],
    },
    multiContactPolicy: partial.multiContactPolicy ?? "all_contacts",
    unmatchedPolicy: partial.unmatchedPolicy ?? "queue",
  };
}
