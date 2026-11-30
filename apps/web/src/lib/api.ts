export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

const ACCESS_TOKEN_KEY = 'innov_access_token';
const REFRESH_TOKEN_KEY = 'innov_refresh_token';

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function storeSessionTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } catch {
    // Ignore storage quota blocks in private mode
  }
}

export function clearSessionTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // Ignore
  }
}

export interface ApiResponse<T = any> {
  success: boolean;
  data: T;
  meta?: Record<string, any>;
  error?: { code: string; message: string; details?: any };
}

let activeRefreshPromise: Promise<boolean> | null = null;

export async function refreshSessionOnce(): Promise<boolean> {
  if (activeRefreshPromise) return activeRefreshPromise;
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return false;

  activeRefreshPromise = (async () => {
    try {
      const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (refreshRes.ok) {
        const refreshBody = await refreshRes.json().catch(() => null);
        if (refreshBody?.data?.accessToken && refreshBody?.data?.refreshToken) {
          storeSessionTokens(
            refreshBody.data.accessToken,
            refreshBody.data.refreshToken,
          );
          return true;
        }
      }
      if (refreshRes.status === 401 || refreshRes.status === 403) {
        clearSessionTokens();
      }
      return false;
    } catch {
      return false;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<ApiResponse<T>> {
  const token = getStoredAccessToken();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && retry) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      return apiFetch<T>(path, options, false);
    }
  }

  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!res.ok || !json?.success) {
    const err = new Error(json?.error?.message || `HTTP ${res.status} request failed`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function downloadAuthenticatedBlob(
  path: string,
  filename: string,
  retry = true,
): Promise<void> {
  const token = getStoredAccessToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (res.status === 401 && retry) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      return downloadAuthenticatedBlob(path, filename, false);
    }
  }
  if (!res.ok) {
    const err = new Error(`Export failed with HTTP ${res.status}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
