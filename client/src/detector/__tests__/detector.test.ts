// @vitest-environment jsdom
// Integration tests through the public API (startDetector / stopDetector).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDetectorRunning, startDetector, stopDetector } from '../index';
import { makeOverlay, makeSocket, sentSignals } from './helpers';
import type { FakeSocket } from './helpers';

let socket: FakeSocket;

/** Let MutationObserver callbacks run, then let the batcher interval fire. */
async function settleAndFlush() {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(2500);
}

function start(over: Record<string, unknown> = {}) {
  startDetector({ sessionId: 'sess-1', socket, ...over });
}

beforeEach(() => {
  vi.useFakeTimers();
  socket = makeSocket(true);
});

afterEach(() => {
  stopDetector();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Test 1: MutationObserver', () => {
  it('signals a large fixed high-z-index node inserted later', async () => {
    start();
    document.body.appendChild(makeOverlay({ w: 800, h: 600, z: 99999 }));
    await settleAndFlush();

    const sent = sentSignals(socket);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      code: 'FIXED_HIGH_Z_NODE',
      severity: 'MED',
      meta: { tag: 'DIV', position: 'fixed', zIndex: 99999, areaPct: 61 },
    });
    expect(typeof (sent[0] as any).t).toBe('number');
  });

  it('also catches a fixed panel nested inside a plain wrapper, and absolute position', async () => {
    start();
    const wrapper = document.createElement('div');
    wrapper.appendChild(makeOverlay({ position: 'absolute' }));
    document.body.appendChild(wrapper);
    await settleAndFlush();
    expect(sentSignals(socket).map((s) => s.code)).toEqual(['FIXED_HIGH_Z_NODE']);
  });

  it('ignores harmless nodes: low z-index, small area, static position', async () => {
    start();
    document.body.appendChild(makeOverlay({ z: 100 }));
    document.body.appendChild(makeOverlay({ w: 100, h: 100 }));
    document.body.appendChild(makeOverlay({ position: 'static' }));
    await settleAndFlush();
    expect(sentSignals(socket)).toHaveLength(0);
  });

  it('records an extension iframe only as extra evidence on an overlay-shaped node', async () => {
    start();
    const frame = makeOverlay({ tag: 'iframe' });
    frame.setAttribute('src', 'chrome-extension://abc/panel.html');
    document.body.appendChild(frame);
    // a small extension iframe alone is NOT a signal
    const small = makeOverlay({ tag: 'iframe', w: 50, h: 50 });
    small.setAttribute('src', 'chrome-extension://abc/tiny.html');
    document.body.appendChild(small);
    await settleAndFlush();

    const sent = sentSignals(socket) as any[];
    expect(sent).toHaveLength(1);
    expect(sent[0].meta.extIframe).toBe(true);
  });
});

describe('Test 2: fixed / high z-index scanner', () => {
  it('finds an overlay that was already on the page when monitoring started', async () => {
    document.body.appendChild(makeOverlay());
    start();
    await settleAndFlush();
    expect(sentSignals(socket).map((s) => s.code)).toEqual(['FIXED_HIGH_Z_SCAN']);
  });

  it('finds an overlay that is switched on later (no DOM insertion for the observer to see)', async () => {
    const el = makeOverlay({ display: 'none' });
    document.body.appendChild(el);
    start();
    await settleAndFlush();
    expect(sentSignals(socket)).toHaveLength(0);

    el.style.display = 'block';
    await vi.advanceTimersByTimeAsync(5000); // next scan
    await vi.advanceTimersByTimeAsync(2500); // flush
    expect(sentSignals(socket).map((s) => s.code)).toEqual(['FIXED_HIGH_Z_SCAN']);
  });

  it('reports a persistent overlay once, not on every scan', async () => {
    start();
    document.body.appendChild(makeOverlay());
    await vi.advanceTimersByTimeAsync(30000); // six scans, many flushes
    expect(sentSignals(socket)).toHaveLength(1);
  });

  it('does not re-report an overlay the observer already reported', async () => {
    start();
    document.body.appendChild(makeOverlay());
    await vi.advanceTimersByTimeAsync(12000);
    expect(sentSignals(socket).map((s) => s.code)).toEqual(['FIXED_HIGH_Z_NODE']);
  });
});

describe('Test 3: fingerprints inside the running detector', () => {
  it('reports the demo fingerprint as HIGH and flushes early', async () => {
    start();
    const el = document.createElement('div');
    el.id = 'proctor-demo-overlay';
    document.body.appendChild(el);
    await vi.advanceTimersByTimeAsync(1100); // well before the 2.5 s interval

    const sent = sentSignals(socket) as any[];
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      code: 'KNOWN_FINGERPRINT', severity: 'HIGH', meta: { tool: 'demo', match: '#proctor-demo-overlay' },
    });
  });

  it('accepts a replacement fingerprint list', async () => {
    start({
      fingerprints: [{
        id: 't', name: 'T', tool: 'mytool', matcherType: 'SELECTOR', matcher: '.mytool',
        severity: 'MED', isActive: true, source: 'demo',
      }],
    });
    const el = document.createElement('div');
    el.className = 'mytool';
    document.body.appendChild(el);
    await settleAndFlush();
    expect(sentSignals(socket)).toHaveLength(1);
  });
});

