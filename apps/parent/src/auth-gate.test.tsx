import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const setTokenSource = vi.fn();
const loadMemberships = vi.fn(async () => [{ schoolId: 'school-a', role: 'x' }]);
class ApiError extends Error { status: number; body: unknown; constructor(status: number, body: unknown) { super('x'); this.status = status; this.body = body; } }
const claimInvite = vi.fn(async (_code: string): Promise<unknown> => ({ schoolId: 'school-a', role: 'x', studentId: null }));
vi.mock('./api.ts', () => ({ setTokenSource, loadMemberships, claimInvite, ApiError }));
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
    expect(loadMemberships).toHaveBeenCalledTimes(1);
  });

  it('switching school remounts the app so no previous-school state survives', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    loadMemberships.mockResolvedValueOnce([{ schoolId: 's1', role: 'x' }, { schoolId: 's2', role: 'x' }]);
    const { AuthGate, SchoolPicker, useActiveSchool } = await import('./auth-gate.tsx');
    const { useState } = await import('react');
    const { fireEvent } = await import('@testing-library/react');
    function Probe() {
      const school = useActiveSchool();
      const [seen] = useState(school); // state captured at mount
      return <><SchoolPicker /><p>mounted for {seen}</p></>;
    }
    render(<AuthGate><Probe /></AuthGate>);
    expect(await screen.findByText('mounted for s1')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 's2' } });
    expect(await screen.findByText('mounted for s2')).toBeTruthy();
  });

  it('a failed load offers a retry', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    loadMemberships.mockRejectedValueOnce(new Error('offline'));
    const { AuthGate } = await import('./auth-gate.tsx');
    const { fireEvent } = await import('@testing-library/react');
    render(<AuthGate><p>app</p></AuthGate>);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('app')).toBeTruthy();
  });

  it('an account with no school enters its invite code, then gets the app', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    loadMemberships.mockResolvedValueOnce([]);
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    expect(await screen.findByRole('heading', { name: 'Enter your invite code' })).toBeTruthy();
    expect(screen.queryByText('app')).toBeNull();
    await userEvent.type(screen.getByLabelText('Invite code'), 'ab12 cd34 ef56');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('app')).toBeTruthy();
    expect(claimInvite).toHaveBeenCalledWith('ab12 cd34 ef56');
    expect(loadMemberships).toHaveBeenCalledTimes(2);
  });

  it('explains a refused code in words, and a network failure separately', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    loadMemberships.mockResolvedValueOnce([]);
    claimInvite.mockRejectedValueOnce(new ApiError(410, { reason: 'expired' })).mockRejectedValueOnce(new TypeError('offline'));
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    await userEvent.type(await screen.findByLabelText('Invite code'), 'AB12CD34EF56');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This code has expired. Ask your school office for a new one.');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not check the code. Check your connection and try again.');
    expect(screen.queryByText('app')).toBeNull();
  });

  it('after a code for another school, reloads the schools and opens that one', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    loadMemberships.mockResolvedValueOnce([{ schoolId: 's1', role: 'x' }]).mockResolvedValueOnce([{ schoolId: 's1', role: 'x' }, { schoolId: 's2', role: 'x' }]);
    const { AuthGate, SchoolPicker, useActiveSchool, useReloadSchools } = await import('./auth-gate.tsx');
    function Probe() {
      const reload = useReloadSchools();
      return <><SchoolPicker /><p>active {useActiveSchool()}</p><button onClick={() => reload?.('s2')}>added</button></>;
    }
    render(<AuthGate><Probe /></AuthGate>);
    expect(await screen.findByText('active s1')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'added' }));
    expect(await screen.findByText('active s2')).toBeTruthy();
    expect(screen.getByRole('option', { name: 's2' })).toBeTruthy();
  });

  it('sends a code once even if Enter is pressed again while it is checked', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    loadMemberships.mockResolvedValueOnce([]);
    claimInvite.mockClear();
    let finish: (v: unknown) => void = () => {};
    claimInvite.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    const input = await screen.findByLabelText('Invite code');
    await userEvent.type(input, 'AB12CD34EF56{Enter}{Enter}');
    expect(claimInvite).toHaveBeenCalledTimes(1);
    finish({ schoolId: 'school-a', role: 'x', studentId: null });
    expect(await screen.findByText('app')).toBeTruthy();
  });
});
