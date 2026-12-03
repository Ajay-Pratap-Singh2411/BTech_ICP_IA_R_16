// Observers: things that react to browser events instead of polling.
//   1. MutationObserver  -> new overlay-shaped nodes   (technique 1)
//   2. blur / visibility -> supporting focus signals    (technique 4)
// Each start function returns a stop() function that undoes everything it set up.

import { makeSignal } from './types';
import type { DetectorConfig, EmitSignal } from './types';
import { inspectOverlayShape, isProctorOwned, overlayMeta } from './shape';

export interface MutationObserverOptions {
  config: DetectorConfig;
  emit: EmitSignal;
  /** Overlays already reported (shared with the scanner so one overlay = one signal). */
  reported: Set<Element>;
  /** Called with every added element that is not ours, so fingerprints can be checked. */
  onElementAdded?: (el: Element) => void;
}

/** An overlay can be fixed or absolute positioned. */
const OBSERVER_POSITIONS = ['fixed', 'absolute'] as const;

export function startMutationObserver(options: MutationObserverOptions): () => void {
  const { config, emit, reported, onElementAdded } = options;

  if (!document.body) return () => {};

  // Looks at one added element plus a bounded number of its descendants.
  // Returns how many elements it looked at (for the per-callback budget).
  function inspectAdded(root: Element, budget: number): number {
    if (!root.isConnected) return 1; // added and already removed again
    if (isProctorOwned(root, config)) return 1; // our own UI

    onElementAdded?.(root);

    // Extensions often add a plain wrapper and put the fixed panel inside it,
    // so check the root and (a limited number of) descendants.
    const descendants = root.querySelectorAll('*');
    const limit = Math.min(descendants.length, config.maxDescendantsPerNode, Math.max(budget - 1, 0));
    let looked = 1;

    checkShape(root);
    for (let i = 0; i < limit; i++) {
      const child = descendants[i] as Element;
      if (isProctorOwned(child, config)) continue;
      checkShape(child);
      looked++;
    }
    return looked;
  }

  function checkShape(el: Element): void {
    if (reported.has(el)) return; // same persistent element: report once
    const shape = inspectOverlayShape(el, config, OBSERVER_POSITIONS);
    if (!shape) return;
    reported.add(el);
    emit(makeSignal('FIXED_HIGH_Z_NODE', 'MED', overlayMeta(el, shape)));
  }

  const observer = new MutationObserver((records) => {
    try {
      // Safety valve so one huge DOM change cannot freeze the page.
      let budget = config.maxNodesPerCallback;
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (budget <= 0 || node.nodeType !== Node.ELEMENT_NODE) return;
          budget -= inspectAdded(node as Element, budget);
        });
        if (budget <= 0) break;
      }
    } catch {
      // A detector error must never break the exam page.
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

export interface FocusVisibilityOptions {
  config: DetectorConfig;
  emit: EmitSignal;
}

export function startFocusVisibilityListeners(options: FocusVisibilityOptions): () => void {
  const { config, emit } = options;
  let lastBlurAt = 0;

  const onBlur = () => {
    const now = Date.now();
    if (now - lastBlurAt < config.blurCooldownMs) return; // iframes can make focus flicker
    lastBlurAt = now;
    emit(makeSignal('WINDOW_BLUR', 'LOW'));
  };

  // Only "hidden" is reported. Coming back is visible to the server through the heartbeat.
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      emit(makeSignal('TAB_HIDDEN', 'LOW', { visibilityState: document.visibilityState }));
    }
  };

  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
