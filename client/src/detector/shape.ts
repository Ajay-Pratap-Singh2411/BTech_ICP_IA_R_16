// Helpers shared by the observer and the scanner, so the "overlay shape" rule
// lives in exactly one place.

import type { DetectorConfig, SignalMeta } from './types';

/** True if the element is ours: it, or an ancestor, carries data-proctor="1". */
export function isProctorOwned(el: Element, config: DetectorConfig): boolean {
  return el.closest(config.ownerSelector) !== null;
}

export interface OverlayShape {
  tag: string;
  position: string;
  zIndex: number;
  areaPct: number;
}

/**
 * Returns the overlay shape if `el` is positioned (one of `positions`), has
 * z-index > threshold and covers at least minAreaPct of the viewport.
 * Otherwise returns null. The cheap checks run first; the layout read
 * (getBoundingClientRect) only happens for elements that already passed them.
 */
export function inspectOverlayShape(
  el: Element,
  config: DetectorConfig,
  positions: readonly string[],
): OverlayShape | null {
  const style = window.getComputedStyle(el);
  if (!positions.includes(style.position)) return null;

  const zIndex = Number.parseInt(style.zIndex, 10); // "auto" -> NaN -> rejected below
  if (!(zIndex > config.zIndexThreshold)) return null;

  if (style.display === 'none' || style.visibility === 'hidden') return null;

  const viewW = window.innerWidth;
  const viewH = window.innerHeight;
  if (viewW <= 0 || viewH <= 0) return null;

  // Only the part of the box that is actually inside the viewport counts.
  const rect = el.getBoundingClientRect();
  const visibleW = Math.min(rect.right, viewW) - Math.max(rect.left, 0);
  const visibleH = Math.min(rect.bottom, viewH) - Math.max(rect.top, 0);
  if (visibleW <= 0 || visibleH <= 0) return null;

  const areaPct = Math.round(((visibleW * visibleH) / (viewW * viewH)) * 100);
  if (areaPct < config.minAreaPct) return null;

  return { tag: el.tagName, position: style.position, zIndex, areaPct };
}

const EXTENSION_IFRAME = 'iframe[src^="chrome-extension://"]';

/**
 * An iframe from an extension is NOT proof by itself (many harmless extensions
 * use them). We only record it as extra evidence on an element that already
 * has the overlay shape.
 */
function hasExtensionIframe(el: Element): boolean {
  return el.matches(EXTENSION_IFRAME) || el.querySelector(EXTENSION_IFRAME) !== null;
}

/** Builds the signal meta for an overlay-shaped element. Metadata only. */
export function overlayMeta(el: Element, shape: OverlayShape): SignalMeta {
  const meta: SignalMeta = {
    tag: shape.tag,
    position: shape.position,
    zIndex: shape.zIndex,
    areaPct: shape.areaPct,
  };
  if (hasExtensionIframe(el)) meta.extIframe = true;
  return meta;
}
