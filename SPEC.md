# SPEC.md — Browser Overlay Detection Dashboard (Problem Statement 16)

## 1. Overview & Privacy Boundary
The **Browser Overlay Detection Dashboard** is an exam-integrity monitoring system that detects browser overlay extensions (e.g., Sider AI, Cluely, Grammarly, or custom floating panels) inside a candidate's monitored exam page, scores those signals on the server, and streams reviewable flags in real time to a proctor console designed to scale toward **500 concurrent candidates**.

**Privacy & Ethics Boundary:**
- Candidates are shown a clear, persistent `"Integrity monitoring is active"` notice before starting and during the exam.
- **Metadata only:** No keystroke logging, no form-input text capture, and no screenshots/webcam/screen recording.
- Flags assist human proctors for review (`flag for review`, never automated accusation).

---

## 2. Tech Stack (Strictly Scoped)
- **Frontend (`client/`):** React (Vite) + TypeScript, Tailwind CSS, Lucide React, React Router, TanStack Query, Socket.IO Client, `@tanstack/react-virtual` (virtualised proctor grid), Recharts (report charts), Zod + React Hook Form.
- **Detector (`client/src/detector/`):** Vanilla TypeScript module (`MutationObserver`, `getComputedStyle` scan, fingerprint matcher, focus/visibility listeners, batcher).
- **Backend (`server/`):** Node.js + Express + TypeScript, Socket.IO + `@socket.io/redis-adapter`, Mongoose (MongoDB), `ioredis` (Redis), Zod, `bcrypt`, `jsonwebtoken`, `helmet`, `cors`, `express-rate-limit`.
- **Load Testing (`server/loadtest/`):** Node.js Socket.IO client spawner (`spawnClients.js`).
- **Demo Extension (`demo-extension/`):** Minimal Manifest V3 Chrome extension injecting a floating high-z-index overlay for live demo testing.

---

## 3. Requirements Checklist

### Must Have (P0)
- [ ] **AUTH-1:** Register, login, logout, protected routes, roles (`CANDIDATE`, `PROCTOR`, `ADMIN`), seeded demo users.
- [ ] **EXAM-1:** Admin creates/updates exams (`title`, `startAt`, `endAt`, `sensitivity`), assigns candidates & proctors.
- [ ] **SESS-1:** Candidate joins an assigned exam → creates/resumes a `Session` + joins Socket.IO exam room.
- [ ] **DET-1:** Client detector implementing >= 4 techniques (`MutationObserver`, `z-index/fixed` scan, known-extension fingerprints, focus/visibility + shadow DOM/paste).
- [ ] **DET-2:** Client signal batching & throttling every 2–3 seconds (no per-mutation emits; HTTP fallback if WS drops).
- [ ] **DET-3:** Server-side scoring of signals into `LOW | MED | HIGH` flags with sliding window & debouncing.
- [ ] **RT-1:** Real-time push (`flag:new`, `session:status`, `exam:summary`) to proctor exam room via Socket.IO.
- [ ] **DASH-1:** Proctor live console: exam header with live counts, virtualised candidate grid (colour + icon + count), live flag feed.
- [ ] **DASH-2:** Candidate drill-down: connection status, flag timeline with evidence, notes, mark reviewed + verdict (`SUSPICIOUS | CLEARED`).
- [ ] **CAND-1:** Minimal exam-taking UI (MCQ + short-text questions, timer).
- [ ] **PRIV-1:** Clear in-page `"Integrity monitoring is active"` notice; metadata-only collection.

### Should Have (P1)
- [ ] **RT-2:** `@socket.io/redis-adapter` for multi-instance horizontal scaling.
- [ ] **HB-1:** Heartbeat every 10–15s (`ONLINE | OFFLINE | ENDED`, tab-focus lost, reconnection handling).
- [ ] **CFG-1:** Admin-configurable fingerprint list & sensitivity thresholds (`GET/PATCH /admin/fingerprints`, `/admin/thresholds`).
- [ ] **SCALE-1:** Load test script (`spawnClients.js`) targeting 500 concurrent clients + `docs/LOAD_TEST_REPORT.md`.
- [ ] **REP-1:** Post-exam integrity report + export (`CSV` / `PDF`).
- [ ] **EXT-1:** Reference test Chrome extension (`demo-extension/`) to reproduce an overlay live.

### Optional / Bonus (P2)
- [ ] **ANALYTICS-1:** Admin analytics (flags by type, by exam, false-positive rate from `CLEARED` verdicts).
- [ ] **REPLAY-1:** Session flag timeline replay scrubber.

---

## 4. Architecture

