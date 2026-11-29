import { buildApiUrl } from './api-url';
import type { ApiErrorPayload, AuthSessionResponse, UserProfile } from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload.code;
    this.details = payload.details;
  }
}

let accessToken: string | null = null;
let inFlightRefresh: Promise<AuthSessionResponse | null> | null = null;
let onSessionChange: ((user: UserProfile | null) => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setSessionListener(listener: ((user: UserProfile | null) => void) | null): void {
  onSessionChange = listener;
}

export function clearInFlightRefreshForTest(): void {
  inFlightRefresh = null;
  accessToken = null;
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const data = (await response.json()) as Partial<ApiErrorPayload>;
    return new ApiError(response.status, {
      code: typeof data.code === 'string' ? data.code : 'HTTP_ERROR',
      message: typeof data.message === 'string' ? data.message : response.statusText || 'Request failed',
      details:
        typeof data.details === 'object' && data.details !== null
          ? (data.details as Record<string, unknown>)
          : {},
    });
  } catch {
    return new ApiError(response.status, {
      code: 'HTTP_ERROR',
      message: response.statusText || 'Request failed',
      details: {},
    });
  }
}

/**
 * Performs a single shared in-flight refresh request so concurrent callers
 * (initial mount, 401 retries) do not trigger refresh token reuse detection.
 */
export async function refreshSession(): Promise<AuthSessionResponse | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    try {
      const response = await fetch(buildApiUrl('/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'scholarhub',
        },
      });
      if (!response.ok) {
        accessToken = null;
        onSessionChange?.(null);
        return null;
      }
      const data = (await response.json()) as AuthSessionResponse;
      accessToken = data.accessToken;
      onSessionChange?.(data.user);
      return data;
    } catch {
      accessToken = null;
      onSessionChange?.(null);
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export interface ApiFetchOptions extends RequestInit {
  skipAuthRetry?: boolean;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { skipAuthRetry = false, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);

  if (rest.body && !(rest.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  const response = await fetch(buildApiUrl(path), {
    ...rest,
    credentials: 'include',
    headers,
  });

  if (response.status === 401 && !skipAuthRetry) {
    const refreshed = await refreshSession();
    if (refreshed) {
      const retryHeaders = new Headers(rawHeaders);
      if (rest.body && !(rest.body instanceof FormData) && !retryHeaders.has('Content-Type')) {
        retryHeaders.set('Content-Type', 'application/json');
      }
      retryHeaders.set('Authorization', `Bearer ${refreshed.accessToken}`);
      const retryResponse = await fetch(buildApiUrl(path), {
        ...rest,
        credentials: 'include',
        headers: retryHeaders,
      });
      if (!retryResponse.ok) {
        throw await parseError(retryResponse);
      }
      if (retryResponse.status === 204) {
        return undefined as T;
      }
      return (await retryResponse.json()) as T;
    }
  }

  if (!response.ok) {
    throw await parseError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
