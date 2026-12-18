/**
 * Centralized HTTP client, URL validation, envelope adapter, and single-flight
 * JWT refresh lifecycle for Newtoz LMS backend-new (/api/v1).
 */

export interface BackendResponseMeta {
  requestId?: string;
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface ApiSuccessEnvelope<T = any> {
  success: true;
  message: string;
  data: T;
  meta?: BackendResponseMeta;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

export interface ApiErrorEnvelope {
  success: false;
  message: string;
  code?: string;
  details?: unknown;
  meta?: BackendResponseMeta;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(params: {
    message: string;
    status: number;
    code?: string;
    details?: unknown;
    requestId?: string;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code || 'API_ERROR';
    this.details = params.details;
    this.requestId = params.requestId;
  }
}

const DEFAULT_LOCAL_API_URL = 'http://localhost:5000/api/v1';

/**
 * Normalizes a base API URL to target backend-new's /api/v1 prefix cleanly
 * without double-appending /v1 or breaking explicit full paths.
 */
export function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (/\/api\/v1$/i.test(trimmed)) return trimmed;
  if (/\/api$/i.test(trimmed)) return `${trimmed}/v1`;
  return trimmed;
}

/**
 * Resolves and validates the centralized API base URL.
 * Fails closed in production if NEXT_PUBLIC_API_URL is missing, malformed, non-HTTPS,
 * or targets localhost (unless ALLOW_LOCAL_PROD_BUILD === 'true').
 */
export function resolveApiBaseUrl(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): string {
  const isProduction = env.NODE_ENV === 'production';
  const configuredUrl = env.NEXT_PUBLIC_API_URL?.trim();

  if (!isProduction) {
    if (!configuredUrl) {
      return DEFAULT_LOCAL_API_URL;
    }
    try {
      const parsed = new URL(configuredUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Invalid protocol "${parsed.protocol}". Only "http:" and "https:" are allowed.`);
      }
      return normalizeApiBaseUrl(configuredUrl);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`FATAL CONFIGURATION ERROR: Invalid NEXT_PUBLIC_API_URL ("${configuredUrl}"): ${msg}`);
    }
  }

  if (!configuredUrl) {
    if (env.ALLOW_LOCAL_PROD_BUILD === 'true') {
      return DEFAULT_LOCAL_API_URL;
    }
    throw new Error(
      'FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL environment variable is required in production. ' +
      'Silent fallback to localhost is strictly prohibited in production mode.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(configuredUrl);
  } catch {
    throw new Error(`FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL is not a valid URL: "${configuredUrl}".`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL must use http: or https: protocol. Received "${parsed.protocol}".`
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (isLocalhost && env.ALLOW_LOCAL_PROD_BUILD !== 'true') {
    throw new Error(
      `FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL cannot target localhost in production mode ("${configuredUrl}").`
    );
  }

  if (parsed.protocol !== 'https:' && env.ALLOW_LOCAL_PROD_BUILD !== 'true') {
    throw new Error(
      `FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL must use HTTPS protocol in production mode. Received "${parsed.protocol}".`
    );
  }

  return normalizeApiBaseUrl(configuredUrl);
}

/**
 * Resolves the Socket.IO origin from NEXT_PUBLIC_SOCKET_URL or API_BASE_URL (stripping /api or /api/v1).
 */
export function resolveSocketBaseUrl(
  apiBaseUrl: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): string {
  const configured = env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (configured) {
    const parsed = new URL(configured);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Invalid NEXT_PUBLIC_SOCKET_URL protocol: ${parsed.protocol}`);
    }
    return configured.replace(/\/+$/, '');
  }
  return apiBaseUrl.replace(/\/api(?:\/v1)?\/?$/i, '');
}

export const API_BASE_URL = resolveApiBaseUrl();

// ---- Token & Refresh Token Lifecycle ----

const ACCESS_TOKEN_KEY = 'lms_token';
const REFRESH_TOKEN_KEY = 'lms_refresh_token';

type SessionInvalidHandler = (reason: string) => void;
const sessionInvalidListeners = new Set<SessionInvalidHandler>();

export function onSessionInvalidated(listener: SessionInvalidHandler): () => void {
  sessionInvalidListeners.add(listener);
  return () => {
    sessionInvalidListeners.delete(listener);
  };
}

function notifySessionInvalidated(reason: string): void {
  for (const listener of sessionInvalidListeners) {
    try {
      listener(reason);
    } catch {
      // Never allow listener errors to break auth cleanup
    }
  }
}

/**
 * Decodes the public `exp` claim of a JWT without verifying its signature
 * so the client can proactively rotate an expiring access token before firing
 * parallel authenticated requests.
 */
function isJwtExpiringSoon(token: string, bufferSeconds = 30): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded) as { exp?: unknown };
    if (typeof payload?.exp !== 'number') return false;
    return payload.exp * 1000 <= Date.now() + bufferSeconds * 1000;
  } catch {
    return false;
  }
}

export const tokenStore = {
  getAccess(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  },
  setAccess(token: string): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
  },
  getRefresh(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  },
  setRefresh(token: string): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(REFRESH_TOKEN_KEY, token);
  },
  clearAll(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  },
};

let refreshInFlight: Promise<string | null> | null = null;

/**
 * Single-flight atomic refresh token rotation against POST /api/v1/auth/refresh.
 * Prevents concurrent refresh races (which would trip backend replay protection)
 * and clears invalid local auth state if the session is revoked or expired.
 */
export async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }
  const currentRefreshToken = tokenStore.getRefresh();
  if (!currentRefreshToken) {
    return null;
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: currentRefreshToken }),
      });
      const payload = (await response.json().catch(() => null)) as
        | ApiSuccessEnvelope<{
            tokens?: { accessToken?: string; refreshToken?: string };
            accessToken?: string;
            refreshToken?: string;
          }>
        | ApiErrorEnvelope
        | null;

      const nextAccessToken =
        payload && payload.success
          ? payload.data?.tokens?.accessToken ?? payload.data?.accessToken
          : undefined;
      const nextRefreshToken =
        payload && payload.success
          ? payload.data?.tokens?.refreshToken ?? payload.data?.refreshToken
          : undefined;

      if (!response.ok || !payload || !payload.success || !nextAccessToken) {
        tokenStore.clearAll();
        notifySessionInvalidated(
          (payload && !payload.success && payload.code) || 'SESSION_EXPIRED'
        );
        return null;
      }

      tokenStore.setAccess(nextAccessToken);
      if (nextRefreshToken) {
        tokenStore.setRefresh(nextRefreshToken);
      }
      return nextAccessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  auth?: boolean;
  retryOnUnauthorized?: boolean;
}

/**
 * Executes a typed HTTP request against backend-new (/api/v1) with:
 * - Standardized ApiError extraction (status, code, message, details, requestId)
 * - Automatic single-flight refresh on 401 (disabled for auth endpoints)
 * - Timeout + caller AbortSignal composition
 * - Safe JSON and FormData handling
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiRequest<T = any>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<ApiSuccessEnvelope<T>> {
  const {
    method = 'GET',
    body,
    headers = {},
    signal,
    timeoutMs = 20_000,
    auth = true,
    retryOnUnauthorized = true,
  } = options;

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const url = path.startsWith('http://') || path.startsWith('https://')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;

  const executeFetch = async (bearerToken: string | null): Promise<Response> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const reqHeaders: Record<string, string> = {
        ...(!isFormData && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(auth && bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
        ...headers,
      };
      return await fetch(url, {
        method,
        headers: reqHeaders,
        body:
          body === undefined
            ? undefined
            : isFormData
              ? (body as FormData)
              : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err: unknown) {
      if (timedOut) {
        throw new ApiError({
          status: 408,
          code: 'REQUEST_TIMEOUT',
          message: `Request timed out after ${timeoutMs}ms`,
        });
      }
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new ApiError({
          status: 499,
          code: 'REQUEST_ABORTED',
          message: 'Request was aborted',
        });
      }
      if (err instanceof ApiError) {
        throw err;
      }
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  };

  let initialToken = auth ? tokenStore.getAccess() : null;
  if (
    auth &&
    retryOnUnauthorized &&
    initialToken &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/refresh') &&
    tokenStore.getRefresh() &&
    isJwtExpiringSoon(initialToken)
  ) {
    const refreshed = await refreshAccessTokenSingleFlight();
    if (refreshed) {
      initialToken = refreshed;
    }
  }
  let response = await executeFetch(initialToken);

  if (
    response.status === 401 &&
    auth &&
    retryOnUnauthorized &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/refresh') &&
    tokenStore.getRefresh()
  ) {
    // Do NOT trigger token refresh / session wipe if the 401 came from nonce-broker rejecting
    // a privileged role (ADMIN/SUPER_ADMIN) on a user-plane endpoint (BUG-ADMIN-E2E-003).
    const peeked = (await response.clone().json().catch(() => null)) as ApiErrorEnvelope | null;
    if (peeked?.code !== 'BROKER_AUTH_REJECTED') {
      const refreshed = await refreshAccessTokenSingleFlight();
      if (refreshed) {
        response = await executeFetch(refreshed);
      }
    }
  }

  const parsed = (await response.json().catch(() => null)) as
    | ApiSuccessEnvelope<T>
    | ApiErrorEnvelope
    | null;

  if (!response.ok || !parsed || parsed.success === false) {
    const errPayload = parsed && !parsed.success ? parsed : null;
    throw new ApiError({
      status: response.status,
      code: errPayload?.code || `HTTP_${response.status}`,
      message: errPayload?.message || `Request failed with HTTP ${response.status}`,
      details: errPayload?.details,
      requestId: errPayload?.meta?.requestId,
    });
  }

  return parsed;
}

/**
 * Convenience wrapper around apiRequest() for legacy UI callers that inspect
 * `res.success` instead of catching ApiError. Still executes full centralized
 * /api/v1 resolution, single-flight 401 refresh, timeout, and AbortSignal logic.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiRequestEnvelope<T = any>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<ApiSuccessEnvelope<T> | (ApiErrorEnvelope & { data?: T })> {
  try {
    return await apiRequest<T>(path, options);
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      return {
        success: false,
        code: err.code,
        message: err.message,
        details: err.details,
        ...(err.requestId ? { meta: { requestId: err.requestId } } : {}),
      };
    }
    return {
      success: false,
      code: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Network request failed',
    };
  }
}