```text
+-----------------------------------+       WS (signals:batch, heartbeat)      +------------------------------------+
| Candidate Browser (React + Vite)  | ---------------------------------------> | Express + Socket.IO Server(s)      |
| - Exam UI (tagged data-proctor=1) | <--------------------------------------- | - Auth & Zod Validation            |
| - Detector (4+ techniques)        | HTTP Fallback (/sessions/:id/signals)    | - Scoring & Debounce Engine        |
| - Batcher (2.5s flush)            |                                          +------------------+-----------------+
+-----------------------------------+                                                             |
                                                                          +-----------------------+-----------------------+
+-----------------------------------+       WS (flag:new, session:status,      |                                               |
| Proctor / Admin Console (React)   | <-------  exam:summary) -----------------+                                               v
| - Virtualised SessionGrid         |                                  +---------------+                               +---------------+
| - Live FlagFeed & Drill-Down      | ------- REST (/api/v1/*) ------> |     Redis     |                               |    MongoDB    |
+-----------------------------------+                                  | - Pub/Sub     |                               | - Users       |
                                                                       | - Live Counts |                               | - Exams       |
                                                                       | - Signal Win  |                               | - Sessions    |
                                                                       | - Debounce    |                               | - Flags       |
                                                                       +---------------+                               | - Config      |
                                                                                                                       +---------------+
```

**Key Scaling Decisions:**
1. **Raw signals never hit MongoDB:** Signals live briefly in Redis sliding-window keys (`15s` TTL). Only raised `Flag` documents (with triggering signal metadata as `evidence`) are persisted to MongoDB.
2. **Client batching:** Detector buffers signals and flushes every `2500ms` (or immediately on a `HIGH` fingerprint hit, still throttled).
3. **Virtualised Proctor Grid:** Proctor UI renders only visible tiles via `@tanstack/react-virtual` and applies delta updates from `session:status` and `flag:new`.

---

## 5. Database Models (MongoDB / Mongoose)

### `users`
| Field | Type | Notes |
|---|---|---|
| `name` | String | Required, trimmed |
| `email` | String | Required, unique, lowercase |
| `passwordHash` | String | `bcrypt` hash (never returned in API) |
| `role` | Enum | `CANDIDATE` \| `PROCTOR` \| `ADMIN` |
| `isActive` | Boolean | Default `true` |

### `exams`
| Field | Type | Notes |
|---|---|---|
| `title` | String | Required |
| `startAt`, `endAt` | Date | Exam active window |
| `sensitivity` | Enum | `LOW` \| `MEDIUM` \| `HIGH` (default `MEDIUM`) |
| `candidateIds` | `[ObjectId]` | Ref `User` |
| `proctorIds` | `[ObjectId]` | Ref `User` |
| `fingerprintSetId` | ObjectId | Optional config reference |
| `createdBy` | ObjectId | Ref `User` |

### `sessions`
| Field | Type | Notes |
|---|---|---|
| `examId` | ObjectId | Ref `Exam` |
| `candidateId` | ObjectId | Ref `User`; unique compound index `{ examId: 1, candidateId: 1 }` (`unique: true`) |
| `status` | Enum | `ONLINE` \| `OFFLINE` \| `ENDED` |
| `focused` | Boolean | Default `true` |
| `startedAt`, `endedAt`, `lastHeartbeat` | Date | Lifecycle timestamps |
| `flagCount` | Number | Denormalised counter (default `0`) |
| `maxSeverity` | Enum | `NONE` \| `LOW` \| `MED` \| `HIGH` (default `NONE`) |
| `userAgent` | String | Captured on start |
| `screen` | Object | `{ width, height }` captured on start |

**Session Resume Rule:** One candidate can have at most **one resumable session per exam** (enforced by the unique compound index `{ examId: 1, candidateId: 1 }`). Calling `POST /exams/:id/sessions` within the active exam window resumes an existing `ONLINE`/`OFFLINE` session with the same `sessionId` and issues a fresh WS token; `ENDED` sessions cannot be resumed.

### `flags`
| Field | Type | Notes |
|---|---|---|
| `sessionId` | ObjectId | Ref `Session`, indexed |
| `examId` | ObjectId | Ref `Exam`, indexed |
| `code` | String | Primary flag code (e.g., `KNOWN_FINGERPRINT`, `OVERLAY_SHAPE`) |
| `severity` | Enum | `LOW` \| `MED` \| `HIGH` |
| `score` | Number | Computed window score |
| `evidence` | Object | `{ signals: [...], signature, summary }` (no raw DOM/keystrokes) |
| `raisedAt` | Date | Timestamp |
| `reviewed` | Boolean | Default `false` |
| `reviewedBy` | ObjectId | Ref `User` |
| `note` | String | Proctor review note |
| `verdict` | Enum | `PENDING` \| `SUSPICIOUS` \| `CLEARED` |

