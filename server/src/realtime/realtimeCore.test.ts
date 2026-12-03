import test from 'node:test';
import assert from 'node:assert/strict';

import {
  claimSummaryBroadcastLease,
  getExamSummary,
} from '../redis/examSummary';
import {
  markSessionEnded,
  recordHeartbeat,
  sweepStaleSessions,
} from '../redis/presence';
import type { SessionStatusEvent } from '../redis/presence';
import type { RedisLike } from '../redis/types';
import { DEFAULT_THRESHOLDS } from '../scoring/types';
import type { FingerprintConfig } from '../scoring/types';
import { SignalIngestor } from './ingest';
import type { CachedSessionContext, FlagNewEvent } from './ingest';
import { SocketRateLimiter } from './rateLimit';
import {
  MAX_SIGNALS_PER_BATCH,
  validateHeartbeatPayload,
  validateProctorJoinPayload,
  validateSessionJoinPayload,
  validateSignalsBatchPayload,
} from './validation';
import { FlagWriteQueue } from './writeQueue';
import type { QueuedFlagDoc, QueuedSessionUpdate } from './writeQueue';

class FullInMemoryRedis implements RedisLike {
  private nowMs: number;
  private strings = new Map<string, { value: string; expiresAt: number | null }>();
  private zsets = new Map<string, { members: Map<string, number>; expiresAt: number | null }>();
  private hashes = new Map<string, { fields: Map<string, string>; expiresAt: number | null }>();
  private sets = new Map<string, { members: Set<string>; expiresAt: number | null }>();

  constructor(initialNowMs = 1_000_000) {
    this.nowMs = initialNowMs;
  }

  now = (): number => this.nowMs;

  advanceTime(ms: number): void {
    this.nowMs += ms;
  }

  private pruneExpired(): void {
    for (const [k, v] of this.strings.entries()) {
      if (v.expiresAt !== null && this.nowMs >= v.expiresAt) this.strings.delete(k);
    }
    for (const [k, v] of this.zsets.entries()) {
      if (v.expiresAt !== null && this.nowMs >= v.expiresAt) this.zsets.delete(k);
    }
    for (const [k, v] of this.hashes.entries()) {
      if (v.expiresAt !== null && this.nowMs >= v.expiresAt) this.hashes.delete(k);
    }
    for (const [k, v] of this.sets.entries()) {
      if (v.expiresAt !== null && this.nowMs >= v.expiresAt) this.sets.delete(k);
    }
  }

  async zadd(key: string, ...args: Array<string | number>): Promise<number> {
    this.pruneExpired();
    let entry = this.zsets.get(key);
    if (!entry) {
      entry = { members: new Map(), expiresAt: null };
      this.zsets.set(key, entry);
    }
    let added = 0;
    for (let i = 0; i < args.length; i += 2) {
      const score = Number(args[i]);
      const member = String(args[i + 1]);
      if (!entry.members.has(member)) added += 1;
      entry.members.set(member, score);
    }
    return added;
  }

  async zrem(key: string, ...members: string[]): Promise<number> {
    this.pruneExpired();
    const entry = this.zsets.get(key);
    if (!entry) return 0;
    let removed = 0;
    for (const m of members) {
      if (entry.members.delete(m)) removed += 1;
    }
    return removed;
  }

  async zremrangebyscore(key: string, min: number | string, max: number | string): Promise<number> {
    this.pruneExpired();
    const entry = this.zsets.get(key);
    if (!entry) return 0;
    const minB = parseBound(min, true);
    const maxB = parseBound(max, false);
    let removed = 0;
    for (const [member, score] of entry.members.entries()) {
      const aboveMin = minB.exclusive ? score > minB.value : score >= minB.value;
      const belowMax = maxB.exclusive ? score < maxB.value : score <= maxB.value;
      if (aboveMin && belowMax) {
        entry.members.delete(member);
        removed += 1;
      }
    }
    return removed;
  }

  async zrangebyscore(key: string, min: number | string, max: number | string): Promise<string[]> {
    this.pruneExpired();
    const entry = this.zsets.get(key);
    if (!entry) return [];
    const minB = parseBound(min, true);
    const maxB = parseBound(max, false);
    return Array.from(entry.members.entries())
      .filter(([, score]) => {
        const aboveMin = minB.exclusive ? score > minB.value : score >= minB.value;
        const belowMax = maxB.exclusive ? score < maxB.value : score <= maxB.value;
        return aboveMin && belowMax;
      })
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      .map(([member]) => member);
  }

