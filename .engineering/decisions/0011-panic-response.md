# 0011: Panic button response

Status: proposed, awaiting Head of Engineering.

## Context

AIS-140 units have a panic button. The state backend receives the alert as the primary
server. Traqbus receives it on the secondary server. Today the gateway stores every panic
packet in `device_events`, once per unit and GPS time, and logs a live one at warn level. Nobody
is notified yet, and a log line is not a response. The state's control room response varies,
and we cannot assume it reaches the school. Panic buttons are also pressed by accident, often by
children.

## Decision needed

1. **Who is alerted.** Proposal: the school's dispatchers (admin app push plus an SMS fallback)
   and that trip's crew. Parents are not alerted by default: a false alarm reaching 40 parents
   is its own incident.
2. **Acknowledgement.** Proposal: a dispatcher must acknowledge within 2 minutes. If nobody does,
   it escalates to a second contact per school, the transport in-charge. Every step is recorded
   (#97 timeline).
3. **Resolution.** Proposal: acknowledged, then resolved as genuine, accidental or test, with a
   note. Parents are told only by a dispatcher's explicit action.
4. **Buffered panics** (a unit that was offline when pressed) are recorded and shown, but not
   escalated as live.
5. **Phone-only buses** (no hardware) get the same flow from an in-app crew SOS (not built).

## Consequences

This needs an incident record (#97), dispatcher push and SMS, and a per-school escalation
contact. SMS needs a provider (MSG91 or similar; DLT registration in India takes days). Until
this is approved and built, a panic reaches only the state backend and our logs. The pilot
schools must be told this plainly.
