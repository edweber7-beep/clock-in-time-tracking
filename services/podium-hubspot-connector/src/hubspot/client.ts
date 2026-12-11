import type { HubSpotPortal } from "../config.js";
import type {
  CreateCallInput,
  CreateCallResult,
  HubSpotSearchHit,
} from "./types.js";

const ASSOCIATION_CALL_TO_CONTACT = 194;
const ASSOCIATION_CALL_TO_COMPANY = 182;

export interface HubSpotClient {
  searchContactsByPhone(
    portal: HubSpotPortal,
    nationalDigits: string,
  ): Promise<HubSpotSearchHit[]>;
  searchCompaniesByPhone(
    portal: HubSpotPortal,
    nationalDigits: string,
  ): Promise<HubSpotSearchHit[]>;
  findCallByPodiumUid(
    portal: HubSpotPortal,
    podiumCallUid: string,
  ): Promise<string | null>;
  createCall(
    portal: HubSpotPortal,
    input: CreateCallInput,
  ): Promise<CreateCallResult>;
}

export class HttpHubSpotClient implements HubSpotClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private headers(token: string): HeadersInit {
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
  }

  private async search(
    portal: HubSpotPortal,
    objectType: "contacts" | "companies",
    nationalDigits: string,
  ): Promise<HubSpotSearchHit[]> {
    // HubSpot recommends searching without country code.
    const phoneProps =
      objectType === "contacts"
        ? ["phone", "mobilephone", "hs_searchable_calculated_phone_number"]
        : ["phone", "hs_searchable_calculated_phone_number"];

    const filterGroups = phoneProps.map((propertyName) => ({
      filters: [
        {
          propertyName,
          operator: "EQ",
          value: nationalDigits,
        },
      ],
    }));

    const res = await this.fetchFn(
      `${this.baseUrl}/crm/v3/objects/${objectType}/search`,
      {
        method: "POST",
        headers: this.headers(portal.token),
        body: JSON.stringify({
          filterGroups,
          properties: ["phone", "mobilephone", "name", "firstname", "lastname"],
          limit: 25,
        }),
      },
    );

    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `HubSpot search ${objectType} (${portal.label}) failed: ${res.status} ${body}`,
      );
    }

    const json = (await res.json()) as { results?: HubSpotSearchHit[] };
    return json.results ?? [];
  }

  searchContactsByPhone(
    portal: HubSpotPortal,
    nationalDigits: string,
  ): Promise<HubSpotSearchHit[]> {
    return this.search(portal, "contacts", nationalDigits);
  }

  searchCompaniesByPhone(
    portal: HubSpotPortal,
    nationalDigits: string,
  ): Promise<HubSpotSearchHit[]> {
    return this.search(portal, "companies", nationalDigits);
  }

  async findCallByPodiumUid(
    portal: HubSpotPortal,
    podiumCallUid: string,
  ): Promise<string | null> {
    const res = await this.fetchFn(
      `${this.baseUrl}/crm/v3/objects/calls/search`,
      {
        method: "POST",
        headers: this.headers(portal.token),
        body: JSON.stringify({
          filterGroups: [
            {
              filters: [
                {
                  propertyName: "podium_call_uid",
                  operator: "EQ",
                  value: podiumCallUid,
                },
              ],
            },
          ],
          properties: ["podium_call_uid"],
          limit: 1,
        }),
      },
    );

    // Property may not exist yet in a portal — treat as no match, not fatal.
    if (res.status === 400) {
      return null;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `HubSpot findCallByPodiumUid (${portal.label}) failed: ${res.status} ${body}`,
      );
    }

    const json = (await res.json()) as { results?: HubSpotSearchHit[] };
    return json.results?.[0]?.id ?? null;
  }

  async createCall(
    portal: HubSpotPortal,
    input: CreateCallInput,
  ): Promise<CreateCallResult> {
    const associations: Array<{
      to: { id: string };
      types: Array<{
        associationCategory: "HUBSPOT_DEFINED";
        associationTypeId: number;
      }>;
    }> = [];

    for (const id of input.contactIds) {
      associations.push({
        to: { id },
        types: [
          {
            associationCategory: "HUBSPOT_DEFINED",
            associationTypeId: ASSOCIATION_CALL_TO_CONTACT,
          },
        ],
      });
    }
    for (const id of input.companyIds) {
      associations.push({
        to: { id },
        types: [
          {
            associationCategory: "HUBSPOT_DEFINED",
            associationTypeId: ASSOCIATION_CALL_TO_COMPANY,
          },
        ],
      });
    }

    const properties: Record<string, string> = {
      hs_timestamp: String(input.timestampMs),
      hs_call_direction: input.direction,
      hs_call_duration: String(input.durationMs),
      hs_call_status: input.status,
      hs_call_title: input.title,
      podium_call_uid: input.podiumCallUid,
    };

    if (input.fromNumber) properties.hs_call_from_number = input.fromNumber;
    if (input.toNumber) properties.hs_call_to_number = input.toNumber;
    if (input.body) properties.hs_call_body = input.body;
    if (input.recordingUrl) {
      properties.hs_call_recording_url = input.recordingUrl;
    }

    const res = await this.fetchFn(`${this.baseUrl}/crm/v3/objects/calls`, {
      method: "POST",
      headers: this.headers(portal.token),
      body: JSON.stringify({ properties, associations }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `HubSpot createCall (${portal.label}) failed: ${res.status} ${body}`,
      );
    }

    const json = (await res.json()) as { id: string };
    return { id: json.id };
  }
}
