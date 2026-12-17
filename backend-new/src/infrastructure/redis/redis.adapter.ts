import { ConnectionOptions } from "bullmq";
import Redis, { RedisOptions } from "ioredis";
import { logger } from "../../utils/logger";
import { RedisClientAdapter } from "../../utils/redis.interface";

export interface IORedisAdapterConfig {
  url?: string;
  host?: string;
  port?: number;
  password?: string;
  db?: number;
  tls?: boolean;
  keyPrefix?: string;
  connectTimeoutMs?: number;
  maxRetriesPerRequest?: number | null;
  lazyConnect?: boolean;
}

/**
 * Strips any username/password credentials from a Redis URL before logging.
 */
export function sanitizeRedisEndpoint(config: IORedisAdapterConfig): string {
  if (config.url) {
    try {
      const parsed = new URL(config.url);
      const host = parsed.hostname || "localhost";
      const port = parsed.port || "6379";
      const db = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
      return `${parsed.protocol}//${host}:${port}${db}`;
    } catch {
      return "redis://<redacted>";
    }
  }
  const scheme = config.tls ? "rediss" : "redis";
  return `${scheme}://${config.host ?? "127.0.0.1"}:${config.port ?? 6379}/${config.db ?? 0}`;
}

export function buildIORedisOptions(
  config: IORedisAdapterConfig,
  overrides: Partial<RedisOptions> = {}
): RedisOptions {
  const base: RedisOptions = {
    connectTimeout: config.connectTimeoutMs ?? 5000,
    maxRetriesPerRequest: config.maxRetriesPerRequest === undefined ? 3 : config.maxRetriesPerRequest,
    enableReadyCheck: true,
    lazyConnect: config.lazyConnect ?? false,
    retryStrategy(times: number): number {
      const delay = Math.min(times * 100, 3000);
      return delay;
    },
    reconnectOnError(err: Error): boolean {
      const msg = err.message ?? "";
      return msg.includes("READONLY") || msg.includes("ECONNRESET") || msg.includes("ETIMEDOUT");
    },
    ...overrides,
  };

  if (config.url) {
    const parsed = new URL(config.url);
    if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
      throw new Error(
        `SECURITY VIOLATION (WCR-I03): Redis URL must use redis:// or rediss:// protocol (got '${parsed.protocol}')`
      );
    }
    base.host = parsed.hostname || "127.0.0.1";
    base.port = parsed.port ? Number(parsed.port) : 6379;
    if (parsed.password) {
      base.password = decodeURIComponent(parsed.password);
    } else if (config.password) {
      base.password = config.password;
    }
    if (parsed.username) {
      base.username = decodeURIComponent(parsed.username);
    }
    if (parsed.pathname && parsed.pathname.length > 1) {
      const dbNum = Number(parsed.pathname.slice(1));
      if (!Number.isNaN(dbNum)) {
        base.db = dbNum;
      }
    }
    if (parsed.protocol === "rediss:" || config.tls) {
      base.tls = { minVersion: "TLSv1.2", rejectUnauthorized: true };
    }
  } else {
    base.host = config.host ?? "127.0.0.1";
    base.port = config.port ?? 6379;
    if (config.password) {
      base.password = config.password;
    }
    if (config.db !== undefined) {
      base.db = config.db;
    }
    if (config.tls) {
      base.tls = { minVersion: "TLSv1.2", rejectUnauthorized: true };
    }
  }

  if (config.keyPrefix) {
    base.keyPrefix = config.keyPrefix;
  }

  return base;
}

/**
 * Production-quality ioredis adapter with lifecycle management, sanitized logging,
 * exponential backoff reconnection, and graceful shutdown.
 */
export class IORedisAdapter implements RedisClientAdapter {
  private readonly client: Redis;
  private readonly endpointLabel: string;
  private readonly rawConfig: IORedisAdapterConfig;
  private closed = false;

  constructor(config: IORedisAdapterConfig) {
    this.rawConfig = { ...config };
    this.endpointLabel = sanitizeRedisEndpoint(config);
    const options = buildIORedisOptions(config);
    this.client = new Redis(options);

    this.client.on("ready", () => {
      logger.info({ redis: this.endpointLabel }, "Redis connection ready");
    });

    this.client.on("reconnecting", (delayMs: number) => {
      logger.warn({ redis: this.endpointLabel, delayMs }, "Redis reconnecting");
    });

    this.client.on("error", (err: Error) => {
      // WCR-L03: Never log raw credentials, URLs, or tokens embedded in third-party error strings
      const safeMessage = (err.message ?? "Unknown Redis error")
        .replace(/\b(?:postgres(?:ql)?|rediss?|https?|amqp|smtp):\/\/[^\s"'`]+/gi, "[REDACTED_URL]")
        .replace(/(password|secret|token|apikey|api_key)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
        .slice(0, 200);
      logger.warn(
        {
          redis: this.endpointLabel,
          code: (err as NodeJS.ErrnoException).code ?? "REDIS_ERROR",
          errMessage: safeMessage,
        },
        "Redis client error"
      );
    });

    this.client.on("end", () => {
      logger.info({ redis: this.endpointLabel }, "Redis connection closed");
    });
  }

  getClient(): Redis {
    return this.client;
  }

  getStatus(): string {
    return this.client.status;
  }

  /**
   * Returns a BullMQ-compatible connection options object (maxRetriesPerRequest: null).
   */
  getBullMQConnectionOptions(): ConnectionOptions {
    const opts = buildIORedisOptions(
      { ...this.rawConfig, keyPrefix: undefined, lazyConnect: false },
      { maxRetriesPerRequest: null, enableReadyCheck: true }
    );
    return {
      host: opts.host,
      port: opts.port,
      username: opts.username,
      password: opts.password,
      db: opts.db,
      tls: opts.tls,
      connectTimeout: opts.connectTimeout,
      retryStrategy: opts.retryStrategy,
      reconnectOnError: opts.reconnectOnError,
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    } as ConnectionOptions;
  }

  async connect(): Promise<void> {
    if (this.client.status === "ready" || this.client.status === "connecting") {
      return;
    }
    await this.client.connect();
  }

  async ping(): Promise<string> {
    return this.client.ping();
  }

  async isHealthy(timeoutMs = 1500): Promise<boolean> {
    if (this.closed) {
      return false;
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      // WBR-L04: Always unref and clearTimeout on completion so health polls never leak ref'd timers
      const pong = await Promise.race([
        this.client.ping(),
        new Promise<string>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Redis ping timeout")), timeoutMs);
          timer.unref();
        }),
      ]);
      return pong === "PONG";
    } catch {
      return false;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds !== undefined && ttlSeconds > 0) {
      await this.client.set(key, value, "EX", ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  async del(key: string): Promise<number> {
    return this.client.del(key);
  }

  async eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown> {
    return this.client.eval(script, numKeys, ...args);
  }

  async disconnect(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    let timer: NodeJS.Timeout | undefined;
    try {
      if (this.client.status === "ready" || this.client.status === "connecting" || this.client.status === "connect") {
        await Promise.race([
          this.client.quit(),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 2000);
            timer.unref();
          }),
        ]);
      }
    } catch {
      // Fallback to immediate disconnect below
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
      this.client.disconnect();
    }
  }
}
