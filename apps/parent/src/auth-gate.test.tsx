import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const setTokenSource = vi.fn();
vi.mock('./api.ts', () => ({ setTokenSource }));
const getToken = vi.fn(async () => 'session-jwt');
vi.mock('@clerk/clerk-react', () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => <div data-testid="clerk">{children}</div>,
  SignedIn: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SignedOut: () => null,
  RedirectToSignIn: () => null,
  useAuth: () => ({ getToken, isLoaded: true }),
}));

describe('AuthGate', () => {
  beforeEach(() => { vi.resetModules(); setTokenSource.mockClear(); });
  afterEach(() => vi.unstubAllEnvs());

  it('renders the app untouched when no publishable key is set (development)', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', '');
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    expect(screen.getByText('app')).toBeTruthy();
    expect(screen.queryByTestId('clerk')).toBeNull();
    expect(setTokenSource).not.toHaveBeenCalled();
  });

  it('with a key, wires the Clerk session token into the API client before rendering', async () => {
    vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', 'pk_test_x');
    const { AuthGate } = await import('./auth-gate.tsx');
    render(<AuthGate><p>app</p></AuthGate>);
    expect(await screen.findByText('app')).toBeTruthy();
    expect(screen.getByTestId('clerk')).toBeTruthy();
    const source = setTokenSource.mock.calls[0][0] as () => Promise<string>;
    await expect(source()).resolves.toBe('session-jwt');
  });
});
