# Database

Postgres + PostGIS schema for clock-in / time tracking: locations (store or property), workers, geofences, time entries, lunch breaks (including auto-lunch), independent vehicle sessions, productivity metrics, GPS breadcrumbs, outside-sales client visits, and per-jurisdiction labor rule sets.

API language is Node; geofencing uses PostGIS in this database (not a third-party maps geofence product).

## Layout

```
db/
  migrations/     Numbered plain SQL (apply in order)
  examples/       Short reporting queries
  README.md       This file
```

## Schema overview

| Table | Purpose |
| --- | --- |
| `locations` | Store or property sites; timezone; breadcrumb + auto-lunch policy; `labor_jurisdiction_code` |
| `workers` | People who punch and use vehicles; optional breadcrumb and auto-lunch overrides |
| `worker_location_assignments` | Which workers belong to which locations (dated) |
| `geofences` | Radius or polygon fences scoped to a location (`geography`, GIST) |
| `time_entries` | Punch in/out with coords + geofence validation result; location-scoped |
| `lunch_breaks` | Paid/unpaid breaks; `started_source` / `ended_source` (`auto`\|`manual`); notification + early-end markers |
| `vehicle_sessions` | Own entity: vehicle check-in/out, coords, identifier; linked to worker/location/(optional) time entry |
| `vehicle_productivity_metrics` | Attributes vehicle use to worked hours for payroll/productivity |
| `location_breadcrumbs` | GPS trail points linked to a time entry and/or vehicle session |
| `worker_location_breadcrumb_settings` | View: effective breadcrumb on/off + interval per worker/location assignment |
| `worker_location_auto_lunch_settings` | View: effective auto-lunch policy per worker/location assignment |
| `client_segments` | Extensible segment lookup (`distribution`, `cartoys_wholesale`, …) |
| `clients` | Customer accounts (segment, address + PostGIS point, optional geofence, CRM portal/record/url, territory) |
| `client_visits` | Visit check-in/out nested under a time entry; geo + geofence verified; `auto`\|`manual` source |
| `client_visit_time_summary` | View: visit hours vs worked hours; filterable by `segment_code` (visit ⊆ time entry; not extra pay) |
| `labor_jurisdictions` | Extensible jurisdictions (CO, WA, OR, UT-ready, …) |
| `labor_rule_sets` | Versioned, data-driven meal/rest/OT/rounding/retention/auto-meal guidance per jurisdiction |
| `labor_compliance_events` | Missed/late meal, missed rest, auto-lunch without relief, etc. |
| `location_auto_lunch_labor_reconcile` | View: location auto-lunch settings vs current jurisdiction rule set |

## Entity relationship

```mermaid
erDiagram
    locations ||--o{ worker_location_assignments : assigns
    workers ||--o{ worker_location_assignments : assigned
    locations ||--o{ geofences : scopes
    locations ||--o{ time_entries : scopes
    workers ||--o{ time_entries : punches
    time_entries ||--o{ lunch_breaks : "manual or auto-lunch"
    locations ||--o{ vehicle_sessions : scopes
    workers ||--o{ vehicle_sessions : operates
    time_entries ||--o{ vehicle_sessions : "optional link"
    vehicle_sessions ||--o{ vehicle_productivity_metrics : measures
    time_entries ||--o{ vehicle_productivity_metrics : "worked hours"
    locations ||--o{ vehicle_productivity_metrics : scopes
    locations ||--o{ location_breadcrumbs : scopes
    workers ||--o{ location_breadcrumbs : records
    time_entries ||--o{ location_breadcrumbs : "and/or"
    vehicle_sessions ||--o{ location_breadcrumbs : "and/or"
    client_segments ||--o{ clients : classifies
    locations ||--o{ clients : territory
    clients ||--o{ client_visits : hosts
    workers ||--o{ client_visits : visits
    time_entries ||--o{ client_visits : "visit subset of hours"
    locations ||--o{ client_visits : scopes
    labor_jurisdictions ||--o{ labor_rule_sets : versions
    labor_jurisdictions ||--o{ locations : assigns
    labor_rule_sets ||--o{ labor_compliance_events : evaluated_against
    locations ||--o{ labor_compliance_events : scopes
    workers ||--o{ labor_compliance_events : subjects
    time_entries ||--o{ labor_compliance_events : during
```

## Key design decisions

