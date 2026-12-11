# Podium ↔ HubSpot call connector

Thin bridge that receives **Podium Phones** call webhooks, matches the customer phone number to HubSpot contacts/companies, and logs inbound/outbound calls on the right records via the HubSpot Calls API.

Native Podium↔HubSpot marketplace apps cover contacts/SMS/reviews — **not** phone call duration, direction, or recordings. This service implements the call bridge recommended in the project research brief.

**Scope:** this folder only. It does not talk to live Podium or HubSpot accounts in CI; tests use mocked APIs. Do not commit secrets.

## What it does

1. `POST /webhooks/podium` — verify `podium-signature` / `podium-timestamp` (HMAC-SHA256).
2. On `call.completed`, `call.missed`, or `call.voicemail_left`, fetch full call detail from Podium (`GET /v4/calls/{uid}`) because webhook payloads may omit phone numbers.
3. Normalize the customer phone and search configured HubSpot portals (distribution + Car Toys wholesale).
4. Create a HubSpot Call engagement with direction, duration (ms), numbers, timestamp, optional recording/voicemail URL, and associations to contact(s) and/or company.
5. Stay **idempotent** on Podium call `uid` (local store + HubSpot `podium_call_uid` property lookup) so webhook retries are safe.
6. Queue unmatched numbers for ops review (default) instead of auto-creating CRM records.

## Setup

### Prerequisites

- Node.js 20+
- Podium developer app with Phones access (`read_phones` — confirm with Podium) and a webhook secret
- Two HubSpot private apps / OAuth tokens (one per portal), with scopes to search contacts/companies and create calls
- Custom HubSpot property on Calls: `podium_call_uid` (single-line text) in **each** portal for remote idempotency

### Install

```bash
cd services/podium-hubspot-connector
cp .env.example .env
# fill .env — never commit it
npm install
npm test
npm run build
npm start
```

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `PODIUM_ACCESS_TOKEN` | yes | Bearer token for Podium Calls API |
| `PODIUM_WEBHOOK_SECRET` | yes | Secret configured on the Podium webhook |
| `HUBSPOT_DISTRIBUTION_TOKEN` | yes | Token for the distribution HubSpot portal |
| `HUBSPOT_CAR_TOYS_TOKEN` | yes | Token for the Car Toys wholesale HubSpot portal |
| `HUBSPOT_DISTRIBUTION_PORTAL_ID` | no | Label/id stored in idempotency records (default `distribution`) |
| `HUBSPOT_CAR_TOYS_PORTAL_ID` | no | Default `car_toys_wholesale` |
| `HUBSPOT_ROUTING` | no | `search_both_first_match` (default), `distribution_only`, `car_toys_only` |
| `MULTI_CONTACT_POLICY` | no | `all_contacts` (default), `company_only`, `primary_contact` |
| `UNMATCHED_POLICY` | no | `queue` (default) or `skip` |
| `PODIUM_WEBHOOK_TOLERANCE_SECONDS` | no | Replay window; default `300` |
| `PORT` / `HOST` / `DATA_DIR` | no | HTTP bind + local JSON store directory |

All credentials come from env vars. Nothing secret is written to disk except operational JSON under `DATA_DIR` (idempotency map + unmatched queue), which may contain phone numbers — protect that directory.

### Podium webhook

Create a webhook (API) pointed at:

```text
https://<your-host>/webhooks/podium
```

Subscribe at least to: `call.completed`, `call.missed`, `call.voicemail_left`. Set the same `secret` as `PODIUM_WEBHOOK_SECRET`. Responds within the 5s Podium timeout; failures return 5xx so Podium can retry (safe due to idempotency).

### HubSpot custom property

In each portal, create Call property `podium_call_uid` (string). The connector sets it on create and searches it before creating again.

## Matching behavior

| Case | Behavior |
| --- | --- |
| Exact phone → one contact | Associate Call → contact; also any company hits |
| Phone on company only | Associate Call → company |
| Multiple contacts share a number | Controlled by `MULTI_CONTACT_POLICY` |
| No match | Queue to `DATA_DIR/unmatched.json` (or skip); **no** silent contact create |
| Private call (`isPrivate`) | Skip logging customer numbers |
| Duplicate webhook / retry | Return prior HubSpot call id |

Routing with two portals defaults to **search distribution first, then Car Toys**; first portal with any hit wins.

## HTTP endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Liveness |
| `POST` | `/webhooks/podium` | Signed Podium webhook receiver |
| `GET` | `/unmatched` | List queued unmatched calls (ops). Requires `Authorization: Bearer $CONNECTOR_ADMIN_TOKEN`; disabled (404) if the token is unset. |

## Tests

```bash
npm test
```

Vitest suites mock Podium and HubSpot HTTP APIs: signature verification, phone normalization, multi-portal matching, multi-contact policy, idempotent retries, and unmatched queueing.

## Open questions (from research brief)

These remain product decisions — the connector is configurable where noted, but production choices are still open:

1. **One HubSpot portal or two?** Who owns distribution vs Car Toys wholesale today (portal ids / Hub IDs)?
2. Are client phones primarily on **company** records, **contacts**, or both—and how often is one HQ number shared across contacts?
3. Does production Podium include **Podium Phones** (native), or third-party call tracking? (Third-party-synced calls are excluded from Podium’s list-calls API.)
4. Will Podium grant **`read_phones`** (and call webhooks) for this org’s developer app?
5. Are **full call recordings** (not only voicemail) required on the HubSpot timeline? If yes, what durable HTTPS URL can be supplied to `hs_call_recording_url`?
6. Should unmatched numbers **auto-create** HubSpot records, or go to a human queue? *(connector default: human queue)*
7. When multiple contacts match, associate to **company only**, **all contacts**, or a designated primary? *(env: `MULTI_CONTACT_POLICY`)*
8. Keep native HubSpot + SMS Sync for messaging, or API-only for everything?
9. Which HubSpot **subscription tiers** are live (affects reporting/calling UI, not necessarily Call create via API)?
10. Should the bridge map Podium users → HubSpot `hubspot_owner_id` for attribution?

## Related research

Project store brief: `docs/hubspot-podium-integration.md` (coordinator Context). Official docs linked there for Podium webhooks/calls and HubSpot Calls/search/associations.
