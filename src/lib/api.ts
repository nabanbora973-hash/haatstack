const TOKEN_KEY = 'haatstack_seller_token';

// Vite build time pe VITE_API_BASE env se aata hai (dashboard/Pages deploy ke liye).
// Normal single-worker deploy me '' (relative) rehta hai.
const API_BASE: string = (import.meta as any).env?.VITE_API_BASE || '';

export async function apiUpload<T = any>(path: string, file: File): Promise<T> {
  const token = getSellerToken();
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: fd,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Upload failed (${res.status})`);
  }
  return data as T;
}

export function getSellerToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setSellerToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getSellerToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}
