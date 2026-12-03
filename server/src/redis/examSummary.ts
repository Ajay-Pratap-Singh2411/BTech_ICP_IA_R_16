import type { Severity } from '../scoring/types';
import { examOnlineSetKey } from './presence';
import type { RedisLike } from './types';

export const ACTIVE_EXAMS_KEY = 'exam:summary:active';
export const SUMMARY_TTL_MS = 24 * 60 * 60 * 1000;

export function examFlaggedSetKey(examId: string): string {
  return `exam:flagged:${examId}`;
}

export function examSeverityHashKey(examId: string): string {
  return `exam:severity:${examId}`;
}

export function summaryTickLockKey(examId: string): string {
  return `lock:summary:${examId}`;
}

export interface ExamSummaryPayload {
  examId: string;
  online: number;
  flaggedCount: number;
  bySeverity: Record<Severity, number>;
}

/**
 * Registers an exam so periodic exam:summary broadcasts include it.
 */
export async function trackActiveExam(redis: RedisLike, examId: string): Promise<void> {
  await redis.sadd(ACTIVE_EXAMS_KEY, examId);
}

export async function getTrackedActiveExams(redis: RedisLike): Promise<string[]> {
  return redis.smembers(ACTIVE_EXAMS_KEY);
}

/**
 * Records raised flags in Redis counters for O(1) multi-instance exam:summary reads.
 */
export async function recordRaisedFlagsInSummary(
  redis: RedisLike,
  examId: string,
  sessionId: string,
  severities: readonly Severity[],
): Promise<void> {
  if (severities.length === 0) {
    return;
  }

  await redis.sadd(ACTIVE_EXAMS_KEY, examId);

  const flaggedKey = examFlaggedSetKey(examId);
  await redis.sadd(flaggedKey, sessionId);
  await redis.pexpire(flaggedKey, SUMMARY_TTL_MS);

  const sevKey = examSeverityHashKey(examId);
  for (const severity of severities) {
    await redis.hincrby(sevKey, severity, 1);
  }
  await redis.pexpire(sevKey, SUMMARY_TTL_MS);
}

/**
 * Reads the live exam summary directly from Redis counters.
 */
export async function getExamSummary(
  redis: RedisLike,
  examId: string,
): Promise<ExamSummaryPayload> {
  const [online, flaggedCount, severityMap] = await Promise.all([
    redis.scard(examOnlineSetKey(examId)),
    redis.scard(examFlaggedSetKey(examId)),
    redis.hgetall(examSeverityHashKey(examId)),
  ]);

  return {
    examId,
    online,
    flaggedCount,
    bySeverity: {
      LOW: Number(severityMap.LOW ?? '0') || 0,
      MED: Number(severityMap.MED ?? '0') || 0,
      HIGH: Number(severityMap.HIGH ?? '0') || 0,
    },
  };
}

/**
 * Distributed 3s tick lease so only one server instance broadcasts exam:summary
 * per interval across a multi-instance deployment.
 */
export async function claimSummaryBroadcastLease(
  redis: RedisLike,
  examId: string,
  leaseMs: number = 2800,
): Promise<boolean> {
  const acquired = await redis.set(summaryTickLockKey(examId), '1', 'PX', leaseMs, 'NX');
  return acquired === 'OK';
}
