// Operator step: activate an AIS-140 unit a school added in the admin app, after checking its
// installation certificate (IMEI, vehicle registration, school). Until then the gateway refuses it.
//   DATABASE_URL=... node scripts/activate-device.mjs <IMEI>          (shows the pending claim)
//   DATABASE_URL=... node scripts/activate-device.mjs <IMEI> --yes    (activates it)
import pg from 'pg';

const [imei, confirm] = process.argv.slice(2);
if (!/^\d{15}$/.test(imei ?? '')) { console.error('Usage: activate-device.mjs <IMEI> [--yes]'); process.exit(2); }
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const { rows } = await client.query(
    `SELECT d.school_id, v.registration, d.activated_at, d.revoked_at
     FROM tracking_devices d JOIN vehicles v ON (v.school_id, v.id) = (d.school_id, d.vehicle_id)
     WHERE d.id = $1 AND d.kind = 'ais140'`, [imei]);
  const claim = rows[0];
  if (!claim) { console.error('No AIS-140 claim for this IMEI.'); process.exitCode = 1; }
  else if (claim.revoked_at) { console.error('This unit is revoked.'); process.exitCode = 1; }
  else if (claim.activated_at) console.log(`Already active for school ${claim.school_id}, vehicle ${claim.registration}.`);
  else if (confirm !== '--yes') console.log(`Pending: school ${claim.school_id}, vehicle ${claim.registration}. Check the certificate, then rerun with --yes.`);
  else {
    await client.query('UPDATE tracking_devices SET activated_at = now() WHERE id = $1 AND activated_at IS NULL AND revoked_at IS NULL', [imei]);
    console.log(`Activated ${imei} for school ${claim.school_id}, vehicle ${claim.registration}.`);
  }
} finally {
  await client.end();
}
