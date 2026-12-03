import type { RawSignal } from '../scoring/types';
import type { RedisWindowClient } from './types';

export interface WindowSignalMember {
  code: string;
  t: number;
  nodeKey: string | null;
  fingerprintId?: string;
}

export function signalWindowKey(sessionId: string): string {
  return `window:signals:${sessionId}`;
}

/**
 * Builds a deterministic sorted-set member string from code, t, and nodeKey
 * (plus fingerprintId when present) so retried batches do not double count.
 */
export function buildSignalMember(signal: RawSignal): string {
  const rawNodeKey = typeof signal.meta?.nodeKey === 'string' ? signal.meta.nodeKey.trim() : '';
  const nodeKey = rawNodeKey.length > 0 ? rawNodeKey : null;

  const rawFingerprintId =
    typeof signal.meta?.fingerprintId === 'string' ? signal.meta.fingerprintId.trim() : '';

  const payload: WindowSignalMember = {
    code: signal.code,
    t: signal.t,
    nodeKey,
  };

  if (rawFingerprintId.length > 0) {
    payload.fingerprintId = rawFingerprintId;
  }

  return JSON.stringify(payload);
}

export function parseSignalMember(member: string): RawSignal | null {
  try {
    const parsed = JSON.parse(member) as Partial<WindowSignalMember>;
    if (
      !parsed ||
      typeof parsed.code !== 'string' ||
      typeof parsed.t !== 'number' ||
      !Number.isFinite(parsed.t)
    ) {
      return null;
    }

    const meta: Record<string, string> = {};
    if (typeof parsed.nodeKey === 'string' && parsed.nodeKey.length > 0) {
      meta.nodeKey = parsed.nodeKey;
    }
    if (typeof parsed.fingerprintId === 'string' && parsed.fingerprintId.length > 0) {
      meta.fingerprintId = parsed.fingerprintId;
    }

    return {
      code: parsed.code,
      t: parsed.t,
      meta,
    };
  } catch {
    return null;
  }
}

/**
 * Records incoming signals into a per-session Redis sorted set, evicts entries
 * outside the sliding window, refreshes the key TTL, and returns active window signals.
 */
export async function recordAndReadSignalWindow(
  redis: RedisWindowClient,
  sessionId: string,
  signals: readonly RawSignal[],
  windowMs: number,
  nowMs: number = Date.now(),
): Promise<RawSignal[]> {
  const key = signalWindowKey(sessionId);
  const cutoff = nowMs - windowMs;

  await redis.zremrangebyscore(key, '-inf', cutoff);

  const zaddArgs: Array<string | number> = [];
  for (const signal of signals) {
    if (
      !signal ||
      typeof signal.code !== 'string' ||
      signal.code.length === 0 ||
      typeof signal.t !== 'number' ||
      !Number.isFinite(signal.t)
    ) {
      continue;
    }
    if (signal.t <= cutoff) {
      continue;
    }
    zaddArgs.push(signal.t, buildSignalMember(signal));
  }

  if (zaddArgs.length > 0) {
    await redis.zadd(key, ...zaddArgs);
  }

  await redis.pexpire(key, windowMs);

  const members = await redis.zrangebyscore(key, `(${cutoff}`, '+inf');
  const activeSignals: RawSignal[] = [];

  for (const member of members) {
    const parsed = parseSignalMember(member);
    if (parsed) {
      activeSignals.push(parsed);
    }
  }

  return activeSignals;
}
