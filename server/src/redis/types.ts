/**
 * Minimal ioredis-compatible interfaces for sliding window, debounce, presence,
 * summary counters, and distributed locks.
 */
export interface RedisWindowClient {
  zadd(key: string, ...args: Array<string | number>): Promise<number>;
  zremrangebyscore(key: string, min: number | string, max: number | string): Promise<number>;
  zrangebyscore(key: string, min: number | string, max: number | string): Promise<string[]>;
  pexpire(key: string, milliseconds: number): Promise<number>;
  set(key: string, value: string, ...args: Array<string | number>): Promise<string | null>;
  get(key: string): Promise<string | null>;
}

export interface RedisLike extends RedisWindowClient {
  zrem(key: string, ...members: string[]): Promise<number>;
  del(...keys: string[]): Promise<number>;
  hgetall(key: string): Promise<Record<string, string>>;
  hset(key: string, ...args: Array<string | number>): Promise<number>;
  hincrby(key: string, field: string, increment: number): Promise<number>;
  sadd(key: string, ...members: string[]): Promise<number>;
  srem(key: string, ...members: string[]): Promise<number>;
  scard(key: string): Promise<number>;
  smembers(key: string): Promise<string[]>;
}
