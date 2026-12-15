# Commercial v1 · core-first release

**Direction.** Build a greenfield commercial product. The reported live Expo pilot at Banasthali Vidyapeeth informs field requirements. DPS Jaipur is a potential field pilot. The two human builders are the founder and one collaborator, supported by Codex and Claude. The target window is two weeks.

## Scope

| Surface | Required workflow |
|---|---|
| Parent · iOS and Android | School-mediated sign-in and linked children, today’s trip and stop, authorized bus view with explicit freshness and available/complete states. |
| Crew · Android | Sign in, open dated assignment and roster, start/end, share trip-scoped GPS, persist and replay offline fixes, and show tracking failure. iOS is a stretch gated at midpoint. |
| Admin · web | Set up school, role memberships, vehicles, staff and guardian links. Create routes and ordered stops, publish dated assignments and see active/stale/completed trips. |

The five business modules are deferred. Maintain their [future boundaries](../FUTURE_MODULES.md) and use explicit ownership and committed event contracts where needed. Define host extension points when the consumer is understood. Build the smallest core needed to prove the contracts.

## Sequence

1. Days 1–2: approve topology, client stack, and distribution route. Verify the team has signing/account access and a real iOS test device. Define contract, two-tenant fixtures, CI and UI prototypes.
2. Days 3–5: make the three panels carry one dated trip. Bring up signed/internal Parent builds for iOS and Android and Crew for Android early enough to catch device and distribution failures.
3. Days 6–9: verify offline replay, stale state, revocation and closure. Run the core journeys and calibrated initial load. Revisit Crew iOS at midpoint.
4. Days 10–14: run release checks and restore/rollback, resolve blockers and polish the three flows. Track actual distribution availability separately from build readiness. Invite DPS Jaipur to field validate when available.

## Release evidence

- Unit tests cover trip transitions, dedupe and freshness. Integration tests use a real test database and exercise tenant/relationship isolation, retry and revocation. E2E tests cross all three panels and run the Parent app on both target platforms.
- Real-phone checks cover screen lock, network loss and recovery, process restart, permission loss and tracking shutdown. Maintain synthetic fixtures and internal test procedures independent of a school pilot.
- Run k6 against isolated staging with agreed thresholds for bell-time load and reconnect bursts. Capture results against the [workload model](../SCALE.md).
- Rehearse deployment, restore and rollback. Verify privacy/access gates, signing/distribution, observable health, and owned support. Track review and distribution dependencies up front.

Status of each item: [release evidence ledger and go/no-go](release-evidence.md).

[First build contract](../TRIP_SLICE.md) · [Topology ballot](../decisions/0002-product-topology.md) · [Design workflow](../DESIGN.md)

## Panic alerts: what the pilot school must be told (ADR 0011)

Give this to the school in writing before the first trip, and get it acknowledged.

- A panic press on a fitted AIS-140 unit shows a red alert in the school office app, with a
  repeating alarm until someone presses Acknowledge. It appears only while the app is open in a
  browser. Traqbus does not send an SMS or a phone notification for it yet.
- Keep the school office app open on one computer, with sound on, during trip hours, in the
  front tab. Browsers slow down background tabs, which can delay the alert by up to a minute.
  If the app shows "The panic alarm sound is off", click "Turn on alarm sound".
- The alert does not show who to call yet (https://github.com/TraqBus/traqbus/issues/173). Keep a printed list of crew phone numbers
  next to that computer.
- When the school office presses Acknowledge, the trip's crew are alerted on their phone. Until
  then they are not told by Traqbus, so an adult at the school always sees a press first. If
  nobody in the office acknowledges, the crew are not alerted. "Silence alarm" stops the sound
  without telling the crew, for a press that may be about the crew. The crew alert is: a banner with a Call 112 button on the trip
  screen, and a notification when the screen is off. Allow Traqbus notifications when the trip
  starts. In silent or Do Not Disturb mode the phone may not vibrate.
- Parents are not told. The crew decides whether to escalate, to the transport in-charge or 112.
- Traqbus is not an emergency service. For a real emergency, call 112.
- Phone-only buses (no fitted unit) have no panic button in Traqbus yet.

Before go-live, verify the crew alert on a pilot crew phone (Android 13 or later). Start a trip,
lock the screen, and send a panic with scripts/ais140-sim.mjs. A notification must appear within
30 seconds. Try it with the phone moving and with it standing still, and with Do Not Disturb
both off and on. Record the results.

Before go-live, run a dry press at the pilot school during a morning trip without warning the
office, once with the app in front and once with it in a background tab. Time how long it takes
from the press to a call to the crew. If it takes more than 2 minutes, if nobody notices, or if the
background-tab alert takes more than 60 seconds to appear, SMS to dispatchers becomes the next
step, ahead of crew notification.

## Invitations: before printing slips (ADR 0014)

- Do not print parent slips until the parent app accepts codes and native sign-in works (#109).
  Codes expire 14 days after they are made, not after they are handed out.
- ADR 0014 question 1 (code only, code plus verified phone, or phone OTP with no code) may remove
  parent codes altogether. Decide it, after a trial with about 20 real invites, before a full print run.
- Trial first: give about 20 pilot parents a slip with a link to the parent web app (the web app
  accepts codes today; the native apps do not). Record how many get in and the refusal reasons
  the school office hears. That trial informs ADR 0014 questions 1 and 3.
- Crew codes are not affected by that decision. The native crew app signs in with an SMS or
  email code and then takes the crew invite code. Test this on a real phone against the staging
  Clerk instance before handing crew codes out (not yet done). Cheapest test, one Android dev
  build on a Clerk dev instance with email codes: sign in, claim a crew code, start a trip,
  lock the phone for 15 minutes, then count the fixes the server received. Then kill the app
  mid-trip and reopen it in airplane mode: the trip screen and End trip must stay.
- If that test gets zero fixes, fall back for the pilot to phones the school office signs in
  once at handover (email code to an office inbox, then the crew code), which needs no SMS.
- Set `INVITE_CODE_KEY` on the server first (staging.md). Changing it later cancels every
  unused code.
