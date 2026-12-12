# ADR 0014 · Invitations and first sign-in

**Status** Proposed 2026-12-12. Follows the approved [ADR 0003](0003-tenant-onboarding.md) (expiring, single-use invitations, school-scoped, no account merging on phone or email) and [ADR 0005](0005-identity-provider.md) (backend maps issuer and subject to our own user id). The API is built (#134); the open questions below are for the Head of Engineering.

## Problem

Parents and crew cannot get into Traqbus. The roster import stores guardian phones ([ADR 0013](0013-roster-import.md)), and the API maps a login to a user only if an `identities` row exists, which nothing creates. An unmapped login is refused, by design: no auto-provisioning.

## Decision (built)

- A dispatcher creates an invitation:
  - **Parent:** for one student and one guardian phone that the roster holds for that student. A new invite for the same student and phone cancels the pending one, so "resend" is just "invite again".
  - **Crew:** by name. The name becomes the member's display name in the school office.
  - Dispatcher invitations are not created here. The provider creates a school's first admin (#52).
- The invitation has a one-time code, `XXXX-XXXX-XXXX`: 12 Crockford base32 characters, 60 random bits.
  - The code is shown once. Only its SHA-256 hash is stored.
  - It expires after 14 days and can be used once.
  - It accepts spaces, dashes, lower case, and O, I and L typed for 0 and 1.
- The school gives the person the code. Traqbus does not send SMS. The school office prints it on a slip or sends it from its own phone.
- The person signs in with the identity provider (Clerk) and enters the code. One transaction, with the invitation row locked, does all of this:
  - If the login has no `identities` row yet, it creates one with a new opaque user id.
  - It grants the school membership. If the school had removed this person, the new invitation restores their access.
  - For a parent, it links the account to that one student.
  - It marks the invitation used.
- The same login claiming more codes stays one user. For example, a parent with two children uses two codes.
- A claim is refused, with a reason the apps translate, when:
  - the code is unknown;
  - it has expired;
  - it is used or cancelled;
  - the school has since removed that phone from the student's contacts (the code went to a number the school no longer holds);
  - the login was detached (`identities.disabled_at`). A new invitation does not revive a detached login.
- The record is kept. Invitations are never deleted, and a used or cancelled one never changes (trigger `invitations_keep_record`). Cancelling a used invite is refused. Removing access is [remove-access.md](../releases/remove-access.md).

## Open for the Head of Engineering

1. **Who the code is bound to.** As built, whoever holds the code can claim it: the binding is the school handing it to the right person. The stronger option makes parents sign in with phone OTP in Clerk and checks that the verified phone equals the invited phone. A forwarded or photographed code would then be useless to anyone else. It needs Clerk phone sign-in, which uses Clerk's SMS for India, and a session-token claim. **Recommended:** turn this on for parents before the pilot, if the Clerk plan allows Indian SMS. Otherwise ship code-only for the pilot and write the risk in the pilot notice.
2. **14-day expiry.** Long enough for a school to hand out slips at a parents' meeting. Shorter is safer.
3. **SMS from Traqbus.** Traqbus sending the code itself needs an SMS provider and DLT template registration in India. As built, the school sends it. Revisit after the pilot.

## Not done yet (#134)

- The admin detach/disable screen. For now, use the runbook.
- Accepting two issuers side by side during a provider switch.
- The screens: the school office "Invite" panel, and "Enter your invite code" in the parent and crew apps.

## Evidence

[tests/integration/invitations.test.mjs](../../tests/integration/invitations.test.mjs) runs under the production grants. It covers:

- create rules and school scoping;
- only the hash is stored;
- claiming with real signed tokens, then acting as a guardian of that one student only;
- single use;
- a second child linked to the same user;
- resend, cancel, expiry and a roster phone change;
- detached logins;
- restoring a removed member;
- crew display names;
- 8 simultaneous claims of one code giving exactly one winner. This was checked to fail without the row lock.
