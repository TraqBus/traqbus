# Decision index

| Decision | Status | Record |
|---|---|---|
| Starting architecture and stack | Approved | [ADR 0001](0001-stack-evaluation.md) |

Append each new decision here with its status. An accepted ADR records who approved it, when, and the evidence used. If a decision changes, link the superseding record in both directions. Pilot scope lives in the [release brief](../releases/sellable-pilot.md).

- [ADR 0002 · Product and repository topology](0002-product-topology.md) · council recommends, approval pending.
- [ADR 0003 · School onboarding and capacity](0003-tenant-onboarding.md) · approved product model; identity implementation open.
- [ADR 0004 · Documentation cadence](0004-doc-cadence.md) · approved; defer per-step record commits, keep ADRs, one review record per PR, issues/discussions for backlog.
- [ADR 0005 · Identity provider](0005-identity-provider.md) · approved; managed OIDC (Clerk), backend resolves membership; fixture shim in dev only.
- [ADR 0006 · Hosting and runtime](0006-hosting.md) · approved; long-lived Node process on Fly.io, Neon DB, non-owner runtime role.
- [ADR 0008 · Crew location capture scope](0008-crew-capture-scope.md) · council recommends, approval pending; web crew is foreground-only (wake lock + caveat), durable background capture deferred to the native shell.
- [ADR 0009 · Hardware location ingestion](0009-hardware-ingestion.md) · council recommends, approval pending; AIS-140/vendor devices push to a separate per-vehicle store with device-secret auth; each trip declares phone or device source.
- [ADR 0010 · Routes, stops, ETA and bus-near alerts](0010-routes-eta.md) · approved 2026-12-09; straight-line stop path with detour factor, guardian-chosen alert lead (default 10 min) or 800 m closing geofence.
- [ADR 0011 · Panic button response](0011-panic-response.md) · approved 2026-12-12; dispatchers and crew only, crew decides whether to escalate (no automatic timer for now), resolution.
- [ADR 0012 · Boarding and drop-off marks](0012-boarding.md) · approved 2026-12-12; crew-only append-only marks with offline queue, guardian push on change to boarded or dropped, absent not pushed yet.
- [ADR 0013 · Roster CSV import](0013-roster-import.md) · approved 2026-12-12; preview then all-or-nothing apply, matched by roll number, never deletes, guardian phones kept as contacts for invitations.
- [ADR 0014 · Invitations and first sign-in](0014-invitations.md) · proposed 2026-12-12; dispatcher invites parent (student + roster phone) or crew (name), one-time 14-day code handed over by the school, claim maps the login and grants access in one transaction. Open: bind parents to a verified phone.
- [ADR 0015 · Trip exceptions](0015-trip-exceptions.md) · proposed 2026-12-13; dispatcher cancels or swaps bus/crew on scheduled trips, dispatcher or crew reports an advisory delay (one push per 10 min), append-only audit, GPS never marks absent. Open: mid-trip swap, reasons to parents, clearing a delay.
- [ADR 0016 · State compliance](0016-state-compliance.md) · proposed 2026-12-13; per-bus compliance profile kept as revisions, monthly per-bus report (CSV and A4 print), VAHAN provider seam with manual default and no real provider, tamper-evident per-school trip audit hash chain. Open: VAHAN aggregator, panic forwarding to state backends, pilot-state rules.
- [ADR 0017 · HoE answers, 18 Dec 2026](0017-hoe-answers-2026-12-18.md) · approved 2026-12-18; answers the open questions of 0009 and 0012 to 0016: student names and class stored, parent bus-near Off, code plus OTP for parents (provisional), reason list to parents, dead crew phone alert, Redocly lint.
- [ADR 0018 · School operations](0018-school-operations.md) · built 2026-12-20 on the Head of Engineering's instruction to fill the gap with the market feature list; the choices inside it are proposed.
- [ADR 0019 · The remaining must-have features](0019-must-haves.md) · built 2026-12-20; temporary route changes, holidays, absences, scheduled messages, office roles and campuses, maintenance, more reports. The choices inside it are proposed.
- [ADR 0020 · Staging on Render's free plan](0020-render-staging.md) · 2026-12-20; Fly asks for a card, so staging moves to Render with Neon in Singapore. The pilot host is open.
