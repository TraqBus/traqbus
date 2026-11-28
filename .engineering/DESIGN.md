# Traqbus design workflow

The frontend/UX specialist owns research and critique. For each phase, collect 2–3 primary references for the interaction, give each a one-line applicability note, and save the source links beside the draft. Derive original screens around Traqbus jobs and use shared typography, color, spacing, accessibility and status language. Use semantic text and icons alongside color. Involve the first-principles specialist in consequential design ballots.

| Surface | First prototype and what to observe |
|---|---|
| Parent | Today screen with child, stop, trip status and location age. Observe whether a guardian knows when to leave when the bus goes stale. A basic map supports that action. |
| Crew | Assignment, start and end, visible tracking and recovery state. Observe whether crew can start safely while parked and tell when the phone needs help. |
| Admin | Publish dated assignment, see fleet freshness and find an exception. Observe an operator using the keyboard to locate and resolve it. |

Build clickable flows for fresh, offline/stale, denied, recovered and completed states. Test with synthetic scenarios. Check VoiceOver, TalkBack, text scaling, contrast and admin keyboard navigation. DPS Jaipur is a potential field validation partner. Internal synthetic and real-device tests are release requirements on their own.

References: [Apple accessibility guidelines](https://developer.apple.com/design/human-interface-guidelines/accessibility), [W3C ARIA practices](https://www.w3.org/WAI/ARIA/apg/), [GOV.UK moderated usability testing](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing), [Uber driver map architecture](https://www.uber.com/pt/en/blog/building-a-scalable-and-reliable-map-interface-for-drivers/).

For the first reference board, study how [Transit shows the last vehicle update](https://help.transitapp.com/article/445-how-to-track-departures-on-your-transit-line) and how [Apple communicates action outcomes](https://developer.apple.com/design/human-interface-guidelines/feedback). Record the applicable interaction and build an original Traqbus design.
