import type { Severity } from '../scoring/types';
import type { RedisLike } from './types';

export type SessionStatus = 'ONLINE' | 'OFFLINE' | 'ENDED';
export type MaxSeverity = 'NONE' | Severity;

export const PRESENCE_ZSET_KEY = 'presence:sessions';
export const DEFAULT_OFFLINE_THRESHOLD_MS = 30_000;
export const PRESENCE_STATE_TTL_MS = 24 * 60 * 60 * 1000;
const PRESENCE_LOCK_TTL_MS = 5_000;

export function presenceStateKey(sessionId: string): string {
  return `presence:state:${sessionId}`;
}

export function presenceLockKey(sessionId: string): string {
  return `lock:presence:${sessionId}`;
}

export function examOnlineSetKey(examId: string): string {
  return `exam:online:${examId}`;
}

export interface SessionStatusEvent {
  examId: string;
  sessionId: string;
  status: SessionStatus;
  focused: boolean;
  flagCount: number;
  maxSeverity: MaxSeverity;
}

export interface SessionPresenceSeed {
  sessionId: string;
  examId: string;
  status: SessionStatus;
  focused: boolean;
  flagCount: number;
  maxSeverity: MaxSeverity;
}

export interface PresenceDependencies {
  redis: RedisLike;
  loadSessionState?: (sessionId: string) => Promise<SessionPresenceSeed | null>;
  persistSessionChange: (update: {
    sessionId: string;
    status: SessionStatus;
    focused: boolean;
    lastHeartbeat?: Date;
  }) => Promise<void>;
  emitSessionStatus: (event: SessionStatusEvent) => void | Promise<void>;
  now?: () => number;
}

function parseMaxSeverity(raw: string | undefined): MaxSeverity {
  if (raw === 'LOW' || raw === 'MED' || raw === 'HIGH') {
    return raw;
  }
  return 'NONE';
}

function parseStatus(raw: string | undefined): SessionStatus | null {
  if (raw === 'ONLINE' || raw === 'OFFLINE' || raw === 'ENDED') {
    return raw;
  }
  return null;
}

async function withSessionLock<T>(
  redis: RedisLike,
  sessionId: string,
  fn: () => Promise<T>,
): Promise<{ acquired: boolean; result?: T }> {
  const lockKey = presenceLockKey(sessionId);
  const acquired = await redis.set(lockKey, '1', 'PX', PRESENCE_LOCK_TTL_MS, 'NX');
  if (acquired !== 'OK') {
    return { acquired: false };
  }
  try {
    const result = await fn();
    return { acquired: true, result };
  } finally {
    await redis.del(lockKey);
  }
}

/**
 * Updates Redis presence state on a candidate heartbeat.
 * - Never revives an ENDED session.
 * - Persists to MongoDB and emits session:status only when status or focused changes.
 */
export async function recordHeartbeat(
  deps: PresenceDependencies,
  input: {
    sessionId: string;
    examId: string;
    focused: boolean;
    seed?: Omit<SessionPresenceSeed, 'sessionId' | 'examId'>;
  },
): Promise<{ changed: boolean; ended: boolean; status: SessionStatus }> {
  const nowMs = deps.now ? deps.now() : Date.now();
  const stateKey = presenceStateKey(input.sessionId);

  const locked = await withSessionLock(deps.redis, input.sessionId, async () => {
    let raw = await deps.redis.hgetall(stateKey);
    let currentStatus = parseStatus(raw.status);

    if (!currentStatus && deps.loadSessionState) {
      const loaded = await deps.loadSessionState(input.sessionId);
      if (loaded) {
        currentStatus = loaded.status;
        await deps.redis.hset(
          stateKey,
          'examId',
          loaded.examId,
          'status',
          loaded.status,
          'focused',
          loaded.focused ? '1' : '0',
          'flagCount',
          String(loaded.flagCount),
          'maxSeverity',
          loaded.maxSeverity,
          'lastSeenMs',
          String(nowMs),
        );
        await deps.redis.pexpire(stateKey, PRESENCE_STATE_TTL_MS);
        raw = await deps.redis.hgetall(stateKey);
      }
    }

    if (currentStatus === 'ENDED') {
      await deps.redis.zrem(PRESENCE_ZSET_KEY, input.sessionId);
      await deps.redis.srem(examOnlineSetKey(raw.examId || input.examId), input.sessionId);
      return { changed: false, ended: true, status: 'ENDED' as const };
    }

    const prevStatus: SessionStatus = currentStatus ?? input.seed?.status ?? 'OFFLINE';
    const prevFocused =
      raw.focused !== undefined ? raw.focused === '1' : (input.seed?.focused ?? true);
    const flagCount =
      raw.flagCount !== undefined ? Number(raw.flagCount) : (input.seed?.flagCount ?? 0);
    const maxSeverity: MaxSeverity =
      raw.maxSeverity !== undefined
        ? parseMaxSeverity(raw.maxSeverity)
        : (input.seed?.maxSeverity ?? 'NONE');
    const examId = raw.examId || input.examId;

    const statusChanged = prevStatus !== 'ONLINE';
    const focusedChanged = prevFocused !== input.focused;
    const changed = statusChanged || focusedChanged || currentStatus === null;

    await deps.redis.zadd(PRESENCE_ZSET_KEY, nowMs, input.sessionId);
    await deps.redis.sadd(examOnlineSetKey(examId), input.sessionId);
    await deps.redis.hset(
      stateKey,
      'examId',
      examId,
      'status',
      'ONLINE',
      'focused',
      input.focused ? '1' : '0',
      'flagCount',
      String(flagCount),
      'maxSeverity',
      maxSeverity,
      'lastSeenMs',
      String(nowMs),
    );
    await deps.redis.pexpire(stateKey, PRESENCE_STATE_TTL_MS);

    if (changed) {
      await deps.persistSessionChange({
        sessionId: input.sessionId,
        status: 'ONLINE',
        focused: input.focused,
        lastHeartbeat: new Date(nowMs),
      });

      await deps.emitSessionStatus({
        examId,
        sessionId: input.sessionId,
        status: 'ONLINE',
        focused: input.focused,
        flagCount,
        maxSeverity,
      });
    }

    return { changed, ended: false, status: 'ONLINE' as const };
  });

  if (!locked.acquired || !locked.result) {
    return { changed: false, ended: false, status: 'ONLINE' };
  }
  return locked.result;
}