describe('Test 4: focus and visibility', () => {
  it('sends WINDOW_BLUR and TAB_HIDDEN, and nothing when the tab becomes visible again', async () => {
    start();
    let state: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);

    window.dispatchEvent(new Event('blur'));
    state = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    state = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    await settleAndFlush();

    const sent = sentSignals(socket) as any[];
    expect(sent.map((s) => s.code)).toEqual(['WINDOW_BLUR', 'TAB_HIDDEN']);
    expect(sent.every((s) => s.severity === 'LOW')).toBe(true);
    expect(sent[1].meta).toEqual({ visibilityState: 'hidden' });
  });

  it('collapses a burst of blur events', async () => {
    start();
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('blur'));
    await settleAndFlush();
    expect(sentSignals(socket)).toHaveLength(1);
  });
});

describe('Test 5: application exclusion', () => {
  it('ignores overlay-shaped nodes inside data-proctor="1"', async () => {
    start();
    const appRoot = document.createElement('div');
    appRoot.setAttribute('data-proctor', '1');
    document.body.appendChild(appRoot);
    await settleAndFlush();

    appRoot.appendChild(makeOverlay()); // our own modal
    const own = makeOverlay();
    own.setAttribute('data-proctor', '1');
    document.body.appendChild(own); // our own top-level modal
    await vi.advanceTimersByTimeAsync(12000); // observer + two scans

    expect(sentSignals(socket)).toHaveLength(0);
  });

  it('still reports a foreign overlay next to our app', async () => {
    start();
    const appRoot = document.createElement('div');
    appRoot.setAttribute('data-proctor', '1');
    document.body.appendChild(appRoot);
    document.body.appendChild(makeOverlay());
    await settleAndFlush();
    expect(sentSignals(socket)).toHaveLength(1);
  });
});

describe('Test 6: batching through the detector', () => {
  it('sends several detections in one signals:batch, never one event per mutation', async () => {
    start();
    for (let i = 0; i < 6; i++) document.body.appendChild(makeOverlay({ z: 100000 + i }));
    window.dispatchEvent(new Event('blur'));
    await settleAndFlush();

    const batches = socket.emit.mock.calls.filter((c) => c[0] === 'signals:batch');
    expect(batches).toHaveLength(1);
    expect(batches[0][1].signals).toHaveLength(7);
    expect(batches[0][1].sessionId).toBe('sess-1');
  });
});

describe('Test 7: start / stop and cleanup', () => {
  it('does not start twice for the same session', () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    start();
    start();
    expect(observe).toHaveBeenCalledTimes(1);
    expect(isDetectorRunning()).toBe(true);
  });

  it('restarts cleanly for a different session id', () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    start();
    startDetector({ sessionId: 'sess-2', socket });
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(isDetectorRunning()).toBe(true);
  });

  it('requires a sessionId and a socket (it never invents them)', () => {
    expect(() => startDetector({ sessionId: '', socket })).toThrow();
    expect(() => startDetector({ sessionId: 'x', socket: undefined as any })).toThrow();
  });

  it('disconnects the observer, removes listeners, clears every timer, and goes silent', async () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const removeWin = vi.spyOn(window, 'removeEventListener');
    const removeDoc = vi.spyOn(document, 'removeEventListener');

    start();
    expect(vi.getTimerCount()).toBeGreaterThan(0); // scan interval + flush interval

    stopDetector();

    expect(isDetectorRunning()).toBe(false);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(removeWin).toHaveBeenCalledWith('blur', expect.any(Function));
    expect(removeDoc).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
    expect(socket.off).toHaveBeenCalledWith('connect', expect.any(Function));

    // nothing is detected or sent after stop
    socket.emit.mockClear();
    document.body.appendChild(makeOverlay());
    window.dispatchEvent(new Event('blur'));
    await vi.advanceTimersByTimeAsync(20000);
    expect(socket.emit).not.toHaveBeenCalled();
  });

  it('stopDetector without a running detector is harmless', () => {
    expect(() => stopDetector()).not.toThrow();
  });

  it('delivers pending signals in a final flush when stopped', async () => {
    start();
    document.body.appendChild(makeOverlay());
    await vi.advanceTimersByTimeAsync(0); // observer ran, signal queued, 2.5 s not reached
    expect(sentSignals(socket)).toHaveLength(0);
    stopDetector();
    expect(sentSignals(socket)).toHaveLength(1);
  });
});
