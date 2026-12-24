---
name: Traqbus
description: The bus status, said as one sentence.
colors:
  live: "#1d3f94"
  warn: "#ffb000"
  idle: "#dfe5f0"
  ink: "#101b3d"
  ink-2: "#46506b"
  rule: "#dfe2ea"
  paper: "#f5f6f9"
  sheet: "#ffffff"
  alarm: "#b8301f"
  bus: "#ffb81c"
typography:
  website: { fontFamily: "Schibsted Grotesk, Mukta (Devanagari), Geist Mono (meta)", fontWeight: 500 }
  office: { fontFamily: "Anek Latin, Anek Devanagari, Mukta", fontWeight: 500 }
rounded: { control: "8px to 10px", panel: "12px to 14px" }
---

# Design system: Traqbus

## The idea
People open Traqbus with one question: where is the bus, or which bus needs me. The website and the office app answer it first, as one plain sentence in the largest type on the page. Everything else is support.

- Website: "Bus 7 is 6 minutes from Park Gate". The sentence fills the first screen and changes through one example morning.
- Office app: "Park Gate: bus location is not updating". The sentence is computed from the day's trips, and the trips that need someone are listed first.

Product owner's choices, 19 Dec 2026. They replace the inland letter look (stamps, PIN boxes, perforations, paper fold), which is retired.

Website redo, 24 Dec 2026 (HoE: keep the direction, make it cleaner; say "phone or 2G GPS tracker", not AIS-140 or compliance; do not feature the lost signal). The website no longer uses state grounds: it is a white page drawn on a route, described under Website below. The office app keeps the state colours.

## Colour is state
| State | Ground | Type |
|---|---|---|
| Live | cobalt #1d3f94 | #f5f7fc |
| Signal delayed, late | marigold #ffb000 | ink |
| Finished | pale #dfe5f0 | ink |
| Waiting | none, dashed outline | ink |

- In the office app cobalt also marks the top bar, the open tab and the primary action. Red (#b8301f as text) is only for panic, a lost bus, errors, cancelled trips and destructive actions.
- Colour never carries a state alone: the words are always there, and marks differ in shape (filled dot, hollow dot, dash, outline).

## Website
- White page. Every section is a band with a hairline on top and its content between two vertical hairlines (max 1320px); where they cross sits a stop ring. The stop ring is the one repeated mark: the logo, the hero times as stops on a route line, the story times, the status headings.
- School bus yellow #ffb81c is the only strong colour: the current stop, the reading progress line under the nav, and the closing section ground. Ink #0d111a, two greys, hairlines #e5e7eb. A green dot only next to Live.
- Schibsted Grotesk 400 and 500, tight tracking on large sizes; Mukta for Devanagari; Geist Mono only for small meta (not on the Hindi page, it has no Devanagari).
- Hero: the status sentence, the street with Bus 7, then what Traqbus is with the route of times and one button. Story: the picture held on the left (sticky) while its four moments scroll on the right, with the parent's alert as a lock screen card; on phones each moment has its own picture. Then the two apps, the school rules as a hairline table, status, FAQ, the yellow close and a large pale wordmark.
- Motion (apps/website/app/components/Motion.tsx): Lenis smooth scroll, GSAP ScrollTrigger and SplitText. Headings rise line by line once, small blocks rise once, the hero sentence drifts up as you leave, the phone shot and the closing picture move slightly against the scroll. All of it is off with reduced motion; the story picture still follows the step in view. The page reads the same without script.

## Type (office app)
- Anek for the sentence and headings, weight 500 on the website and 600 in the office app. Mukta for reading, 400 and 600. No heavier weights except the panic heading.
- Sentence case. No uppercase labels, no text above headings, no full stop on headings, labels or buttons.
- Headings must say something only Traqbus would say.

## Layout
- Say each fact once, at the moment of the morning where it matters. If it is already on the page, do not add it to another section or the FAQ.
- Office app: neutral page (#f5f6f9), white panels, up to 1440px wide. Tables stay tables on wide screens and stack on phones.
- One primary action per view. Forms that are not the main job sit behind a button.
- 4px spacing steps. Touch targets of 44px on phones and touch screens, 36px or more with a mouse.

## The model world
The website's pictures are one model of the Park Gate route, built and rendered in `apps/website/art`: Bus 7, its driver and attendant, the children, the flats, the flyover and the school. Nothing is stock or bought.
- Traffic keeps left, so the bus door is on its left side. The bus is painted in English and Hindi, so one picture serves both pages.
- Details come from an ordinary school morning: ribboned plaits, black water tanks, washing on the balcony, the dog by the wheel. Add a detail only if someone would see it on that street.
- Faces are simple and friendly. No real child, school or crew is shown.
- A picture must agree with the words beside it: the bus is empty when everyone is at school.

## Motion
Office app, and the website hero: only when the state changes: the sentence and the ground change, and the bus drives to its next place while the view follows it. Going back to an earlier time cuts, because a bus does not reverse. The morning plays once, can be paused, stops when a time is picked, and does not start with reduced motion. Website scroll motion is described under Website.

## Honesty
- Show a live value with its age. The office sentence is judged by the clock of the last good read; if reading fails, it says when that was. A lost bus is a silent crew phone (ADR 0017) or a tracker trip whose units are all silent or removed. On any bus with a working tracker a lost location can still be missed (a silent phone, or a unit reporting without a position), so the board names those trips.
- Example data is labelled as example data. Screenshots are the real apps with test data, and say so.
- No invented customers, numbers or quotes. Do not resemble traqbus.com, which is a different company.

## Code
- `apps/website/art` (pictures; how to render them is at the top of `render.mjs`), `apps/website/app/globals.css`, `apps/website/app/components/Now.tsx`, `apps/website/app/components/Site.tsx`, `apps/website/app/components/Motion.tsx`
- `apps/admin/src/admin.css`, `apps/admin/src/board-model.ts`
- The parent and crew web apps still use `packages/ui/theme.css` and have not been redesigned.
- Website screenshots live in `apps/website/public/screens`. Retake them when the office or parent screen changes.
