'use client';

/**
 * Calls the Trustlon API as the signed-in seller. The browser talks to /api/v1 on this site and
 * Next.js forwards it (next.config.ts), so the sign-in cookie stays on this site. The access token
 * lives in memory only; the refresh cookie renews it.
 */
const API = '/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let token: string | null = null;
let refreshing: Promise<string | null> | null = null;

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    if (Array.isArray(body.message)) return body.message[0] ?? 'Something went wrong';
    if (body.message) return body.message;
  } catch {
    // not JSON
  }
  return res.status >= 500 ? 'The Trustlon server had a problem. Try again in a minute.' : 'That didn’t work. Please try again.';
}

/** A new access token from the refresh cookie, or null when signed out. */
export function refreshSession(): Promise<string | null> {
  refreshing ??= fetch(`${API}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(async (res) => (res.ok ? ((await res.json()) as { accessToken: string }).accessToken : null))
    .catch(() => null)
    .then((t) => {
      token = t;
      return t;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function signIn(identifier: string, password: string) {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  if (!res.ok) throw new ApiError(res.status, await readError(res));
  token = ((await res.json()) as { accessToken: string }).accessToken;
}

export async function signOut() {
  await fetch(`${API}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => undefined);
  token = null;
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const send = (t: string | null) =>
    fetch(`${API}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  let res = await send(token ?? (await refreshSession()));
  if (res.status === 401) {
    const renewed = await refreshSession();
    if (renewed) res = await send(renewed);
  }
  if (!res.ok) throw new ApiError(res.status, await readError(res));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Opens a PDF the API serves (e.g. the tax invoice) in a new tab. */
export async function openPdf(path: string) {
  const t = token ?? (await refreshSession());
  const res = await fetch(`${API}${path}`, { credentials: 'include', headers: t ? { Authorization: `Bearer ${t}` } : {} });
  if (!res.ok) throw new ApiError(res.status, await readError(res));
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const qs = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
  const text = search.toString();
  return text ? `?${text}` : '';
};

/* Formatting */

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
export const rupees = (paise: number | null | undefined) => inr.format((paise ?? 0) / 100);
export const rupeesWhole = (paise: number | null | undefined) => inrWhole.format((paise ?? 0) / 100);
export const when = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
    : '—';
export function since(value: string | null | undefined): string {
  if (!value) return '—';
  const mins = Math.round((Date.now() - new Date(value).getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
export const percent = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : `${Number.isInteger(Math.round(v * 1000) / 10) ? Math.round(v * 100) : (v * 100).toFixed(1)}%`;
export const weight = (g: number | null | undefined) => (g ? (g >= 1000 ? `${(g / 1000).toFixed(2).replace(/\.?0+$/, '')} kg` : `${g} g`) : '—');