/**
 * Marks a session ENDED in Redis presence so subsequent heartbeats or sweeps never revive it.
 */
export async function markSessionEnded(
  redis: RedisLike,
  sessionId: string,
  examId: string,
): Promise<void> {
  const stateKey = presenceStateKey(sessionId);
  await withSessionLock(redis, sessionId, async () => {
    await redis.zrem(PRESENCE_ZSET_KEY, sessionId);
    await redis.srem(examOnlineSetKey(examId), sessionId);
    await redis.hset(stateKey, 'examId', examId, 'status', 'ENDED');
    await redis.pexpire(stateKey, PRESENCE_STATE_TTL_MS);
  });
}

/**
 * Updates cached flagCount/maxSeverity in Redis presence state when flags are raised.
 */
export async function updatePresenceFlagStats(
  redis: RedisLike,
  sessionId: string,
  examId: string,
  flagDelta: number,
  maxSeverity: MaxSeverity,
): Promise<void> {
  const stateKey = presenceStateKey(sessionId);
  const raw = await redis.hgetall(stateKey);
  if (raw.status === 'ENDED') {
    return;
  }
  const currentCount = Number(raw.flagCount ?? '0');
  const nextCount = (Number.isFinite(currentCount) ? currentCount : 0) + flagDelta;
  await redis.hset(
    stateKey,
    'examId',
    raw.examId || examId,
    'flagCount',
    String(nextCount),
    'maxSeverity',
    maxSeverity,
  );
  await redis.pexpire(stateKey, PRESENCE_STATE_TTL_MS);
}

/**
 * Sweeps sessions whose last heartbeat is older than offlineThresholdMs (default 30s).
 * Safe to run concurrently across multiple server instances via per-session Redis locks.
 */
export async function sweepStaleSessions(
  deps: PresenceDependencies,
  offlineThresholdMs: number = DEFAULT_OFFLINE_THRESHOLD_MS,
): Promise<string[]> {
  const nowMs = deps.now ? deps.now() : Date.now();
  const cutoff = nowMs - offlineThresholdMs;

  const staleSessionIds = await deps.redis.zrangebyscore(PRESENCE_ZSET_KEY, '-inf', cutoff);
  const markedOffline: string[] = [];

  for (const sessionId of staleSessionIds) {
    const locked = await withSessionLock(deps.redis, sessionId, async () => {
      const stateKey = presenceStateKey(sessionId);
      const raw = await deps.redis.hgetall(stateKey);
      const status = parseStatus(raw.status);
      const lastSeenMs = Number(raw.lastSeenMs ?? '0');

      if (status === 'ENDED') {
        await deps.redis.zrem(PRESENCE_ZSET_KEY, sessionId);
        if (raw.examId) {
          await deps.redis.srem(examOnlineSetKey(raw.examId), sessionId);
        }
        return false;
      }

      if (status !== 'ONLINE' || lastSeenMs > cutoff) {
        if (status === 'OFFLINE') {
          await deps.redis.zrem(PRESENCE_ZSET_KEY, sessionId);
        }
        return false;
      }

      const examId = raw.examId;
      const focused = raw.focused === '1';
      const flagCount = Number(raw.flagCount ?? '0');
      const maxSeverity = parseMaxSeverity(raw.maxSeverity);

      await deps.redis.zrem(PRESENCE_ZSET_KEY, sessionId);
      if (examId) {
        await deps.redis.srem(examOnlineSetKey(examId), sessionId);
      }
      await deps.redis.hset(stateKey, 'status', 'OFFLINE');
      await deps.redis.pexpire(stateKey, PRESENCE_STATE_TTL_MS);

      await deps.persistSessionChange({
        sessionId,
        status: 'OFFLINE',
        focused,
      });

      if (examId) {
        await deps.emitSessionStatus({
          examId,
          sessionId,
          status: 'OFFLINE',
          focused,
          flagCount: Number.isFinite(flagCount) ? flagCount : 0,
          maxSeverity,
        });
      }

      return true;
    });

    if (locked.acquired && locked.result) {
      markedOffline.push(sessionId);
    }
  }

  return markedOffline;
}
