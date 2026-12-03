# Detector (Person C) — client/src/detector

Browser-side overlay detector for PS16. It only **observes and batches**; the server scores signals into flags.
A signal is an observation, not a verdict.

## How the page uses it

```ts
import { startDetector, stopDetector } from '../../detector';   // adjust the relative path

// Candidate exam page, after the notice is accepted and the session exists:
useEffect(() => {
  if (!sessionId) return;                        // sessionId comes from POST /exams/:id/sessions
  startDetector({ sessionId, socket });          // `socket` = the app's existing socket.io client
  return () => stopDetector();                   // exam ended / page unmounted
}, [sessionId]);
```

* Calling `startDetector` twice for the same session does nothing (no duplicates). A different session id stops the old one first.
* It throws if `sessionId` or `socket` is missing. It never creates a socket or a session id.
* Mark every element the exam app renders (modals, toasts, timer, the "monitoring active" badge) with `data-proctor="1"`, or it will be treated as foreign.
* Optional: `apiBaseUrl` (default `/api/v1`), `config` (thresholds/intervals), `fingerprints` (replace the list).

## Files

| File | Job |
|---|---|
| `types.ts` | `Signal` type, signal codes, `DetectorConfig` + defaults (every threshold lives here). |
| `shape.ts` | The one "overlay shape" rule (position, z-index, visible area %) + the `data-proctor` exclusion. Shared by observer and scanner. |
| `observers.ts` | `MutationObserver` on `document.body` (technique 1) and `blur` / `visibilitychange` listeners (technique 4). |
| `scanner.ts` | One `setInterval` (5 s). Scans top-level children of `<html>` and `<body>` (technique 2). Runs the fingerprint scan on the same tick. |
| `fingerprints.ts` | Fingerprint list (data) + matcher (code) + "report once" wrapper (technique 3). |
| `batcher.ts` | Queue, dedupe, 2.5 s flush, early flush for HIGH, size cap, HTTP fallback, requeue on failure. Only file that touches the network. |
| `index.ts` | `startDetector` / `stopDetector` / `isDetectorRunning`. Wires everything, owns cleanup. |

## Signal contract (from PS16 §11 / SPEC §10, which override the task text)

```json
{ "sessionId": "...", "signals": [ { "code": "FIXED_HIGH_Z_NODE", "severity": "MED", "t": 1738394820120,
  "meta": { "tag": "DIV", "position": "fixed", "zIndex": 99999, "areaPct": 64 } } ] }
```

| Code | Severity | Source |
|---|---|---|
| `FIXED_HIGH_Z_NODE` | MED | new node, fixed/absolute, z-index > 9999, ≥ 15 % of viewport (meta may add `extIframe: true`) |
| `FIXED_HIGH_Z_SCAN` | MED | same shape, found by the periodic scan (fixed only) |
| `KNOWN_FINGERPRINT` | from the fingerprint entry | meta `{ tool, match, matcherType }` |
| `WINDOW_BLUR` | LOW | `window` blur (bursts < 1 s collapsed) |
| `TAB_HIDDEN` | LOW | `visibilitychange` to hidden, meta `{ visibilityState }` |

Meta is numbers/short strings only: never HTML, page text, answers, keystrokes or screenshots.

## Fingerprints — what is real and what is not

* `grammarly-*` entries are **community-reported** (users/developers publicly report the `<body>` attributes and the `<grammarly-desktop-integration>` element). We did **not** verify them on a live install. Re-check before an exam.
* `demo-overlay-id` is **made up** for our demo extension (`#proctor-demo-overlay`).
* **No Sider or Cluely entry**: no reliable public DOM signature was found. Cluely is a desktop app; Sider's side panel is outside the page DOM. Add entries after capturing the real signature with DevTools.
* An extension iframe (`chrome-extension://`) alone is **not** a signal. It is recorded only as `extIframe: true` on a node that already has the overlay shape.
* `GLOBAL_VAR` only sees variables in the page's own JS world; extension content scripts run in an isolated world.

## Performance choices (viva)

* No event per mutation: everything goes through the batcher, one `signals:batch` per ~2.5 s.
* Observer inspects ≤ 100 descendants per added node and ≤ 300 nodes per callback; own UI is skipped with one `closest()`.
* Scanner touches only top-level children, skips while the tab is hidden, and shares **one** interval with the fingerprint scan.
* An overlay is reported once (shared `reported` set between observer and scanner); fingerprints once per appearance.
* Measured in headless Chrome: adding 10,000 foreign elements at once cost ~2 ms extra and sent no network events.

## Limits (be honest in the viva)

* Closed shadow roots, native OS overlays (e.g. desktop apps) and extensions that touch no DOM/globals are invisible to this detector.
* The scanner does not look at deeply nested fixed elements that were already present at start (the observer sees them only when added).
* Not implemented here: techniques 5–8 (open shadow roots, node-count baseline, extension-resource probing, paste/devtools). The 4 mandatory techniques (DET-1) are done.
* If the socket drops at the exact moment of an emit, those signals can be lost (no ack in the contract).

## Tests

Automated (jsdom, fake timers): `npm test` from `client/`.

Each file has `// @vitest-environment jsdom`, so no config is needed. Test numbers match the task: 1 observer, 2 scanner, 3 fingerprints, 4 focus/visibility, 5 exclusion, 6 batching, 7 cleanup.

Manual (real browser): `dev/test-page.html` (served by the client's Vite dev server, e.g. `/src/detector/dev/test-page.html`).
Click **Start**, then buttons 1–6; the log shows each `signals:batch`. For test 4 also click the address bar or switch tabs. Tick "simulate socket disconnected" to exercise the HTTP fallback (it will fail to reach a server and keep the signals queued).