### `fingerprints`
| Field | Type | Notes |
|---|---|---|
| `name` | String | Display name (e.g. `Sider AI Sidebar`) |
| `tool` | String | Tool key (e.g. `sider`, `cluely`, `grammarly`) |
| `matcherType` | Enum | `SELECTOR` \| `IFRAME_SRC` \| `GLOBAL_VAR` |
| `matcher` | String | CSS selector, `src` prefix, or global property name |
| `weight` | Number | Signal weight (e.g. `10` for AI overlays, `3` for allowed tools) |
| `severity` | Enum | `LOW` \| `MED` \| `HIGH` |
| `isActive` | Boolean | Default `true` |

### `thresholds`
| Field | Type | Notes |
|---|---|---|
| `sensitivity` | Enum | `LOW` \| `MEDIUM` \| `HIGH` (unique) |
| `windowMs` | Number | Sliding window duration in ms (default `15000`) |
| `lowScore` | Number | Minimum window score to raise a `LOW` flag (e.g., LOW: `6`, MEDIUM: `4`, HIGH: `2`) |
| `medScore` | Number | Minimum window score to raise a `MED` flag (e.g., LOW: `10`, MEDIUM: `7`, HIGH: `5`) |
| `highScore` | Number | Minimum window score to raise a `HIGH` flag (e.g., LOW: `14`, MEDIUM: `10`, HIGH: `8`) |
| `debounceMs` | Number | Per-overlay cooldown in ms (default `30000`) |

*Threshold invariant:* `lowScore <= medScore <= highScore`. Higher exam sensitivity (`HIGH`) lowers these score thresholds so flags trigger earlier without altering client detectors.

---

