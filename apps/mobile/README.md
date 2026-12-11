# Clock In mobile app (`apps/mobile`)

Expo (React Native + TypeScript) client for **iPhone**, **Android**, and **Windows PC** via the Expo **web** build (browser, same codebase).

Talks to the Node API in `services/api` using a typed client that follows `services/api/openapi.yaml` and the live route contracts.

## First slice (this PR)

- Worker login (`POST /auth/worker/login`) with persisted session
- Location selection (`GET /locations`)
- Punch in/out with geofence-aware GPS on phones; PC/web omits coords and sends `client: "pc"` (server location policy)
- Manual lunch start/end, plus polling/display of server-driven auto lunch notifications
- Vehicle check-in/out linked to the open time entry
- GPS breadcrumbs only when device GPS exists **and** `GET /workers/:id/settings` reports breadcrumbs enabled for the location
- On-screen status for current time entry, lunch, and vehicle

**Not in this slice:** client visits and labor-rule screens (API endpoints do not exist yet).

## Prerequisites

- Node 20+ (22 works)
- Running API from `services/api` (default `http://localhost:3000`)
- For device GPS testing: Expo Go on a physical phone, or a simulator with location set
- For Windows PC: any modern browser via `npm run web`

## Configure API URL

```bash
cd apps/mobile
cp .env.example .env
# edit EXPO_PUBLIC_API_URL if the API is not on localhost:3000
```

`EXPO_PUBLIC_API_URL` is read at bundler start. Restart Expo after changing it.

On a physical phone, `localhost` points at the phone — use your computer’s LAN IP, e.g. `http://192.168.1.20:3000`, and ensure the API CORS origins allow the Expo origin (see `services/api` `CORS_ORIGINS`).

## Install & run

```bash
cd apps/mobile
npm install
npm start
```

Then:

| Platform | Command / flow |
| --- | --- |
| **iOS** | `npm run ios` (macOS + Xcode / Simulator), or scan the QR code with Camera → Expo Go |
| **Android** | `npm run android` (emulator) or Expo Go on a device |
| **Web / Windows PC** | `npm run web` — opens the browser build (no GPS; punches use server policy) |

Useful scripts:

```bash
npm run typecheck
npm test
```

## Auth & flows

1. Create a worker and password via the API (admin), assign them to a location.
2. Sign in with that email/password in the app.
3. Select a location → **Punch in**.
4. **Start lunch** / **End lunch** (or wait for auto lunch notifications from the server).
5. Optionally enter a vehicle ID → **Check in** / **Check out** (linked to the open time entry when possible).

## Project layout

```
src/
  api/          Typed HTTP client + types
  app/          Expo Router screens (login + home status)
  auth/         Session storage + AuthProvider
  components/   Status, location picker, buttons
  config/       API URL env
  hooks/        GPS, breadcrumbs, notification polling
  utils/        Platform (mobile vs PC) helpers
```

## Notes

- Geofencing is enforced **server-side** (PostGIS). The phone supplies coordinates; the PC browser does not.
- Breadcrumb capture is skipped entirely on web and when the effective worker/location setting is off.
- Expo Router lives under `src/app/` per Expo guidance for this SDK.
