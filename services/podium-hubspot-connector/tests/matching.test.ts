import { describe, expect, it, vi } from "vitest";
import { buildConfig } from "../src/config.js";
import type { HubSpotClient } from "../src/hubspot/client.js";
import type { HubSpotSearchHit } from "../src/hubspot/types.js";
import {
  applyMultiContactPolicy,
  resolveHubSpotMatch,
} from "../src/matching/resolve.js";

function mockHubSpot(handlers: {
  contacts?: Record<string, HubSpotSearchHit[]>;
  companies?: Record<string, HubSpotSearchHit[]>;
}): HubSpotClient {
  return {
    searchContactsByPhone: vi.fn(async (portal, digits) => {
      return handlers.contacts?.[`${portal.label}:${digits}`] ?? [];
    }),
    searchCompaniesByPhone: vi.fn(async (portal, digits) => {
      return handlers.companies?.[`${portal.label}:${digits}`] ?? [];
    }),
    findCallByPodiumUid: vi.fn(async () => null),
    createCall: vi.fn(async () => ({ id: "call-hs-1" })),
  };
}

describe("resolveHubSpotMatch", () => {
  it("returns first portal match under search_both_first_match", async () => {
    const config = buildConfig({ routing: "search_both_first_match" });
    const hubspot = mockHubSpot({
      contacts: {
        "distribution:2065550100": [{ id: "c-dist" }],
        "car_toys_wholesale:2065550100": [{ id: "c-toys" }],
      },
    });

    const result = await resolveHubSpotMatch({
      config,
      hubspot,
      customerPhone: "+12065550100",
    });

    expect(result.kind).toBe("matched");
    expect(result.match?.portalLabel).toBe("distribution");
    expect(result.match?.contacts[0]?.id).toBe("c-dist");
  });

  it("falls through to Car Toys when distribution has no hit", async () => {
    const config = buildConfig({ routing: "search_both_first_match" });
    const hubspot = mockHubSpot({
      companies: {
        "car_toys_wholesale:4255550199": [{ id: "co-toys" }],
      },
    });

    const result = await resolveHubSpotMatch({
      config,
      hubspot,
      customerPhone: "425-555-0199",
    });

    expect(result.kind).toBe("matched");
    expect(result.match?.portalLabel).toBe("car_toys_wholesale");
    expect(result.match?.companies[0]?.id).toBe("co-toys");
  });

  it("returns unmatched when neither portal hits", async () => {
    const config = buildConfig({});
    const hubspot = mockHubSpot({});
    const result = await resolveHubSpotMatch({
      config,
      hubspot,
      customerPhone: "2065559999",
    });
    expect(result.kind).toBe("unmatched");
  });

  it("skips private calls", async () => {
    const result = await resolveHubSpotMatch({
      config: buildConfig({}),
      hubspot: mockHubSpot({}),
      customerPhone: "2065550100",
      isPrivate: true,
    });
    expect(result.kind).toBe("private");
  });
});

describe("applyMultiContactPolicy", () => {
  const contacts = [{ id: "c1" }, { id: "c2" }];
  const companies = [{ id: "co1" }];

  it("associates all contacts by default policy", () => {
    expect(applyMultiContactPolicy(contacts, companies, "all_contacts")).toEqual({
      contactIds: ["c1", "c2"],
      companyIds: ["co1"],
    });
  });

  it("associates company only", () => {
    expect(applyMultiContactPolicy(contacts, companies, "company_only")).toEqual({
      contactIds: [],
      companyIds: ["co1"],
    });
  });

  it("associates primary contact only", () => {
    expect(
      applyMultiContactPolicy(contacts, companies, "primary_contact"),
    ).toEqual({
      contactIds: ["c1"],
      companyIds: ["co1"],
    });
  });
});