  async pexpire(key: string, milliseconds: number): Promise<number> {
    this.pruneExpired();
    const expiresAt = this.nowMs + milliseconds;
    for (const map of [this.strings, this.zsets, this.hashes, this.sets]) {
      const entry = map.get(key);
      if (entry) {
        entry.expiresAt = expiresAt;
        return 1;
      }
    }
    return 0;
  }

  async set(key: string, value: string, ...args: Array<string | number>): Promise<string | null> {
    this.pruneExpired();
    let ttlMs: number | null = null;
    let nx = false;
    for (let i = 0; i < args.length; i += 1) {
      const tok = String(args[i]).toUpperCase();
      if (tok === 'PX') {
        ttlMs = Number(args[i + 1]);
        i += 1;
      } else if (tok === 'EX') {
        ttlMs = Number(args[i + 1]) * 1000;
        i += 1;
      } else if (tok === 'NX') {
        nx = true;
      }
    }
    if (nx && this.strings.has(key)) return null;
    this.strings.set(key, {
      value,
      expiresAt: ttlMs !== null ? this.nowMs + ttlMs : null,
    });
    return 'OK';
  }

  async get(key: string): Promise<string | null> {
    this.pruneExpired();
    return this.strings.get(key)?.value ?? null;
  }

  async del(...keys: string[]): Promise<number> {
    let deleted = 0;
    for (const k of keys) {
      if (
        this.strings.delete(k) ||
        this.zsets.delete(k) ||
        this.hashes.delete(k) ||
        this.sets.delete(k)
      ) {
        deleted += 1;
      }
    }
    return deleted;
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    this.pruneExpired();
    const entry = this.hashes.get(key);
    if (!entry) return {};
    return Object.fromEntries(entry.fields.entries());
  }

  async hset(key: string, ...args: Array<string | number>): Promise<number> {
    this.pruneExpired();
    let entry = this.hashes.get(key);
    if (!entry) {
      entry = { fields: new Map(), expiresAt: null };
      this.hashes.set(key, entry);
    }
    let added = 0;
    for (let i = 0; i < args.length; i += 2) {
      const field = String(args[i]);
      const val = String(args[i + 1]);
      if (!entry.fields.has(field)) added += 1;
      entry.fields.set(field, val);
    }
    return added;
  }

  async hincrby(key: string, field: string, increment: number): Promise<number> {
    this.pruneExpired();
    let entry = this.hashes.get(key);
    if (!entry) {
      entry = { fields: new Map(), expiresAt: null };
      this.hashes.set(key, entry);
    }
    const prev = Number(entry.fields.get(field) ?? '0');
    const next = prev + increment;
    entry.fields.set(field, String(next));
    return next;
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    this.pruneExpired();
    let entry = this.sets.get(key);
    if (!entry) {
      entry = { members: new Set(), expiresAt: null };
      this.sets.set(key, entry);
    }
    let added = 0;
    for (const m of members) {
      if (!entry.members.has(m)) {
        entry.members.add(m);
        added += 1;
      }
    }
    return added;
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    this.pruneExpired();
    const entry = this.sets.get(key);
    if (!entry) return 0;
    let removed = 0;
    for (const m of members) {
      if (entry.members.delete(m)) removed += 1;
    }
    return removed;
  }

  async scard(key: string): Promise<number> {
    this.pruneExpired();
    return this.sets.get(key)?.members.size ?? 0;
  }

  async smembers(key: string): Promise<string[]> {
    this.pruneExpired();
    const entry = this.sets.get(key);
    return entry ? Array.from(entry.members) : [];
  }
}

function parseBound(raw: number | string, isMin: boolean): { value: number; exclusive: boolean } {
  if (typeof raw === 'number') return { value: raw, exclusive: false };
  if (raw === '-inf') return { value: -Infinity, exclusive: false };
  if (raw === '+inf') return { value: Infinity, exclusive: false };
  if (raw.startsWith('(')) return { value: Number(raw.slice(1)), exclusive: true };
  const num = Number(raw);
  return Number.isNaN(num) ? { value: isMin ? -Infinity : Infinity, exclusive: false } : { value: num, exclusive: false };
}

