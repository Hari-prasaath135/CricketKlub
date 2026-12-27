const PRODUCTION_API_URL = 'https://cricketklub-api.onrender.com';

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Returns the configured HTTP origin for backend API requests.
 * - Uses `VITE_API_URL` when provided (with trailing slashes removed).
 * - In local dev (`vite`), returns `""` so requests continue using the Vite proxy.
 * - In production builds, falls back to the Render backend URL.
 */
export function getApiOrigin(): string {
  const configured = import.meta.env.VITE_API_URL?.trim();
  if (configured) {
    return stripTrailingSlashes(configured);
  }
  if (import.meta.env.DEV) {
    return '';
  }
  return PRODUCTION_API_URL;
}

/**
 * Builds a full API URL for a backend path (e.g. "/api/matches") without
 * duplicating the `/api` prefix even if `VITE_API_URL` ends with `/api`.
 */
export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getApiOrigin();
  if (!origin) {
    return normalizedPath;
  }
  if (origin.endsWith('/api') && normalizedPath.startsWith('/api/')) {
    return `${origin}${normalizedPath.slice(4)}`;
  }
  if (origin.endsWith('/api') && normalizedPath === '/api') {
    return origin;
  }
  return `${origin}${normalizedPath}`;
}

/**
 * Derives the WebSocket origin (`ws://` or `wss://`) from the configured API
 * origin. In local dev without `VITE_API_URL`, uses `window.location.host`
 * so the Vite `/ws` proxy works unchanged.
 */
export function getWsOrigin(): string {
  const origin = getApiOrigin();
  if (!origin) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}`;
  }
  const baseHttp = origin.endsWith('/api') ? origin.slice(0, -4) : origin;
  if (baseHttp.startsWith('https://')) {
    return `wss://${baseHttp.slice('https://'.length)}`;
  }
  if (baseHttp.startsWith('http://')) {
    return `ws://${baseHttp.slice('http://'.length)}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${baseHttp}`;
}
