# ADR 0003 · School onboarding and capacity

**Status** Onboarding ownership and separate capacity limits approved by the Head of Engineering. Identity provider and federation implementation remain open.

TraqBus operates the central provider console and one set of customer apps. A provider operator creates a school tenant, verifies and invites its initial transport administrator, and provisions a paid active-bus allowance. Provider access to onboarding and billing does not grant routine access to student records or live bus locations.

The school is the authority for its roster and guardian relationships. TraqBus does the repetitive work. Support the first schools with a guided roster import, a preview that flags duplicate students and ambiguous contacts, and confirmation by the school. Start with a small onboarding form and assisted seed/import in staging. Build self-serve import when the input formats are proven. TraqBus then sends expiring, single-use invitations bound to the intended recipient and scoped to the school and student. Parents redeem invitations in the shared Parent app. School administrators can see invite status, resend, and revoke access. Audit grants and revocation. Multiple authorized guardians may link to one student.

Separate these limits:

- **Commercial bus allowance:** enforce on activating additional vehicles. Preserve live tracking during a billing dispute or downgrade. Surface an overage to the school and provider.
- **Physical capacity:** use the actual assigned vehicle capacity and prevent publishing over-capacity trips. The expected 40–50 students per bus is a planning input.
- **Guardian access:** authorize by school-approved relationships. Guardian accounts do not consume vehicle or rider capacity.
- **Optional rider pricing:** if TraqBus later sells a per-rider allowance, count distinct active riders across the school. Keep pricing independent of physical capacity and do not activate a second limit by default.

| Voter | Ballot | Reason |
|---|---|---|
| First principles | Approve | Assisted dry-run import lets schools review exceptions. Revisit if activation or roster verification becomes the bottleneck. |
| Product and UX | Approve | Schools verify relationships and TraqBus handles invites and status. If rider pricing is needed, pool it across the school. |
| Security and backend | Approve | Verified school admin, scoped redemption and audited revocation. Preserve tracking and distinguish bus allowance from capacity. |

First synthetic case: provider onboards two schools, school A publishes a trip and invites two guardians for one student. Both see only that student's trip. School B's guardian is denied. Revocation ends access, including an existing subscription. A school cannot activate a bus beyond the allowance or publish a trip above its vehicle capacity.

## Identity boundary and acceptance

Use opaque TraqBus IDs for students and user accounts. A student's school-issued ID is an external roster reference scoped to the school. It is never a login, an invite secret, or evidence of a guardian relationship. A parent or guardian signs into their own user account. An audited school-scoped guardian link grants that account access to the student's trip. One adult can have multiple links and one student can have multiple adults.

If using OIDC, bind an account to the validated issuer and subject pair. Validate trusted issuer, signature, expiry and intended audience for the token type. Verify the invitation recipient independently and reject automatic account merging based on phone number or email. IdP claims authenticate an account; the backend resolves school membership and guardian links when authorizing API and live reads. School SSO and additional trusted issuers require a separate decision. See [OIDC claim stability](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability).

Before launch, test two schools with the same external student number, valid guardians linked to different students, wrong issuer/audience, expired and reused invitations, and revocation during an existing live subscription. Verify a provider operator can provision a school while unable to read its students or live locations by default.
