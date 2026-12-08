import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const fixtureUrl = new URL('../tests/fixtures/two-school-onboarding.json', import.meta.url);

export async function loadTwoSchoolFixture() {
  return JSON.parse(await readFile(fixtureUrl, 'utf8'));
}

export function fixtureMembers(fixture) {
  return [
    ...fixture.staff,
    ...fixture.guardianLinks.map(({ schoolId, guardianId }) => ({
      schoolId, userId: guardianId, role: 'guardian',
    })),
  ];
}

export function mapFixtureSubjects(fixture, mapping) {
  const aliases = new Set(fixtureMembers(fixture).map(({ userId }) => userId));
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) {
    throw new Error('TRAQBUS_STAGING_CLERK_SUBJECTS must be a JSON object');
  }
  const subjects = new Map(Object.entries(mapping));
  for (const [alias, subject] of subjects) {
    if (!aliases.has(alias) || typeof subject !== 'string' || !/^user_[A-Za-z0-9]+$/.test(subject)) {
      throw new Error('Use known fixture aliases and Clerk user IDs in TRAQBUS_STAGING_CLERK_SUBJECTS');
    }
  }
  if (new Set(subjects.values()).size !== subjects.size) {
    throw new Error('Assign a different Clerk user ID to each fixture alias');
  }
  return {
    ...fixture,
    staff: fixture.staff.map(member => ({ ...member, userId: subjects.get(member.userId) ?? member.userId })),
    guardianLinks: fixture.guardianLinks.map(link => ({
      ...link, guardianId: subjects.get(link.guardianId) ?? link.guardianId,
    })),
  };
}

// The caller provides a connected client whose search path contains the trip schema.
export async function seedTwoSchools(client, fixture) {
  await client.query('BEGIN');
  try {
    for (const school of fixture.schools) {
      await client.query('INSERT INTO schools (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [school.id]);
    }
    for (const student of fixture.students) {
      await client.query(
        'INSERT INTO students (school_id, id, roster_number) VALUES ($1, $2, $3) ON CONFLICT (school_id, id) DO NOTHING',
        [student.schoolId, student.id, student.schoolStudentNumber],
      );
    }
    for (const { schoolId, userId, role } of fixtureMembers(fixture)) {
      await client.query(
        'INSERT INTO school_members (school_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [schoolId, userId, role],
      );
    }
    for (const { schoolId, studentId, guardianId } of fixture.guardianLinks) {
      await client.query(
        'INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [schoolId, studentId, guardianId],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

// Link staging IdP accounts to the fixture aliases. Aliases stay the internal user ids.
export async function seedIdentities(client, issuer, fixture, mapping) {
  mapFixtureSubjects(fixture, mapping); // validates aliases and uniqueness
  // Never re-point an existing login: a typo would hand one account another user's schools.
  await client.query('BEGIN');
  try {
    for (const [alias, subject] of Object.entries(mapping)) {
      await client.query(
        'INSERT INTO identities (issuer, subject, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [issuer, subject, alias],
      );
      const { rows: [row] } = await client.query('SELECT user_id FROM identities WHERE issuer = $1 AND subject = $2', [issuer, subject]);
      if (row?.user_id !== alias) throw new Error('A staging login is already linked to a different user; unlink it explicitly');
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  const connectionString = process.env.TRAQBUS_STAGING_SEED_DATABASE_URL;
  if (!connectionString) throw new Error('Set TRAQBUS_STAGING_SEED_DATABASE_URL for the dedicated synthetic staging database');
  const fixture = await loadTwoSchoolFixture();
  const subjectMapping = process.env.TRAQBUS_STAGING_CLERK_SUBJECTS;
  const issuer = process.env.TRAQBUS_STAGING_OIDC_ISSUER;
  if (subjectMapping && !issuer) throw new Error('Set TRAQBUS_STAGING_OIDC_ISSUER to link Clerk accounts');
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await seedTwoSchools(client, fixture);
    if (subjectMapping) await seedIdentities(client, issuer, fixture, JSON.parse(subjectMapping));
    console.log('Seeded the two-school staging fixture.');
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    const code = error?.code;
    const diagnostic = typeof code === 'string' && /^[A-Z0-9_]{3,24}$/.test(code) ? ' (' + code + ')' : '';
    const missingUrl = !process.env.TRAQBUS_STAGING_SEED_DATABASE_URL;
    console.error(missingUrl ? error.message : 'Could not seed staging' + diagnostic);
    process.exitCode = 1;
  });
}
