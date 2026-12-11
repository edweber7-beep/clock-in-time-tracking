# Clock in / Time Tracking

Cross-platform time tracking app for **iOS and Android**, replacing Paycor for punch, lunch, geofencing, and vehicle productivity tracking. Built to feed a clean API into a new payroll system.

**Status:** scaffold + database schema/migrations (`001`–`015`) + Node API in `services/api` (punches, lunch, vehicles, client visits, labor compliance, payroll). Mobile app not started yet.

## Stack

| Layer | Choice |
| --- | --- |
| Mobile | React Native with Expo (one codebase for iOS and Android) |
| API | Node |
| Database | Postgres (see `db/`) |
| Geofencing | PostGIS |

## Planned features

- Punch in/out for worker hours
- Lunch tracking
- Geofencing as a priority (server-side enforcement + mobile location handling)
- Separate vehicle check-in/check-out sessions, tracked independently from worker hours but linked to the worker and time entry so payroll can pull hours and productivity separately
- Location organization for stores and properties; time entries, vehicle sessions, and geofences scoped to a location
- Outside-sales client visits (HubSpot segments/portal ids) and per-jurisdiction labor compliance
- Clean, versioned API into the new payroll system

## Reference systems to model

| System | What to borrow |
| --- | --- |
| **Connecteam** | Primary overall model — mobile time clock, enforced geofencing tied to sites/jobs, breaks, and a strong payroll-facing Time Clock API |
| **Arcoro (formerly ExakTime)** | Primary vehicle/equipment model — equipment hours as separate costed lines alongside labor |
| **Buddy Punch** | Hard geofence block behavior plus a modern public punches/breaks/geofences API with webhooks |
| **Deputy** | First-class locations/areas and the product choice between block geofence vs far-away alerts |
| **Paycor** | Baseline being replaced — capture expected geo-validation, meal flows, and multi-site labor, then go further on vehicle sessions and an external payroll API |

## Docs

- [Project plan](docs/project-plan.md)
- [Time tracking systems comparison](docs/time-tracking-systems-comparison.md)
- [Database schema](db/README.md)

## Repository layout

```
apps/mobile/    Expo app (planned)
services/api/   Node API (TypeScript) — see services/api/README.md
db/             Postgres + PostGIS schema and migrations
docs/           Plans and research
```

## API

See [services/api/README.md](services/api/README.md) and [services/api/openapi.yaml](services/api/openapi.yaml).
