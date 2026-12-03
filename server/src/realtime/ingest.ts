import crypto from 'node:crypto';
import { filterDebouncedFlags } from '../redis/debounce';
import { recordRaisedFlagsInSummary } from '../redis/examSummary';
import { updatePresenceFlagStats } from '../redis/presence';
import { recordAndReadSignalWindow } from '../redis/signalWindow';
import type { MaxSeverity, SessionStatus } from '../redis/presence';
import type { RedisLike } from '../redis/types';
import { scoreSignals } from '../scoring/scoreSignals';
import { SEVERITY_RANK } from '../scoring/types';
import type {
  FingerprintConfig,
  FlagCandidate,
  FlagEvidence,
  RawSignal,
  Severity,
  SignalCode,
  ThresholdConfig,
} from '../scoring/types';
import { isTimestampInExamWindow } from './validation';
import type { FlagWriteQueue } from './writeQueue';

export const DEFAULT_SESSION_CACHE_TTL_MS = 5_000;

export interface CachedSessionContext {
  sessionId: string;
  examId: string;
  candidate: { id: string; name: string };
  status: SessionStatus;
  startedAtMs: number | null;
  maxSeverity: MaxSeverity;
  examStartMs: number;
  examEndMs: number;
  fingerprints: FingerprintConfig[];
  threshold: ThresholdConfig;
}

export interface FlagNewEvent {
  flagId: string;
  sessionId: string;
  candidate: { id: string; name: string };
  severity: Severity;
  code: SignalCode;
  score: number;
  raisedAt: string;
  evidence: FlagEvidence;
}

export interface IngestDependencies {
  redis: RedisLike;
  writeQueue: FlagWriteQueue;
  loadSessionContext: (sessionId: string) => Promise<CachedSessionContext | null>;
  emitFlagNew: (examId: string, payload: FlagNewEvent) => void | Promise<void>;
  createFlagId?: () => string;
  now?: () => number;
  cacheTtlMs?: number;
}

export type IngestResult =
  | { ok: true; raisedCount: number; flagIds: string[] }
  | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' | 'SESSION_ENDED' | 'OUTSIDE_WINDOW'; message: string };

function defaultCreateObjectIdHex(): string {
  return crypto.randomBytes(12).toString('hex');
}

