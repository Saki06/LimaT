import { Redis } from '@upstash/redis';
import { appCache } from './memoryCache';

let redisClient: Redis | null | undefined;

function getRedisClient(): Redis | null {
  if (process.env.NODE_ENV === 'test') return null;
  if (redisClient !== undefined) return redisClient;

  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!url || !token) {
    redisClient = null;
    return null;
  }

  redisClient = new Redis({ url, token });
  return redisClient;
}

export function isRedisConfigured(): boolean {
  return Boolean(getRedisClient());
}

/**
 * Two-tier cache lookup: checks L1 in-memory cache first, then Upstash Redis.
 * Fails open on Redis errors so application requests never break.
 */
export async function cacheGet<T>(key: string): Promise<T | undefined> {
  if (process.env.NODE_ENV === 'test') return undefined;

  const localHit = appCache.get<T>(key);
  if (localHit !== undefined) return localHit;

  const client = getRedisClient();
  if (!client) return undefined;

  try {
    const remote = await client.get<T>(key);
    if (remote !== null && remote !== undefined) {
      appCache.set(key, remote, 15_000);
      return remote;
    }
  } catch {
    // Non-blocking fail-open on transient Redis connectivity issues
  }

  return undefined;
}

/**
 * Writes to both L1 in-memory cache and Upstash Redis (when configured).
 */
export function cacheSet<T>(key: string, value: T, ttlMs: number): void {
  if (process.env.NODE_ENV === 'test' || ttlMs <= 0) return;

  appCache.set(key, value, ttlMs);

  const client = getRedisClient();
  if (!client) return;

  void client.set(key, value, { px: Math.max(1000, Math.round(ttlMs)) }).catch(() => {
    // Non-blocking fail-open
  });
}

/**
 * Deletes a key from both L1 in-memory cache and Upstash Redis.
 */
export function cacheDelete(key: string): void {
  appCache.delete(key);

  const client = getRedisClient();
  if (!client) return;

  void client.del(key).catch(() => {
    // Non-blocking fail-open
  });
}

/**
 * Deletes all keys matching a prefix from L1 in-memory cache and Upstash Redis.
 */
export function cacheDeleteByPrefix(prefix: string): void {
  appCache.deleteByPrefix(prefix);

  const client = getRedisClient();
  if (!client) return;

  void (async () => {
    try {
      const keys = await client.keys(`${prefix}*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
    } catch {
      // Non-blocking fail-open
    }
  })();
}