## 6. REST API Specification (`/api/v1`)
**Conventions:**
- Success: `{ success: true, data: ..., message?: string }`
- Error: `{ success: false, error: { code: string, message: string, details?: [...] } }`
- Auth: the API supports both an `HttpOnly` cookie (`accessToken`) and `Authorization: Bearer <token>`. The SPA stores its bearer token in per-tab `sessionStorage` and omits cookies on API requests so simultaneous accounts in separate tabs do not overwrite each other's identity. Other clients may continue using the cookie.
- **Public registration approval guard:** `POST /auth/register` accepts `CANDIDATE`, `PROCTOR`, or `ADMIN` (defaulting omitted roles to `CANDIDATE`). Candidate accounts are active immediately. Proctor/Admin requests are created inactive with `approvalStatus: "PENDING"` and receive no auth cookie or token; an existing Admin must activate them before login succeeds. Email remains unique across all roles.
- **Proctor exam-assignment guard:** All proctor-accessible endpoints (`GET /exams/:id`, `GET /exams/:id/sessions`, `GET /sessions/:id/flags`, `PATCH /flags/:id`, `GET /exams/:id/report`) verify that the authenticated `PROCTOR` is in `exam.proctorIds` (while `ADMIN` has explicit full access).

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/health` | Public | Server + MongoDB + Redis health check |
| `POST` | `/auth/register` | Public | Register candidate (server forces `CANDIDATE` role) |
| `POST` | `/auth/login` | Public | Authenticate & issue JWT cookie + token |
| `POST` | `/auth/logout` | Authenticated | Clear auth cookie |
| `GET` | `/auth/me` | Authenticated | Current user profile |
| `POST` | `/exams` | Admin | Create exam |
| `GET` | `/exams` | Authenticated | List exams (filtered by role assignment) |
| `GET` | `/exams/:id` | Proctor, Admin, Assigned Candidate | Exam details + live summary |
| `PATCH` | `/exams/:id` | Admin | Update exam / assign candidates & proctors |
| `POST` | `/exams/:id/sessions` | Candidate | Start or resume monitored session; returns `sessionId` + WS token |
| `POST` | `/sessions/:id/end` | Candidate | End session |
| `GET` | `/exams/:id/sessions` | Assigned Proctor, Admin | Paginated sessions (`?page=1&limit=20&sort=-flagCount&search=`) |
| `POST` | `/sessions/:id/signals` | Candidate (session owner) | HTTP fallback for batched signals if WS disconnects |
| `GET` | `/sessions/:id/flags` | Assigned Proctor, Admin | Flag timeline with evidence for a session |
| `PATCH` | `/flags/:id` | Assigned Proctor, Admin | Mark reviewed, add note, set verdict (`SUSPICIOUS` \| `CLEARED`) |
| `GET` | `/admin/fingerprints` | Admin | List fingerprints & thresholds |
| `POST` | `/admin/fingerprints` | Admin | Add fingerprint |
| `PATCH` | `/admin/fingerprints/:id` | Admin | Update/toggle fingerprint |
| `PATCH` | `/admin/thresholds/:sensitivity` | Admin | Update sensitivity thresholds |
| `GET` | `/exams/:id/report` | Proctor (own), Admin | Integrity report JSON or `?format=csv\|pdf` export |

---

## 7. Application Pages
1. `/login` & `/register` — Authentication forms with Zod validation & inline errors.
2. `/candidate/exams` — Assigned exams list.
3. `/candidate/exam/:examId` — Integrity notice gate → clean exam-taking UI (MCQ/text questions, timer, persistent `"Integrity monitoring is active"` badge, detector active).
4. `/proctor/console/:examId` — Live proctor console: header with live counts (`online`, `flagged`, `bySeverity`), virtualised `SessionGrid` of candidate tiles (status dot + icon + flag count + pulse), live `FlagFeed` sidebar.
5. `/proctor/session/:sessionId` — Candidate drill-down: connection/focus status, severity-coloured `Timeline` with evidence, notes box, mark reviewed & verdict controls.
6. `/admin/exams` — Create/edit exam, searchable candidate & proctor assignment, sensitivity selector.
7. `/admin/fingerprints` — Table of extension fingerprints & threshold configuration.
8. `/exams/:examId/report` — Post-exam per-candidate summary, flags-by-type chart, CSV/PDF export.

---

## 8. Detection Signals & Honest Limitations

### Planned Detection Techniques
| # | Classification | Technique | Signal Codes | What It Detects |
|---|---|---|---|---|
| 1 | **Mandatory (P0)** | **MutationObserver** | `FIXED_HIGH_Z_NODE`, `FOREIGN_ROOT_NODE` | Newly added DOM nodes on `document.body`/`<html>` with `position: fixed\|absolute`, `z-index > 9999`, large area (`>= 15%`), excluding `[data-proctor="1"]`. |
| 2 | **Mandatory (P0)** | **Periodic Computed-Style Scan** | `FIXED_HIGH_Z_SCAN` | Existing/toggled overlays with `position: fixed`, `z-index > 9999`, and large bounding box. |
| 3 | **Mandatory (P0)** | **Known-Extension Fingerprints** | `KNOWN_FINGERPRINT` | Known selectors, `iframe[src^="chrome-extension://"]`, and known global variables (Sider, Cluely, Grammarly, etc.). |
| 4 | **Mandatory (P0)** | **Focus / Visibility** | `WINDOW_BLUR`, `TAB_HIDDEN`, `POINTER_LEAVE` | `window.blur`, `document.visibilitychange`, and pointer leaving viewport when interacting with an overlay. |
| 5 | **Supporting** | **Shadow DOM / Foreign Roots** | `OPEN_SHADOW_ROOT` | Unexpected open `element.shadowRoot` on foreign nodes. |
| 6 | **Supporting** | **DOM Integrity / Node Count** | `DOM_NODE_DELTA` | Large unexplained node-count deltas relative to exam-start baseline. |
| 7 | **Supporting** | **Extension-Resource Probing** | `EXTENSION_RESOURCE_HIT` | Best-effort probing of web-accessible `chrome-extension://<id>/...` resources. |
| 8 | **Supporting** | **DevTools / Paste / Shortcuts** | `DEVTOOLS_OPEN`, `LARGE_PASTE`, `SUSPICIOUS_HOTKEY` | DevTools open heuristics, large paste events (byte/char count only, never pasted text), and known overlay hotkeys. |

### Honest Limitations
- **Closed Shadow DOM (`mode: 'closed'`):** In-page JS cannot inspect `element.shadowRoot` if an extension creates a closed shadow root.
- **Native OS Overlays:** Standalone desktop apps (e.g., external floating windows outside the browser DOM) are invisible to DOM/JS detectors; only indirect focus loss (`WINDOW_BLUR`) may appear.
- **Stealth Extensions:** Extensions running purely in background/service-worker scripts without injecting DOM nodes, iframes, or globals cannot be detected from the exam page.

---

