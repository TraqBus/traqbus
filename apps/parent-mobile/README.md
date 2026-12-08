# Traqbus (Parent app, iOS + Android)

This app shows each child's bus on a live map, with an honest freshness state: Live, Signal
delayed, Waiting, or Completed. The age is shown on every update, and the source (crew phone or
bus GPS unit) is labelled. Push alerts for "Bus has started" and "Trip completed" open the
right trip directly, even from a cold start. Polling runs every 5 s while a trip is active,
every 30 s while it is scheduled, and never in the background.

## Run

Maps and push need a development build (they don't work in Expo Go):

- Android: `npm install && npx expo run:android`. Or run
  `npx eas-cli build -p android --profile development`.
- iOS: build with EAS (`--profile development`). This needs an Apple developer account for
  devices.
- Push tokens need an EAS project id. Run `npx eas-cli init` once; it writes
  `extra.eas.projectId` into the app config. Without it, the app runs normally and only skips
  push registration.

Settings:
- `EXPO_PUBLIC_API_URL` sets the API.
- `EXPO_PUBLIC_MAP_STYLE` sets the map style. The default is OpenFreeMap's dark style (OSM data,
  no key, no per-view fee). Swapping providers means changing this one setting.

## What to test on a real phone

1. Sign in, then start a trip from the Crew app. A "Bus has started" push should arrive within
   about 5 s. Tapping it opens that child's trip.
2. Keep the map open while the bus moves. The marker should glide, and the age should stay
   under 15 s.
3. Put the crew phone in airplane mode. Within 30 s the status should turn to "Signal delayed",
   and it should never show "Live" with an old point.
4. End the trip. "Trip completed" should arrive and the map should clear.
5. Background the app for 2 minutes and confirm there is no network traffic. Reopen it and it
   should refresh immediately.
6. Deny notifications and confirm the in-app notice.
7. Switch the user (dev fields). The old account's token should be removed (check
   `push_tokens`).