test('payload validation enforces batch limits, allowlist, and privacy rules', () => {
  assert.equal(validateSessionJoinPayload({ sessionId: 's1', token: 'jwt' }).ok, true);
  assert.equal(validateProctorJoinPayload({ examId: 'e1' }).ok, true);
  assert.equal(validateHeartbeatPayload({ sessionId: 's1', focused: true }).ok, true);
  assert.equal(validateHeartbeatPayload({ sessionId: 's1', focused: 'yes' }).ok, false);

  // Reject > 50 signals
  const tooMany = Array.from({ length: MAX_SIGNALS_PER_BATCH + 1 }, (_, i) => ({
    code: 'WINDOW_BLUR',
    t: 1000 + i,
  }));
  assert.equal(validateSignalsBatchPayload({ sessionId: 's1', signals: tooMany }).ok, false);

  // Reject unknown signal code
  assert.equal(
    validateSignalsBatchPayload({
      sessionId: 's1',
      signals: [{ code: 'UNKNOWN_EVENT', t: 1000 }],
    }).ok,
    false,
  );

  // Reject forbidden privacy metadata and HTML strings
  assert.equal(
    validateSignalsBatchPayload({
      sessionId: 's1',
      signals: [{ code: 'LARGE_PASTE', t: 1000, meta: { text: 'pasted answer' } }],
    }).ok,
    false,
  );
  assert.equal(
    validateSignalsBatchPayload({
      sessionId: 's1',
      signals: [{ code: 'FIXED_HIGH_Z_NODE', t: 1000, meta: { tag: '<div>bad</div>' } }],
    }).ok,
    false,
  );

  // Accept valid batch
  const valid = validateSignalsBatchPayload({
    sessionId: 's1',
    signals: [{ code: 'FIXED_HIGH_Z_NODE', t: 1000, meta: { nodeKey: 'n1', zIndex: 99999 } }],
  });
  assert.equal(valid.ok, true);
});

test('per-socket rate limiter throttles bursts and recovers after window', () => {
  let now = 10_000;
  const limiter = new SocketRateLimiter({ maxEvents: 3, windowMs: 1000, now: () => now });

  assert.equal(limiter.allow('sock-1'), true);
  assert.equal(limiter.allow('sock-1'), true);
  assert.equal(limiter.allow('sock-1'), true);
  assert.equal(limiter.allow('sock-1'), false);

  now += 1001;
  assert.equal(limiter.allow('sock-1'), true);
});