function higherMaxSeverity(a: MaxSeverity, b: Severity): MaxSeverity {
  if (a === 'NONE') {
    return b;
  }
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

/**
 * 5-second per-session cache for session/exam window/fingerprints/threshold metadata.
 */
export class SessionExamCache {
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly entries = new Map<string, { value: CachedSessionContext; expiresAt: number }>();

  constructor(ttlMs = DEFAULT_SESSION_CACHE_TTL_MS, now: () => number = () => Date.now()) {
    this.ttlMs = ttlMs;
    this.now = now;
  }

  get(sessionId: string): CachedSessionContext | null {
    const entry = this.entries.get(sessionId);
    if (!entry) {
      return null;
    }
    if (this.now() >= entry.expiresAt) {
      this.entries.delete(sessionId);
      return null;
    }
    return entry.value;
  }

  set(sessionId: string, value: CachedSessionContext): void {
    this.entries.set(sessionId, {
      value,
      expiresAt: this.now() + this.ttlMs,
    });
  }

  invalidate(sessionId: string): void {
    this.entries.delete(sessionId);
  }
}

export class SignalIngestor {
  private readonly deps: IngestDependencies;
  private readonly cache: SessionExamCache;
  private readonly createFlagId: () => string;
  private readonly now: () => number;

  constructor(deps: IngestDependencies) {
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
    this.createFlagId = deps.createFlagId ?? defaultCreateObjectIdHex;
    this.cache = new SessionExamCache(deps.cacheTtlMs ?? DEFAULT_SESSION_CACHE_TTL_MS, this.now);
  }

  invalidateSession(sessionId: string): void {
    this.cache.invalidate(sessionId);
  }

  async ingest(input: {
    sessionId: string;
    candidateId: string;
    signals: readonly RawSignal[];
  }): Promise<IngestResult> {
    const nowMs = this.now();

    let ctx = this.cache.get(input.sessionId);
    if (!ctx) {
      ctx = await this.deps.loadSessionContext(input.sessionId);
      if (!ctx) {
        return { ok: false, code: 'NOT_FOUND', message: 'Session not found' };
      }
      this.cache.set(input.sessionId, ctx);
    }

    if (ctx.candidate.id !== input.candidateId) {
      return { ok: false, code: 'FORBIDDEN', message: 'Cannot submit signals for another candidate session' };
    }

    if (ctx.status === 'ENDED') {
      return { ok: false, code: 'SESSION_ENDED', message: 'Session has already ended' };
    }

    if (ctx.startedAtMs === null) {
      return { ok: false, code: 'OUTSIDE_WINDOW', message: 'Session has not started' };
    }

    if (nowMs < ctx.examStartMs || nowMs > ctx.examEndMs) {
      return { ok: false, code: 'OUTSIDE_WINDOW', message: 'Outside active exam window' };
    }

    const inWindowSignals = input.signals.filter((sig) =>
      isTimestampInExamWindow(sig.t, ctx.examStartMs, ctx.examEndMs),
    );
    if (inWindowSignals.length === 0) {
      return { ok: true, raisedCount: 0, flagIds: [] };
    }

    const windowSignals = await recordAndReadSignalWindow(
      this.deps.redis,
      input.sessionId,
      inWindowSignals,
      ctx.threshold.windowMs,
      nowMs,
    );

    const candidates = scoreSignals(windowSignals, ctx.fingerprints, ctx.threshold);
    if (candidates.length === 0) {
      return { ok: true, raisedCount: 0, flagIds: [] };
    }

    const raisedFlags: FlagCandidate[] = await filterDebouncedFlags(
      this.deps.redis,
      input.sessionId,
      candidates,
      ctx.threshold,
    );

    if (raisedFlags.length === 0) {
      return { ok: true, raisedCount: 0, flagIds: [] };
    }

    const raisedAtDate = new Date(nowMs);
    const raisedAtIso = raisedAtDate.toISOString();
    const flagIds: string[] = [];
    let nextMaxSeverity = ctx.maxSeverity;

    for (const flag of raisedFlags) {
      const flagId = this.createFlagId();
      flagIds.push(flagId);
      nextMaxSeverity = higherMaxSeverity(nextMaxSeverity, flag.severity);

      const event: FlagNewEvent = {
        flagId,
        sessionId: input.sessionId,
        candidate: ctx.candidate,
        severity: flag.severity,
        code: flag.code,
        score: flag.score,
        raisedAt: raisedAtIso,
        evidence: flag.evidence,
      };

      await this.deps.emitFlagNew(ctx.examId, event);

      this.deps.writeQueue.enqueue({
        _id: flagId,
        sessionId: input.sessionId,
        examId: ctx.examId,
        code: flag.code,
        severity: flag.severity,
        score: flag.score,
        evidence: flag.evidence,
        raisedAt: raisedAtDate,
        reviewed: false,
        verdict: 'PENDING',
      });
    }

    ctx.maxSeverity = nextMaxSeverity;
    this.cache.set(input.sessionId, ctx);

    await Promise.all([
      recordRaisedFlagsInSummary(
        this.deps.redis,
        ctx.examId,
        input.sessionId,
        raisedFlags.map((f) => f.severity),
      ),
      updatePresenceFlagStats(
        this.deps.redis,
        input.sessionId,
        ctx.examId,
        raisedFlags.length,
        nextMaxSeverity,
      ),
    ]);

    return {
      ok: true,
      raisedCount: raisedFlags.length,
      flagIds,
    };
  }
}
