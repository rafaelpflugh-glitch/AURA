const TOKEN_KEY = 'aura_session_token';

let onVaultLockedCallback: (() => void) | null = null;

export function setOnVaultLocked(cb: () => void): void {
  onVaultLockedCallback = cb;
}

export function getSessionToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setSessionToken(token: string | null): void {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSessionToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('x-aura-token', token);
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 423) {
    setSessionToken(null);
    onVaultLockedCallback?.();
    throw new Error('Cofre bloqueado.');
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `Erro HTTP ${res.status}` }));
    throw new Error(errBody.error || errBody.message || `Erro HTTP ${res.status}`);
  }

  return (await res.json()) as T;
}

export function buildWsUrl(path: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = getSessionToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${proto}//${window.location.host}${path}${qs}`;
}