test('ingest caches session/exam for 5s, emits flag:new immediately, flushes via insertMany/bulkWrite, and retries failures', async () => {
  const redis = new FullInMemoryRedis(1_000_000);
  const insertedFlags: QueuedFlagDoc[] = [];
  const bulkUpdates: QueuedSessionUpdate[] = [];
  let failNextInsert = true;

  const queue = new FlagWriteQueue({
    async insertManyFlags(docs) {
      if (failNextInsert) {
        failNextInsert = false;
        throw new Error('Transient Mongo error');
      }
      insertedFlags.push(...docs);
    },
    async bulkWriteSessions(updates) {
      bulkUpdates.push(...updates);
    },
  });

  const fp: FingerprintConfig = {
    id: 'fp-sider',
    name: 'Sider AI',
    tool: 'sider',
    matcherType: 'SELECTOR',
    matcher: '#sider',
    weight: 10,
    severity: 'HIGH',
    isActive: true,
  };

  let dbLoads = 0;
  const emitted: Array<{ examId: string; event: FlagNewEvent }> = [];

  const ingestor = new SignalIngestor({
    redis,
    writeQueue: queue,
    now: redis.now,
    loadSessionContext: async (sessionId): Promise<CachedSessionContext> => {
      dbLoads += 1;
      return {
        sessionId,
        examId: 'exam-1',
        candidate: { id: 'cand-1', name: 'Alice' },
        status: 'ONLINE',
        startedAtMs: 900_000,
        maxSeverity: 'NONE',
        examStartMs: 900_000,
        examEndMs: 2_000_000,
        fingerprints: [fp],
        threshold: DEFAULT_THRESHOLDS.MEDIUM,
      };
    },
    emitFlagNew: (examId, event) => {
      emitted.push({ examId, event });
    },
  });

  // Ownership check blocks another candidate
  const forbidden = await ingestor.ingest({
    sessionId: 'sess-1',
    candidateId: 'cand-other',
    signals: [{ code: 'WINDOW_BLUR', t: 999_000 }],
  });
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) assert.equal(forbidden.code, 'FORBIDDEN');
  assert.equal(dbLoads, 1);

  // Valid ingest uses cached session/exam (dbLoads stays 1) and emits flag:new immediately
  const res = await ingestor.ingest({
    sessionId: 'sess-1',
    candidateId: 'cand-1',
    signals: [
      { code: 'KNOWN_FINGERPRINT', t: 999_500, meta: { nodeKey: 'n1', fingerprintId: 'fp-sider' } },
    ],
  });
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.raisedCount, 1);
  assert.equal(dbLoads, 1);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].event.flagId.length, 24);
  assert.equal(emitted[0].event.severity, 'HIGH');

  // After > 5s, cache expires and reloads
  redis.advanceTime(6_000);
  await ingestor.ingest({
    sessionId: 'sess-1',
    candidateId: 'cand-1',
    signals: [{ code: 'POINTER_LEFT', t: 1_005_500 }],
  });
  assert.equal(dbLoads, 2);

  // First flush fails insertMany -> flag stays queued; second flush succeeds
  await queue.flush();
  assert.equal(insertedFlags.length, 0);
  assert.equal(queue.pendingCount().flags, 1);

  await queue.flush();
  assert.equal(insertedFlags.length, 1);
  assert.equal(insertedFlags[0]._id, emitted[0].event.flagId);
  assert.equal(bulkUpdates.length, 1);
  assert.equal(bulkUpdates[0].flagDelta, 1);
  assert.equal(bulkUpdates[0].maxSeverity, 'HIGH');
});

test('presence heartbeat writes Mongo only on status/focus change, sweeper marks OFFLINE after 30s across two instances, and never revives ENDED', async () => {
  const redis = new FullInMemoryRedis(500_000);
  const mongoWrites: Array<{ sessionId: string; status: string; focused: boolean }> = [];
  const emittedEvents: SessionStatusEvent[] = [];

  const instance1Deps = {
    redis,
    now: redis.now,
    persistSessionChange: async (u: { sessionId: string; status: string; focused: boolean }) => {
      mongoWrites.push({ sessionId: u.sessionId, status: u.status, focused: u.focused });
    },
    emitSessionStatus: (e: SessionStatusEvent) => {
      emittedEvents.push(e);
    },
  };
  const instance2Deps = { ...instance1Deps };

  // Initial heartbeat -> ONLINE, focused: true (1 Mongo write, 1 emit)
  await recordHeartbeat(instance1Deps, { sessionId: 's1', examId: 'e1', focused: true });
  assert.equal(mongoWrites.length, 1);
  assert.equal(emittedEvents.length, 1);
  assert.equal(emittedEvents[0].status, 'ONLINE');

  // Steady-state heartbeat 10s later (same status + focused) -> 0 new Mongo writes/emits
  redis.advanceTime(10_000);
  await recordHeartbeat(instance2Deps, { sessionId: 's1', examId: 'e1', focused: true });
  assert.equal(mongoWrites.length, 1);
  assert.equal(emittedEvents.length, 1);

  // Focus changes -> 1 new Mongo write + 1 emit
  redis.advanceTime(10_000);
  await recordHeartbeat(instance1Deps, { sessionId: 's1', examId: 'e1', focused: false });
  assert.equal(mongoWrites.length, 2);
  assert.equal(emittedEvents.length, 2);
  assert.equal(emittedEvents[1].focused, false);

  // 31s passes with no heartbeat; BOTH instances run sweeper concurrently -> only ONE OFFLINE emit
  redis.advanceTime(31_000);
  const [swept1, swept2] = await Promise.all([
    sweepStaleSessions(instance1Deps, 30_000),
    sweepStaleSessions(instance2Deps, 30_000),
  ]);
  assert.equal(swept1.length + swept2.length, 1);
  assert.equal(emittedEvents.length, 3);
  assert.equal(emittedEvents[2].status, 'OFFLINE');

  // Returning heartbeat sets ONLINE again
  redis.advanceTime(5_000);
  await recordHeartbeat(instance2Deps, { sessionId: 's1', examId: 'e1', focused: true });
  assert.equal(emittedEvents.length, 4);
  assert.equal(emittedEvents[3].status, 'ONLINE');

  // Mark session ENDED -> returning heartbeat must NEVER revive it
  await markSessionEnded(redis, 's1', 'e1');
  const afterEnd = await recordHeartbeat(instance1Deps, {
    sessionId: 's1',
    examId: 'e1',
    focused: true,
  });
  assert.equal(afterEnd.ended, true);
  assert.equal(afterEnd.status, 'ENDED');
  assert.equal(emittedEvents.length, 4);
});

