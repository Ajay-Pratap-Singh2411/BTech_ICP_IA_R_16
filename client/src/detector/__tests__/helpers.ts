// Test helpers (jsdom has no layout engine, so we fake getBoundingClientRect).
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { SignalSocket } from '../batcher';

export interface OverlayOptions {
  w?: number;
  h?: number;
  z?: number | string;
  position?: string;
  display?: string;
  tag?: string;
  id?: string;
}

/** An element shaped like an overlay. Defaults: fixed, z-index 99999, 800x600 (jsdom viewport is 1024x768). */
export function makeOverlay(opts: OverlayOptions = {}): HTMLElement {
  const el = document.createElement(opts.tag ?? 'div');
  if (opts.id) el.id = opts.id;
  el.style.position = opts.position ?? 'fixed';
  el.style.zIndex = String(opts.z ?? 99999);
  if (opts.display) el.style.display = opts.display;
  const w = opts.w ?? 800;
  const h = opts.h ?? 600;
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} }) as DOMRect;
  return el;
}

export interface FakeSocket extends SignalSocket {
  emit: Mock<(...args: any[]) => any>;
  on: Mock<(...args: any[]) => any>;
  off: Mock<(...args: any[]) => any>;
  trigger: (event: string) => void;
}

export function makeSocket(connected = true): FakeSocket {
  const handlers = new Map<string, Array<(...a: unknown[]) => void>>();
  const socket = {
    connected,
    emit: vi.fn(),
    on: vi.fn((event: string, fn: (...a: unknown[]) => void) => {
      handlers.set(event, [...(handlers.get(event) ?? []), fn]);
    }),
    off: vi.fn((event: string, fn: (...a: unknown[]) => void) => {
      handlers.set(event, (handlers.get(event) ?? []).filter((h) => h !== fn));
    }),
    trigger(event: string) {
      (handlers.get(event) ?? []).forEach((h) => h());
    },
  };
  return socket as FakeSocket;
}

/** All signals sent through `signals:batch`, flattened. */
export function sentSignals(socket: FakeSocket) {
  return socket.emit.mock.calls
    .filter((c) => c[0] === 'signals:batch')
    .flatMap((c) => (c[1] as { signals: Array<{ code: string }> }).signals);
}
