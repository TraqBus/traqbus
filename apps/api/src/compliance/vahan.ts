// VAHAN lookup seam (#129, ADR 0015). Traqbus has no government or aggregator credentials, so
// only the interface exists: a provider looks up a vehicle by registration number and returns
// the expiry dates VAHAN holds. The school office sees them next to its own entries and decides
// what to save; a lookup never writes anything.
// VAHAN_PROVIDER selects the provider:
//   manual  (default) no lookup; the admin "Check with VAHAN" button is hidden.
//   fixture deterministic answers for tests and local runs; refused under NODE_ENV=production.
// A real provider (a licensed aggregator, ADR 0015 open questions) is added here as a new case.

export type VahanRecord = {
  registration: string;
  fitnessExpiry: string | null;
  permitExpiry: string | null;
  insuranceExpiry: string | null;
  pucExpiry: string | null;
  source: string;
};

export interface VahanProvider {
  readonly name: string;
  // Whether lookups reach a register. False for manual: the UI hides the button.
  readonly live: boolean;
  // Undefined when the register has no such vehicle.
  lookup(registration: string): Promise<VahanRecord | undefined>;
}

export const manualVahan: VahanProvider = {
  name: 'manual',
  live: false,
  async lookup() { return undefined; },
};

// Registrations ending in 0000 are unknown; any other gets dates derived from its digits, so a
// test can predict them without a table.
export const fixtureVahan: VahanProvider = {
  name: 'fixture',
  live: true,
  async lookup(registration) {
    const plate = normalizeRegistration(registration);
    if (!plate || plate.endsWith('0000')) return undefined;
    const n = Number(plate.replace(/\D/g, '').slice(-2) || '0') % 12;
    const month = String(n + 1).padStart(2, '0');
    return { registration: plate, fitnessExpiry: `2027-${month}-15`, permitExpiry: `2028-${month}-01`,
      insuranceExpiry: `2027-${month}-28`, pucExpiry: `2026-${month}-10`, source: 'fixture' };
  },
};

// DL 01 AB 1234, dl-01-ab-1234 and DL01AB1234 are the same plate.
export function normalizeRegistration(input: string): string | undefined {
  const plate = input.toUpperCase().replace(/[\s.-]/g, '');
  return /^[A-Z0-9]{4,12}$/.test(plate) ? plate : undefined;
}

export function vahanProvider(env: Record<string, string | undefined>): VahanProvider {
  const choice = env.VAHAN_PROVIDER || 'manual';
  if (choice === 'manual') return manualVahan;
  if (choice === 'fixture') {
    if (env.NODE_ENV === 'production') throw new Error('Refusing to start: VAHAN_PROVIDER=fixture is not allowed under NODE_ENV=production');
    return fixtureVahan;
  }
  throw new Error(`VAHAN_PROVIDER must be 'manual' or 'fixture', got ${JSON.stringify(choice)}`);
}
