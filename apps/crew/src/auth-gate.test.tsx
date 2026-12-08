import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const setTokenSource = vi.fn();
const loadMemberships = vi.fn(async () => [{ schoolId: 'school-a', role: 'x' }]);
vi.mock('./api.ts', () => ({ setTokenSource, loadMemberships }));
const getToken = vi.fn(async () => 'session-jwt');
vi.mock('@clerk/react', () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => <div data-testid="clerk">{children}</div>,
  ClerkFailed: () => null,
  Show: ({ when, children }: { when: string; children: React.ReactNode }) => (when === 'signed-in' ? <>{children}</> : null),
  RedirectToSignIn: () => null,
  useAuth: () => ({ getToken, isLoaded: true, userId: 'u1' }),
}));

describe('AuthGate', () => {
  beforeEach(() => { vi.resetModules(); setTokenSource.mockClear(); loadMemberships.mockClear(); });
  afterEach(() => vi.unstubAllEnvs());

  it('development with no key renders the app untouched', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', '');
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    expect(screen.getByText('app')).toBeTruthy();
    expect(setTokenSource).not.toHaveBeenCalled();
  });

  it('a production build with no key refuses instead of half-working', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', '');
    vi.stubEnv('DEV', false);
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    expect(screen.queryByText('app')).toBeNull();
    expect(screen.getByRole('alert').textContent).toMatch(/not configured/);
  });

  it('with a key, wires the token and loads memberships before rendering the app', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    const { AuthGate, useMemberships } = await import('./auth-gate.tsx');
    function Probe() { return <p>schools: {useMemberships()?.map(m => m.schoolId).join(',')}</p>; }
    render(<AuthGate><Probe /></AuthGate>);
    expect(await screen.findByText('schools: school-a')).toBeTruthy();
    const source = setTokenSource.mock.calls[0][0] as () => Promise<string>;
    await expect(source()).resolves.toBe('session-jwt');
  });

  it('an account with no school for this app sees an explanation, not an empty app', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    loadMemberships.mockResolvedValueOnce([]);
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    expect((await screen.findByRole('alert')).textContent).toMatch(/not linked to a school/);
    expect(screen.queryByText('app')).toBeNull();
  });
});
