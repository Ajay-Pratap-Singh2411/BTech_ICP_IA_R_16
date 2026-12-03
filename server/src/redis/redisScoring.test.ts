import test from 'node:test';
import assert from 'node:assert/strict';

import { scoreSignals } from '../scoring/scoreSignals';
import { DEFAULT_THRESHOLDS } from '../scoring/types';
import type { FingerprintConfig, RawSignal } from '../scoring/types';
import { recordAndReadSignalWindow } from './signalWindow';
import { filterDebouncedFlags } from './debounce';
import type { RedisWindowClient } from './types';

/**
 * In-memory Redis test double implementing sorted sets and SET ... PX ... NX.
 */
class InMemoryRedis implements RedisWindowClient {
  private nowMs: number;
  private strings = new Map<string, { value: string; expiresAt: number | null }>();
  private zsets = new Map<string, { members: Map<string, number>; expiresAt: number | null }>();

  constructor(initialNowMs = 100_000) {
    this.nowMs = initialNowMs;
  }

  advanceTime(ms: number): void {
    this.nowMs += ms;
  }

  private pruneExpired(): void {
    for (const [key, entry] of this.strings.entries()) {
      if (entry.expiresAt !== null && this.nowMs >= entry.expiresAt) {
        this.strings.delete(key);
      }
    }
    for (const [key, zset] of this.zsets.entries()) {
      if (zset.expiresAt !== null && this.nowMs >= zset.expiresAt) {
        this.zsets.delete(key);
      }
    }
  }

  async zadd(key: string, ...args: Array<string | number>): Promise<number> {
    this.pruneExpired();
    let zset = this.zsets.get(key);
    if (!zset) {
      zset = { members: new Map<string, number>(), expiresAt: null };
      this.zsets.set(key, zset);
    }

    let added = 0;
    for (let i = 0; i < args.length; i += 2) {
      const score = Number(args[i]);
      const member = String(args[i + 1]);
      if (!zset.members.has(member)) {
        added += 1;
      }
      zset.members.set(member, score);
    }
    return added;
  }

  async zremrangebyscore(key: string, min: number | string, max: number | string): Promise<number> {
    this.pruneExpired();
    const zset = this.zsets.get(key);
    if (!zset) {
      return 0;
    }
    const minVal = parseBound(min, true);
    const maxVal = parseBound(max, false);

    let removed = 0;
    for (const [member, score] of zset.members.entries()) {
      const aboveMin = minVal.exclusive ? score > minVal.value : score >= minVal.value;
      const belowMax = maxVal.exclusive ? score < maxVal.value : score <= maxVal.value;
      if (aboveMin && belowMax) {
        zset.members.delete(member);
        removed += 1;
      }
    }
    return removed;
  }

  async zrangebyscore(key: string, min: number | string, max: number | string): Promise<string[]> {
    this.pruneExpired();
    const zset = this.zsets.get(key);
    if (!zset) {
      return [];
    }
    const minVal = parseBound(min, true);
    const maxVal = parseBound(max, false);

    return Array.from(zset.members.entries())
      .filter(([, score]) => {
        const aboveMin = minVal.exclusive ? score > minVal.value : score >= minVal.value;
        const belowMax = maxVal.exclusive ? score < maxVal.value : score <= maxVal.value;
        return aboveMin && belowMax;
      })
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      .map(([member]) => member);
  }

  async pexpire(key: string, milliseconds: number): Promise<number> {
    this.pruneExpired();
    const expiresAt = this.nowMs + milliseconds;
    const zset = this.zsets.get(key);
    if (zset) {
      zset.expiresAt = expiresAt;
      return 1;
    }
    const str = this.strings.get(key);
    if (str) {
      str.expiresAt = expiresAt;
      return 1;
    }
    return 0;
  }

