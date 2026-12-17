/**
 * Redis integration abstraction for Wave 1+ (BullMQ workers, Socket.IO adapter, distributed rate limiting).
 * Concrete ioredis / BullMQ adapter wiring is deferred to Waves 3-4.
 */
export interface RedisClientAdapter {
  ping(): Promise<string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<number>;
  disconnect(): Promise<void>;
}

export class NoopRedisAdapter implements RedisClientAdapter {
  async ping(): Promise<string> {
    return "PONG";
  }
  async get(): Promise<string | null> {
    return null;
  }
  async set(): Promise<void> {}
  async del(): Promise<number> {
    return 0;
  }
  async disconnect(): Promise<void> {}
}
