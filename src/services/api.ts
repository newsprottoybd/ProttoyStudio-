/**
 * Resilient API Service for Prottoy Studio Admin & Frontend
 * Equipped with timeout, fallback mechanisms, auth token management, and Bengali error messages.
 */

export function getWorkerUrl(): string {
  if (typeof window !== 'undefined' && (window as any).CLOUDFLARE_CONFIG?.API_URL) {
    return (window as any).CLOUDFLARE_CONFIG.API_URL;
  }
  return "https://news724media-theprottoy-world-999.techlimited-org.workers.dev";
}

const TOKEN_KEY = "bongoeye_session_token";

export function getSessionToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setSessionToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearSessionToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem('bongoeye_auth_session');
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem('bongoeye_auth_session');
    document.cookie = 'bongoeye_auth_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT; SameSite=None; Secure';
    document.cookie = 'bongoeye_auth_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT;';
    document.cookie = 'bongoeye_logged_out=1; Path=/; Max-Age=31536000; SameSite=None; Secure';
  } catch {}
}

export interface ApiResponse<T = any> {
  ok: boolean;
  status: number;
  data: T;
  error?: string;
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs: number = 10000
): Promise<ApiResponse<T>> {
  const token = getSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    ...(options.headers as Record<string, string> || {})
  };

  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Determine candidate URLs:
  let endpointsToTry: string[] = [];
  if (endpoint.startsWith('http')) {
    endpointsToTry = [endpoint];
  } else {
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    if (typeof window !== 'undefined') {
      const isPages = window.location.hostname.includes('pages.dev');
      const isLocal = window.location.hostname.includes('localhost') || window.location.hostname.includes('127.0.0.1') || window.location.hostname.includes('run.app');
      if (isPages) {
        // Cloudflare Pages with _worker.js supports same-origin /api calls directly.
        // Fall back to external worker if Pages returns static HTML / 404.
        endpointsToTry = [cleanEndpoint, `${getWorkerUrl()}${cleanEndpoint}`];
      } else if (isLocal) {
        // Local Node.js / Express backend with full D1 SQLite support
        endpointsToTry = [cleanEndpoint];
      } else {
        endpointsToTry = [cleanEndpoint, `${getWorkerUrl()}${cleanEndpoint}`];
      }
    } else {
      endpointsToTry = [cleanEndpoint];
    }
  }

  let lastError: Error | null = null;
  let lastStatus = 500;
  let lastData: any = null;

  for (const url of endpointsToTry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        ...options,
        headers,
        credentials: 'include',
        signal: controller.signal
      });
      clearTimeout(timer);

      lastStatus = res.status;
      const contentType = res.headers.get('content-type') || '';
      let data: any;

      if (contentType.includes('application/json')) {
        data = await res.json().catch(() => ({}));
      } else {
        const text = await res.text().catch(() => '');
        try {
          data = JSON.parse(text);
        } catch {
          data = { success: res.ok, message: text || `Status ${res.status}` };
        }
      }

      // If response is 404, 405 Method Not Allowed, or HTML error/SPA fallback page from a static host, and another candidate endpoint exists, try next candidate
      const isHtmlResponse = contentType.includes('text/html');
      const isCandidateFallback = res.status === 404 || res.status === 405 || isHtmlResponse;
      if (isCandidateFallback && endpointsToTry.indexOf(url) < endpointsToTry.length - 1) {
        lastData = data;
        continue;
      }

      let errorMessage: string | undefined = undefined;
      if (!res.ok) {
        if (res.status === 405) {
          errorMessage = 'অনুরোধের মেথড সমর্থিত নয় (Method Not Allowed - 405)।';
        } else {
          errorMessage = data?.message || data?.error || `অনুরোধ ব্যর্থ হয়েছে (${res.status})`;
        }
      }

      return {
        ok: res.ok,
        status: res.status,
        data,
        error: errorMessage
      };
    } catch (err: any) {
      clearTimeout(timer);
      if (err.name === 'AbortError') {
        lastError = new Error('অনুরোধটির সময়সীমা শেষ হয়ে গেছে (Timeout)। ইন্টারনেট সংযোগ বা সার্ভার পরীক্ষা করুন।');
      } else {
        lastError = err;
      }
    }
  }

  return {
    ok: false,
    status: lastStatus,
    data: lastData || {},
    error: lastError?.message || 'সার্ভারে সংযোগ করা সম্ভব হয়নি। ইন্টারনেট সংযোগ বা API ঠিকানা যাচাই করুন।'
  };
}

export function formatBanglaNumber(num: number | string | undefined | null): string {
  if (num === undefined || num === null || isNaN(Number(num))) return '০';
  return Number(num).toLocaleString('bn-BD');
}

export function formatBanglaDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('bn-BD', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return dateStr;
  }
}
