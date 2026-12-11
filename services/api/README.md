# Clock-in API (`services/api`)

Node.js + TypeScript HTTP API for punch in/out, lunch (including **server-driven auto lunch**), **client visits**, vehicle sessions, PostGIS geofence checks, GPS breadcrumbs, **labor compliance** against data-driven jurisdiction rule sets, and a versioned payroll interface.

Clients are **client-agnostic**: iPhone, Android, and Windows PC browser (Expo web). CORS is enabled for configured browser origins. Native apps and payroll servers authenticate with Bearer tokens and do not need CORS.

## Stack

- Express 5 + Zod validation
- `pg` against the repo Postgres/PostGIS schema (`db/migrations`)
- JWT for workers/admins; opaque `ck_…` API keys for payroll
- Vitest + Supertest integration tests (real PostGIS)

## Quick start

```bash
# From repo root: Postgres 14+ with PostGIS (see db/README.md)
export DATABASE_URL=postgres://clock_in:clock_in@localhost:5432/clock_in
export JWT_SECRET=dev-secret

cd services/api
cp .env.example .env
npm install
npm run migrate
npm run dev
```

Health: `GET http://localhost:3000/health`

OpenAPI: [`openapi.yaml`](./openapi.yaml)

## Auth

| Principal | How |
| --- | --- |
| Worker | `POST /auth/worker/login` → JWT |
| Admin | `POST /auth/admin/login` → JWT (bootstrap first admin via `POST /admins` when none exist) |
| Payroll | Admin creates key via `POST /auth/api-keys`; send `Authorization: Bearer ck_…` |

Set worker passwords with `POST /auth/workers/:workerId/password` (admin).

## Core flows

### Punch in/out

- `POST /punches/in` `{ locationId, coords?, client? }`
- `POST /punches/out` `{ coords?, client? }`
- Geofence via PostGIS `ST_Covers` against active location fences.
- Results stored as `inside` \| `outside` \| `unknown` \| `skipped`.
- **PC / no GPS:** omit `coords`. Server checks `locations.allow_punch_without_gps` and records `skipped` when allowed. Worker must still be assigned to the location.
- Enforcement mode: `locations.geofence_enforcement` = `block` \| `warn` \| `off`.
- Punch-out is rejected while a lunch or **client visit** is still open.
- On punch-out, the API evaluates the location’s **labor rule set** and may record `labor_compliance_events` (missed/late meal, auto-lunch without relief).

### Lunch + auto lunch

- Manual: `POST /lunch/start`, `POST /lunch/end` (optional `relievedOfDuties: true` to attest duty-free unpaid meals)
- Auto lunch is **server-driven** (interval worker in the API process):
  - Default: start **240 minutes** after `punched_in_at`, notify, auto end after **30 minutes**
  - Policy from `worker_location_auto_lunch_settings` (worker override → location → off)
  - Checked against `location_auto_lunch_labor_reconcile` / current `labor_rule_sets` (confirmation + timing guidance are **data-driven**)
  - Opens/closes `lunch_breaks` with `started_source` / `ended_source` = `auto`; does **not** close the time entry
  - Workers can end early with `POST /lunch/end` (`ended_source = manual`, `ended_early` when before `scheduled_end_at`)
  - Notifications appear on `GET /notifications`

### Clients + visits (outside sales)

- Segments: `distribution`, `cartoys_wholesale` (extensible via `client_segments`)
- CRUD: `GET/POST /clients`, `GET/PATCH/DELETE /clients/:id`, `GET /clients/segments`
- HubSpot: store `crmPortalId`, `crmExternalId`, optional `crmUrl`; open via `GET /clients/:id/crm-url` (also returned on visit check-in)
- Visit check-in/out inside an open time entry:
  - `POST /visits/check-in` `{ clientId, coords?, requireGeofence? }`
  - `POST /visits/check-out`
  - `GET /visits/current`
  - Geofence verified against the client’s `geo_point` + `geofenceRadiusMeters`
  - **One open visit per worker** (DB unique index + API conflict)

### Vehicles

- Own entity: `POST /vehicles/check-in`, `POST /vehicles/check-out`
- Optionally linked to the open time entry; check-out can write `vehicle_productivity_metrics`

### Breadcrumbs

- `POST /breadcrumbs` with points; rejected unless `effective_breadcrumbs_enabled` is true for the worker/location assignment

## Payroll API (`/v1`)

All under `/v1/payroll`, require admin JWT or API key scope `payroll:read`.

| Endpoint | Purpose |
| --- | --- |
| `GET /v1/payroll/hours?from&to&locationId?` | Net hours (unpaid lunch deducted), filterable by location |
| `GET /v1/payroll/vehicle-productivity?from&to&locationId?` | Vehicle metrics linked to time entries |
| `GET /v1/payroll/time-entries/:id/lunches` | Lunch audit trail for a time entry |
| `GET /v1/payroll/visits?from&to&groupBy=worker\|client\|segment\|location` | Visit time with customers (not extra pay); filters for worker, client, segment, location |
| `GET /v1/payroll/compliance?from&to` | Labor compliance events (missed/late meal, missed rest, auto-lunch without relief, …) |
| `POST /v1/payroll/compliance/evaluate/:timeEntryId` | Re-run rule-set evaluation (`includeMissedRest=true` optional) |
| `GET /v1/payroll/overtime-thresholds?locationId?\|jurisdictionCode?` | OT thresholds from current rule sets + auto-lunch reconcile for a location |
| `GET /v1/payroll/labor-rule-sets` | Full current (or all) data-driven meal/rest/OT rule sets |

Assign a location’s jurisdiction with `laborJurisdictionCode` on create (`CO` \| `WA` \| `OR` \| `UT`, …). Rule **values** live in `labor_rule_sets` — the API does not hard-code state thresholds.

## Migrations

`npm run migrate` applies numbered SQL from `db/migrations` (`001`–`015`, including clients/visits and labor jurisdictions). Tracked in `schema_migrations`.

## Tests

Requires a reachable PostGIS database (`DATABASE_URL`).

```bash
npm test
```

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Watch mode |
| `npm run build` / `npm start` | Compile and run |
| `npm run migrate` | Apply SQL migrations |
| `npm test` | Integration tests |
| `npm run typecheck` | `tsc --noEmit` |
