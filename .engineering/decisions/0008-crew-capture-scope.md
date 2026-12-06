# ADR 0008 · Crew location capture scope

**Status** Council recommends; approval pending (Head of Engineering).

## Context

The Crew console (PR #89) captures GPS with the browser `navigator.geolocation.watchPosition`.
Per the W3C Geolocation spec, browsers deliver positions only to a visible document, and
iOS Safari / Android Chrome suspend the watch within ~30-60s of a locked screen or backgrounded
tab. A service worker cannot hold a watch. This is a platform limit, not a defect.

## Decision

The **web** Crew console is scoped as **foreground-only** capture for the pilot slice:

- It acquires a Screen Wake Lock on start (best-effort; re-acquired on `visibilitychange`) and
  shows the driver an explicit caveat: keep the screen on and the app open.
- It does not attempt background capture and does not buffer across dead-zones beyond the
  in-flight latch (a failed send is retried byte-identically on the next position; see
  `apps/crew/src/capture.ts`).

**Durable background capture is deferred to the native shell** (Expo Location / Core Location
background), tracked for the device phase. The native app reuses the same server contract
(`/start`, `/fixes`, `/end`) and the same Clerk bearer, so nothing in this web slice is throwaway.

## Consequences

- The web console is a valid pilot capture surface for an attended driver phone, and a complete
  proof of the ingest contract, but it is **not** the shipping always-on driver app.
- A parent sees "fresh" only while the driver's screen is awake; freshness decays server-side
  (receive-age) once capture stops, which the Guardian view already surfaces honestly.

## Reference

[W3C Geolocation API](https://www.w3.org/TR/geolocation/) ·
[MDN Using the Geolocation API](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API/Using_the_Geolocation_API) ·
[Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API)
