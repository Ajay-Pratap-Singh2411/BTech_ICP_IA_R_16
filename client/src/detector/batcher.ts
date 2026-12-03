// Batcher: the only part of the detector that talks to the network.
// Detectors push signals in; every ~2.5 s the batcher sends them ALL in ONE
// `signals:batch` event. It never sends one event per mutation.
//
//  - Socket connected     -> emit `signals:batch` on the existing socket.
//  - Socket disconnected  -> POST /sessions/:id/signals (HTTP fallback). If that
//                            fails too, the signals go back to the queue.
//  - A HIGH signal asks for an early flush (still rate-limited by minFlushGapMs).
//  - The queue is capped; when full the OLDEST signal is dropped.

import type { DetectorConfig, Signal } from './types';

/** The small part of a socket.io-client `Socket` that we use. */
export interface SignalSocket {
  connected: boolean;
  emit: (event: string, ...args: any[]) => unknown;
  on: (event: string, listener: (...args: any[]) => void) => unknown;
  off: (event: string, listener: (...args: any[]) => void) => unknown;
}

export interface BatcherOptions {
  sessionId: string;
  socket: SignalSocket;
  config: DetectorConfig;
  /** Base URL of the REST API for the HTTP fallback. */
  apiBaseUrl: string;
  /** Injectable for tests. Defaults to window.fetch. */
  fetchImpl?: typeof fetch;
}

export interface Batcher {
  push: (signal: Signal) => void;
  /** Send what is queued now (used by tests and by stop). */
  flush: () => void;
  /** Final flush, then stop timers and listeners. */
  stop: () => void;
  size: () => number;
}

interface QueueEntry {
  key: string;
  signal: Signal;
}

export function createBatcher(options: BatcherOptions): Batcher {
  const { sessionId, socket, config, apiBaseUrl } = options;
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);

  let queue: QueueEntry[] = [];
  const queuedKeys = new Set<string>(); // for de-duplication inside the queue
  let stopped = false;
  let httpInFlight = false;
  let lastFlushAt = 0;
  let earlyTimer: ReturnType<typeof setTimeout> | undefined;

  // Two signals with the same code and meta (ignoring time) are duplicates
  // while they wait in the queue.
  const keyOf = (s: Signal) => `${s.code}|${JSON.stringify(s.meta ?? null)}`;

  function push(signal: Signal): void {
    if (stopped) return;
    const key = keyOf(signal);
    if (queuedKeys.has(key)) return;

    if (queue.length >= config.maxQueueSize) {
      const dropped = queue.shift();
      if (dropped) queuedKeys.delete(dropped.key);
    }
    queue.push({ key, signal });
    queuedKeys.add(key);

    if (signal.severity === 'HIGH') scheduleEarlyFlush();
  }

  function scheduleEarlyFlush(): void {
    if (earlyTimer !== undefined) return;
    const wait = Math.max(0, lastFlushAt + config.minFlushGapMs - Date.now());
    earlyTimer = setTimeout(() => {
      earlyTimer = undefined;
      flush();
    }, wait);
  }

  // Put unsent entries back at the FRONT (they are the oldest), skipping any
  // that were queued again in the meantime, then enforce the size cap.
  function requeue(entries: QueueEntry[]): void {
    if (stopped) return;
    const restored = entries.filter((e) => !queuedKeys.has(e.key));
    restored.forEach((e) => queuedKeys.add(e.key));
    queue = [...restored, ...queue];
    while (queue.length > config.maxQueueSize) {
      const dropped = queue.shift();
      if (dropped) queuedKeys.delete(dropped.key);
    }
  }

  async function sendOverHttp(signals: Signal[]): Promise<boolean> {
    if (!fetchImpl) return false;
    try {
      const res = await fetchImpl(`${apiBaseUrl}/sessions/${encodeURIComponent(sessionId)}/signals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include', // auth cookie
        keepalive: true, // lets the request finish if the page is closing
        body: JSON.stringify({ signals }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  function flush(): void {
    if (queue.length === 0 || httpInFlight) return;
    lastFlushAt = Date.now();

    const entries = queue.splice(0, config.maxBatchSize);
    entries.forEach((e) => queuedKeys.delete(e.key));
    const signals = entries.map((e) => e.signal);

    if (socket.connected) {
      try {
        socket.emit('signals:batch', { sessionId, signals });
      } catch {
        requeue(entries);
      }
      return;
    }

    httpInFlight = true;
    void sendOverHttp(signals).then((ok) => {
      httpInFlight = false;
      if (!ok) requeue(entries); // keep them for the next tick / reconnect
    });
  }

  // When the socket comes back, send what piled up without waiting for the tick.
  const onConnect = () => flush();
  socket.on('connect', onConnect);

  const timer = setInterval(flush, config.flushIntervalMs);

  function stop(): void {
    if (stopped) return;
    flush(); // last chance to deliver what is queued
    stopped = true;
    clearInterval(timer);
    if (earlyTimer !== undefined) clearTimeout(earlyTimer);
    earlyTimer = undefined;
    socket.off('connect', onConnect);
    queue = [];
    queuedKeys.clear();
  }

  return { push, flush, stop, size: () => queue.length };
}
