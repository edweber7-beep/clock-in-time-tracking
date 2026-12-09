# Time Tracking Systems Comparison

Research for the Clock in / Time Tracking project (mobile punch, lunch, enforced geofencing, independent vehicle sessions linked to hour productivity, store/property locations, payroll API). Sources are official product pages, help docs, and developer docs unless noted. Items marked **uncertain** were not verified from primary documentation.

**Research date:** 2026-12-09 (America/New_York)

**Criteria keys:** Mobile punch · Geofencing · Lunch/breaks · Vehicle/equipment · Location org · Payroll API

---

## 1. Comparison table

| System | Mobile punch in/out | Geofencing | Lunch / break tracking | Vehicle / equipment / fleet | Location organization & reporting | Payroll API / integration quality |
| --- | --- | --- | --- | --- | --- | --- |
| **Connecteam** | Yes — mobile Time Clock; start/end shift, select job/resource | **Enforced** — geofences linkable to jobs, branches, or standalone sites; jobs outside fence may not appear; GPS required option; breadcrumbs; admin approval for out-of-fence clock-out recommended | Manual paid/unpaid breaks + automatic unpaid deductions; policies company-wide; reminders/thresholds | **Partial** — schedule “layers” for trucks/tools; shift-entry dropdown for equipment used on clock-out; GPS breadcrumbs for routes. **Not** independent vehicle check-in/out sessions with separate productivity entity | Time Clocks as org units (dept/location); geofences per site/job; timesheet filters by job/group | **Strong** — public Time Clock API (activities, geofences, timesheet totals); webhooks (`clock_in`/`out`, timesheet approved/locked); payroll-oriented timesheet endpoint |
| **Paycor** (baseline / being replaced) | Yes — mobile, web, kiosks, biometrics | **Geo-validation** — location maps around work sites; verifies punch near approved places; punch-location restriction exceptions on dashboard. Exact block-vs-flag nuance **uncertain** beyond “confirms employees punch in at or near” approved sites | Meal punches, meal attestation, early/late return controls via punch profiles; missed meal exceptions | **Not found** as native vehicle/equipment sessions tied to productivity | Multi-location / labor codes / departments; OT and labor by location; managers see across sites | **Strong for HCM** — public API (punches, payroll hours import); Time Punch Data Stream / event subscriptions with lat/long fields; native flow into Paycor Payroll |
| **When I Work** | Yes — mobile, web, terminals | **Enforced** — min 100 m radius around schedule/job-site address; blocks mobile/web punches outside; does not track throughout shift; N/A to terminals | Unpaid break button; auto-deduct scheduled breaks; paid/unpaid attestation questions | **Not found** | Schedules and job sites with addresses; location objects in API | Public REST API (times, shift breaks, locations); partner/docs oriented; webhook depth **uncertain** from public pages reviewed |
| **Deputy** | Yes — mobile GPS stamps; facial verification options | **Both** — per-location **Block (geofence)** (100 m–1 km) *or* “clocking far away” alerts; Areas with addresses inherit fence; does **not** apply to breaks or kiosk/web desktop | Meal & rest break tracking; miss/short alerts; mealbreak fields in API | **Not native** — third-party (e.g. Fleetio via iPaaS) only | First-class Locations + Areas; timesheet settings per location; location-scoped APIs | **Strong** — public API (start/end/pause timesheets, approve, export flag); webhooks supported; payroll connectors + Deputy Payroll (region-dependent) |
| **Homebase** | Yes — mobile GPS at punch (Essentials+) | **Enforced + alerts** — 150 ft / 1 block / 5 blocks per location; blocks out-of-bounds; manager alerts on attempts; one fence per Homebase location | Paid/unpaid break clock; reminders; waivers; state policy presets; premiums for missed mandatory breaks | **Not found** | Multi-location company model; reports/timecards by location | Own Payroll + CSV/exports; public API appears **read-only** (locations, timecards, labor); **no webhooks** documented in secondary API listing reviewed |
| **UKG** (Pro WFM / Dimensions) | Yes — mobile + hardware clocks | **Enforced** Known Places — GPS radius, Wi-Fi, and/or QR; punches outside can be rejected; optional comments for unverified/outside; combinations supported | Strong meal/rest attestation, early-return blocking, penalty/waiver workflows | **Not found** as native fleet check-in; punch import could ingest external device punches (**uncertain** for vehicle productivity model) | Org structure / locations; Known Places associated with locations; enterprise multi-site reporting | Enterprise APIs (Known Places, punches apply_read / bulk import); partner ecosystem; complexity high |
| **ADP** (Workforce Now / T&A) | Yes — ADP Mobile, kiosk, web timesheets | Geo-fencing and geo-pinning; IP restrictions; Mobile Geo Locations with configurable range (vendor often recommends ≥½ mile) | Meal/rest tracking; restrict early return from meals; break attestation/waiver | **Not found** native; marketplace add-ons (e.g. Timeero) add richer geo/auto clock | Multi-site via ADP HCM location/geo setup | **Strong inside ADP** — punch-to-payroll native; Data Collection Entries API for clockin/clockout/lunchout; Marketplace partner path |
| **TimeWorksPlus** (SwipeClock) | Yes — TimeWorksPlus Employee app | **Alerts / flags only** — does **not** prevent punch; flags in/out of fence; email manager option; 100 m–1 mile radius; multiple fences | Meal/break via Intelligent Clock | **Not found** | Site-level mobile location management; employee groups on fences | SwipeClock API12 (sessions, payroll/activity files); older SOAP-style docs; fee-based MLM/geofence |
| **7shifts** | Yes — 7punches mobile | **Enforced** — account-wide toggle; per-location address + radius (~25–500 m); blocks punch pad outside zone; does **not** auto clock-out if they leave after punch | Breaks on punches (paid flag in API); in/out break timestamps | **Not found** (restaurant-focused) | Multi-location; punches filterable by `location_id` | **Strong** — documented payroll integration guide; REST time_punches CRUD; location/dept/role/user lists |
| **Buddy Punch** | Yes — mobile + kiosk | **Enforced** — blocks punches outside fence; enter/exit alerts; geofence ↔ location or job/dept code; reminders | Manual and automatic paid/unpaid break rules | **Not native vehicle sessions** — phone GPS/live routes while clocked in only; no mileage | Locations, department codes, groups; geofence-linked job costing; location reports | **Strong** — modern public API (punches, breaks, geofences, locations); scoped API keys; **webhooks** |
| **ClockShark** | Yes — job/task clock on mobile | **Primarily alerts/reminders** — job GPSFence reminders on enter/exit; “Out of Bounds” timesheet alert; not primarily hard-block like Buddy Punch/Deputy Block | Lunch as break; auto-deduct lunch option | Marketing mentions vehicles/equipment leaving areas; **native independent vehicle session entity unverified** — primarily worker GPS | Jobs/tasks, locations/departments for access control | **Weak / unclear** — Zapier and payroll connectors (QB, ADP, etc.); no clear public REST API on official surfaces reviewed (**uncertain**) |
| **ExakTime → Arcoro Time** | Yes — mobile GPS punches; rugged JobClocks | **Per-jobsite fence**; can limit/block off-site punches; optional GeoTrakker continuous breadcrumbs; enter/leave alerts with GeoTrakker | Manual or automatic meal policies; early-end prevention; reminders; meal-break violation reporting | **Strongest native equipment model** — track equipment use/incidents; equipment hours can sync as **separate job-cost lines** (e.g. Trimble Spectrum) — closest analog to “independent asset hours linked to job productivity” | Jobsites / locations / cost codes; multi-site daily reports | Arcoro API portal + **OData warehouse** (time records, punches, equipment entities); nightly refresh noted for OData; payroll/job-cost connectors (Spectrum, Sage Intacct, etc.) |
| **Jobber** | Yes — clock in + visit/general timers | **Location timers** (Grow/Plus) — geofence around **client property** starts/stops visit timers (auto time, not classic punch-block geofence) | Break / drive / custom activity labels on timesheets | Vehicles via **integrations** (Force/FleetSharp fleet GPS; assignedVehicle on User in GraphQL) — assignment/live map, **not** first-class check-in/out productivity sessions in core Jobber | Property/client/job/visit model — strong for **properties**; less “store + property” T&A framing | **GraphQL API** — TimeSheetEntry (approved/payable), jobs, users; OAuth; QuickBooks sync for payroll; webhooks **uncertain** from docs skimmed |

