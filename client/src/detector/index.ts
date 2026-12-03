// Detector controller: the only file the rest of the app imports.
//
//   import { startDetector, stopDetector } from '../detector';
//
//   startDetector({ sessionId, socket });   // when the candidate starts the exam
//   stopDetector();                         // when the exam ends / page unmounts
//
// `sessionId` comes from POST /exams/:id/sessions and `socket` is the app's
// existing socket.io connection. The detector creates neither.

import { createBatcher } from './batcher';
import type { SignalSocket } from './batcher';
import { createFingerprintDetector, DEFAULT_FINGERPRINTS } from './fingerprints';
import type { Fingerprint } from './fingerprints';
import { startFocusVisibilityListeners, startMutationObserver } from './observers';
import { startScanner } from './scanner';
import { DEFAULT_CONFIG } from './types';
import type { DetectorConfig, EmitSignal } from './types';

export interface StartDetectorOptions {
  /** Session id returned by the server when the session was started. Required. */
  sessionId: string;
  /** The app's existing socket.io client connection. Required. */
  socket: SignalSocket;
  /** Base URL for the HTTP fallback. Default: '/api/v1'. */
  apiBaseUrl?: string;
  /** Override any detector setting (thresholds, intervals, ...). */
  config?: Partial<DetectorConfig>;
  /** Replace the fingerprint list (e.g. one loaded from the admin config). */
  fingerprints?: Fingerprint[];
}

export interface DetectorHandle {
  sessionId: string;
  stop: () => void;
}

let current: DetectorHandle | null = null;

export function isDetectorRunning(): boolean {
  return current !== null;
}

export function startDetector(options: StartDetectorOptions): DetectorHandle {
  if (!options.sessionId) throw new Error('startDetector: sessionId is required');
  if (!options.socket) throw new Error('startDetector: socket is required');

  if (current) {
    if (current.sessionId === options.sessionId) return current; // already running: never start twice
    stopDetector(); // a different session: finish the old one first
  }

  const config: DetectorConfig = { ...DEFAULT_CONFIG, ...options.config };

  const batcher = createBatcher({
    sessionId: options.sessionId,
    socket: options.socket,
    config,
    apiBaseUrl: options.apiBaseUrl ?? '/api/v1',
  });

  // Every module reports through this one function. After stop it does nothing.
  let running = true;
  const emit: EmitSignal = (signal) => {
    if (running) batcher.push(signal);
  };

  const fingerprints = createFingerprintDetector(options.fingerprints ?? DEFAULT_FINGERPRINTS, emit);
  const reported = new Set<Element>(); // overlays already reported by observer or scanner

  const stops = [
    startMutationObserver({
      config,
      emit,
      reported,
      onElementAdded: (el) => fingerprints.scan(el),
    }),
    startFocusVisibilityListeners({ config, emit }),
    // The scanner owns the single interval; the fingerprint scan rides on it.
    startScanner({ config, emit, reported, onTick: () => fingerprints.scan(document) }),
  ];

  const detector: DetectorHandle = {
    sessionId: options.sessionId,
    stop() {
      if (current === detector) current = null;
      if (!running) return;
      running = false; // 1. no new signals
      stops.forEach((stop) => stop()); // 2. observer, listeners, scanner interval
      reported.clear();
      batcher.stop(); // 3. last flush, then timers and socket listener
    },
  };
  current = detector;
  return detector;
}

export function stopDetector(): void {
  current?.stop();
}

export type { SignalSocket } from './batcher';
export type { Fingerprint } from './fingerprints';
export { DEFAULT_FINGERPRINTS } from './fingerprints';
export type { DetectorConfig, Signal, SignalCode, Severity } from './types';