1. **Location scope** — Time entries, vehicle sessions, geofences, breadcrumbs, productivity metrics, clients (territory), and client visits all carry `location_id` so payroll and ops can filter per store/property without joining through other entities alone. Indexes favor `(location_id, …_at)` reporting.

2. **PostGIS `geography`** — Points and polygons use `geography(..., 4326)` so distance/containment work in meters on the spheroid. Geofences keep a searchable `geom` polygon; radius fences also store `center` + `radius_meters` as source params (app should set `geom = ST_Buffer(center, radius_meters)`).

3. **Geofence validation on punches** — `time_entries` stores punch coordinates and a discrete result (`inside` / `outside` / `unknown` / `skipped`) plus optional fence FK, so enforcement decisions survive even if fence geometry later changes.

4. **Vehicle sessions are independent** — Check-in/out times and coords live on `vehicle_sessions`, not as columns on `time_entries`. `time_entry_id` is optional so the session lifecycle can diverge from hours; `vehicle_productivity_metrics` is the explicit hours↔productivity link payroll should use.

5. **Breadcrumb capture defaults per location, with per-worker overrides** — `locations.breadcrumbs_enabled` and `locations.breadcrumb_interval_seconds` are the site defaults. `workers.breadcrumbs_enabled` and `workers.breadcrumb_interval_seconds` are **nullable overrides**.

   **Precedence (enabled):** worker value when `NOT NULL` → else location value → else **off** (`false`). A worker set to `false` forces off even if the location is on; `NULL` means inherit.

   **Precedence (interval):** when capture is effectively enabled, worker `breadcrumb_interval_seconds` when `NOT NULL` → else location interval. Interval is `NULL` when effectively disabled.

   Resolve via the `worker_location_breadcrumb_settings` view (one row per assignment) or `examples/03_effective_breadcrumb_settings.sql`. Mobile/API should use `effective_breadcrumbs_enabled` and `effective_breadcrumb_interval_seconds`.

   Rows in `location_breadcrumbs` require at least one of `time_entry_id` or `vehicle_session_id`, plus worker and location scope. Indexed by `(location_id, recorded_at)` / `(worker_id, recorded_at)` and GIST on `geom`.

6. **Auto-lunch policy** — Default trigger is **`offset_from_shift_start`**: fire **240 minutes** (4 hours) after `time_entries.punched_in_at`. Optional alternative is **`scheduled_time`** (fixed local clock time in `locations.timezone`). The system opens a `lunch_breaks` row on the open time entry (`started_source = 'auto'`), notifies the worker (`notification_sent_at`), and after `duration_minutes` (default **30**) ends the break (`ended_source = 'auto'`) to clock them back in. The shift `time_entries` row stays open; lunch is a break, not a punch-out.

   **Location defaults:** `auto_lunch_enabled` (default off); `auto_lunch_trigger_type` default `offset_from_shift_start`; `auto_lunch_offset_minutes` default **240**; optional `auto_lunch_trigger_time` for `scheduled_time`; `auto_lunch_duration_minutes` default **30**; `auto_lunch_is_paid`.

   **Worker overrides:** same columns on `workers`, all nullable. **Precedence:** worker when `NOT NULL` → else location → else **off**. Offset / duration / paid / trigger fields coalesce worker → location (then 240 / 30 defaults) when effectively enabled.

   **Manual early end:** worker may end lunch before `scheduled_end_at` with `ended_source = 'manual'`; generated `ended_early` is true in that case.

   Resolve via `worker_location_auto_lunch_settings` or `examples/04_effective_auto_lunch_settings.sql`. Event listing: `examples/05_auto_lunch_breaks.sql`.

7. **Client visits (outside sales)** — After a normal punch-in, a worker can check into a **client visit**. `clients` hold customer accounts (address, optional `geo_point` + `geofence_radius_meters`, assigned territory via `location_id`). `client_visits` are their own entity linked to **worker**, **time entry**, **client**, and **location**, with check-in/out timestamps and coords, `geofence_verified`, `source` (`auto`\|`manual`), and notes/outcome.

   **Segments (HubSpot):** HubSpot already holds two client sets — **distribution** and **Car Toys wholesale**. `client_segments` is an extensible lookup seeded with `distribution` and `cartoys_wholesale`; `clients.segment_code` references it. Add new rows to the lookup when more sets appear.

   **CRM portal vs record:** `crm_provider` (e.g. `hubspot`), `crm_portal_id` (HubSpot portal/account when the two sets live in separate portals), `crm_external_id` (HubSpot record id), and `crm_url` (deep link). Uniqueness of external ids is per `(provider, portal, external_id)`.

   **Rules:** a visit must sit inside its linked time entry punch window (trigger-enforced); only **one open visit per worker** (partial unique index). Closing the time entry while a visit is still open is rejected until the visit is closed.

   **Pay vs productivity:** visit time is a **subset of worked hours** on that time entry — used for CRM/customer productivity reporting, **not** additional payable time. Filter `client_visit_time_summary` / examples `06`–`09` by `segment_code` (and optionally `crm_portal_id`).

