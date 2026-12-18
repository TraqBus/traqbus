# ADR 0014 · Invitations and first sign-in

**Status** Proposed 2026-12-12. Follows the approved [ADR 0003](0003-tenant-onboarding.md) (expiring, single-use invitations, school-scoped, no account merging on phone or email) and [ADR 0005](0005-identity-provider.md) (backend maps issuer and subject to our own user id). The API is built (#134). Parent proof: option (b), code plus verified phone, chosen by the Head of Engineering on 2026-12-18 ([ADR 0017](0017-hoe-answers-2026-12-18.md)), *provisional*; built server side.

## Problem

Parents and crew cannot get into Traqbus. The roster import stores guardian phones ([ADR 0013](0013-roster-import.md)), and the API maps a login to a user only if an `identities` row exists, which nothing creates. An unmapped login is refused, by design: no auto-provisioning.

## Decision (built)

- A dispatcher creates an invitation:
  - **Parent:** for one student and one guardian phone that the roster holds for that student. A new invite for the same student and phone cancels the pending one, so "resend" is just "invite again".
  - **Crew:** by name. The name becomes the member's display name in the school office.
  - Dispatcher invitations are not created here. The provider creates a school's first admin (#52).
- The invitation has a one-time code, `XXXX-XXXX-XXXX`: 12 Crockford base32 characters, 60 random bits.
  - The code is shown once. Only an HMAC-SHA256 of it is stored, keyed by `INVITE_CODE_KEY`, a
    secret kept outside the database, so a leaked backup cannot be brute-forced into working codes.
  - It expires after 14 days and can be used once.
  - It accepts spaces, dashes, lower case, and O, I and L typed for 0 and 1.
- **Bulk:** one call invites every roster guardian phone that has no pending or used invite, for
  printing a whole school's slips. Running it again invites nobody twice.
- In the school office app, codes not yet confirmed as printed or saved are kept in that browser
  tab's sessionStorage, so a school switch or reload does not lose them. They are cleared on
  confirm and when the tab closes. This stretches "shown once" to that one tab.
- The school gives the person the code. Traqbus does not send SMS. The school office prints it on a slip or sends it from its own phone.
- The person signs in with the identity provider (Clerk) and enters the code. One transaction, with the invitation row locked, does all of this:
  - If the login has no `identities` row yet, it creates one with a new opaque user id.
  - It grants the school membership. If the school had removed this person, the new invitation
    restores their access for the invited child only: links to other children are dropped, and each
    needs its own invite. Their old push tokens are dropped too (a lost phone gets no pushes).
  - For a parent, it links the account to that one student.
  - It marks the invitation used.
- The same login claiming more codes stays one user. For example, a parent with two children uses two codes.
- A claim is refused, with a reason the apps translate, when:
  - the code is unknown;
  - it has expired;
  - it is used;
  - it is cancelled: the school cancelled it, sent a newer one, or no longer holds that phone for
    the student (the code went to a number the school no longer holds);
  - the login was detached (`identities.disabled_at`, checked inside the transaction). A new
    invitation does not revive a detached login.
- The API's database role cannot add or restore dispatchers, even directly (trigger
  `school_members_runtime_limits`). School office staff come from an operator.
