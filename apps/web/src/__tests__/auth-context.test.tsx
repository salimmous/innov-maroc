import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { AppProviders, useAuth } from '@/lib/auth-context';
import { clearSessionTokens, getStoredAccessToken, storeSessionTokens } from '@/lib/api';

function SessionProbe() {
  const { user, loading } = useAuth();
  if (loading) return <div>loading</div>;
  return <div data-testid="state">{user ? `user:${user.email}` : 'anon'}</div>;
}

describe('AuthContext session persistence & refresh bootstrap', () => {
  const storageMap = new Map<string, string>();

  beforeEach(() => {
    storageMap.clear();
    const mockStorage: Storage = {
      get length() {
        return storageMap.size;
      },
      clear: () => storageMap.clear(),
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
      setItem: (k: string, v: string) => {
        storageMap.set(k, String(v));
      },
    };
    Object.defineProperty(window, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearSessionTokens();
  });

  it('recovers session using refreshToken when accessToken is absent', async () => {
    window.localStorage.setItem('innov_refresh_token', 'refresh-only-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const target = String(url);
        if (target.endsWith('/auth/refresh')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { accessToken: 'boot-access', refreshToken: 'boot-refresh' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'u-1',
              email: 'admin@innov-maroc.com',
              firstName: 'Admin',
              lastName: 'Innov',
              mfaEnabled: false,
              roles: ['COMPANY_OWNER'],
              permissions: ['dashboard:read'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    render(
      <AppProviders>
        <SessionProbe />
      </AppProviders>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('state').textContent).toBe('user:admin@innov-maroc.com');
    });
    expect(getStoredAccessToken()).toBe('boot-access');
  });

  it('preserves stored tokens on transient HTTP 500 instead of forcing logout', async () => {
    storeSessionTokens('still-valid-access', 'still-valid-refresh');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ success: false, error: { message: 'Temporary gateway error' } }),
          { status: 500, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    render(
      <AppProviders>
        <SessionProbe />
      </AppProviders>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('state').textContent).toBe('anon');
    });
    expect(getStoredAccessToken()).toBe('still-valid-access');
  });
});
