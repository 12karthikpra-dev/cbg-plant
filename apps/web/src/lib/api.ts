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
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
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
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  const res = await fetch(`${COMMERCIAL_API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `Request failed (${res.status})`);
  return data;
}

export async function internalFetch(path: string, options: RequestInit = {}) {
  const session = getInternalSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  const res = await fetch(`${INTERNAL_ERP_API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `Request failed (${res.status})`);
  return data;
}
