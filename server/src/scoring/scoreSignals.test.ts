import test from 'node:test';
import assert from 'node:assert/strict';

import { scoreSignals } from './scoreSignals';
import { DEFAULT_THRESHOLDS } from './types';
import type { FingerprintConfig, RawSignal } from './types';

const SIDER_FINGERPRINT: FingerprintConfig = {
  id: 'fp-sider',
  name: 'Sider AI Sidebar',
  tool: 'sider',
  matcherType: 'SELECTOR',
  matcher: '#sider-root',
  weight: 10,
  severity: 'HIGH',
  isActive: true,
};

const GRAMMARLY_FINGERPRINT: FingerprintConfig = {
  id: 'fp-grammarly',
  name: 'Grammarly',
  tool: 'grammarly',
  matcherType: 'SELECTOR',
  matcher: 'grammarly-desktop-integration',
  weight: 3,
  severity: 'LOW',
  isActive: true,
};

test('fingerprint + overlay on one node produces one HIGH flag', () => {
  const signals: RawSignal[] = [
    {
      code: 'FIXED_HIGH_Z_NODE',
      t: 1000,
      meta: { nodeKey: 'overlay-node-1' },
      severity: 'LOW',
      weight: 1,
    },
    {
      code: 'KNOWN_FINGERPRINT',
      t: 1100,
      meta: { nodeKey: 'overlay-node-1', fingerprintId: 'fp-sider' },
    },
  ];

  const flags = scoreSignals(signals, [SIDER_FINGERPRINT], DEFAULT_THRESHOLDS.MEDIUM);

  assert.equal(flags.length, 1);
  assert.equal(flags[0].severity, 'HIGH');
  assert.equal(flags[0].code, 'KNOWN_FINGERPRINT');
  assert.equal(flags[0].score, 15);
  assert.equal(flags[0].nodeKey, 'overlay-node-1');
  assert.equal(flags[0].evidence.signals.length, 2);
});

test('unknown overlay produces MED flag and counts FIXED_HIGH_Z once per node', () => {
  const signals: RawSignal[] = [
    {
      code: 'FIXED_HIGH_Z_NODE',
      t: 1000,
      meta: { nodeKey: 'unknown-node-1' },
    },
    {
      code: 'FIXED_HIGH_Z_SCAN',
      t: 3500,
      meta: { nodeKey: 'unknown-node-1' },
    },
    {
      code: 'FIXED_HIGH_Z_SCAN',
      t: 6000,
      meta: { nodeKey: 'unknown-node-1' },
    },
  ];

  // MEDIUM threshold flagScore is 4; FIXED_HIGH_Z counts once per node = 5 >= 4.
  const flags = scoreSignals(signals, [], DEFAULT_THRESHOLDS.MEDIUM);

  assert.equal(flags.length, 1);
  assert.equal(flags[0].severity, 'MED');
  assert.equal(flags[0].score, 5);
  assert.equal(flags[0].nodeKey, 'unknown-node-1');

  // Under LOW sensitivity (flagScore 6), a single FIXED_HIGH_Z (5) does not raise yet.
  const lowFlags = scoreSignals(signals, [], DEFAULT_THRESHOLDS.LOW);
  assert.equal(lowFlags.length, 0);
});

test('many blurs never exceed LOW severity regardless of total score', () => {
  const signals: RawSignal[] = Array.from({ length: 10 }, (_, idx) => ({
    code: 'WINDOW_BLUR',
    t: 1000 + idx * 500,
    severity: 'HIGH', // client spoof attempt must be ignored
    weight: 99,
  }));

  const flags = scoreSignals(signals, [], DEFAULT_THRESHOLDS.LOW);

  assert.equal(flags.length, 1);
  assert.equal(flags[0].severity, 'LOW');
  assert.equal(flags[0].code, 'WINDOW_BLUR');
  assert.equal(flags[0].score, 20);
  assert.equal(flags[0].isDomGroup, false);
  assert.equal(flags[0].signature, 'behaviour');
});

test('known fingerprint always raises a flag even below flagScore, and inactive fingerprints are ignored', () => {
  const activeLowFp: RawSignal[] = [
    {
      code: 'KNOWN_FINGERPRINT',
      t: 1000,
      meta: { nodeKey: 'gram-1', fingerprintId: 'fp-grammarly' },
    },
  ];
  // Grammarly weight is 3 < LOW threshold flagScore (6), yet KNOWN_FINGERPRINT always raises.
  const flags = scoreSignals(activeLowFp, [GRAMMARLY_FINGERPRINT], DEFAULT_THRESHOLDS.LOW);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].severity, 'LOW');
  assert.equal(flags[0].score, 3);

  const inactiveFp: FingerprintConfig = { ...SIDER_FINGERPRINT, isActive: false };
  const inactiveFlags = scoreSignals(
    [{ code: 'KNOWN_FINGERPRINT', t: 1000, meta: { nodeKey: 'sider-1', fingerprintId: 'fp-sider' } }],
    [inactiveFp],
    DEFAULT_THRESHOLDS.HIGH,
  );
  assert.equal(inactiveFlags.length, 0);
});

test('strips forbidden privacy metadata fields and ignores unknown signal codes', () => {
  const signals: RawSignal[] = [
    {
      code: 'LARGE_PASTE',
      t: 1000,
      meta: { pasteLength: 420, text: 'secret answer', html: '<b>bad</b>', value: 'x' },
    },
    {
      code: 'LARGE_PASTE',
      t: 2000,
      meta: { pasteLength: 300 },
    },
    {
      code: 'NOT_A_REAL_SIGNAL',
      t: 2500,
    },
  ];

  const flags = scoreSignals(signals, [], DEFAULT_THRESHOLDS.MEDIUM);

  assert.equal(flags.length, 1);
  assert.equal(flags[0].score, 4);
  assert.equal(flags[0].evidence.signals.length, 2);
  assert.equal(flags[0].evidence.signals[0].meta.pasteLength, 420);
  assert.equal(flags[0].evidence.signals[0].meta.text, undefined);
  assert.equal(flags[0].evidence.signals[0].meta.html, undefined);
  assert.equal(flags[0].evidence.signals[0].meta.value, undefined);
});
