// API base resolution for The Fashion Xpress frontend.
//
// Priority:
// 1. VITE_API_URL baked in at build time (set in Vercel project env vars).
//    A trailing "/api" or "/" is stripped so callers can always append "/api/...".
// 2. Hostname fallback (no env var set):
//    - Vercel preview/branch deployments -> the dark-tfx-integration branch API
//      alias, so preview frontend talks to preview API (same branch), never to
//      the old Render service (fashionxpress.onrender.com), which does not have
//      the current WhatsApp OTP / trial-order backend or env vars.
//    - Production domains -> the production API project alias.
// 3. Localhost -> "" (Vite dev proxy / same-origin relative /api calls).
const PREVIEW_API_BASE =
  'https://fashion-xpress-api-server-git-2f1694-prateek2007-cmds-projects.vercel.app';
const PRODUCTION_API_BASE = 'https://fashion-xpress-api-server.vercel.app';

function normalizeApiBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/\/api$/, '');
}

export function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_URL as string | undefined;
  if (fromEnv && fromEnv.trim()) {
    return normalizeApiBase(fromEnv);
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return '';
    if (host.endsWith('.vercel.app')) return PREVIEW_API_BASE;
    return PRODUCTION_API_BASE;
  }
  return '';
}
