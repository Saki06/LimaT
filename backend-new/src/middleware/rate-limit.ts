import { ClientRateLimitInfo, Options, rateLimit, RateLimitRequestHandler, Store } from "express-rate-limit";
import { IORedisAdapter } from "../infrastructure/redis/redis.adapter";
import { logger } from "../utils/logger";

const INCR_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

interface FallbackBucket {
  hits: number;
  resetTimeMs: number;
}

/**
 * Redis-backed express-rate-limit Store with atomic Lua window counters.
 * Fails safely to a local in-memory window store if Redis becomes unavailable
 * so API requests never crash with 500 while rate-limit protection remains active.
 */
export class RedisRateLimitStore implements Store {
  public readonly prefix: string;
  public readonly localKeys = false;
  private windowMs = 60_000;
  private readonly fallbackBuckets = new Map<string, FallbackBucket>();
  private lastFallbackWarnAt = 0;

  constructor(
    private readonly redis: IORedisAdapter,
    prefix: string
  ) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private fullKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  private logFallback(err: unknown): void {
    const now = Date.now();
    if (now - this.lastFallbackWarnAt > 30_000) {
      this.lastFallbackWarnAt = now;
      logger.warn(
        { prefix: this.prefix, errMessage: (err as Error)?.message ?? "Redis unavailable" },
        "Redis rate-limit store unavailable; falling back safely to local in-memory counter"
      );
    }
  }

  private static readonly MAX_FALLBACK_KEYS = 10_000;
  private static readonly SWEEP_INTERVAL_MS = 5_000;
  private static readonly EVICTION_SAMPLE_SIZE = 64;
  private lastSweepAt = 0;

  private fallbackIncrement(key: string): ClientRateLimitInfo {
    const now = Date.now();
    // WBR-M03: O(1) lookup FIRST so existing keys never trigger a scan or eviction
    const existing = this.fallbackBuckets.get(key);
    if (existing) {
      if (existing.resetTimeMs > now) {
        existing.hits += 1;
        return { totalHits: existing.hits, resetTime: new Date(existing.resetTimeMs) };
      }
      const resetTimeMs = now + this.windowMs;
      existing.hits = 1;
      existing.resetTimeMs = resetTimeMs;
      return { totalHits: 1, resetTime: new Date(resetTimeMs) };
    }

    // WBR-M03: Bounded memory with throttled sweep (at most once per SWEEP_INTERVAL_MS)
    if (this.fallbackBuckets.size >= RedisRateLimitStore.MAX_FALLBACK_KEYS) {
      if (now - this.lastSweepAt >= RedisRateLimitStore.SWEEP_INTERVAL_MS) {
        this.lastSweepAt = now;
        for (const [k, bucket] of this.fallbackBuckets) {
          if (bucket.resetTimeMs <= now) {
            this.fallbackBuckets.delete(k);
          }
        }
      }
      // If still full of unexpired keys, never FIFO-evict an active high-hit (blocked) attacker bucket.
      // Sample up to EVICTION_SAMPLE_SIZE entries for an expired or single-hit low-risk bucket; otherwise fail closed.
      if (this.fallbackBuckets.size >= RedisRateLimitStore.MAX_FALLBACK_KEYS) {
        let candidateKey: string | undefined;
        let checked = 0;
        for (const [k, bucket] of this.fallbackBuckets) {
          checked += 1;
          if (bucket.resetTimeMs <= now || bucket.hits <= 1) {
            candidateKey = k;
            break;
          }
          if (checked >= RedisRateLimitStore.EVICTION_SAMPLE_SIZE) {
            break;
          }
        }
        if (candidateKey !== undefined) {
          this.fallbackBuckets.delete(candidateKey);
        } else {
          // Fail closed for new high-cardinality rotating IPs rather than evicting rate-limited attackers
          return { totalHits: Number.MAX_SAFE_INTEGER, resetTime: new Date(now + this.windowMs) };
        }
      }
    }

    const resetTimeMs = now + this.windowMs;
    this.fallbackBuckets.set(key, { hits: 1, resetTimeMs });
    return { totalHits: 1, resetTime: new Date(resetTimeMs) };
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    try {
      const res = (await this.redis.eval(INCR_WINDOW_LUA, 1, this.fullKey(key), this.windowMs)) as [
        number | string,
        number | string,
      ];
      const totalHits = Number(res[0]);
      const pttlMs = Math.max(Number(res[1]), 1);
      return {
        totalHits,
        resetTime: new Date(Date.now() + pttlMs),
      };
    } catch (err) {
      this.logFallback(err);
      return this.fallbackIncrement(key);
    }
  }

  async decrement(key: string): Promise<void> {
    try {
      await this.redis.getClient().decr(this.fullKey(key));
    } catch (err) {
      this.logFallback(err);
      const existing = this.fallbackBuckets.get(key);
      if (existing && existing.hits > 0) {
        existing.hits -= 1;
      }
    }
  }

  async resetKey(key: string): Promise<void> {
    this.fallbackBuckets.delete(key);
    try {
      await this.redis.del(this.fullKey(key));
    } catch (err) {
      this.logFallback(err);
    }
  }
}

export function createApiRateLimiter(
  redis?: IORedisAdapter,
  overrides?: { windowMs?: number; max?: number; prefix?: string }
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: overrides?.windowMs ?? 60 * 1000,
    max: overrides?.max ?? 300,
    standardHeaders: true,
    legacyHeaders: false,
    store: redis ? new RedisRateLimitStore(redis, overrides?.prefix ?? "rl:api:") : undefined,
    message: {
      success: false,
      message: "Too many requests, please try again later",
      code: "RATE_LIMITED",
      meta: {},
    },
  });
}

export function createAuthRateLimiter(
  redis?: IORedisAdapter,
  overrides?: { windowMs?: number; max?: number; prefix?: string }
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: overrides?.windowMs ?? 15 * 60 * 1000,
    max: overrides?.max ?? 25,
    standardHeaders: true,
    legacyHeaders: false,
    store: redis ? new RedisRateLimitStore(redis, overrides?.prefix ?? "rl:auth:") : undefined,
    message: {
      success: false,
      message: "Too many authentication attempts, please try again later",
      code: "AUTH_RATE_LIMITED",
      meta: {},
    },
  });
}

/**
 * PAR-SEC-02: Strict 5 req / 15 min rate limiter for email-sending authentication endpoints
 * (`/register/challenge`, `/forgot-password`, `/resend-verification`) matching legacy `backend/`.
 */
export function createStrictEmailAuthRateLimiter(
  redis?: IORedisAdapter,
  overrides?: { windowMs?: number; max?: number; prefix?: string }
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: overrides?.windowMs ?? 15 * 60 * 1000,
    max: overrides?.max ?? 5,
    standardHeaders: true,
    legacyHeaders: false,
    store: redis ? new RedisRateLimitStore(redis, overrides?.prefix ?? "rl:auth:email:") : undefined,
    message: {
      success: false,
      message: "Too many verification or password-reset email requests. Please wait 15 minutes before trying again.",
      code: "EMAIL_AUTH_RATE_LIMITED",
      meta: {},
    },
  });
}

// Preserved default instances for backward compatibility when Redis is not injected
export const apiRateLimiter = createApiRateLimiter();
export const authRateLimiter = createAuthRateLimiter();
export const strictEmailAuthRateLimiter = createStrictEmailAuthRateLimiter();
