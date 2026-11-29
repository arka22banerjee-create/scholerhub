import { connection } from 'next/server';

function getApiBaseUrl(): string {
  const base = (process.env.API_INTERNAL_URL || 'http://localhost:4000').replace(/\/$/, '');
  return `${base}/api/v1`;
}

export async function fetchPublicApi<T>(path: string): Promise<T | null> {
  await connection();
  const normalized = path.startsWith('/') ? path : `/${path}`;
  try {
    const res = await fetch(`${getApiBaseUrl()}${normalized}`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchPublicApiStrict<T>(path: string): Promise<T> {
  await connection();
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const res = await fetch(`${getApiBaseUrl()}${normalized}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`API request failed: ${res.status}`);
  }
  return (await res.json()) as T;
}
