---
version: 1
slug: "apps-website"
primary_target: "apps/website"
related_targets: []
---

# Surface brief: marketing website

Scope: apps/website (Next.js, English at / and Hindi at /hi/). Mode: Persuade. Audience: Indian private school owners, principals, transport heads first; a smaller section points parents to the app. Job: understand Traqbus, believe it is honest and careful, book a demo. Proof: real product behaviour from apps/website/app/content.ts (freshness states, 60 s undo, nobody-left-on-board check, cards only on their bus, alerts without personal details, phone or AIS-140, English and Hindi, compliance record and audit log). No customers, prices, metrics or testimonials exist; invent none. Constraints: every claim true today; Hindi mirrors English field for field; WCAG 2.2 AA; reduced motion; fast on low-end Android. traqbus.com is another company: do not resemble it.

## Direction contract

THESIS: Traqbus owns honest time. Every update is postmarked with the minute it was sent, so a parent always knows how old what they see is. It refuses the category default: a phone mockup with a map dot that never admits it is stale.

OWN-WORLD: India Post inland letter. Inland-letter blue carries whole regions as the ground; pale air-mail paper for reading panels; cancellation red only in the primary label and its stamp, state postmarks in their state colour; ink navy for type; marigold only for the PIN and route marks. Fold creases and perforation rows are the dividers. Components are round date postmarks, rectangular registered-post labels, franking strips and address blocks. Bilingual franking type throughout.

STORY: The visitor sees a live bus card stamped with its age, learns the four honest states, the safety rules and the two languages, sees phone or tracker and the compliance record, and books a demo through the registered-post label. Parents get a short "for parents" section with the app.

FIRST VIEWPORT: An opened inland letter fills the viewport on the blue ground. The address block, top left, holds the headline "Every school bus, live. Honestly." and the lede. The letter's inner panel, right two thirds, shows a route line with a moving bus and a bus card; postmarks stamp across it in sequence (Live, updated 4s ago; Signal delayed, 41s; Trip completed). "Book a demo" is the registered-post label at the panel's top right and in the nav. The Hindi switch is a franking strip.

FORM: Candidate 7 of 7 in the grounded list (India Post inland letter). seed:8ec5faf1839f1455. Raises: freshness drawn in stamp ink (solid live, broken ring delayed, faded half-strike stale) from the emission rail; one strict postal grid with PIN-addressed sections from teletext; one route line generating every divider from the parametric identity; crossing postmarks as a real joint state from the silk canopy.

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

Signature interaction: on load the letter unfolds along its creases (three.js paper fold in the hero, CSS fallback), then the route line draws as the visitor scrolls (GSAP ScrollTrigger with Lenis smooth scroll) and each section's postmark stamps when it arrives. Reduced motion: letter already open, stamps already set.
