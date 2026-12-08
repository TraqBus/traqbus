# Learning log

These are raw notes for later posts and streams. Each entry covers what we hit, why it matters, and the content angle.

## AIS-140 devices and the TCP gateway
India's AIS-140 trackers (VLTDs, required under CMVR Rule 125H) do not speak HTTPS. They open a
raw TCP connection to a configured IP:port and send text packets: login, location (IMEI,
lat/lon, speed, GPS time), health and emergency (panic). Most can report to a second server
alongside the state backend. Our gateway listens, parses packets, matches the IMEI to a
registered device, and writes into the same store as everything else.
*Angle:* "Talking to government-mandated bus trackers: building a TCP gateway in Node."

## At-least-once ingest and the lost-ACK wedge
The crew app retried a failed send by reusing the sequence number with a new coordinate. If the
server had stored the first one and only the response was lost, every retry looked like a
conflict (same sequence, different body), and the trip wedged forever. The fix is to latch the
exact payload and resend it byte-identical. Idempotency only works if retries are identical.
*Angle:* "The one-line retry bug that could freeze a school bus on a parent's screen."

## One declared location source per trip
A phone and a hardware tracker should never silently compete for "where is the bus". Each trip
declares phone or device. Silent failover would hide which data a compliance claim rests on.
*Angle:* "Why we refused automatic GPS failover."

## Freshness honesty
Show the age, never a stale point as live. Phone fixes use server receive age. Device positions
use the larger of receive age and capture age (GPS clocks are trustworthy), so a buffered
upload is never "fresh". Readings from the future are rejected, or one bad clock pins a frozen
"live" bus.
*Angle:* "Lying maps: freshness design for tracking apps."

## Dev-only auth that physically cannot ship
Fixture login headers sit behind `import.meta.env.DEV`. Vite replaces that with a constant and
tree-shakes the branch, so a grep of the production bundle finds zero occurrences. The server
also refuses fixture auth when NODE_ENV=production. That makes two independent fences.
*Angle:* "Build-time dead code elimination as a security control."

## Provider-agnostic OIDC
The API verifies any OIDC JWT: issuer, JWKS, RS256 pin, and audience or `azp`. Clerk's default
token has no `aud`, so we check `azp`. Role and school come from our database, never from the
token. Swapping identity providers is configuration, as long as our user ids are not the
provider's ids (see the identity-mapping issue).
*Angle:* "Don't let your auth vendor own your user ids."

## Measure first
- One laptop running the API and the load generator sustained 200 device writes/s (p95 18 ms)
  and 1,300 parent reads/s (p95 14 ms) with zero errors.
- A Postgres collation flake (`stu-off` sorted before `stu3`) was fixed with `COLLATE "C"`.
*Angle:* "Load testing a school-bus backend before the first school."

## The web cannot track a bus with the screen off
Browsers suspend `watchPosition` when the screen locks. A wake lock helps, but durable
background tracking needs a native app, which is why native ships in the pilot.
*Angle:* "What mobile web can and can't do for live tracking."
