// Periodic scan (technique 2): finds overlays that the MutationObserver cannot
// see, e.g. nodes that were already on the page when monitoring started, nodes
// appended to <html> (outside <body>), or nodes that were hidden and later shown.
//
// To stay cheap it looks only at the TOP-LEVEL children of <html> and <body>
// (that is where extensions attach their UI), not at every element.
// One setInterval drives everything, including the fingerprint scan (onTick).

import { makeSignal } from './types';
import type { DetectorConfig, EmitSignal } from './types';
import { inspectOverlayShape, isProctorOwned, overlayMeta } from './shape';

export interface ScannerOptions {
  config: DetectorConfig;
  emit: EmitSignal;
  /** Overlays already reported (shared with the observer so one overlay = one signal). */
  reported: Set<Element>;
  /** Extra work to run on the same tick (the fingerprint scan). */
  onTick?: () => void;
}

const SCANNER_POSITIONS = ['fixed'] as const;

export function startScanner(options: ScannerOptions): () => void {
  const { config, emit, reported, onTick } = options;

  function runScan(): void {
    try {
      if (document.visibilityState === 'hidden') return; // nothing is visible, save CPU
      if (!document.body) return;

      const candidates = [
        ...Array.from(document.documentElement.children),
        ...Array.from(document.body.children),
      ];

      for (const el of candidates) {
        if (isProctorOwned(el, config)) continue;

        const shape = inspectOverlayShape(el, config, SCANNER_POSITIONS);
        if (!shape) {
          reported.delete(el); // gone or hidden: it may be reported again if it returns
          continue;
        }
        if (reported.has(el)) continue; // persistent overlay: already reported
        reported.add(el);
        emit(makeSignal('FIXED_HIGH_Z_SCAN', 'MED', overlayMeta(el, shape)));
      }

      // Forget elements that were removed from the page (frees memory).
      for (const el of Array.from(reported)) {
        if (!el.isConnected) reported.delete(el);
      }

      onTick?.();
    } catch {
      // A scan error must never break the exam page or stop the interval.
    }
  }

  runScan(); // scan once immediately so pre-existing overlays are caught at the start
  const timer = setInterval(runScan, config.scanIntervalMs);
  return () => clearInterval(timer);
}
