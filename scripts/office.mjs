// Office accounts, plans and campuses: operator work (ADR 0017 keeps office accounts with Traqbus).
//   DATABASE_URL=... node scripts/office.mjs campus <schoolId> <essential|pro|enterprise> <name...>
//       adds a school (or a campus: another school the same person can open), or changes its plan and name
//   DATABASE_URL=... node scripts/office.mjs add <schoolId> <userId> <admin|transport|viewer> <name...>
//       gives a Traqbus user an office account, or changes what it may do, within the plan's number
// The user id is the one in identities for their login. Remove someone with the remove-access runbook.
import { pathToFileURL } from 'node:url';
import pg from 'pg';

export const SEATS = { essential: 2, pro: 5, enterprise: Infinity };
const id = /^[A-Za-z0-9_-]{1,100}$/;

export async function office(client, [command, schoolId, ...rest]) {
  if (!id.test(schoolId ?? '')) throw new Error('A school id is required');
  if (command === 'campus') {
    const [plan, ...words] = rest, name = words.join(' ').trim();
    if (!Object.hasOwn(SEATS, plan) || !name || name.length > 120) throw new Error('campus <schoolId> <essential|pro|enterprise> <name>');
    await client.query('INSERT INTO schools (id, name, plan) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, plan = EXCLUDED.plan', [schoolId, name, plan]);
    return `${schoolId}: ${name}, ${plan}`;
  }
  if (command !== 'add') throw new Error('Use campus or add');
  const [userId, role, ...words] = rest, name = words.join(' ').trim();
  if (!id.test(userId ?? '') || !['admin', 'transport', 'viewer'].includes(role) || !name || name.length > 80) throw new Error('add <schoolId> <userId> <admin|transport|viewer> <name>');
  await client.query('BEGIN');
  try {
    const { rows: [school] } = await client.query('SELECT plan FROM schools WHERE id = $1 FOR UPDATE', [schoolId]);
    if (!school) throw new Error('No such school');
    await client.query(`INSERT INTO school_members (school_id, user_id, role, display_name, office_role) VALUES ($1, $2, 'dispatcher', $3, $4)
      ON CONFLICT (school_id, user_id, role) DO UPDATE SET display_name = EXCLUDED.display_name, office_role = EXCLUDED.office_role`, [schoolId, userId, name, role]);
    const { rows: [n] } = await client.query(`SELECT count(*)::int AS people, count(*) FILTER (WHERE office_role = 'admin')::int AS admins,
      bool_or(user_id = $2) AS live FROM school_members WHERE school_id = $1 AND role = 'dispatcher' AND revoked_at IS NULL`, [schoolId, userId]);
    if (!n.live) throw new Error('This person was removed. Restore them with the remove-access runbook first');
    if (!n.admins) throw new Error('A school needs at least one admin');
    if (school.plan && n.people > SEATS[school.plan]) throw new Error(`The ${school.plan} plan allows ${SEATS[school.plan]} office accounts`);
    await client.query('COMMIT');
    return `${name} is ${role} at ${schoolId} (${n.people} office accounts)`;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try { console.log(await office(client, process.argv.slice(2))); } catch (error) { console.error(error.message); process.exitCode = 1; } finally { await client.end(); }
}