test('exam:summary counters stay accurate across two instances and lease prevents duplicate 3s emits', async () => {
  const redis = new FullInMemoryRedis(2_000_000);
  const queue = new FlagWriteQueue({
    async insertManyFlags() {},
    async bulkWriteSessions() {},
  });

  const fp: FingerprintConfig = {
    id: 'fp-cluely',
    name: 'Cluely',
    tool: 'cluely',
    matcherType: 'GLOBAL_VAR',
    matcher: '__cluely',
    weight: 10,
    severity: 'HIGH',
    isActive: true,
  };

  const makeCtx = (sessionId: string, candidateId: string): CachedSessionContext => ({
    sessionId,
    examId: 'exam-multi',
    candidate: { id: candidateId, name: candidateId },
    status: 'ONLINE',
    startedAtMs: 1_900_000,
    maxSeverity: 'NONE',
    examStartMs: 1_900_000,
    examEndMs: 3_000_000,
    fingerprints: [fp],
    threshold: DEFAULT_THRESHOLDS.MEDIUM,
  });

  const ctxs = new Map<string, CachedSessionContext>([
    ['s-a', makeCtx('s-a', 'c-a')],
    ['s-b', makeCtx('s-b', 'c-b')],
  ]);

  const ingestorA = new SignalIngestor({
    redis,
    writeQueue: queue,
    now: redis.now,
    loadSessionContext: async (id) => ctxs.get(id) ?? null,
    emitFlagNew: () => {},
  });
  const ingestorB = new SignalIngestor({
    redis,
    writeQueue: queue,
    now: redis.now,
    loadSessionContext: async (id) => ctxs.get(id) ?? null,
    emitFlagNew: () => {},
  });

  // Two candidates connect via two different server instances
  await recordHeartbeat(
    {
      redis,
      now: redis.now,
      persistSessionChange: async () => {},
      emitSessionStatus: () => {},
    },
    { sessionId: 's-a', examId: 'exam-multi', focused: true },
  );
  await recordHeartbeat(
    {
      redis,
      now: redis.now,
      persistSessionChange: async () => {},
      emitSessionStatus: () => {},
    },
    { sessionId: 's-b', examId: 'exam-multi', focused: true },
  );

  // Instance A flags s-a (HIGH), Instance B flags s-b (MED)
  await ingestorA.ingest({
    sessionId: 's-a',
    candidateId: 'c-a',
    signals: [{ code: 'KNOWN_FINGERPRINT', t: 1_999_000, meta: { nodeKey: 'n1', fingerprintId: 'fp-cluely' } }],
  });
  await ingestorB.ingest({
    sessionId: 's-b',
    candidateId: 'c-b',
    signals: [{ code: 'FIXED_HIGH_Z_NODE', t: 1_999_100, meta: { nodeKey: 'n2' } }],
  });

  const summary = await getExamSummary(redis, 'exam-multi');
  assert.equal(summary.online, 2);
  assert.equal(summary.flaggedCount, 2);
  assert.deepEqual(summary.bySeverity, { LOW: 0, MED: 1, HIGH: 1 });

  // Only one instance wins the 3s broadcast lease
  const [leaseA, leaseB] = await Promise.all([
    claimSummaryBroadcastLease(redis, 'exam-multi', 2800),
    claimSummaryBroadcastLease(redis, 'exam-multi', 2800),
  ]);
  assert.equal(Number(leaseA) + Number(leaseB), 1);
});
