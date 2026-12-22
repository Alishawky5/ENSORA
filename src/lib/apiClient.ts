export class ApiResponseError extends Error {
  status: number;
  code: string;
  isHtmlFallback: boolean;
  contentType: string;
  path: string;

  constructor(opts: {
    status: number;
    code: string;
    message: string;
    isHtmlFallback?: boolean;
    contentType?: string;
    path?: string;
  }) {
    super(opts.message);
    this.name = 'ApiResponseError';
    this.status = opts.status;
    this.code = opts.code;
    this.isHtmlFallback = Boolean(opts.isHtmlFallback);
    this.contentType = opts.contentType || '';
    this.path = opts.path || '';
  }
}

export function resolveApiBaseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const raw = (env?.VITE_API_BASE_URL || env?.VITE_API_URL || '').trim();
    return raw.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function buildApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = resolveApiBaseUrl();
  if (!base) return cleanPath;
  return `${base}${cleanPath}`;
}

export function isHtmlPayload(text: string, contentType = ''): boolean {
  const ct = contentType.toLowerCase();
  const trimmed = text.trim();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  return /^(<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(trimmed);
}

export async function parseApiJsonResponse<T = Record<string, unknown>>(
  res: Response,
  path: string
): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (isHtmlPayload(trimmed, contentType)) {
    if (
      typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
    ) {
      console.warn('[LINSORA API Diagnostic] Received HTML instead of JSON from API endpoint', {
        path,
        status: res.status,
        contentType,
      });
    }
    throw new ApiResponseError({
      status: res.status,
      code: 'API_HTML_RESPONSE',
      isHtmlFallback: true,
      contentType,
      path,
      message:
        'تعذر الوصول إلى خادم الـ API: أعاد الخادم صفحة HTML بدلاً من JSON. تأكد من تشغيل خادم Express أو ضبط VITE_API_BASE_URL بشكل صحيح.',
    });
  }

  let parsed: unknown = null;
  if (trimmed.length > 0) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      if (
        typeof import.meta !== 'undefined' &&
        (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
      ) {
        console.warn('[LINSORA API Diagnostic] Non-JSON response from API endpoint', {
          path,
          status: res.status,
          contentType,
        });
      }
      throw new ApiResponseError({
        status: res.status,
        code: 'API_INVALID_JSON',
        isHtmlFallback: false,
        contentType,
        path,
        message: `استجابة غير صالحة من الخادم (HTTP ${res.status}) — لم يُعد الخادم بيانات JSON.`,
      });
    }
  } else {
    parsed = {};
  }

  if (!res.ok) {
    const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      error?: string;
      code?: string;
    };
    throw new ApiResponseError({
      status: res.status,
      code: errObj.code || `API_HTTP_${res.status}`,
      isHtmlFallback: false,
      contentType,
      path,
      message: errObj.error || `API request failed (HTTP ${res.status})`,
    });
  }

  return parsed as T;
}

export async function apiFetchJson<T = Record<string, unknown>>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const headers = new Headers(init?.headers || {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  const res = await fetch(buildApiUrl(path), {
    ...init,
    headers,
  });
  return parseApiJsonResponse<T>(res, path);
}

export async function checkApiHealth(): Promise<{
  ok: boolean;
  isHtmlFallback: boolean;
  error?: string;
}> {
  try {
    await apiFetchJson('/api/health');
    return { ok: true, isHtmlFallback: false };
  } catch (err) {
    if (err instanceof ApiResponseError) {
      return { ok: false, isHtmlFallback: err.isHtmlFallback, error: err.message };
    }
    return {
      ok: false,
      isHtmlFallback: false,
      error: err instanceof Error ? err.message : 'API unreachable',
    };
  }
}

