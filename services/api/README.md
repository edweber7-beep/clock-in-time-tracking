# Clock-in API (`services/api`)

Node.js + TypeScript HTTP API for punch in/out, lunch (including **server-driven auto lunch**), vehicle sessions, PostGIS geofence checks, GPS breadcrumbs, and a versioned payroll interface.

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

### Lunch + auto lunch

- Manual: `POST /lunch/start`, `POST /lunch/end`
- Auto lunch is **server-driven** (interval worker in the API process):
  - Default: start **240 minutes** after `punched_in_at`, notify, auto end after **30 minutes**
  - Policy from `worker_location_auto_lunch_settings` (worker override → location → off)
  - Opens/closes `lunch_breaks` with `started_source` / `ended_source` = `auto`; does **not** close the time entry
  - Workers can end early with `POST /lunch/end` (`ended_source = manual`, `ended_early` when before `scheduled_end_at`)
  - Notifications appear on `GET /notifications`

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

## Migrations

`npm run migrate` applies numbered SQL from `db/migrations` (including `013_auth_and_punch_policy.sql` for credentials, API keys, notifications, and PC punch policy columns). Tracked in `schema_migrations`.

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
