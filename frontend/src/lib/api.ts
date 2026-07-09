import { getToken, getRefreshToken, setTokens, clearTokens } from './auth';

const BASE_URL = import.meta.env.PUBLIC_API_URL || 'http://localhost:3001';

let refreshing: Promise<string | null> | null = null;

async function tryRefresh(): Promise<string | null> {
  const rt = getRefreshToken();
  if (!rt) return null;

  const res = await fetch(`${BASE_URL}/api/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: rt }),
  });

  if (!res.ok) {
    clearTokens();
    return null;
  }

  const { accessToken } = await res.json();
  setTokens(accessToken, rt); // keep same refresh token
  return accessToken;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();

  const doFetch = (t: string | null) =>
    fetch(`${BASE_URL}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
        ...(options.headers as Record<string, string>),
      },
    });

  let res = await doFetch(token);

  if (res.status === 401 && token) {
    // Serialize refresh calls so concurrent requests don't all refresh
    if (!refreshing) {
      refreshing = tryRefresh().finally(() => { refreshing = null; });
    }
    const newToken = await refreshing;

    if (!newToken) {
      clearTokens();
      window.location.href = '/';
      throw new Error('Session expired');
    }

    res = await doFetch(newToken);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(body.message || `HTTP ${res.status}`);
  }

  const text = await res.text();
  return text ? JSON.parse(text) : (null as T);
}
