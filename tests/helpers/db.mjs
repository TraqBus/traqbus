import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';

// Create a disposable schema, apply every migration in order, and return an
// owner connection plus a cleanup. Point application pools at the schema with
// a `?options=-c search_path=<schema>` connection string (see schemaUrl).
export async function setupSchema(connectionString) {
  const admin = new pg.Pool({ connectionString });
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  const setup = await admin.connect();
  await setup.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}`);
  const dir = new URL('../../apps/api/migrations/', import.meta.url);
  for (const file of (await readdir(dir)).filter(name => name.endsWith('.sql')).sort()) {
    await setup.query(await readFile(new URL(file, dir), 'utf8'));
  }
  async function cleanup() {
    try {
      await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      setup.release();
      await admin.end();
    }
  }
  return { setup, schema, cleanup };
}

export function schemaUrl(connectionString, schema) {
  const url = new URL(connectionString);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.toString();
}