### Legend / reading notes

- **Enforced** = punch blocked or job unavailable outside fence (project-relevant).
- **Alerts / flags** = punch allowed but marked or managers notified.
- No reviewed product fully matches the project’s designed rule: **vehicle sessions as their own entity, linked to worker + time entry, with payroll pulling hours and productivity separately**. Arcoro equipment hours and Connecteam layers/shift entries are the closest documented patterns.

---

## 2. Top systems worth modeling (recommendation)

Recommended focus set for product/UX and API design (ordered by fit to *this* project, not by general market popularity):

### 1. Connecteam — primary overall model

**Why:** Closest all-around match for deskless multi-site time clock + geofencing + payroll-facing API.

**Map to project requirements:**

| Project need | Connecteam feature to study |
| --- | --- |
| Mobile punch | Start/end shift on mobile Time Clock with job/resource selection |
| Geofencing (important) | Job-/branch-/standalone site fences; resource only available inside linked fence; GPS required; optional breadcrumbs |
| Lunch | Manual + automatic break policies with paid/unpaid |
| Locations (store/property) | Multiple Time Clocks / sites / jobs as location-like units |
| Payroll API | Timesheet totals endpoint + time_activity webhooks |
| Vehicle (partial) | Schedule layers + equipment shift entries — model *gaps* vs true independent sessions |

