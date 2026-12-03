/**
 * Lightweight per-socket sliding-window rate limiter.
 */
export class SocketRateLimiter {
  private readonly maxEvents: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options?: { maxEvents?: number; windowMs?: number; now?: () => number }) {
    this.maxEvents = options?.maxEvents ?? 20;
    this.windowMs = options?.windowMs ?? 10_000;
    this.now = options?.now ?? (() => Date.now());
  }

  allow(socketId: string): boolean {
    const nowMs = this.now();
    const cutoff = nowMs - this.windowMs;
    const timestamps = this.buckets.get(socketId) ?? [];

    let firstValid = 0;
    while (firstValid < timestamps.length && timestamps[firstValid] <= cutoff) {
      firstValid += 1;
    }
    const active = firstValid > 0 ? timestamps.slice(firstValid) : timestamps;

    if (active.length >= this.maxEvents) {
      this.buckets.set(socketId, active);
      return false;
    }

    active.push(nowMs);
    this.buckets.set(socketId, active);
    return true;
  }

  clear(socketId: string): void {
    this.buckets.delete(socketId);
  }
}
