# 0012: Boarding and drop-off marks

Status: proposed 2026-12-09. Built in #115; approval pending the Head of Engineering.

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
  dropped, once per change. Absent is not pushed for now: an absent push, and an alert for a
  child who did not get off, need school policy (#149). Push copy names no child, and the time
  is in IST.
- **When.** Boarded and dropped need a started trip. Absent can be marked before the start. A
  completed trip accepts marks until the day after its service date (offline sync). A tap more
  than a minute in the future is refused.
- **Identity on the crew screen.** Roll number only. Traqbus stores no names, so the crew
  matches roll numbers against the school's list. QR cards come next and remove that step:
  the card carries the student id, and the API already takes `source: qr`.

## Consequences

- A wrong mark sends a push before the crew can undo it. The undo is recorded, but a push
  already sent is not recalled.
- Roll-number-only lists are slow for a large bus. QR scanning (a follow-up PR) is the fix.