### 2. Arcoro Time (ExakTime) — primary vehicle/equipment productivity model

**Why:** Only system in the set with clear **equipment hours as separate costed lines** alongside labor hours — best analog for independent vehicle sessions linked to job productivity.

**Map to project:**

| Project need | Feature to study |
| --- | --- |
| Geofencing | Per-jobsite fence; limit clock-ins to site |
| Locations | Jobsites + cost codes + multi-site reports |
| Vehicle / productivity | Equipment tracking; equipment hours exported separately for job costing |
| Lunch | Configurable auto/manual meal policies |
| Payroll API | OData + construction payroll integrations (note latency of warehouse) |

### 3. Buddy Punch — geofence enforcement + clean API reference

**Why:** Clear **block-outside-fence** behavior, geofences tied to locations/job codes, and a modern public API with webhooks — strong blueprint for the project’s “clean payroll API.”

**Map to project:**

| Project need | Feature to study |
| --- | --- |
| Geofencing | Hard block + enter/exit alerts + blocked-punch reporting |
| Lunch | Break rules API + manual/automatic breaks |
| Locations | Locations + department codes + geofence-linked costing |
| Payroll API | Scoped keys, punches/breaks/geofences/webhooks |
| Vehicle | Explicitly **absent** — reinforces designing vehicle as a first-party entity |

### 4. Deputy — multi-location ops + meal compliance + dual geofence modes

**Why:** First-class Locations/Areas, per-location timesheet settings, and explicit choice between **block geofence** vs **far-away alerts** — useful for product decisions on enforce vs warn.

**Map to project:**

| Project need | Feature to study |
| --- | --- |
| Geofencing | Block 100 m–1 km per location/area; separate alert mode |
| Lunch | Meal/rest tracking and API mealbreak slots |
| Locations | Location-scoped settings and reporting |
| Payroll API | Timesheet supervise API + export/payroll connectors |
| Vehicle | Absent natively — same gap |

### 5. Paycor — baseline to beat (replacement reference)

**Why:** Named system being replaced; capture what users already expect (geo-validation, meal attestation, multi-site labor, payroll event stream) and where the project must go further (independent vehicle sessions, cleaner external payroll API for a *new* payroll system, store/property entity model).

**Also useful as secondary references (not top modeling targets):**

- **UKG** — richest geofence *modes* (GPS + Wi-Fi + QR Known Places) if designing advanced validation.
- **Jobber** — property-centric timers and vehicle *assignment* patterns for the “property” location type.
- **7shifts / Homebase / When I Work** — polished SMB mobile punch + location fence UX; weaker for vehicle/field equipment.

---

## 3. Sources

### Connecteam
- https://help.connecteam.com/en/articles/3310664-starting-guide-to-the-time-clock
- https://help.connecteam.com/en/articles/3597710-how-to-create-a-geofence
- https://help.connecteam.com/en/articles/6489778-time-clock-gps-location-tracking-geolocation
- https://help.connecteam.com/en/articles/3016187-how-to-set-up-breaks-paid-unpaid
- https://help.connecteam.com/en/articles/5134735-how-to-use-layers-in-the-job-schedule
- https://help.connecteam.com/en/articles/1441916-shift-entries
- https://developer.connecteam.com/docs/time-clock-overview
- https://developer.connecteam.com/docs/time-clock-timesheet
- https://developer.connecteam.com/docs/setting-up-webhook-via-api

### Paycor
- https://www.paycor.com/hcm-software/time-attendance-software/
- https://www.paycor.com/hcm-software/time-attendance-software/time-clocks/
- https://developers.paycor.com/explore?version=2
- https://developers.paycor.com/guides
- https://www.augustana.edu/files/2025-04/Paycor_Timekeeping_Supervisor_Guide.pdf (institutional manager guide; meal/exception UI)

### When I Work
- https://help.wheniwork.com/articles/restricting-where-users-can-clock-in-computer/
- https://help.wheniwork.com/articles/attendance-settings/
- https://wheniwork.apidocumentation.com/

