# Browser Overlay Detection Dashboard — PS 16 | Team <Team Name>

## Team
| Name | Roll No. | GitHub | Primary responsibility |
|------|----------|--------|------------------------|
| TBD | TBD | TBD | Detector engineer (observers, fingerprints, scanner, batching) |
| TBD | TBD | TBD | Realtime / backend lead (Socket.IO, Redis, scoring, scaling) |
| TBD | TBD | TBD | Full-stack (auth, exams, sessions, admin config, reports) |
| TBD | TBD | TBD | Frontend lead (proctor console, drill-down, candidate exam page) |

## Live Links
- Frontend: TBD
- Backend: TBD
- Demo video: TBD

## Tech Stack
- **Frontend:** React (Vite), TypeScript, Tailwind CSS, Lucide React, React Router, TanStack Query, Socket.IO Client, `@tanstack/react-virtual`, Recharts, Zod
- **Detector:** Vanilla TypeScript (`MutationObserver`, `getComputedStyle`, fingerprint matcher, focus/visibility listeners, batcher)
- **Backend:** Node.js, Express, TypeScript, Socket.IO (`@socket.io/redis-adapter`), Mongoose, `ioredis`, Zod, `bcrypt`, `jsonwebtoken`, `helmet`, `express-rate-limit`
- **Data & Scale:** MongoDB + Redis
- **Load Testing:** Node.js Socket.IO load-test script (`server/loadtest/`)

## Features
### Must Have (P0)
- [ ] `AUTH-1`: Role-based auth (`CANDIDATE`, `PROCTOR`, `ADMIN`) & protected routes
- [ ] `EXAM-1`: Exam creation, sensitivity setting, candidate & proctor assignment
- [ ] `SESS-1`: Candidate monitored session lifecycle & WebSocket room join
- [ ] `DET-1`: Client detector with >= 4 techniques (`MutationObserver`, `z-index/fixed` scan, fingerprints, focus/visibility)
- [ ] `DET-2`: Client signal batching & throttling (every 2–3s + HTTP fallback)
- [ ] `DET-3`: Server scoring & debouncing (`LOW` / `MED` / `HIGH` flags)
- [ ] `RT-1`: Real-time push (`flag:new`, `session:status`, `exam:summary`) to proctor room
- [ ] `DASH-1`: Proctor live console (virtualised session grid + live flag feed)
- [ ] `DASH-2`: Candidate drill-down (timeline, evidence, notes, mark reviewed + verdict)
- [ ] `CAND-1`: Minimal exam-taking UI (questions + timer)
- [ ] `PRIV-1`: Clear `"Integrity monitoring is active"` notice & metadata-only collection

### Should Have (P1)
- [ ] `RT-2`: `@socket.io/redis-adapter` for horizontal scaling
- [ ] `HB-1`: Heartbeat & presence (`ONLINE` / `OFFLINE` / `ENDED`, reconnection)
- [ ] `CFG-1`: Admin-configurable fingerprint list & sensitivity thresholds
- [ ] `SCALE-1`: Load test toward 500 concurrent sessions + report in `docs/LOAD_TEST_REPORT.md`
- [ ] `REP-1`: Post-exam integrity report + CSV/PDF export
- [ ] `EXT-1`: Reference demo Chrome extension

### Optional (P2)
- [ ] `ANALYTICS-1`: Admin analytics (flags by type/exam, false-positive rate)
- [ ] `REPLAY-1`: Session flag timeline replay

## Architecture
See [SPEC.md](./SPEC.md) for the full architecture diagram, database models, WebSocket events, and scoring rules.

- **Candidate browser** runs the lightweight detector module, batches signals every 2–3s over Socket.IO, and excludes app UI via `data-proctor="1"`.
- **Backend** evaluates batched signals against Redis sliding-window counters and debouncing keys; only raised `Flag` records (with triggering signal metadata) are persisted to MongoDB.
- **Proctor console** subscribes to exam-room deltas (`flag:new`, `session:status`, `exam:summary`) and renders a virtualised candidate grid.

