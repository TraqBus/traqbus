import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureVahan, manualVahan, normalizeRegistration, vahanProvider } from '../apps/api/src/compliance/vahan.ts';

test('VAHAN_PROVIDER: manual by default, fixture never in production, unknown values refused', async () => {
  assert.equal(vahanProvider({}), manualVahan);
  assert.equal(vahanProvider({ VAHAN_PROVIDER: 'manual', NODE_ENV: 'production' }), manualVahan);
  assert.equal(vahanProvider({ VAHAN_PROVIDER: 'fixture' }), fixtureVahan);
  assert.throws(() => vahanProvider({ VAHAN_PROVIDER: 'fixture', NODE_ENV: 'production' }), /not allowed under NODE_ENV=production/);
  assert.throws(() => vahanProvider({ VAHAN_PROVIDER: 'parivahan' }), /must be 'manual' or 'fixture'/);
  assert.equal(await manualVahan.lookup('DL01AB1234'), undefined);
  assert.equal(manualVahan.live, false);
});

test('registration numbers compare without spaces, dots or dashes', async () => {
  assert.equal(normalizeRegistration('dl 01-ab.1234'), 'DL01AB1234');
  assert.equal(normalizeRegistration('DL'), undefined);
  assert.equal((await fixtureVahan.lookup('dl 01 ab 1234')).registration, 'DL01AB1234');
});
