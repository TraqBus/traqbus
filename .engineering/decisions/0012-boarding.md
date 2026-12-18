# 0012: Boarding and drop-off marks

Status: approved 2026-12-12 by the Head of Engineering (60 second hold kept). Built in #115. Student names and class: superseded by [ADR 0017](0017-hoe-answers-2026-12-18.md).

Related request at approval: the bus-near alert should reach parents about 10 to 15 minutes before
the bus reaches their stop, and parents should be able to choose it by distance from the stop as
well as by time. Lead times of 5 to 30 minutes are already a parent choice (ADR 0010); the
distance option is tracked separately.

## Context

Parents most want to know that their child got on the bus and got off at the stop. Competitors
offer manual or QR boarding (ROADMAP.md). Face and RFID come later and must fit the same model.

## Decision

- **Who marks.** Only the trip's assigned crew. Dispatchers and the crew read the list.
  Guardians see only their own child's latest mark, in the trip snapshot.
- **Append-only events.** `attendance_events` keeps boarded, dropped, absent and cleared marks.
  `cleared` undoes the last mark. A student's state is their latest mark by tap time
  (`recorded_at`). A correction never rewrites the record of who marked what and when.
- **Offline first.** Each tap gets a client UUID. The phone keeps unsent marks (SQLite on
  native, memory on the web console) and sends them in order every 5 s. A resend is stored
  once. A tap older than the latest mark does not change the state, so a late offline sync
  cannot undo a newer mark.
- **Notifications.** A guardian is pushed when their child's state *changes* to boarded or
  dropped, once per change. The push is held for 60 s and sent only if the child's latest mark
  still matches, so a wrong tap undone within a minute never reaches the parent. Absent is not pushed for now: an absent push, and an alert for a
  child who did not get off, need school policy (#149). Push copy names no child, and the time
  is in IST.
- **When.** Boarded and dropped need a started trip. Absent can be marked before the start. A
  completed trip accepts marks until the day after its service date (offline sync). A tap time
  ahead of the server clock is capped to it, so a fast phone clock does not lose marks. Order is
  by device clock, so one crew member marking from two devices with skewed clocks can reorder
  their marks; the pilot uses one device per trip.
- **Identity on the crew screen.** Roll number only. Traqbus stores no names, so the crew
  matches roll numbers against the school's list, or scans a QR card.
- **QR cards.** The admin app prints a card per student: roll number and a QR holding
  `TQB1:<studentId>` (opaque id, no name, no school). The crew phone scans it in an explicit mode:
  GETTING ON (green, one buzz) marks boarded, GETTING OFF (blue, two buzzes) marks dropped off.
  A card shown twice at the door says "already on the bus" and changes nothing; in drop-off mode
  a child never marked on board is flagged, not dropped. The roll number is shown large so the
  crew can check the card matches the child. Card tokens instead of student ids: #160.
- **End-of-trip check.** Ending a trip lists every roll still marked on the bus and asks the crew
  to check the seats. A swapped card at drop-off leaves the child who really got off marked on
  board, so a swap shows up here. Revisit sibling cards if the pilot ends trips with children
  still marked on board, or sees QR drop-offs undone. A card for a student not on this
  trip shows "not on this bus" and marks nothing. The same card is ignored for 4 s (many camera
  frames). A copied or forged card can only mark a student who is already on that crew's trip,
  by that crew, so it gives no access. A copied card can still mark an absent child boarded;
  revocable random card tokens are #160 (HoE decision). The web crew console has no scanner (it is the fallback; mark by roll number).

## Consequences

- Boarding pushes arrive about a minute after the tap. Accuracy beats speed here: a false
  "boarded" hides a missing child. A wrong mark undone after the hold is not recalled.
- Undo sits under the student's status, away from the main action, to cut wrong taps.
- An undo and re-mark outside the hold sends a second push for the same state. That is rare and
  honest (each is a real change).
- Revisit if a pilot conductor's wrong-tap rate exceeds 1 in 100 marks.
- Roll-number-only lists are slow for a large bus. QR scanning (a follow-up PR) is the fix.
