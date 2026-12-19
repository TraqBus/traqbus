---
name: Traqbus
description: Live school bus tracking that says how old every update is.
colors:
  ground: "#1d3f94"
  ground-ink: "#f2f5fb"
  ground-ink-2: "#d4ddf0"
  paper: "#eef2f9"
  card: "#ffffff"
  ink: "#101b3d"
  ink-2: "#2a3a63"
  crease: "#9db0d6"
  stamp: "#e0402f"
  stamp-text: "#b8301f"
  mark: "#ffb000"
typography:
  display:
    fontFamily: "Anek Latin, Anek Devanagari, Noto Sans Devanagari, sans-serif"
    fontSize: "clamp(2.8rem, 5vw, 5.4rem)"
    fontWeight: 800
    lineHeight: 0.98
    letterSpacing: "-0.025em"
    fontVariation: "'wdth' 85"
  headline:
    fontFamily: "Anek Latin, Anek Devanagari, Noto Sans Devanagari, sans-serif"
    fontSize: "clamp(2.2rem, 4.6vw, 4.2rem)"
    fontWeight: 800
    lineHeight: 0.98
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 85"
  title:
    fontFamily: "Anek Latin, Anek Devanagari, Noto Sans Devanagari, sans-serif"
    fontSize: "1.4rem"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 85"
  body:
    fontFamily: "Mukta, Noto Sans Devanagari, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Anek Latin, Anek Devanagari, Noto Sans Devanagari, sans-serif"
    fontSize: "0.98rem"
    fontWeight: 800
    lineHeight: 1.1
  hand:
    fontFamily: "Kalam, Noto Sans Devanagari, cursive"
    fontSize: "1.35rem"
    fontWeight: 400
    lineHeight: 1.3
rounded:
  none: "0px"
  phone: "38px"
spacing:
  gutter: "clamp(24px, 5vw, 72px)"
  column-gap: "clamp(16px, 2vw, 28px)"
  section: "clamp(64px, 7vw, 112px)"
  container: "1360px"
components:
  reglabel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.stamp-text}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0.45rem 0.8rem 0.4rem"
  franking:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "4px 12px 4px 6px"
  pin-box:
    backgroundColor: "{colors.mark}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    width: "1.55em"
    height: "1.8em"
  buscard:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "16px 18px 18px"
  slip:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "14px 18px"
---

# Design System: Traqbus

## Overview
**Creative North Star: "The Inland Letter"**

Traqbus is an opened India Post inland letter. Inland blue carries whole regions as the ground, pale air-mail paper holds the reading panels, ink navy sets the type, and every update is postmarked with the minute it was sent. The postmark is the product claim made visible: a parent always knows how old what they see is.

The postal kit is the whole component vocabulary: round date postmarks, the rectangular registered-post label, franking strips, PIN boxes, fold creases and perforation rows. A route line in marigold runs through the page gutters and seams as the divider. Nothing is a generic SaaS card, gradient or phone-mockup-with-a-dot.

The system rejects the category default (a map dot that never admits it is stale) and the look of traqbus.com, a different company.

**Key Characteristics:**
- Two grounds only: blue ground and paper bands, alternating by section.
- Square corners everywhere except the rebuilt phone.
- Vermilion is ink for stamps and the one primary action, nothing else.
- Narrow, heavy Anek headlines; Mukta for reading; Kalam once, for the salutation.
- English and Hindi field for field; Devanagari is a first-class script.

## Colors
A cool postal palette: cobalt and pale blue paper, navy ink, with two small hot accents that each have exactly one job.

