import type { AppConfig, HubSpotPortal, MultiContactPolicy } from "../config.js";
import type { HubSpotClient } from "../hubspot/client.js";
import type { HubSpotMatch, HubSpotSearchHit } from "../hubspot/types.js";
import { nationalSearchDigits } from "../phone.js";

export interface ResolveResult {
  kind: "matched" | "unmatched" | "private" | "no_phone";
  match?: HubSpotMatch;
  nationalDigits?: string | null;
  reason?: string;
}

function selectPortals(config: AppConfig): HubSpotPortal[] {
  switch (config.hubspot.routing) {
    case "distribution_only":
      return config.hubspot.portals.filter((p) => p.label === "distribution");
    case "car_toys_only":
      return config.hubspot.portals.filter(
        (p) => p.label === "car_toys_wholesale",
      );
    case "search_both_first_match":
    default:
      // Prefer distribution first, then Car Toys wholesale.
      return [
        ...config.hubspot.portals.filter((p) => p.label === "distribution"),
        ...config.hubspot.portals.filter(
          (p) => p.label === "car_toys_wholesale",
        ),
      ];
  }
}

export function applyMultiContactPolicy(
  contacts: HubSpotSearchHit[],
  companies: HubSpotSearchHit[],
  policy: MultiContactPolicy,
): { contactIds: string[]; companyIds: string[] } {
  const companyIds = [...new Set(companies.map((c) => c.id))];

  switch (policy) {
    case "company_only":
      return { contactIds: [], companyIds };
    case "primary_contact":
      return {
        contactIds: contacts.length > 0 ? [contacts[0]!.id] : [],
        companyIds,
      };
    case "all_contacts":
    default:
      return {
        contactIds: [...new Set(contacts.map((c) => c.id))],
        companyIds,
      };
  }
}

/**
 * Match a customer phone to HubSpot contact/company records across configured portals.
 * Does not auto-create records. First portal with any hit wins under search_both_first_match.
 */
export async function resolveHubSpotMatch(params: {
  config: AppConfig;
  hubspot: HubSpotClient;
  customerPhone: string | null | undefined;
  isPrivate?: boolean;
}): Promise<ResolveResult> {
  if (params.isPrivate) {
    return { kind: "private", reason: "call_marked_private" };
  }

  const nationalDigits = nationalSearchDigits(params.customerPhone);
  if (!nationalDigits) {
    return { kind: "no_phone", nationalDigits: null, reason: "missing_phone" };
  }

  for (const portal of selectPortals(params.config)) {
    const [contacts, companies] = await Promise.all([
      params.hubspot.searchContactsByPhone(portal, nationalDigits),
      params.hubspot.searchCompaniesByPhone(portal, nationalDigits),
    ]);

    if (contacts.length > 0 || companies.length > 0) {
      return {
        kind: "matched",
        nationalDigits,
        match: {
          portalLabel: portal.label,
          portalId: portal.id,
          contacts,
          companies,
        },
      };
    }
  }

  return {
    kind: "unmatched",
    nationalDigits,
    reason: "no_hubspot_match",
  };
}