- The record is kept. Invitations are never deleted, and a used or cancelled one never changes (trigger `invitations_keep_record`). Cancelling a used invite is refused. Removing access is [remove-access.md](../releases/remove-access.md).
- **Parent codes need the invited phone (option b, provisional).** With `INVITE_REQUIRE_PHONE` on
  (the default under `NODE_ENV=production`, off otherwise so local flows work), a parent claim also
  needs the login's verified phone, normalised to `+91XXXXXXXXXX` with the roster import's
  normaliser, to equal the invitation's phone. No phone gives `phoneRequired`, another phone
  `phoneMismatch` (403). Neither says which number was invited, and both count toward the claim
  throttle below, so a leaked slip cannot be tried from many phones. Crew codes are unchanged.
  - The phone comes from the session token. Clerk session tokens carry no phone by default; a
    custom claim adds it ([Customize your session token](https://clerk.com/docs/guides/sessions/customize-session-tokens),
    shortcodes in [JWT templates](https://clerk.com/docs/guides/sessions/jwt-templates#available-shortcodes)).
    The API reads the claim named by `CLERK_PHONE_CLAIM` (default `phone`). Fixture auth reads
    the `x-test-phone` header.
- Claims are throttled per login (#194, migration 017). After 5 refused claims (unknown, used, expired or cancelled code) in 15 minutes the login gets 429 with `reason: tooManyTries` and a Retry-After until its oldest refusal is 15 minutes old, whatever code it sends next, so the answer never says whether a code exists. Each attempt is written to `invite_claim_failures` (a SHA-256 of issuer and subject, never the code) before the code is checked, and deleted if the claim works, so parallel guesses all count and the limit holds across API instances. Malformed codes (400) and turned-off logins do not count.

## Open for the Head of Engineering

1. **How a parent proves who they are.** *Answered: (b), provisional (ADR 0017). Kept for the record.* ADR 0003 forbids linking on phone or email alone and asks for an independent check. Three options:
   - **(a) Code only (as built).** Whoever holds the code can claim it. The school's handover is the check. A forwarded or photographed slip works for anyone.
   - **(b) Code plus a verified phone.** The parent signs in with phone OTP (Clerk), and the claim also requires that verified phone to equal the invited one. A leaked slip is then useless. This adds Clerk phone sign-in and a session-token claim.
   - **(c) Phone OTP only, no code.** The parent signs in with phone OTP. Traqbus links them to every student whose roster contact is that verified phone. This is the least work for 300 parents: nothing to print or hand out. The OTP to the phone the school gave us may be the independent check ADR 0003 asks for. The risk is a wrong or old phone in the roster, which would link a stranger who now holds that number.

   (b) and (c) both need Clerk phone sign-in with SMS to Indian numbers. Whether the Clerk plan allows that is not verified. **Recommended:** (c) for parents if Clerk SMS to India works, with the school checking phones on import; otherwise (a) for the pilot with the risk in the pilot notice, moving to (b). Crew stay on codes either way. Before choosing, try 20 real invites with the pilot school.
2. **14-day expiry.** Long enough for a school to hand out slips at a parents' meeting. Shorter is safer.
3. **Parent web as the pilot channel.** The parent web app already does the whole parent job on a
   phone browser: sign-in, code entry, the bus, stop ETA and Hindi. A link (or QR) to it on the slip
   would let parents start without native apps. Native is then needed only for crew GPS (#110) and
   later for push alerts to parents. Without native parent apps, parents get no push notifications
   (bus near, boarded); they see the bus only when they open the page. **Recommended:** run the
   20-invite trial on the web link; if most parents get in, move #109 out of the pilot and keep
   pushes for after it.
4. **SMS from Traqbus.** Traqbus sending the code itself needs an SMS provider and DLT template registration in India. As built, the school sends it. Revisit after the pilot.
5. **Claim throttle numbers (#194, proposed).** Built as 5 refusals per 15 minutes per login, stricter than the 10 per hour in the issue, because a parent typing a slip rarely gets it wrong more than twice. There is no global or per-school limit: codes are only stored as keyed hashes, so there is no prefix to count on, and a global cap would let one attacker lock out every parent. An attacker with many logins is limited only by the identity provider's sign-up controls. Confirm the numbers, and whether a global alarm (not a block) on refusals per hour is wanted.

## Not done yet (#134)

- Detaching a login everywhere (identities.disabled_at) from the school office. Removing a person from one school is in the People tab ([remove-access.md](../releases/remove-access.md)); detaching stays an operator step.
- Accepting two issuers side by side during a provider switch.
- The screens: the school office "Invite" panel, and "Enter your invite code" in the parent and crew apps.
- Clerk configuration for option (b), not done in code:
  - Turn on phone number as a sign-in identifier with SMS code verification, and check that the
    Clerk plan sends SMS to Indian numbers.
  - In Sessions, Customize session token, add `{"phone": "{{user.primary_phone_number}}"}` (or
    the name set in `CLERK_PHONE_CLAIM`). Custom claims share a 1.2 KB budget.
  - The claim is the primary phone. Clerk verifies phones added through sign-in, but a user made
    through the Backend API can skip verification, so do not create parent users that way.
- The parent native app (`apps/parent-mobile`) now signs in with a mobile number and SMS code
  (the crew app's Clerk flow, shared in `packages/api-client/src/signInFlow.ts`), asks for the
  invite code when the login has no guardian membership, shows every refusal (including
  `phoneRequired` and `phoneMismatch`) in English and Hindi, adds another child by code, and signs
  out after removing its push token. Dev builds without `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` keep
  the fixture school and user. Not yet run on a device or against a real Clerk instance; the
  build needs `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` (and `EXPO_PUBLIC_CLERK_JWT_TEMPLATE` if `aud` is used).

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
- 8 simultaneous claims of one code giving exactly one winner. This was checked to fail without the row lock;
- re-inviting a removed parent restores only the invited child;
- the API role cannot add or restore dispatchers;
- bulk invites skip phones with a live invite;
- refused claims per login are throttled (5 in 15 minutes, parallel guesses included) and the 429 does not depend on the code;
- with `INVITE_REQUIRE_PHONE`: a parent code with the invited phone works (after normalising), no phone and another phone are refused without naming the number, those refusals count toward the throttle, crew codes need no phone, and with the flag off the old behaviour holds.
