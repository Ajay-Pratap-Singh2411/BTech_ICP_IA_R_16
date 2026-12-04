// Known-extension fingerprints (technique 3).
//
// The LIST is data; the MATCHER below never changes when you add or remove
// entries. Field names follow the `fingerprints` collection in SPEC.md so the
// admin-managed list (CFG-1) can replace this one later.
//
// HONESTY RULES
//  - Nothing here is "verified on a live install" by us. Entries are labelled
//    by `source`:
//      'community-reported' = signature reported publicly by developers/users
//                             (see `note`). Re-check it on a real install
//                             before relying on it in an exam.
//      'demo'               = made up for our own demo extension / tests.
//  - There is no Sider or Cluely entry: we found no reliable public DOM
//    signature for them. Cluely is a desktop app (outside the page), and
//    Sider's side panel lives outside the page DOM. An admin can add an entry
//    after capturing the real signature with DevTools.
//  - GLOBAL_VAR can only see variables set in the page's own JS world.
//    Extension content scripts run in an isolated world, so most extensions
//    will NOT be visible this way.

import { makeSignal } from './types';
import type { EmitSignal, Severity } from './types';

export type MatcherType = 'SELECTOR' | 'IFRAME_SRC' | 'GLOBAL_VAR';
export type FingerprintSource = 'community-reported' | 'demo' | 'admin';

export interface Fingerprint {
  id: string; // unique, used to avoid re-reporting the same match
  name: string;
  tool: string; // e.g. "grammarly"
  matcherType: MatcherType;
  /**
   * SELECTOR   -> CSS selector (this also covers element ids `#x` and classes `.x`)
   * IFRAME_SRC -> prefix the iframe `src` must start with
   * GLOBAL_VAR -> name of a property on `window`
   */
  matcher: string;
  weight?: number;
  severity: Severity;
  isActive: boolean;
  source: FingerprintSource;
  note?: string;
}

// Signatures reported publicly. Grammarly is a legitimate tool, so LOW; an
// admin may also switch it off (isActive: false) or raise it for an exam.
export const REPORTED_FINGERPRINTS: Fingerprint[] = [
  {
    id: 'grammarly-body-attrs',
    name: 'Grammarly (body attributes)',
    tool: 'grammarly',
    matcherType: 'SELECTOR',
    matcher: 'body[data-gr-ext-installed], body[data-new-gr-c-s-check-loaded]',
    severity: 'LOW',
    isActive: true,
    source: 'community-reported',
    note:
      'Reported by users/developers: the extension adds these attributes to <body>, ' +
      'even when it is not enabled for the site. Means "installed", not "being used".',
  },
  {
    id: 'grammarly-desktop-integration',
    name: 'Grammarly (<grammarly-desktop-integration>)',
    tool: 'grammarly',
    matcherType: 'SELECTOR',
    matcher: 'grammarly-desktop-integration',
    severity: 'LOW',
    isActive: true,
    source: 'community-reported',
    note: 'Reported by a developer blog: a custom element appended to <html> on every page.',
  },
];

// Made up for our demo-extension and tests. Not a real extension.
export const DEMO_FINGERPRINTS: Fingerprint[] = [
  {
    id: 'demo-overlay-id',
    name: 'Demo overlay (test only)',
    tool: 'demo',
    matcherType: 'SELECTOR',
    matcher: '#proctor-demo-overlay',
    severity: 'HIGH',
    isActive: true,
    source: 'demo',
    note: 'The demo-extension injects an element with this id.',
  },
];

export const DEFAULT_FINGERPRINTS: Fingerprint[] = [...REPORTED_FINGERPRINTS, ...DEMO_FINGERPRINTS];

export interface FingerprintMatch {
  fingerprint: Fingerprint;
}

/** True if `root` itself or something inside it matches the CSS selector. Bad selectors are skipped. */
function selectorMatches(root: Element | Document, selector: string): boolean {
  try {
    if (root instanceof Element && root.matches(selector)) return true;
    return root.querySelector(selector) !== null;
  } catch {
    return false; // an invalid admin-entered selector must never break the detector
  }
}

function iframeMatches(root: Element | Document, prefix: string): boolean {
  const frames: Element[] = [];
  if (root instanceof Element && root.tagName === 'IFRAME') frames.push(root);
  root.querySelectorAll('iframe').forEach((f) => frames.push(f));
  return frames.some((f) => (f.getAttribute('src') ?? '').startsWith(prefix));
}

/**
 * Pure matcher: returns every active fingerprint that matches `root`
 * (the whole document by default, or one subtree). Global variables are only
 * checked for the whole document.
 */
export function findFingerprintMatches(
  fingerprints: readonly Fingerprint[],
  root: Element | Document = document,
): FingerprintMatch[] {
  const isWholeDocument = root === document;
  const matches: FingerprintMatch[] = [];

  for (const fingerprint of fingerprints) {
    if (!fingerprint.isActive) continue;

    let hit = false;
    if (fingerprint.matcherType === 'SELECTOR') {
      hit = selectorMatches(root, fingerprint.matcher);
    } else if (fingerprint.matcherType === 'IFRAME_SRC') {
      hit = iframeMatches(root, fingerprint.matcher);
    } else if (fingerprint.matcherType === 'GLOBAL_VAR') {
      hit = isWholeDocument && fingerprint.matcher in window;
    }
    if (hit) matches.push({ fingerprint });
  }
  return matches;
}

export interface FingerprintDetector {
  /** Check a subtree (from the observer) or the whole document (from the scanner). */
  scan(root?: Element | Document): void;
}

/**
 * Wraps the matcher with "report once per appearance":
 *  - a fingerprint that is still present is not re-reported on every scan;
 *  - after a full-document scan finds it gone, it is armed again.
 */
export function createFingerprintDetector(
  fingerprints: readonly Fingerprint[],
  emit: EmitSignal,
): FingerprintDetector {
  const present = new Set<string>(); // ids currently matched

  return {
    scan(root: Element | Document = document) {
      const matches = findFingerprintMatches(fingerprints, root);

      for (const { fingerprint } of matches) {
        if (present.has(fingerprint.id)) continue;
        present.add(fingerprint.id);
        emit(
          makeSignal('KNOWN_FINGERPRINT', fingerprint.severity, {
            fingerprintId: fingerprint.id,
            tool: fingerprint.tool,
            match: fingerprint.matcher,
            matcherType: fingerprint.matcherType,
          }),
        );
      }

      // Only a full scan can say "it is gone". A subtree scan says nothing about absence.
      if (root === document) {
        const stillThere = new Set(matches.map((m) => m.fingerprint.id));
        for (const id of Array.from(present)) {
          if (!stillThere.has(id)) present.delete(id);
        }
      }
    },
  };
}
