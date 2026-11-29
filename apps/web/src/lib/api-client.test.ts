import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiFetch,
  clearInFlightRefreshForTest,
  getAccessToken,
  refreshSession,
  setAccessToken,
} from './api-client';

describe('api-client', () => {
  afterEach(() => {
    clearInFlightRefreshForTest();
    vi.restoreAllMocks();
  });

  it('deduplicates concurrent refreshSession requests into one network call', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'fresh-token',
          user: { id: 'u1', email: 'a@b.test', name: 'Alice', roles: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const [a, b, c] = await Promise.all([
      refreshSession(),
      refreshSession(),
      refreshSession(),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a?.accessToken).toBe('fresh-token');
    expect(b?.accessToken).toBe('fresh-token');
    expect(c?.accessToken).toBe('fresh-token');
    expect(getAccessToken()).toBe('fresh-token');
  });

  it('retries once after 401 using refreshed access token', async () => {
    setAccessToken('expired-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'INVALID_TOKEN', message: 'Expired', details: {} }), {
          status: 401,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: 'new-token',
            user: { id: 'u1', email: 'a@b.test', name: 'Alice', roles: [] },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'u1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await apiFetch<{ id: string }>('/me');
    expect(result).toEqual({ id: 'u1' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
