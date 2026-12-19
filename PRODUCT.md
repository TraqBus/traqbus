# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **School buyers (primary audience of the marketing site):** owners, principals and transport heads of private schools in India (pilot states Delhi, Haryana, Odisha). They decide whether to run a pilot and book a demo.
- **School office staff (dispatchers):** use the office app daily to publish trips, manage routes, students, buses, invites, panic alerts and compliance.
- **Parents:** follow their child's bus on the native parent app (Android and iPhone); a smaller section of the site points them to the app.
- **Crew (driver and attendant):** run trips from the native crew app.

## Product Purpose

Live school bus tracking for Indian schools that parents can trust: where the bus is, when it reaches their stop, when their child got on and off, in English or Hindi. Success: a pilot school runs real school days on Traqbus and parents rely on it.

## Positioning

Honest tracking. Every update shows its age; a bus in a dead zone says "Signal delayed" instead of a frozen dot. Small safety rules (60 second undo before parents hear of a boarding tap, a nobody-left-on-board check, cards that only work on their own bus, alerts without personal details). Works from a crew phone or an AIS-140 tracker. Compliance evidence per bus with a tamper-evident audit log.

## Operating Context

School office on a desktop browser during school hours; parents on low to mid-range Android phones, often on patchy mobile data; crew on a phone in a moving bus. Hindi and English throughout.

## Capabilities and Constraints

- Built and tested locally, not yet deployed (no live customers). Pilot is the next step.
- Apps: Next.js marketing site (apps/website), Vite React office app (apps/admin), React web parent and crew apps, Expo native parent and crew apps.
- Every public claim must be true of the product today; unbuilt items appear only in the "what is built" status board with an honest status.
- Name conflict: traqbus.com is a different company (Arabic, Jordan market). Our site must not copy or resemble it.

## Brand Commitments

- Name: Traqbus. No logo yet. Colours, type and the status sentence are in DESIGN.md.
- Voice: plain, honest, specific. No emoji, no em dashes, no hype claims. English and Hindi, field-for-field (Hindi drafts pending native review).

## Evidence on Hand

- Real product copy and features in apps/website/app/content.ts.
- No customers, testimonials, logos, press, pricing or metrics. Do not invent any.
- No product photography. The site shows real screenshots of our apps with test data, labelled as such.

## Product Principles

1. Never show something as live that is not.
2. Safety rules over convenience.
3. Every parent and crew member in their own language.
4. Claims match the shipped product.

## Accessibility & Inclusion

WCAG 2.2 AA. Respect reduced motion. Works on low-end Android and slow connections; Devanagari must render well.
