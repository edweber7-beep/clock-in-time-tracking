---
name: Clock in / Time Tracking
overview: Cross-platform (iOS and Android) check-in/check-out time tracking app replacing Paycor for this portion, with geofencing, lunch tracking, independent vehicle sessions linked to worker productivity, and a clean API for the new payroll system.
todos:
  - id: repo-scaffold
    content: Once the user creates the empty GitHub repo edweber7-beep/clock-in-time-tracking, scaffold it with a README referencing this plan (no application code until Node vs Go is decided)
    status: pending
  - id: architecture
    content: Finalize architecture and stack decisions (Node vs Go API, PostGIS vs Google Maps Platform for geofencing) and write the data model
    status: pending
  - id: data-model
    content: Design Postgres schema for locations (store or property), workers, time entries, lunch breaks, geofences, and vehicle sessions (own entity linked to worker and time entry), with time entries, vehicle sessions, and geofences scoped to a location
    status: pending
  - id: api
    content: Build the API (auth, punch in/out, lunch, vehicle sessions, geofence checks) with a documented, versioned payroll-facing interface
    status: pending
  - id: geofencing
    content: Implement geofencing (important) for punch validation, with server-side enforcement and mobile location handling
    status: pending
  - id: mobile-app
    content: Build the React Native (Expo) app for iOS and Android with punch in/out, lunch, and vehicle check-in/out flows
    status: pending
  - id: vehicle-productivity
    content: Track vehicle sessions independently from worker hours and link them to the time entry so productivity can be reported per worked hours
    status: pending
  - id: payroll-integration
    content: Provide payroll endpoints so the new payroll system can pull hours and productivity separately, filterable per location
    status: pending
  - id: testing-release
    content: Test on both platforms (including background location and offline cases) and prepare release
    status: pending
---

# Clock in / Time Tracking

## Goal
Build a cross-platform check-in/check-out time tracking application for Apple and Android, replacing Paycor for this portion of the workflow.

## Stack
- Mobile: React Native with Expo, one codebase for iOS and Android
- API: Node or Go (to be decided in the architecture step)
- Database: Postgres for core data
- Geofencing: PostGIS or Google Maps Platform (to be decided in the architecture step)

## Features
- Punch in/out for hours
- Lunch tracking
- Geofencing (important)
- Separate vehicle check-in/check-out sessions, tracked independently from worker hours but linked to the productivity of those hours
- Clean API to tie into the new payroll system being built

## Locations
The system is organized by locations, covering both stores and properties. A location is its own entity (type: store or property). Time entries, vehicle sessions, and geofences are all scoped to a location, so workers, hours, and vehicle productivity can be reported and filtered per location, including through the payroll API.

## Key design rule
Vehicle sessions are their own entity, linked to both the worker and the time entry, so payroll can pull hours and productivity separately.

## Open decisions
- Node vs Go for the API
- PostGIS vs Google Maps Platform for geofencing
- User creating the empty `edweber7-beep/clock-in-time-tracking` repo (needed before scaffolding)

## Repository
- Hosted on GitHub as `edweber7-beep/clock-in-time-tracking`. The GitHub connector cannot create repositories, so the user creates the empty repository manually.
- Correct owner is `edweber7-beep` (not `edweber7`). Cursor's GitHub App already has full access to that account, which holds five private repos including `cartoys-checkin-app`.
- The repo does not exist yet under `edweber7-beep`.
- Once the user creates the empty repo, scaffold the repo with a README that references this plan: React Native with Expo, Node or Go API (TBD), Postgres, PostGIS or Google Maps Platform geofencing, vehicle sessions, location organization for stores and properties, and payroll API integration.
- No application code is written until the API language decision (Node vs Go) is made.
