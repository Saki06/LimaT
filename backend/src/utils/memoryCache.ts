interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Lightweight bounded in-memory TTL cache for reducing repeated remote DB round-trips.
 * Automatically bypassed in NODE_ENV=test so tests always observe live database state.
 */
export class MemoryTTLCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  private isDisabled(): boolean {
    return process.env.NODE_ENV === 'test';
  }

  get<T>(key: string): T | undefined {
    if (this.isDisabled()) return undefined;
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    if (this.isDisabled() || ttlMs <= 0) return;

    // Evict oldest entry when capacity is reached
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  deleteByPrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }
}

export const appCache = new MemoryTTLCache(1000);
