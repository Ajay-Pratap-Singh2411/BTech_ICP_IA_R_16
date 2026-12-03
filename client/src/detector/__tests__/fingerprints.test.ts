// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FINGERPRINTS,
  createFingerprintDetector,
  findFingerprintMatches,
} from '../fingerprints';
import type { Fingerprint } from '../fingerprints';

const custom = (over: Partial<Fingerprint>): Fingerprint => ({
  id: 'x', name: 'X', tool: 'x', matcherType: 'SELECTOR', matcher: '#x',
  severity: 'HIGH', isActive: true, source: 'demo', ...over,
});

afterEach(() => {
  document.body.innerHTML = '';
  document.body.removeAttribute('data-gr-ext-installed');
});

describe('fingerprint matcher (Test 3)', () => {
  it('matches the demo overlay by element id', () => {
    const el = document.createElement('div');
    el.id = 'proctor-demo-overlay';
    document.body.appendChild(el);
    const tools = findFingerprintMatches(DEFAULT_FINGERPRINTS).map((m) => m.fingerprint.tool);
    expect(tools).toEqual(['demo']);
  });

  it('matches Grammarly body attribute (community-reported entry)', () => {
    document.body.setAttribute('data-gr-ext-installed', '');
    const m = findFingerprintMatches(DEFAULT_FINGERPRINTS);
    expect(m.map((x) => x.fingerprint.id)).toEqual(['grammarly-body-attrs']);
    expect(m[0].fingerprint.source).toBe('community-reported');
  });

  it('matches an iframe by src prefix, and ignores other extension iframes', () => {
    const fp = custom({ matcherType: 'IFRAME_SRC', matcher: 'chrome-extension://demo-id/' });
    const other = document.createElement('iframe');
    other.setAttribute('src', 'chrome-extension://someone-else/panel.html');
    document.body.appendChild(other);
    expect(findFingerprintMatches([fp])).toHaveLength(0); // not every extension iframe is proof

    const mine = document.createElement('iframe');
    mine.setAttribute('src', 'chrome-extension://demo-id/panel.html');
    document.body.appendChild(mine);
    expect(findFingerprintMatches([fp])).toHaveLength(1);
  });

  it('matches a global variable on a whole-document scan only', () => {
    const fp = custom({ matcherType: 'GLOBAL_VAR', matcher: '__demoGlobal' });
    (window as any).__demoGlobal = true;
    expect(findFingerprintMatches([fp])).toHaveLength(1);
    expect(findFingerprintMatches([fp], document.body)).toHaveLength(0);
    delete (window as any).__demoGlobal;
    expect(findFingerprintMatches([fp])).toHaveLength(0);
  });

  it('ignores inactive entries and survives an invalid selector', () => {
    const el = document.createElement('div');
    el.id = 'x';
    document.body.appendChild(el);
    expect(findFingerprintMatches([custom({ isActive: false })])).toHaveLength(0);
    expect(() => findFingerprintMatches([custom({ matcher: '###bad[' })])).not.toThrow();
  });

  it('can add a new fingerprint without changing the algorithm', () => {
    const el = document.createElement('section');
    el.className = 'new-tool-panel';
    document.body.appendChild(el);
    const list = [...DEFAULT_FINGERPRINTS, custom({ id: 'new', matcher: '.new-tool-panel' })];
    expect(findFingerprintMatches(list).map((m) => m.fingerprint.id)).toEqual(['new']);
  });
});

describe('fingerprint detector: report once per appearance', () => {
  it('does not repeat while present, and re-arms after it disappears', () => {
    const emit = vi.fn();
    const detector = createFingerprintDetector([custom({})], emit);
    const el = document.createElement('div');
    el.id = 'x';
    document.body.appendChild(el);

    detector.scan(document);
    detector.scan(document);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toMatchObject({
      code: 'KNOWN_FINGERPRINT', severity: 'HIGH', meta: { tool: 'x', match: '#x' },
    });

    el.remove();
    detector.scan(document); // full scan sees it is gone
    document.body.appendChild(el);
    detector.scan(document);
    expect(emit).toHaveBeenCalledTimes(2);
  });
});
