import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  apiFetch,
  storeSessionTokens,
  clearSessionTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
} from '../lib/api';

describe('apiFetch single-flight refresh token rotation', () => {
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
    storeSessionTokens('expired-access', 'refresh-v1');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearSessionTokens();
  });

  it('deduplicates concurrent 401 refresh calls so parallel requests do not wipe rotated tokens', async () => {
    let refreshCalls = 0;
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/auth/refresh')) {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: 'fresh-access-v2', refreshToken: 'refresh-v2' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (authHeader === 'Bearer fresh-access-v2') {
        return new Response(JSON.stringify({ success: true, data: { ok: target } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: false, error: { message: 'Unauthorized' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const results = await Promise.all([
      apiFetch('/crm/customers'),
      apiFetch('/crm/leads'),
      apiFetch('/finance/invoices'),
      apiFetch('/tasks'),
      apiFetch('/reports/dashboard'),
    ]);

    expect(refreshCalls).toBe(1);
    expect(results).toHaveLength(5);
    expect(results.every((r) => r.success)).toBe(true);
    expect(getStoredAccessToken()).toBe('fresh-access-v2');
    expect(getStoredRefreshToken()).toBe('refresh-v2');
  });
});
