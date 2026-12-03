// Shared types and settings for the detector.
// The Signal shape follows the signals:batch contract (PS16 section 11 / SPEC section 10):
//   { code, severity, t, meta }

export type Severity = 'LOW' | 'MED' | 'HIGH';

export type SignalCode =
  | 'FIXED_HIGH_Z_NODE' // MutationObserver saw a new overlay-shaped node
  | 'FIXED_HIGH_Z_SCAN' // periodic scan found an overlay-shaped node
  | 'KNOWN_FINGERPRINT' // a configured extension fingerprint matched
  | 'WINDOW_BLUR' // window lost focus
  | 'TAB_HIDDEN'; // document became hidden

// Metadata only: short strings, numbers, booleans. Never HTML, text or answers.
export type SignalMeta = Record<string, string | number | boolean>;

export interface Signal {
  code: SignalCode;
  severity: Severity;
  t: number; // Date.now() when observed
  meta?: SignalMeta;
}

// Every detector module receives one of these and calls it to report a signal.
export type EmitSignal = (signal: Signal) => void;

export interface DetectorConfig {
  /** An element is "high z-index" when its z-index is greater than this. */
  zIndexThreshold: number;
  /** An element is "large" when its visible area is at least this % of the viewport. */
  minAreaPct: number;
  /** How often the scanner runs (ms). One interval for scanner + fingerprint scan. */
  scanIntervalMs: number;
  /** The observer inspects at most this many descendants of one added node. */
  maxDescendantsPerNode: number;
  /** The observer inspects at most this many nodes per MutationObserver callback. */
  maxNodesPerCallback: number;
  /** Batcher flush period (ms). Contract: 2-3 s. */
  flushIntervalMs: number;
  /** An early (HIGH signal) flush never happens closer than this to the last flush (ms). */
  minFlushGapMs: number;
  /** Queue limit. When full, the oldest queued signal is dropped. */
  maxQueueSize: number;
  /** Max signals sent in one batch. */
  maxBatchSize: number;
  /** Ignore WINDOW_BLUR events that come closer together than this (ms). */
  blurCooldownMs: number;
  /** Elements matching (or inside) this selector belong to our own app and are ignored. */
  ownerSelector: string;
}

export const DEFAULT_CONFIG: DetectorConfig = {
  zIndexThreshold: 9999,
  minAreaPct: 15,
  scanIntervalMs: 5000,
  maxDescendantsPerNode: 100,
  maxNodesPerCallback: 300,
  flushIntervalMs: 2500,
  minFlushGapMs: 1000,
  maxQueueSize: 200,
  maxBatchSize: 50,
  blurCooldownMs: 1000,
  ownerSelector: '[data-proctor="1"]',
};

export function makeSignal(code: SignalCode, severity: Severity, meta?: SignalMeta): Signal {
  return meta ? { code, severity, t: Date.now(), meta } : { code, severity, t: Date.now() };
}
