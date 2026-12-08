# Traqbus Crew (native, Android)

This is the driver and attendant app. It tracks in the background through an Android foreground
service, so tracking continues with the screen off. Fixes are queued in SQLite before upload, so
nothing is lost in a dead zone or when the app is killed. Retries are byte-identical.

## Run

Background location does not work in Expo Go. Use a development build:

- Local, with the Android SDK and a USB phone: `npm install && npx expo run:android`.
- Cloud, with no SDK: `npx eas-cli build -p android --profile development`. This needs an Expo
  account. Install the APK on the phone, then run `npx expo start`.

The API URL comes from `EXPO_PUBLIC_API_URL` (default `http://10.0.2.2:8080`, the Android
emulator's view of your laptop). Development builds use fixture identity, set at the top of the
screen. Release builds need the identity provider token (#93, #112).

## What to test on a real phone

1. Start a trip, lock the screen for 5 minutes, and confirm the parent app keeps updating.
2. Turn on airplane mode for 2 minutes and confirm "Waiting to upload" grows. Turn it off and
   confirm the queue drains and the parent sees the backfilled path.
3. Force-stop the app mid-trip and reopen it. The trip should resume, with no lost or duplicate
   sequences (check `location_fixes`).
4. Deny "Allow all the time" and confirm the banner, and that the tap opens Settings.
5. Try to end the trip while offline. It must refuse until the queue is empty, and tracking
   continues meanwhile.
6. Battery: note the drain over a 1-hour trip (target under 10%).
7. Reboot mid-trip, open the app, and confirm tracking restarts. Android does not restart it by
   itself after a reboot.
8. Expire or remove the sign-in mid-trip. The "sign in again" banner should show while the
   queue keeps growing.

Some phones (Xiaomi, Oppo, Vivo, Realme, Samsung) kill background services aggressively. On
those, set Battery to "No restrictions" for Traqbus Crew and allow autostart. Include this in
crew onboarding.

## Checks

`npm run typecheck`, `npm test`, and the CI Android export, which also proves the fixture adapter
is absent from the release bundle.