  async set(key: string, value: string, ...args: Array<string | number>): Promise<string | null> {
    this.pruneExpired();

    let ttlMs: number | null = null;
    let nx = false;

    for (let i = 0; i < args.length; i += 1) {
      const token = String(args[i]).toUpperCase();
      if (token === 'PX') {
        ttlMs = Number(args[i + 1]);
        i += 1;
      } else if (token === 'EX') {
        ttlMs = Number(args[i + 1]) * 1000;
        i += 1;
      } else if (token === 'NX') {
        nx = true;
      }
    }

    if (nx && this.strings.has(key)) {
      return null;
    }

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
}

function parseBound(
  raw: number | string,
  isMin: boolean,
): { value: number; exclusive: boolean } {
  if (typeof raw === 'number') {
    return { value: raw, exclusive: false };
  }
  if (raw === '-inf') {
    return { value: -Infinity, exclusive: false };
  }
  if (raw === '+inf') {
    return { value: Infinity, exclusive: false };
  }
  if (raw.startsWith('(')) {
    return { value: Number(raw.slice(1)), exclusive: true };
  }
  const num = Number(raw);
  if (Number.isNaN(num)) {
    return { value: isMin ? -Infinity : Infinity, exclusive: false };
  }
  return { value: num, exclusive: false };
}

const SIDER_FP: FingerprintConfig = {
  id: 'fp-sider',
  name: 'Sider AI',
  tool: 'sider',
  matcherType: 'SELECTOR',
  matcher: '#sider-root',
  weight: 10,
  severity: 'HIGH',
  isActive: true,
};

test('sliding window deduplicates retried signals so retries do not double count', async () => {
  const redis = new InMemoryRedis(20_000);
  const batch: RawSignal[] = [
    { code: 'WINDOW_BLUR', t: 19_000 },
    { code: 'FOREIGN_ROOT_NODE', t: 19_100, meta: { nodeKey: 'n-retry' } },
  ];

  // First submission
  const firstWindow = await recordAndReadSignalWindow(redis, 'sess-1', batch, 15_000, 20_000);
  assert.equal(firstWindow.length, 2);

  // Exact retry (e.g. HTTP fallback after WS ack timeout)
  const retryWindow = await recordAndReadSignalWindow(redis, 'sess-1', batch, 15_000, 20_500);
  assert.equal(retryWindow.length, 2);

  const flags = scoreSignals(retryWindow, [], DEFAULT_THRESHOLDS.LOW);
  // FOREIGN_ROOT_NODE weight is 4 (< LOW flagScore 6), WINDOW_BLUR is 2 (< 6).
  // If retry double-counted, FOREIGN_ROOT_NODE would become 8 and falsely flag!
  assert.equal(flags.length, 0);
});

test('the same node does not flag twice at the same severity across batches', async () => {
  const redis = new InMemoryRedis(50_000);
  const threshold = DEFAULT_THRESHOLDS.MEDIUM;

  const batch1: RawSignal[] = [
    { code: 'FIXED_HIGH_Z_NODE', t: 49_000, meta: { nodeKey: 'overlay-A' } },
  ];
  const win1 = await recordAndReadSignalWindow(redis, 'sess-2', batch1, threshold.windowMs, 50_000);
  const cand1 = scoreSignals(win1, [], threshold);
  const emitted1 = await filterDebouncedFlags(redis, 'sess-2', cand1, threshold);

  assert.equal(emitted1.length, 1);
  assert.equal(emitted1[0].severity, 'MED');

  // Later in the session (even after window expires), the same node scans again -> no second MED flag
  redis.advanceTime(20_000);
  const batch2: RawSignal[] = [
    { code: 'FIXED_HIGH_Z_SCAN', t: 69_000, meta: { nodeKey: 'overlay-A' } },
  ];
  const win2 = await recordAndReadSignalWindow(redis, 'sess-2', batch2, threshold.windowMs, 70_000);
  const cand2 = scoreSignals(win2, [], threshold);
  const emitted2 = await filterDebouncedFlags(redis, 'sess-2', cand2, threshold);

  assert.equal(emitted2.length, 0);
});

test('DOM node upgrades from MED to HIGH once, and subsequent downgrades or repeats are suppressed', async () => {
  const redis = new InMemoryRedis(100_000);
  const threshold = DEFAULT_THRESHOLDS.MEDIUM;

  // Step 1: MED overlay on node-X
  const win1 = await recordAndReadSignalWindow(
    redis,
    'sess-3',
    [{ code: 'FIXED_HIGH_Z_NODE', t: 99_000, meta: { nodeKey: 'node-X' } }],
    threshold.windowMs,
    100_000,
  );
  const emitted1 = await filterDebouncedFlags(
    redis,
    'sess-3',
    scoreSignals(win1, [SIDER_FP], threshold),
    threshold,
  );
  assert.equal(emitted1.length, 1);
  assert.equal(emitted1[0].severity, 'MED');

  // Step 2: Upgrade to HIGH on node-X via KNOWN_FINGERPRINT
  redis.advanceTime(2_500);
  const win2 = await recordAndReadSignalWindow(
    redis,
    'sess-3',
    [{ code: 'KNOWN_FINGERPRINT', t: 101_500, meta: { nodeKey: 'node-X', fingerprintId: 'fp-sider' } }],
    threshold.windowMs,
    102_500,
  );
  const emitted2 = await filterDebouncedFlags(
    redis,
    'sess-3',
    scoreSignals(win2, [SIDER_FP], threshold),
    threshold,
  );
  assert.equal(emitted2.length, 1);
  assert.equal(emitted2[0].severity, 'HIGH');
  assert.equal(emitted2[0].code, 'KNOWN_FINGERPRINT');

  // Step 3: Even after sliding window expires, neither HIGH nor MED flags again on node-X
  redis.advanceTime(20_000);
  const win3 = await recordAndReadSignalWindow(
    redis,
    'sess-3',
    [{ code: 'FIXED_HIGH_Z_SCAN', t: 121_500, meta: { nodeKey: 'node-X' } }],
    threshold.windowMs,
    122_500,
  );
  const emitted3 = await filterDebouncedFlags(
    redis,
    'sess-3',
    scoreSignals(win3, [SIDER_FP], threshold),
    threshold,
  );
  assert.equal(emitted3.length, 0);
});

test('behaviour group respects debounceMs cooldown and allows re-flagging after cooldown', async () => {
  const redis = new InMemoryRedis(200_000);
  const threshold = DEFAULT_THRESHOLDS.MEDIUM; // flagScore 4, debounceMs 30_000

  const blurs: RawSignal[] = [
    { code: 'WINDOW_BLUR', t: 198_000 },
    { code: 'WINDOW_BLUR', t: 199_000 },
  ];
  const win1 = await recordAndReadSignalWindow(redis, 'sess-4', blurs, threshold.windowMs, 200_000);
  const emitted1 = await filterDebouncedFlags(redis, 'sess-4', scoreSignals(win1, [], threshold), threshold);
  assert.equal(emitted1.length, 1);
  assert.equal(emitted1[0].severity, 'LOW');

  // Within 30s cooldown: suppressed
  redis.advanceTime(10_000);
  const win2 = await recordAndReadSignalWindow(
    redis,
    'sess-4',
    [{ code: 'WINDOW_BLUR', t: 209_000 }],
    threshold.windowMs,
    210_000,
  );
  const emitted2 = await filterDebouncedFlags(redis, 'sess-4', scoreSignals(win2, [], threshold), threshold);
  assert.equal(emitted2.length, 0);

  // After 30s cooldown expires: new behaviour flag allowed
  redis.advanceTime(25_000);
  const win3 = await recordAndReadSignalWindow(
    redis,
    'sess-4',
    [
      { code: 'WINDOW_BLUR', t: 233_000 },
      { code: 'TAB_HIDDEN', t: 234_000 },
    ],
    threshold.windowMs,
    235_000,
  );
  const emitted3 = await filterDebouncedFlags(redis, 'sess-4', scoreSignals(win3, [], threshold), threshold);
  assert.equal(emitted3.length, 1);
  assert.equal(emitted3[0].severity, 'LOW');
});
