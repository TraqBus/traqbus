# Remove a person's access (pilot runbook)

Status: operator procedure until the school office app can do this itself. The public website
promises that "we remove their access on the school's request and it stops working at once";
this page is how that promise is kept.

## When

The school asks us to remove a staff member, a crew member or a parent. For example, someone left,
or their phone was lost. Write down who asked, when and for whom before you run anything.

## How it takes effect

Every API request checks the membership: `school_members.revoked_at IS NULL`
(apps/api/src/auth.ts, resolveActor and resolveIdentity). Setting `revoked_at` refuses the next
request from that person; no session has to expire first. Other memberships the same person holds
(another school, or another role) are untouched.

## Steps

1. Find the membership. Use the school id, and the user id from the school office app or from
   `identities`:

   ```sql
   SELECT school_id, user_id, role, revoked_at
   FROM school_members
   WHERE school_id = '<school>' AND user_id = '<user>';
   ```

2. Revoke exactly that role, in a transaction, and confirm that one row changed:

   ```sql
   BEGIN;
   UPDATE school_members SET revoked_at = now()
   WHERE school_id = '<school>' AND user_id = '<user>' AND role = '<dispatcher|crew|guardian>'
     AND revoked_at IS NULL;
   -- expect: UPDATE 1
   COMMIT;
   ```

3. For a lost phone where the person should lose all access everywhere, also disable the sign-in
   identity: `UPDATE identities SET disabled_at = now() WHERE user_id = '<user>';`

4. Cancel the person's pending invitations, or they could let themselves back in with one
   (ADR 0014). For a parent, by their phone. For crew, list them first and cancel by id, since
   names are not unique:

   ```sql
   SELECT id, role, name, phone, created_at FROM invitations
   WHERE school_id = '<school>' AND claimed_at IS NULL AND revoked_at IS NULL
     AND (phone = '<+91 phone>' OR name ILIKE '%<crew name>%');
   UPDATE invitations SET revoked_at = now(), revoked_by = 'operator:<your name>'
   WHERE school_id = '<school>' AND id IN ('<id>', ...) AND claimed_at IS NULL AND revoked_at IS NULL;
   ```

   Removing a dispatcher cancels the codes they made (the school office list shows them as
   cancelled). If they had printed slips that parents have not used yet, another dispatcher reissues
   them: bulk invite with "replace pending".

5. Check: a request made with that person's token now gets 401. From the apps, they see a "signed
   out" or "no access" screen on their next action.

6. Tell the school it is done, with the time.

## Undo

Prefer a new invitation from the school office: it restores the membership with only the invited
child linked (links to other children are dropped then, and each needs its own invite). For staff
(dispatchers) only an operator can restore: `UPDATE school_members SET revoked_at = NULL WHERE ...`
for the same row. Do the same for
`identities.disabled_at` if you set it.

## Gaps

- Nobody has run this against staging yet. Run it once there before the pilot.
- A crew member who is in the middle of a trip loses access to it. Remove crew between trips where
  possible.
- Self-service removal in the school office app is planned work.
