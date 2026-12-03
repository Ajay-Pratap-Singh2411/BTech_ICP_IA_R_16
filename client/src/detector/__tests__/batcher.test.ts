// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBatcher } from '../batcher';
import { DEFAULT_CONFIG, makeSignal } from '../types';
import { makeSocket } from './helpers';

const sig = (code: any, severity: any, meta?: any) => makeSignal(code, severity, meta);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('batcher (Test 6)', () => {
  it('sends many signals together in ONE signals:batch after the interval', () => {
    const socket = makeSocket(true);
    const b = createBatcher({ sessionId: 's1', socket, config: DEFAULT_CONFIG, apiBaseUrl: '/api/v1' });
    for (let i = 0; i < 5; i++) b.push(sig('FIXED_HIGH_Z_NODE', 'MED', { zIndex: 100000 + i }));

    expect(socket.emit).not.toHaveBeenCalled(); // nothing per-signal
    vi.advanceTimersByTime(2500);

    expect(socket.emit).toHaveBeenCalledTimes(1);
    const [event, payload] = socket.emit.mock.calls[0];
    expect(event).toBe('signals:batch');
    expect(payload.sessionId).toBe('s1');
    expect(payload.signals).toHaveLength(5);
    expect(b.size()).toBe(0); // queue cleared after sending
    b.stop();
  });

  it('removes duplicate signals waiting in the queue', () => {
    const socket = makeSocket(true);
    const b = createBatcher({ sessionId: 's1', socket, config: DEFAULT_CONFIG, apiBaseUrl: '/api/v1' });
    b.push(sig('WINDOW_BLUR', 'LOW'));
    b.push(sig('WINDOW_BLUR', 'LOW'));
    expect(b.size()).toBe(1);
    b.stop();
  });

  it('flushes early for a HIGH signal but not faster than minFlushGapMs', () => {
    const socket = makeSocket(true);
    const b = createBatcher({ sessionId: 's1', socket, config: DEFAULT_CONFIG, apiBaseUrl: '/api/v1' });
    b.push(sig('KNOWN_FINGERPRINT', 'HIGH', { tool: 'a' }));
    vi.advanceTimersByTime(0);
    expect(socket.emit).toHaveBeenCalledTimes(1); // early flush

    b.push(sig('KNOWN_FINGERPRINT', 'HIGH', { tool: 'b' }));
    vi.advanceTimersByTime(500);
    expect(socket.emit).toHaveBeenCalledTimes(1); // throttled: gap not over yet
    vi.advanceTimersByTime(600);
    expect(socket.emit).toHaveBeenCalledTimes(2);
    b.stop();
  });

  it('caps the queue and drops the oldest signal', () => {
    const socket = makeSocket(true);
    const cfg = { ...DEFAULT_CONFIG, maxQueueSize: 3 };
    const b = createBatcher({ sessionId: 's1', socket, config: cfg, apiBaseUrl: '/api/v1' });
    for (let i = 1; i <= 5; i++) b.push(sig('FIXED_HIGH_Z_NODE', 'MED', { zIndex: i }));
    expect(b.size()).toBe(3);
    vi.advanceTimersByTime(2500);
    const zs = socket.emit.mock.calls[0][1].signals.map((s: any) => s.meta.zIndex);
    expect(zs).toEqual([3, 4, 5]);
    b.stop();
  });
});

describe('batcher: disconnections', () => {
  it('uses the HTTP fallback when the socket is down and clears the queue on success', async () => {
    const socket = makeSocket(false);
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    const b = createBatcher({ sessionId: 's1', socket, config: DEFAULT_CONFIG, apiBaseUrl: '/api/v1', fetchImpl });
    b.push(sig('WINDOW_BLUR', 'LOW'));
    await vi.advanceTimersByTimeAsync(2500);

    expect(socket.emit).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/v1/sessions/s1/signals');
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).signals).toHaveLength(1);
    expect(b.size()).toBe(0);
    b.stop();
  });

  it('keeps signals when HTTP fails, then delivers them after reconnect', async () => {
    const socket = makeSocket(false);
    const fetchImpl = vi.fn().mockRejectedValue(new Error('offline'));
    const b = createBatcher({ sessionId: 's1', socket, config: DEFAULT_CONFIG, apiBaseUrl: '/api/v1', fetchImpl });
    b.push(sig('TAB_HIDDEN', 'LOW', { visibilityState: 'hidden' }));
    await vi.advanceTimersByTimeAsync(2500);
    expect(b.size()).toBe(1); // not lost

    socket.connected = true;
    socket.trigger('connect'); // reconnect -> immediate flush
    expect(socket.emit).toHaveBeenCalledTimes(1);
    expect(socket.emit.mock.calls[0][1].signals[0].code).toBe('TAB_HIDDEN');
    expect(b.size()).toBe(0);
    b.stop();
  });
});

describe('batcher cleanup (Test 7)', () => {
  it('does a final flush, clears all timers and removes the socket listener', () => {
    const socket = makeSocket(true);
    const b = createBatcher({ sessionId: 's1', socket, config: DEFAULT_CONFIG, apiBaseUrl: '/api/v1' });
    b.push(sig('KNOWN_FINGERPRINT', 'HIGH', { tool: 'a' })); // also schedules an early timer
    b.push(sig('WINDOW_BLUR', 'LOW'));
    b.stop();

    expect(socket.emit).toHaveBeenCalledTimes(1); // final flush delivered both
    expect(socket.emit.mock.calls[0][1].signals).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
    expect(socket.off).toHaveBeenCalledWith('connect', expect.any(Function));

    b.push(sig('WINDOW_BLUR', 'LOW')); // ignored after stop
    expect(b.size()).toBe(0);
  });
});