## 9. Scoring, Validation & Debouncing Rules
- **Authoritative Server Scoring:** The server **never trusts client-provided severity**. Any severity hint in incoming signals is ignored; the server computes authoritative weights and severity from configured `Fingerprint` weights and server-side scoring rules.
- **Signal Weights (defaults):**
  - `KNOWN_FINGERPRINT`: configured `Fingerprint.weight` (default `10`; lower for admin-allowed tools such as Grammarly)
  - `FIXED_HIGH_Z_NODE` / `FIXED_HIGH_Z_SCAN`: `5`
  - `FOREIGN_ROOT_NODE` / `OPEN_SHADOW_ROOT` / `EXTENSION_RESOURCE_HIT`: `4`
  - `DOM_NODE_DELTA`: `3`
  - `WINDOW_BLUR` / `TAB_HIDDEN` / `POINTER_LEAVE` / `LARGE_PASTE` / `DEVTOOLS_OPEN` / `SUSPICIOUS_HOTKEY`: `2`
- **Sliding Window:** Redis stores recent signals per session (`windowMs`, default `15s` TTL). Total score in the window is compared against the exam's `Threshold` (`LOW` / `MEDIUM` / `HIGH` sensitivity).
- **Severity Mapping:**
  - `HIGH`: `windowScore >= highScore` (or a `KNOWN_FINGERPRINT` configured with `HIGH` severity)
  - `MED`: `windowScore >= medScore`
  - `LOW`: `windowScore >= lowScore`
- **Debouncing:** A Redis key `debounce:<sessionId>:<signature>` (TTL `debounceMs`, default `30s`) prevents the same persistent overlay from raising duplicate flags every batch; it flags on initial appearance and on meaningful change.
- **Signal Batch Validation:**
  - `code`: Must match the server's allowlisted signal code enum.
  - `t`: Must be a finite epoch-ms timestamp within the active exam window (with bounded clock skew, e.g., +/- 60s).
  - `meta`: Zod-validated plain object of bounded scalar fields only (e.g., `zIndex`, `areaPct`, `tag`, `tool`, `match`, `length`); HTML strings, raw DOM snapshots, and keystroke/text content are rejected.
  - Payload size: Max `50` signals per batch and max `32 KB` per `signals:batch` frame / HTTP fallback body.

---

## 10. WebSocket Events (Socket.IO)
| Event | Direction | Payload |
|---|---|---|
| `session:join` | candidate → server | `{ sessionId, token }` |
| `signals:batch` | candidate → server | `{ sessionId, signals: [{ code, t, meta }] }` |
| `heartbeat` | candidate → server | `{ sessionId, focused: boolean }` |
| `proctor:join` | proctor/admin → server | `{ examId }` |
| `flag:new` | server → proctors | `{ flagId, sessionId, candidate, severity, code, score, raisedAt, evidence }` |
| `session:status` | server → proctors | `{ sessionId, status, focused, flagCount, maxSeverity }` |
| `exam:summary` | server → proctors | `{ examId, online, flaggedCount, bySeverity: { LOW, MED, HIGH } }` |

### WebSocket Authorization & Room Isolation
- **Candidate connections (`session:join`):** Authenticated via JWT / WS token; server verifies `session.candidateId === user.id` and `session.status !== 'ENDED'`. Candidate sockets join only their own session channel/room and **must never** join `exam:<examId>:proctors` or receive `flag:new`, `session:status`, or `exam:summary` broadcasts.
- **Proctor & Admin connections (`proctor:join`):** Server verifies `user.role === 'PROCTOR'` with `user.id` in `exam.proctorIds`, or explicit `user.role === 'ADMIN'` authorization. Only authorized proctor/admin sockets may join `exam:<examId>:proctors`.

---

## 11. Implementation Order
1. **Phase 1 — Foundation:** Repo/Git setup, `.env.example`, server & client scaffolding, MongoDB + Redis connections, `User` auth (`/auth/*`), `Exam` & `Session` models/routes, minimal candidate exam UI + Socket.IO room join.
2. **Phase 2 — Client Detector:** `observers.ts`, `scanner.ts`, `fingerprints.ts`, `batcher.ts`, `[data-proctor="1"]` tagging, HTTP fallback.
3. **Phase 3 — Scoring & Realtime:** Redis signal window, scoring + debounce engine, `flag:new` / `session:status` / `exam:summary` push, proctor live console + drill-down + review workflow.
4. **Phase 4 — Scale & Admin Config:** `@socket.io/redis-adapter`, virtualised `SessionGrid`, admin fingerprint/threshold manager, 500-client load test + `docs/LOAD_TEST_REPORT.md`.
5. **Phase 5 — Reports, Demo Extension & Polish:** CSV/PDF integrity report export, `demo-extension/`, `README.md`, `PROMPTS.md`, final verification.
