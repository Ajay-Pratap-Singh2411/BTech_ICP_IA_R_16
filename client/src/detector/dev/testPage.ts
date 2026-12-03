// Manual test page: runs the real detector against a fake socket that just logs.
// Open with Vite (client dev server) or bundle with esbuild. Not part of the app.
import { isDetectorRunning, startDetector, stopDetector } from '../index';
import type { SignalSocket } from '../index';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = (msg: string) => {
  const line = `${new Date().toLocaleTimeString()}  ${msg}\n`;
  $('log').textContent += line;
  $('log').scrollTop = $('log').scrollHeight;
};
const refreshState = () => ($('state').textContent = isDetectorRunning() ? ' RUNNING' : ' stopped');

const offline = $<HTMLInputElement>('offline');
const socket: SignalSocket = {
  get connected() {
    return !offline.checked;
  },
  emit(event: string, payload: { sessionId: string; signals: Array<{ code: string }> }) {
    log(`EMIT ${event} (${payload.signals.length} signals): ${payload.signals.map((s) => s.code).join(', ')}`);
    (window as any).__batches = [...((window as any).__batches ?? []), payload]; // for automated checks
  },
  on: () => undefined,
  off: () => undefined,
};

function overlay(z = 99999, w = 80, h = 80): HTMLElement {
  const el = document.createElement('div');
  el.className = 'test-node';
  el.style.cssText = `position:fixed;top:10%;left:10%;width:${w}vw;height:${h}vh;z-index:${z};background:rgba(255,0,0,.25);pointer-events:none`;
  return el;
}

$('start').onclick = () => {
  startDetector({ sessionId: 'manual-test-session', socket });
  log('startDetector()');
  refreshState();
};
$('stop').onclick = () => {
  stopDetector();
  log('stopDetector()');
  refreshState();
};
$('t1').onclick = () => document.body.appendChild(overlay());
$('t2').onclick = () => {
  const el = overlay(2147483647);
  el.style.display = 'none';
  document.body.appendChild(el);
  setTimeout(() => (el.style.display = 'block'), 300);
};
$('t3').onclick = () => {
  const el = document.createElement('div');
  el.id = 'proctor-demo-overlay';
  el.className = 'test-node';
  el.textContent = 'demo';
  document.body.appendChild(el);
};
$('t4').onclick = () => window.dispatchEvent(new Event('blur'));
$('t5').onclick = () => $('panel').appendChild(overlay());
$('t6').onclick = () => {
  for (let i = 0; i < 10; i++) document.body.appendChild(overlay(100000 + i, 60 + i, 50));
};
$('clear').onclick = () => document.querySelectorAll('.test-node').forEach((n) => n.remove());

refreshState();
