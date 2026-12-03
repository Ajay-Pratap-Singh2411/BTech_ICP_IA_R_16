import type { FlagCandidate, Severity, ThresholdConfig } from '../scoring/types';
import type { RedisWindowClient } from './types';

export const DEFAULT_SESSION_DEBOUNCE_TTL_MS = 24 * 60 * 60 * 1000;

export function domDebounceKey(sessionId: string, nodeKey: string, severity: Severity): string {
  return `debounce:dom:${sessionId}:${nodeKey}:${severity}`;
}

export function behaviourDebounceKey(sessionId: string): string {
  return `debounce:behaviour:${sessionId}`;
}

async function hasHigherDomSeverityFlagged(
  redis: RedisWindowClient,
  sessionId: string,
  nodeKey: string,
  severity: Severity,
): Promise<boolean> {
  if (severity === 'HIGH') {
    return false;
  }
  if ((await redis.get(domDebounceKey(sessionId, nodeKey, 'HIGH'))) !== null) {
    return true;
  }
  if (severity === 'LOW' && (await redis.get(domDebounceKey(sessionId, nodeKey, 'MED'))) !== null) {
    return true;
  }
  return false;
}

/**
 * Atomically claims a debounce slot in Redis using SET ... PX ... NX.
 * - DOM groups: one flag per node per severity for the session; only an upgrade raises another.
 * - Behaviour group: cooldown of threshold.debounceMs.
 */
export async function claimFlagDebounce(
  redis: RedisWindowClient,
  sessionId: string,
  candidate: FlagCandidate,
  debounceMs: number,
  sessionTtlMs: number = DEFAULT_SESSION_DEBOUNCE_TTL_MS,
): Promise<boolean> {
  if (!candidate.isDomGroup || !candidate.nodeKey) {
    const key = behaviourDebounceKey(sessionId);
    const result = await redis.set(key, '1', 'PX', debounceMs, 'NX');
    return result === 'OK';
  }

  const nodeKey = candidate.nodeKey;
  if (await hasHigherDomSeverityFlagged(redis, sessionId, nodeKey, candidate.severity)) {
    return false;
  }

  const key = domDebounceKey(sessionId, nodeKey, candidate.severity);
  const result = await redis.set(key, '1', 'PX', sessionTtlMs, 'NX');
  if (result !== 'OK') {
    return false;
  }

  // Mark lower severities so future downgrades on the same node are suppressed.
  if (candidate.severity === 'HIGH') {
    await redis.set(domDebounceKey(sessionId, nodeKey, 'MED'), '1', 'PX', sessionTtlMs);
    await redis.set(domDebounceKey(sessionId, nodeKey, 'LOW'), '1', 'PX', sessionTtlMs);
  } else if (candidate.severity === 'MED') {
    await redis.set(domDebounceKey(sessionId, nodeKey, 'LOW'), '1', 'PX', sessionTtlMs);
  }

  return true;
}

export async function filterDebouncedFlags(
  redis: RedisWindowClient,
  sessionId: string,
  candidates: readonly FlagCandidate[],
  threshold: Pick<ThresholdConfig, 'debounceMs'>,
  sessionTtlMs: number = DEFAULT_SESSION_DEBOUNCE_TTL_MS,
): Promise<FlagCandidate[]> {
  const accepted: FlagCandidate[] = [];

  for (const candidate of candidates) {
    const allowed = await claimFlagDebounce(
      redis,
      sessionId,
      candidate,
      threshold.debounceMs,
      sessionTtlMs,
    );
    if (allowed) {
      accepted.push(candidate);
    }
  }

  return accepted;
}
