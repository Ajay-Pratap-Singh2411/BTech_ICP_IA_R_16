import { SEVERITY_RANK } from '../scoring/types';
import type { FlagEvidence, Severity, SignalCode } from '../scoring/types';

export interface QueuedFlagDoc {
  _id: string;
  sessionId: string;
  examId: string;
  code: SignalCode;
  severity: Severity;
  score: number;
  evidence: FlagEvidence;
  raisedAt: Date;
  reviewed: false;
  verdict: 'PENDING';
}

export interface QueuedSessionUpdate {
  sessionId: string;
  flagDelta: number;
  maxSeverity: Severity;
}

export interface WriteQueuePersistence {
  insertManyFlags(docs: QueuedFlagDoc[]): Promise<void>;
  bulkWriteSessions(updates: QueuedSessionUpdate[]): Promise<void>;
}

interface PendingItem<T> {
  item: T;
  attempts: number;
}

function higherSeverity(a: Severity, b: Severity): Severity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

/**
 * Buffers raised flags and session stat increments, flushing every ~1s via
 * insertMany + bulkWrite and retrying failed writes without dropping data.
 */
export class FlagWriteQueue {
  private readonly persistence: WriteQueuePersistence;
  private readonly maxRetries: number;
  private readonly onError?: (err: unknown, context: string) => void;

  private flagQueue: Array<PendingItem<QueuedFlagDoc>> = [];
  private sessionQueue: Array<PendingItem<QueuedSessionUpdate>> = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing = false;

  constructor(
    persistence: WriteQueuePersistence,
    options?: {
      maxRetries?: number;
      onError?: (err: unknown, context: string) => void;
    },
  ) {
    this.persistence = persistence;
    this.maxRetries = options?.maxRetries ?? 5;
    this.onError = options?.onError;
  }

  enqueue(flag: QueuedFlagDoc): void {
    this.flagQueue.push({ item: flag, attempts: 0 });
    this.sessionQueue.push({
      item: {
        sessionId: flag.sessionId,
        flagDelta: 1,
        maxSeverity: flag.severity,
      },
      attempts: 0,
    });
  }

  pendingCount(): { flags: number; sessions: number } {
    return {
      flags: this.flagQueue.length,
      sessions: this.sessionQueue.length,
    };
  }

  start(intervalMs = 1000): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.flush();
    }, intervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flush();
  }

  async flush(): Promise<void> {
    if (this.flushing) {
      return;
    }
    if (this.flagQueue.length === 0 && this.sessionQueue.length === 0) {
      return;
    }

    this.flushing = true;
    try {
      await this.flushFlags();
      await this.flushSessions();
    } finally {
      this.flushing = false;
    }
  }

  private async flushFlags(): Promise<void> {
    if (this.flagQueue.length === 0) {
      return;
    }
    const batch = this.flagQueue;
    this.flagQueue = [];

    try {
      await this.persistence.insertManyFlags(batch.map((entry) => entry.item));
    } catch (err) {
      this.onError?.(err, 'insertManyFlags');
      const retryable: Array<PendingItem<QueuedFlagDoc>> = [];
      for (const entry of batch) {
        if (entry.attempts + 1 < this.maxRetries) {
          retryable.push({ item: entry.item, attempts: entry.attempts + 1 });
        }
      }
      this.flagQueue = [...retryable, ...this.flagQueue];
    }
  }

  private async flushSessions(): Promise<void> {
    if (this.sessionQueue.length === 0) {
      return;
    }
    const batch = this.sessionQueue;
    this.sessionQueue = [];

    // Coalesce multiple updates for the same session within one 1s flush tick.
    const merged = new Map<string, { update: QueuedSessionUpdate; maxAttempts: number }>();
    for (const entry of batch) {
      const existing = merged.get(entry.item.sessionId);
      if (!existing) {
        merged.set(entry.item.sessionId, {
          update: { ...entry.item },
          maxAttempts: entry.attempts,
        });
      } else {
        existing.update.flagDelta += entry.item.flagDelta;
        existing.update.maxSeverity = higherSeverity(
          existing.update.maxSeverity,
          entry.item.maxSeverity,
        );
        existing.maxAttempts = Math.max(existing.maxAttempts, entry.attempts);
      }
    }

    const coalesced = Array.from(merged.values());
    try {
      await this.persistence.bulkWriteSessions(coalesced.map((entry) => entry.update));
    } catch (err) {
      this.onError?.(err, 'bulkWriteSessions');
      const retryable: Array<PendingItem<QueuedSessionUpdate>> = [];
      for (const entry of coalesced) {
        if (entry.maxAttempts + 1 < this.maxRetries) {
          retryable.push({ item: entry.update, attempts: entry.maxAttempts + 1 });
        }
      }
      this.sessionQueue = [...retryable, ...this.sessionQueue];
    }
  }
}