8. **Labor jurisdictions & rule sets (data-driven)** — `labor_jurisdictions` (CO, WA, OR, UT-ready, extensible) each have versioned `labor_rule_sets` storing meal timing windows, rest breaks, OT thresholds (daily/weekly/consecutive), missed-break pay flags, rounding mode, minors flags, record retention, and auto-meal guidance. **No hard-coded state logic** — engines read the current rule set for `locations.labor_jurisdiction_code`. Seeded from Project `docs/labor-law-compliance.md` (research 2025-12-11) with `source_notes` and **`legal_confirmation_notes`** (open questions for counsel — not product decisions).

   **Compliance events:** `labor_compliance_events` records `missed_meal`, `late_meal`, `missed_rest`, `auto_lunch_without_relief`, `interrupted_meal`, `meal_window_violation`, etc., linked to worker, time entry, and location.

   **Auto-lunch reconcile:** view `location_auto_lunch_labor_reconcile` (example `11`) compares each location’s `auto_lunch_*` settings to the jurisdiction’s suggested offset/duration and flags confirmation / duty-free attestation needs.

### Breadcrumb retention

Breadcrumbs are high-volume. This schema does **not** auto-purge. Operators should define a retention policy (for example 30–90 days) and delete or archive old rows with a scheduled job, e.g. `DELETE FROM location_breadcrumbs WHERE recorded_at < now() - interval '90 days';`. Prefer partitioning by time later if volume grows. Do not keep indefinite trail history in the primary OLTP database unless compliance requires it.

## Apply migrations locally

Requires Postgres 14+ with PostGIS 3.x.

```bash
# Example: local DB
createdb clock_in
psql -d clock_in -c "CREATE EXTENSION IF NOT EXISTS postgis;"

# Apply in numeric order
for f in db/migrations/*.sql; do
  psql -d clock_in -v ON_ERROR_STOP=1 -f "$f"
done
```

Docker alternative:

```bash
docker run --name clock-in-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=clock_in \
  -p 5432:5432 -d postgis/postgis:16-3.4

# wait for ready, then:
for f in db/migrations/*.sql; do
  psql "postgres://postgres:postgres@localhost:5432/clock_in" -v ON_ERROR_STOP=1 -f "$f"
done
```

The Node API (`services/api`) can apply migrations via `npm run migrate` (tracks `schema_migrations`). You can still apply files in order with `psql`.

Migration `013_auth_and_punch_policy.sql` adds worker/admin credentials, payroll API keys, worker notifications, and location punch policy columns (`allow_punch_without_gps`, `geofence_enforcement`) used by the API for PC/browser punches without GPS.

## Example queries

See `examples/`:

- `01_hours_per_location.sql` — worked hours by location (lunch unpaid deducted)
- `02_vehicle_productivity_per_time_entry.sql` — vehicle productivity metrics per time entry
- `03_effective_breadcrumb_settings.sql` — effective breadcrumb on/off + interval (worker > location > off)
- `04_effective_auto_lunch_settings.sql` — effective auto-lunch policy (default 240 min after punch-in; worker > location > off)
- `05_auto_lunch_breaks.sql` — auto lunch events, notifications, and early manual ends
- `06_client_visits_by_worker.sql` — visit counts/hours per worker (filterable by `segment_code`)
- `07_client_visits_by_client.sql` — time with each customer (segment + CRM portal filters)
- `08_client_visits_by_location.sql` — visits per territory/location (by segment)
- `09_visit_time_vs_worked_hours.sql` — visit hours as a share of the linked time entry (by segment)
- `10_labor_rule_sets_by_jurisdiction.sql` — current rule sets (CO/WA/OR/UT) with counsel flags
- `11_auto_lunch_labor_reconcile.sql` — location auto-lunch vs jurisdiction rule set
- `12_labor_compliance_events.sql` — missed/late meal, missed rest, auto-lunch without relief