### Primary
- **Inland Blue** (#1d3f94): the ground. Whole sections, the nav, the page behind the letter. Type on it is Ground Ink (#f2f5fb) or Ground Ink 2 (#d4ddf0) for secondary text.

### Secondary
- **Cancellation Vermilion** (#e0402f): the registered-post label border and R block, and the demo stamp, only. Never a trip state: alarms in the office app are the one other use.
- **Vermilion Text** (#b8301f): the same red darkened for AA on paper; the label text.

### Tertiary
- **Marigold** (#ffb000): the route line, route stops, PIN boxes and the nav hover underline. Never body text, never a fill behind words.

### Neutral
- **Air-mail Paper** (#eef2f9): reading panels and paper sections, always with the faint grain texture.
- **Card White** (#ffffff): app UI rebuilt inside the paper (bus card, slips, phone sheet, push).
- **Ink Navy** (#101b3d): type on paper, card borders, the footer ground.
- **Ink 2** (#2a3a63): secondary type on paper.
- **Crease** (#9db0d6): fold creases, perforation rows, dashed rules.

### Named Rules
**The One Job Rule.** Vermilion marks the main action and alarms; marigold marks place. If a red or yellow element is neither, it is wrong.

**The Two Grounds Rule.** A surface is either blue ground or paper. No third tint, no gradient bands.

## Typography
**Display Font:** Anek (Latin and Devanagari cuts, width axis at 85%), heavy and narrow, like letterpress on a postal form.
**Body Font:** Mukta 400 and 600, with Noto Sans Devanagari fallback; reads well on low-end Android in both scripts.
**Hand Font:** Kalam 400, only for the "To, the principal..." salutation on the letter and envelope.

### Hierarchy
- **Display** (800, clamp(2.8rem, 5vw, 5.4rem), 0.98, -0.025em): the hero headline only. In Hindi it drops to clamp(2.2rem, 3.4vw, 3.6rem) at line-height 1.12.
- **Headline** (800, clamp(2.2rem, 4.6vw, 4.2rem), 0.98, -0.02em, max 22ch): section h2.
- **Title** (800, 1.4rem to 2.3rem, 1.1): h3, bus number, story step titles.
- **Body** (400, 1.0625rem, 1.6, 44 to 64ch): reading text; section lede at 1.1rem.
- **Label** (800, 0.95 to 1.15rem): franking, registered-post label, PIN, postmark ring text (uppercase, 0.08em tracking in English).
- **Hand** (Kalam 400, 1.35rem, 1.3): salutation only.

**The One Hand Rule.** Kalam appears once per letter, as the salutation. It never sets headings, buttons or data.

**The Devanagari Rule.** Hindi headings get looser leading (1.12 to 1.15) and smaller display sizes; never force Latin tracking onto Devanagari.

## Layout
A 12-column grid (column gap clamp(16px, 2vw, 28px)) inside a 1360px container with gutters of clamp(24px, 5vw, 72px). Section heads put the PIN in columns 1 to 3 and the heading and lede in columns 4 to 12; below 860px both span full width. Sections pad clamp(64px, 7vw, 112px) vertically and alternate blue ground and paper. The hero letter sits in a 1600px frame, address panel one third and inner panel two thirds, stacking below 1000px. Breakpoints in use: 1100px (nav links hide), 1000px, 860px, 760px, 520px.

## Elevation & Depth
Paper lifted off the blue by soft, ink-tinted drop shadows; nothing glows and nothing floats. Depth comes from paper on ground, creases and perforations, not from layers of cards.

**Shadow Vocabulary**
- Paper: `0 1px 0 color-mix(in srgb, var(--ink) 10%, transparent), 0 26px 50px -30px color-mix(in srgb, var(--ink) 60%, transparent)` on sheets, panels, slips.
- Letter and envelope: `0 40px 80px -40px rgba(0,0,0,.55)` and `0 30px 60px -30px rgba(0,0,0,.5)`.
- Card: `0 18px 30px -18px color-mix(in srgb, var(--ink) 60%, transparent)` on the bus card.
- Label: `0 10px 22px -14px color-mix(in srgb, var(--ink) 70%, transparent)`, deepening on hover.

**The Paper Not Plastic Rule.** Shadows are long, soft and ink-tinted, always below. No hard offset shadows, no inner glows.

## Shapes
Square corners (0px) on every panel, card, label, PIN box and input. The one exception is the rebuilt phone (38px radius, 10px ink frame) and its sheet handle. Borders are 1.5px solid ink on app cards, 1.5px dashed crease for rules and inner letter frames, 2px vermilion on the registered-post label. Perforation rows are radial-gradient dots (1.5px on an 11px by 6px tile); the hero sheet's top edge is punched through to the blue. Small rotations (about -1deg to 6deg on slips and stamps, up to -15deg on crossing postmarks) give the hand-stamped feel.

## Components
**Postmark (signature).** A round SVG date stamp, in the colour of its state, with ring text, a middle age line, optional foot and cancellation waves, roughened by an SVG ink filter and multiplied onto paper. Its ink states carry freshness:
- live: Inland Blue, solid double ring and waves.
- warn (signal delayed): #7a4300 broken ring on #fff3d6, dashed waves.
- idle (completed or stale): Ink 2, faded to 0.78 opacity.
- wait (waiting, not started): #4a5a80 dotted ring, no waves.

**Registered-post label (primary action).** Paper ground, 2px vermilion border, a vermilion R block with paper letter, label text in Vermilion Text, barcode bars and a small code line. Sizes small (nav), default, big (close). Hover lifts 2px and tilts -0.6deg. Used once per view for "Book a demo".

**Franking strip (secondary action).** Transparent, 1.5px currentColor border, wave glyph drawn in SVG plus label text; hover adds an 8% ink tint. Used for the language switch and secondary links, on blue or paper.

**PIN.** Six marigold boxes with ink border and ink digits, preceded by a small "PIN" label. Addresses each section beside its heading.

**Bus card.** Card white, 1.5px ink border, Anek bus number, a state word in its state colour, and its age. The app UI the product really ships, rebuilt faithfully.

**Slip.** Card white with ink border and a framed language code, used for English and Hindi notification samples.

**Navigation.** Fixed blue bar, 68px tall, perforation row on its lower edge. Links are 700 weight with a marigold underline that grows on hover.

**Text link.** Bold with a 2px crease underline that turns ink on hover.

**Focus.** 3px marigold outline, 3px offset; ground ink on blue sections, paper in the footer.

## Applying the world to Operate surfaces
The school office app (apps/admin) is the same letter opened at a desk. It uses the same tokens and type with no changes: paper panels on a blue frame, ink navy type, Anek for headings and bus numbers, Mukta for tables and forms, square corners, dashed crease rules between rows. Kalam does not appear.

It is calm. No scroll motion, no Lenis, no route that draws as you scroll, no stamps landing. State changes happen in place with at most a short fade.

The postmark states are reused at small size as the freshness marker on every bus, trip and device row: live solid ring, delayed broken ring, stale faded, waiting dotted. The age text always sits beside the mark. Vermilion stays for alarms and for the one primary action on a screen; destructive and panic states take their own clearly worded treatment and never borrow the postmark as decoration. Marigold stays for route lines and stops. The focus ring is Inland Blue on paper and Ground Ink on blue.

## Do's and Don'ts
### Do:
- **Do** alternate Inland Blue (#1d3f94) ground and Air-mail Paper (#eef2f9) sections, with grain on paper.
- **Do** show every live value with its age, drawn as a postmark in the right ink state.
- **Do** use the registered-post label for the single primary action and franking strips for the rest.
- **Do** set headings in Anek 800 at 85% width and reading text in Mukta 400.
- **Do** divide with perforation rows, crease lines and the marigold route, not boxes.
- **Do** respect reduced motion: letter already open, route drawn, stamps set.

### Don't:
- **Don't** use vermilion (#e0402f) for anything but the demo label, its stamp and alarms, or marigold (#ffb000) for anything but route and PIN.
- **Don't** show a live state that is not live; a stale bus fades or breaks its ring, it never keeps a solid mark.
- **Don't** round corners, add gradients, glows or hard offset shadows.
- **Don't** use Kalam outside the salutation.
- **Don't** add eyebrow kickers above headings; sections are addressed by their PIN.
- **Don't** resemble traqbus.com, and don't invent customers, logos, metrics or testimonials.
