// Register a vehicle (if new) and a tracking device for it. Prints the device secret ONCE;
// only its SHA-256 is stored. Usage:
//   DATABASE_URL=... node scripts/provision-device.mjs <schoolId> <vehicleId> <registration> <deviceId> <ais140|vendor_feed|other>
// Rotate a secret by revoking the device (UPDATE tracking_devices SET revoked_at = now())
// and provisioning a new device id.
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

const [schoolId, vehicleId, registration, deviceId, kind] = process.argv.slice(2);
const id = /^[A-Za-z0-9_-]{1,100}$/;
if (![schoolId, vehicleId, deviceId].every(value => id.test(value ?? '')) || !registration ||
  !['ais140', 'vendor_feed', 'other'].includes(kind)) {
  console.error('Usage: provision-device.mjs <schoolId> <vehicleId> <registration> <deviceId> <ais140|vendor_feed|other>');
  process.exit(2);
}
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL');

const secret = randomBytes(32).toString('base64url');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query(
    'INSERT INTO vehicles (school_id, id, registration) VALUES ($1, $2, $3) ON CONFLICT (school_id, id) DO NOTHING',
    [schoolId, vehicleId, registration],
  );
  await client.query(
    // Operator provisioning is trusted: the device is active at once.
    'INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at) VALUES ($1, $2, $3, $4, $5, now())',
    [deviceId, schoolId, vehicleId, kind, createHash('sha256').update(secret).digest('hex')],
  );
  await client.query('COMMIT');
  console.log(`Device ${deviceId} registered for vehicle ${vehicleId}. Secret (shown once): ${secret}`);
} catch (error) {
  await client.query('ROLLBACK');
  console.error('Could not provision device:', error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
