# Remove a person's access

Status: the school office app does this now for parents and crew (People tab). School office staff
(dispatchers) are removed only by an operator, with the SQL below, so a school can never lock out
its own office. The SQL is otherwise a fallback for when the office cannot use the app. The public website promises that "we remove their access on the school's request and it stops
working at once"; this page is how that promise is kept.

## When

Someone left, or their phone was lost: a crew member or a parent (office app), or a staff member
(operator).

## In the school office app (the normal way)

1. Open the People tab. Find the person by name, roll number or phone.
2. Press "Remove access", write the reason (it is kept in the record), press Next, then confirm.
   The confirm step shows who this is: a parent's phones and children's roll numbers, or a crew
   member's trips running now or planned for today or later. If a trip is running, it asks you to
   tick that you understand before it removes them. Put other crew on their trips from the Today tab.
3. Read the message. It says how many waiting invites were cancelled.

Removing someone already removed changes nothing. Removing staff is refused (403).
API: `GET /v1/members`, `POST /v1/members/{userId}/{role}/remove` with `{ "reason": "..." }`,
`POST /v1/members/{userId}/{role}/restore` (apps/api/src/members/members.ts, apps/api/openapi.yaml).

## Undo within a day

"Undo removal" in the People tab, for 24 hours after a removal made in the office (by any
dispatcher of the school). It clears the removal and records who restored it (`restored_at`,
`restored_by`) and keeps both changes in `member_access_events`. Guardian links and push tokens were kept, so access comes back as it was.
Invitations the removal cancelled stay cancelled. After 24 hours, or for a removal an operator made,
send a new invite instead.

## What removal does

In one transaction:

- Sets `school_members.revoked_at`, `revoked_by` (the dispatcher's user id) and `revoke_reason`
  for exactly that school, person and role. Every API request checks the membership
  (`revoked_at IS NULL`, apps/api/src/auth.ts, resolveActor and resolveIdentity), so their next
  request is refused (401); no session has to expire first. Other memberships the same person holds
  (another school, or another role) are untouched.
- Cancels waiting invitations they could use to let themselves back in (ADR 0014): for a parent, any
  sent to a phone they used an invite from; for crew, crew invites under the same name (names are not
  unique, so a namesake's code may be cancelled too; the office makes a new one). A removed
  dispatcher's own codes stop working with them (the school office list shows them as cancelled);
  if parents have not used printed slips from them yet, another dispatcher reissues them with
  "replace pending".
- For a parent, stops pushes from this school already queued for them (only parents get pushes, so
  removing someone's crew role leaves their parent pushes alone). New pushes already skip removed
  parents. Their push tokens stay, so an undo brings full access back, and they may be in another
  school.
- Leaves crew trips as they are. A crew member in the middle of a trip loses access to it; phone GPS
  for that trip stops.

Guardian links are kept, so the record shows which children they were linked to. Re-inviting a
removed parent drops the links to every other child (ADR 0014).

## Operator fallback (SQL)

Write down who asked, when and for whom before you run anything. Every revocation must say who and
why (migration 022 refuses it otherwise).

1. Find the membership:

   ```sql
   SELECT school_id, user_id, role, display_name, revoked_at
   FROM school_members
   WHERE school_id = '<school>' AND user_id = '<user>';
   ```

2. Revoke exactly that role, in a transaction, and confirm that one row changed:

   ```sql
   BEGIN;
   UPDATE school_members
   SET revoked_at = now(), revoked_by = 'operator:<your name>', revoke_reason = '<what the school said>'
   WHERE school_id = '<school>' AND user_id = '<user>' AND role = '<dispatcher|crew|guardian>'
     AND revoked_at IS NULL;
   -- expect: UPDATE 1
   INSERT INTO member_access_events (school_id, user_id, role, kind, actor, reason)
   VALUES ('<school>', '<user>', '<role>', 'remove', 'operator:<your name>', '<what the school said>');
   COMMIT;
   ```

3. Cancel the person's waiting invitations. For a parent, by their phone. For crew, list them first
   and cancel by id, since names are not unique:

   ```sql
   SELECT id, role, name, phone, created_at FROM invitations
   WHERE school_id = '<school>' AND claimed_at IS NULL AND revoked_at IS NULL
     AND (phone = '<+91 phone>' OR name ILIKE '%<crew name>%');
   UPDATE invitations SET revoked_at = now(), revoked_by = 'operator:<your name>'
   WHERE school_id = '<school>' AND id IN ('<id>', ...) AND claimed_at IS NULL AND revoked_at IS NULL;
   ```

4. For a parent, stop queued pushes from this school:

   ```sql
   UPDATE notification_deliveries d SET status = 'expired', last_error = 'recipient removed from school'
   FROM notification_outbox o
   WHERE d.outbox_id = o.id AND o.school_id = '<school>' AND d.user_id = '<user>' AND d.status = 'pending';
   ```

## Lost phone

Remove the parent in the office app. The lost phone is refused on its next request and gets no more
pushes from this school. Then send them a new invite (tests/integration/remove-access.test.mjs
covers both cases below):

- They sign in on the new phone with a new login (new phone number or email): they become a new
  Traqbus user. The lost phone's login stays removed and its push token gets nothing. Safest.
- They sign in with the same login: that login has access again, wherever it is still signed in,
  including the lost phone if it was never signed out. Traqbus cannot end identity provider
  sessions. Every push token registered before is dropped when they claim, so the lost phone gets
  no pushes unless it registers again. Ask them to sign out of other devices in their account, or
  use a new login.

Do not use "Undo removal" for a lost phone: it brings the old push tokens back.

Removal is per school and role. Where the person should lose all access everywhere, an operator
also detaches the sign-in identity: `UPDATE identities SET disabled_at = now() WHERE user_id = '<user>';`.
A new invitation does not undo this.

## Check

A request made with that person's token now gets 401. From the apps, they see a "signed out" or
"no access" screen on their next action. Tell the school it is done, with the time.

## Undo

Within 24 hours of a removal made in the office: "Undo removal" (above). Otherwise a new invitation
from the school office: it restores the membership with only the invited child linked (links to
other children are dropped then, and each needs its own invite) and drops the person's old push
tokens. The last removal's `revoked_by` and `revoke_reason` stay on the row until the next removal. For staff
(dispatchers) only an operator can restore: `UPDATE school_members SET revoked_at = NULL WHERE ...`
for the same row. Do the same for `identities.disabled_at` if you set it.

## Gaps

- Not yet run against staging. Run it once there before the pilot.
- The row holds only the current state (an undo clears the removal's who and why there); the full
  history of removals and undos is in the append-only `member_access_events` table. Operator SQL
  changes are in it only if the operator adds the row (step 2).
- A crew member who is in the middle of a trip loses access to it. Remove crew between trips where
  possible.
