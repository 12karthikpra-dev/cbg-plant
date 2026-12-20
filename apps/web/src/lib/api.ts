function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const val = (raw || fallback).trim().replace(/\/+$/, '');
  if (!val) return fallback;
  return val.startsWith('http://') || val.startsWith('https://') ? val : `https://${val}`;
}

export const COMMERCIAL_API_URL = normalizeBaseUrl(
  import.meta.env.VITE_COMMERCIAL_API_URL,
  'http://localhost:4001'
);
export const INTERNAL_ERP_API_URL = normalizeBaseUrl(
  import.meta.env.VITE_INTERNAL_ERP_API_URL,
  'http://localhost:4002'
);
export const EXCHANGE_API_URL = normalizeBaseUrl(
  import.meta.env.VITE_EXCHANGE_API_URL,
  'http://localhost:4003'
);

export function formatINR(paise: number): string {
  const rupees = Math.round((paise || 0) / 100);
  return '₹' + rupees.toLocaleString('en-IN');
}

export function formatDateIN(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
}

export function getTodayIndiaISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function addDaysIndiaISO(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match ? decodeURIComponent(match[2]) : null;
}

export function getCommercialSession() {
  const raw = localStorage.getItem('cbg_commercial_session');
  return raw ? JSON.parse(raw) : null;
}

export function setCommercialSession(data: unknown) {
  if (data) localStorage.setItem('cbg_commercial_session', JSON.stringify(data));
  else localStorage.removeItem('cbg_commercial_session');
}

export function getInternalSession() {
  const raw = localStorage.getItem('cbg_internal_session');
  return raw ? JSON.parse(raw) : null;
}

export function setInternalSession(data: unknown) {
  if (data) localStorage.setItem('cbg_internal_session', JSON.stringify(data));
  else localStorage.removeItem('cbg_internal_session');
}

export async function commercialFetch(path: string, options: RequestInit = {}) {
  const session = getCommercialSession();
  const csrf = readCookie('cbg_csrf');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(csrf ? { 'x-csrf-token': csrf } : {}),
    ...(options.headers as Record<string, string>),
  };
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  const res = await fetch(`${COMMERCIAL_API_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `Request failed (${res.status})`);
  return data;
}

export async function internalFetch(path: string, options: RequestInit = {}) {
  const session = getInternalSession();
  const csrf = readCookie('cbg_csrf');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(csrf ? { 'x-csrf-token': csrf } : {}),
    ...(options.headers as Record<string, string>),
  };
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  const res = await fetch(`${INTERNAL_ERP_API_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `Request failed (${res.status})`);
  return data;
}

export async function downloadProtectedFile(
  baseUrl: string,
  path: string,
  token: string | undefined,
  filename: string
) {
  const res = await fetch(`${baseUrl}${path}`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
