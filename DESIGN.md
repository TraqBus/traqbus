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
typography:
  display: { fontFamily: "Anek Latin, Anek Devanagari", fontWeight: 500 }
  body: { fontFamily: "Mukta", fontWeight: 400 }
rounded: { control: "8px to 10px", panel: "12px to 14px" }
---

# Design system: Traqbus

## The idea
People open Traqbus with one question: where is the bus, or which bus needs me. The website and the office app answer it first, as one plain sentence in the largest type on the page. Everything else is support.

- Website: "Bus 7 is 6 minutes from Park Gate". The sentence fills the first screen and changes through one example morning.
- Office app: "Park Gate: bus location is not updating". The sentence is computed from the day's trips, and the trips that need someone are listed first.

Product owner's choices, 19 Dec 2026. They replace the inland letter look (stamps, PIN boxes, perforations, paper fold), which is retired.

## Colour is state
| State | Ground | Type |
|---|---|---|
| Live | cobalt #1d3f94 | #f5f7fc |
| Signal delayed, late | marigold #ffb000 | ink |
| Finished | pale #dfe5f0 | ink |
| Waiting | none, dashed outline | ink |

- On the website these colours appear only where they mean the state, plus cobalt on the closing section and as the bars over built, being built and next. Everything else is white.
- In the office app cobalt also marks the top bar, the open tab and the primary action. Red (#b8301f as text) is only for panic, a lost bus, errors, cancelled trips and destructive actions.
- Colour never carries a state alone: the words are always there, and marks differ in shape (filled dot, hollow dot, dash, outline).

## Type
- Anek for the sentence and headings, weight 500 on the website and 600 in the office app. Mukta for reading, 400 and 600. No heavier weights except the panic heading.
- The website sentence runs at 88% width, up to 13.6vw (17.5vw on phones). Hindi runs smaller with looser leading and no tracking.
- Sentence case. No uppercase labels, no text above headings, no full stop on headings, labels or buttons.
- Headings must say something only Traqbus would say.

## Layout
- Website: full width with one side gutter. Each section takes the shape of its content: coloured bands for states, large times for the morning, columns for who does what. No cards.
- Office app: neutral page (#f5f6f9), white panels, up to 1440px wide. Tables stay tables on wide screens and stack on phones.
- One primary action per view. Forms that are not the main job sit behind a button.
- 4px spacing steps. Touch targets of 44px on phones and touch screens, 36px or more with a mouse.

## Motion
Only when the state changes: the sentence, the ground and the bus on its line move together, with `cubic-bezier(0.22, 1, 0.36, 1)`. The morning plays once, can be paused, stops when a time is picked, and does not start with reduced motion. No scroll effects and no animation libraries.

## Honesty
- Show a live value with its age. The office sentence is judged by the clock of the last good read; if reading fails, it says when that was. A lost bus is a silent crew phone (ADR 0017) or a tracker trip whose units are all silent or removed. On any bus with a working tracker a lost location can still be missed (a silent phone, or a unit reporting without a position), so the board names those trips.
- Example data is labelled as example data. Screenshots are the real apps with test data, and say so.
- No invented customers, numbers or quotes. Do not resemble traqbus.com, which is a different company.

## Code
- `apps/website/app/globals.css`, `apps/website/app/components/Now.tsx`, `apps/website/app/components/Site.tsx`
- `apps/admin/src/admin.css`, `apps/admin/src/board-model.ts`
- The parent and crew web apps still use `packages/ui/theme.css` and have not been redesigned.
- Website screenshots live in `apps/website/public/screens`. Retake them when the office or parent screen changes.
