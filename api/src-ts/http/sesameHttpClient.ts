import { getSesameConfig } from '../config';

/**
 * Minimal read-only client for Sesame's public API (time tracking: employees, departments,
 * schedules, work entries/pauses). Results are cached in memory for a short TTL - the Reporte
 * Asistencia reads straight from Sesame on demand (no sync table), and a manager paging back and
 * forth between weeks shouldn't re-fetch every page each time.
 */

interface Paged<T> {
  data: T[];
  meta?: { currentPage: number; lastPage: number; total: number };
}

const cache = new Map<string, { at: number; value: unknown }>();

async function getJson<T>(path: string): Promise<T> {
  const { url, apiKey } = getSesameConfig();
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(`${url}${path}`, { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } });
    if (res.ok) return (await res.json()) as T;
    // Back off on rate limiting / transient errors, a few times at most.
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    throw new Error(`Sesame ${res.status} on ${path.split('?')[0]}`);
  }
}

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Every page of a paginated list endpoint (fetches page 1, then the rest in parallel). */
export async function getAllPages<T>(path: string, limit = 200): Promise<T[]> {
  const sep = path.includes('?') ? '&' : '?';
  const first = await getJson<Paged<T>>(`${path}${sep}limit=${limit}&page=1`);
  const lastPage = first.meta?.lastPage ?? 1;
  const rest = await mapLimit(
    Array.from({ length: Math.max(0, lastPage - 1) }, (_, i) => i + 2),
    6,
    (page) => getJson<Paged<T>>(`${path}${sep}limit=${limit}&page=${page}`),
  );
  return [first, ...rest].flatMap((p) => p.data ?? []);
}

export async function getOne<T>(path: string): Promise<T> {
  return (await getJson<{ data: T }>(path)).data;
}

/** Runs `fn` over `items` with at most `limit` requests in flight. */
export async function mapLimit<I, O>(items: I[], limit: number, fn: (item: I) => Promise<O>): Promise<O[]> {
  const out: O[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