### Deputy
- https://www.deputy.com/features/employee-time-clock
- https://help.deputy.com/hc/en-au/articles/4657686206095-Enable-Geofence-in-Deputy
- https://help.deputy.com/hc/en-au/articles/4690133801103-Setting-up-timesheet-alerts-for-when-your-team-member-clocks-far-away-from-your-work-location
- https://developer.deputy.com/docs/timesheet-management-calls
- https://developer.deputy.com/docs/timesheet

### Homebase
- https://www.joinhomebase.com/time-clock/mobile-gps-time-clock
- https://support.joinhomebase.com/s/article/Step-4-Choosing-a-Time-Clock
- https://www.joinhomebase.com/time-clock/break-management
- https://www.fibric.io/integrations/c/cn-homebase (third-party API surface summary; treat webhook absence as **uncertain** until confirmed on Homebase developer docs)

### UKG
- https://www.ukg.com/for-llms/working-smarter-cafe/go-guide-geofencing-ukg-pro-wfm
- https://developer.ukg.com/wfm/reference/gps-known-places
- https://www.ukg.com/sites/default/files/legacy/kronos/resources/pdf/en/UKG%20Dimensions%20Attestation%20Datasheet.pdf

### ADP
- https://www.adp.com/what-we-offer/time-and-attendance
- https://apps.adp.com/en-US/apps/406528/adp-workforce-now-next-generation-time-and-attendance/features
- https://f.hubspotusercontent00.net/hubfs/342754/SBS%20TLM/Administration%20Guide%20-%20Managing%20Mobile%20Geo%20Locations%20through%20ADP%20Time%20%26%20Attendance.pdf
- https://marketplace-cdn-iat.adp.com/dev-portal/pdf/Data_Collection_Entries_API_Guide_for_Workforce_Now_Tempus_PI

### TimeWorksPlus (SwipeClock)
- https://swipeclock.my.site.com/helptwp/s/article/Geofencing-Setup
- https://twpsupport.payrollservers.us/s/article/Location-GPS-Tracking
- https://www3.swipeclock.com/wp-content/uploads/2016/01/GettingStartedApi12-v_3.pdf

### 7shifts
- https://kb.7shifts.com/hc/en-us/articles/4417513712531-Geofencing-for-7punches
- https://developers.7shifts.com/docs/read-time-punch-data
- https://developers.7shifts.com/docs/create-time-punch-data
- https://developers.7shifts.com/docs/update-time-punch-data

### Buddy Punch
- https://buddypunch.com/time-clock-software/
- https://buddypunch.com/time-clock-software/features/
- https://buddypunch.com/location-tracking/
- https://api2.buddypunch.com/docs/v1
- https://api2.buddypunch.com/guides/data-model.md

### ClockShark
- https://help.clockshark.com/articles/help-guide/understanding-gps-requirements-in-clockshark
- https://www.clockshark.com/tour/geofence-time-tracking
- https://help.clockshark.com/articles/help-guide/using-alerts-notifications-and-reminders
- https://help.clockshark.com/articles/help-guide/adding-jobs-and-tasks-inside-web-dashboard
- https://fervorstudio.ca/news/clockshark-review-pricing-alternatives/ (third-party API availability check; treat as **uncertain**)

### ExakTime / Arcoro Time
- https://arcoro.com/exaktime
- https://arcoro.com/knowledge-center/article/gps-time-tracking-for-construction-crews-faq
- https://arcoro.com/integrations/trimble-spectrum
- https://arcoro.com/resources/come-back-to-exaktime
- https://usefulapi.io/exaktime/ (third-party connector description of OData entities; verify against Arcoro API portal for production use)

### Jobber
- https://help.getjobber.com/en/articles/timers-and-timesheets-in-the-jobber-app/
- https://www.getjobber.com/features/time-and-job-tracking-software/
- https://developer.getjobber.com/docs/
- https://help.getjobber.com/en/articles/jobber-and-force-fleet-tracking/

---

## Uncertainties / deliberately not guessed

- Paycor: precise “hard block vs soft validation” behavior for every mobile punch path.
- ClockShark: existence/quality of a public REST API; depth of native vehicle/equipment *sessions*.
- Homebase: official webhook support (not documented in the secondary API listing used).
- Connecteam / Jobber / others: none expose the project’s exact “vehicle session entity ↔ time entry ↔ payroll productivity” data model; recommendations treat equipment layers/hours and fleet integrations as **patterns**, not drop-in equivalents.
- Product packaging/pricing tiers change frequently; feature availability may be plan-gated (noted where docs said so, e.g. Homebase Essentials+, 7shifts plan upgrade, Jobber Grow/Plus location timers).
