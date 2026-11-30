'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  apiFetch,
  clearSessionTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  refreshSessionOnce,
  storeSessionTokens,
} from './api';

export interface UserSession {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  mfaEnabled: boolean;
  roles: string[];
  permissions: string[];
}

interface AuthContextValue {
  user: UserSession | null;
  loading: boolean;
  login: (
    email: string,
    password: string,
    totpCode?: string,
  ) => Promise<{ mfaRequired: boolean; user?: UserSession | null }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: 1,
          },
        },
      }),
  );

  const [user, setUser] = useState<UserSession | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = async () => {
    let token = getStoredAccessToken();
    if (!token && getStoredRefreshToken()) {
      const refreshed = await refreshSessionOnce();
      if (refreshed) {
        token = getStoredAccessToken();
      }
    }
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch<UserSession>('/auth/me');
      setUser(res.data);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403 || !getStoredAccessToken()) {
        clearSessionTokens();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshProfile();
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  const login = async (email: string, password: string, totpCode?: string) => {
    const res = await apiFetch<{
      mfaRequired: boolean;
      accessToken: string | null;
      refreshToken: string | null;
      user: UserSession | null;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
    });

    if (res.data.mfaRequired) {
      return { mfaRequired: true };
    }

    if (res.data.accessToken && res.data.refreshToken && res.data.user) {
      storeSessionTokens(res.data.accessToken, res.data.refreshToken);
      setUser(res.data.user);
      return { mfaRequired: false, user: res.data.user };
    }
    return { mfaRequired: false, user: null };
  };

  const logout = async () => {
    const refreshToken = getStoredRefreshToken();
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // Ignore network error on logout
    }
    clearSessionTokens();
    setUser(null);
    queryClient.clear();
  };

  const hasPermission = (perm: string) => {
    if (!user) return false;
    if (user.roles.includes('SUPER_ADMIN') || user.roles.includes('COMPANY_OWNER')) {
      return true;
    }
    return user.permissions.includes(perm);
  };

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider
        value={{ user, loading, login, logout, refreshProfile, hasPermission }}
      >
        {children}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AppProviders');
  return ctx;
}