## Local Setup

### Prerequisites
- Node.js 20 or newer
- MongoDB running locally (default URI: `mongodb://127.0.0.1:27017/exam_proctoring`)
- Redis running locally (default URI: `redis://127.0.0.1:6379`)

For local Redis with Docker Desktop:

```powershell
docker run -d --name exam-redis -p 6379:6379 redis:7-alpine
docker exec exam-redis redis-cli ping
```

The second command should print `PONG`. If the `exam-redis` container already exists, start it with `docker start exam-redis`.

### Configure and run the backend

In PowerShell:

```powershell
Copy-Item server\.env.example server\.env
```

Edit `server\.env`: set a private random `JWT_SECRET` of at least 32 characters and a private `SEED_PASSWORD`. Keep `.env` local; never commit it. The default MongoDB and Redis URLs work when those services are running on this computer.

```powershell
Set-Location server
npm ci
npm run seed
npm run dev
```

The seed command creates an admin, proctor, candidate, and assigned demo exam (it will not overwrite existing passwords). The API listens on `http://localhost:5001`. Check its health at `http://localhost:5001/health`; a healthy response reports MongoDB and Redis as connected.

### Recover the demo Admin in production

The manually triggered `Recover demo Admin account` GitHub Actions workflow creates or resets only `admin@demo.com`; it does not change public Admin approval rules. Before running it, add repository Actions secrets named `MONGO_URI` and `ADMIN_PASSWORD`. Use the production MongoDB URI and a new password of 6-72 UTF-8 bytes. The workflow does not print either secret. If Atlas uses an IP access list, temporarily allow the workflow runner (or `0.0.0.0/0`), run the workflow once, then remove the broad rule and delete the temporary secrets.

### Run the frontend

In a second PowerShell window:

```powershell
Set-Location client
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/socket.io` to the backend on port `5001`.

### Build and test

Run these commands from the corresponding package directory:

```powershell
npm run build
npm test
```

The backend also supports `npm run lint`.

### Current implementation status

Authentication and role-based access are enforced in the UI and backend. Public sign-up offers Candidate, Proctor, and Admin roles; Candidate accounts activate immediately, while Proctor/Admin requests remain inactive until an existing admin approves them from Users. Email addresses are unique across roles. Admins can also provision candidate/proctor accounts, create exams, and assign users; candidates take assigned exams; assigned proctors monitor sessions, review flags, and view/export reports. Login requires selecting the account's actual role. The dev server does not bypass authentication.

## Test Credentials
Seeded accounts are `admin@demo.com`, `proctor@demo.com`, and `candidate@demo.com`. Use the local `SEED_PASSWORD` value from `server\.env` for each account, then select the matching role on the login screen. Never share or commit that password.

## API Documentation
Base URL: `/api/v1` — see [SPEC.md](./SPEC.md#6-rest-api-specification-apiv1) for the full endpoint table and response shapes.

## Detection Techniques & Known Limitations
*To be updated as each detection technique is implemented and verified.*

### Planned Techniques
1. **MutationObserver** (`document.body` / `<html>` for injected fixed/high-z-index nodes)
2. **Periodic Computed-Style Scan** (`position: fixed`, `z-index > 9999`, large viewport area)
3. **Known-Extension Fingerprints** (selectors, `chrome-extension://` iframes, global variables)
4. **Focus / Visibility** (`window.blur`, `visibilitychange`)
5. **Supporting Signals** (open Shadow DOM roots, large paste metadata)

### Honest Limitations
- Cannot inspect closed Shadow DOMs (`mode: 'closed'`).
- Cannot directly detect standalone native OS overlays outside the browser DOM (only indirect focus loss may appear).
- Cannot detect stealth extensions that inject no DOM nodes, iframes, or globals.
