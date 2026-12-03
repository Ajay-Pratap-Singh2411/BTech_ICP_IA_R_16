# CONTRACT.md - shared rules for all backend work

Commit as `docs/CONTRACT.md`. Where this differs from `SPEC.md`, this file wins. Only Person A edits it, after the team agrees.

## 1. File ownership (never edit another person's files)
| Owner | Paths |
|---|---|
| A (core) | server/package.json, lock file, tsconfig.json, .env.example, server/src/{server.ts,app.ts,config,shared,models,middlewares,core,seed}, SPEC.md, README.md, PROMPTS.md, docs/CONTRACT.md, docs/prompts/A.md |
| B (realtime) | server/src/{realtime,scoring,redis}, server/loadtest, docs/LOAD_TEST_REPORT.md, docs/prompts/B.md |
| C (detector, review, reports) | client/src/detector, demo-extension, server/src/{review,reports}, docs/prompts/C.md |
| Frontend | everything else in client/ |

New dependency or shared change: ask A. Log prompts in your own `docs/prompts` file; A merges them into `PROMPTS.md` at the end.

## 2. Wiring (A creates working stubs; owners replace the file contents, keeping the export names)
- `realtime/index.ts`: `initRealtime(httpServer): Promise<void>` (B)
- `realtime/signals.routes.ts`: `signalRoutes: Router` (B)
- `review/review.routes.ts`: `reviewRoutes: Router` (C)
- `reports/report.routes.ts`: `reportRoutes: Router` (C)
All routers are mounted by A at `/api/v1`.

## 3. Shared helpers (A, real code in the foundation commit)
- `requireAuth` sets `req.user = { id, role }`; `requireRole(...roles)`
- `verifyToken(token)`
- `canProctorExam(user, examId)`: ADMIN, or PROCTOR listed in exam.proctorIds
- `validate(zodSchema)`, `AppError(status, code, message, details?)`, `ok(res, data, status?)`
- `redis` client from `config/redis.ts`

## 4. API conventions
- Base `/api/v1`. Success `{success:true,data}`. Error `{success:false,error:{code,message,details?}}`
- Auth: HttpOnly cookie `accessToken` or `Authorization: Bearer`. Login returns the cookie and `accessToken`.
- Production cookie: Secure, SameSite=None. CORS with credentials and one allowed origin. Reject state-changing cookie requests whose Origin is not allowed.
- Lists: `?page&limit&sort&search` -> `{items,page,limit,total,totalPages}`

## 5. Models
- User: name, email(unique), passwordHash, role CANDIDATE|PROCTOR|ADMIN, isActive
- Exam: title, startAt, endAt, sensitivity LOW|MEDIUM|HIGH, candidateIds[], proctorIds[], fingerprintSetId?, createdBy, questions[{id,type:'MCQ'|'TEXT',prompt,options[]}]
- Session: examId, candidateId (unique together), status ONLINE|OFFLINE|ENDED, focused, startedAt, endedAt, lastHeartbeat, flagCount, maxSeverity NONE|LOW|MED|HIGH, userAgent, screen{width,height}, answers[{questionId,value}]
- Flag: sessionId(index), examId(index), code, severity LOW|MED|HIGH, score, evidence{signals[],signature,summary}, raisedAt, reviewed, reviewedBy, note, verdict PENDING|SUSPICIOUS|CLEARED
- Fingerprint: name, tool, matcherType SELECTOR|IFRAME_SRC|GLOBAL_VAR, matcher, weight, severity, isActive
- FingerprintSet: name, fingerprintIds[]
- Threshold: sensitivity(unique), windowMs=15000, flagScore (LOW 6, MEDIUM 4, HIGH 2), debounceMs=30000

## 6. REST ownership
A: GET `/health`; POST `/auth/register|login|logout`; GET `/auth/me`; GET,POST `/users` (admin; creates proctors and candidates);
POST,GET `/exams`; GET,PATCH `/exams/:id`; POST `/exams/:id/sessions`; POST `/sessions/:id/end {answers}`; GET `/exams/:id/sessions`;
GET,POST `/admin/fingerprints`; PATCH `/admin/fingerprints/:id`; GET,POST `/admin/fingerprint-sets`; GET `/admin/thresholds`; PATCH `/admin/thresholds/:sensitivity`
B: POST `/sessions/:id/signals {signals}`
C: GET `/sessions/:id/flags`; PATCH `/flags/:id {reviewed?,note?,verdict?}`; GET `/exams/:id/report?format=json|csv|pdf`

Start session response: `{ sessionId, wsToken, fingerprints:[{id,tool,matcherType,matcher}] }`
`wsToken` is a JWT `{id, role, sessionId}` that expires at exam end.
Candidates get questions from `GET /exams/:id` only if assigned and inside the exam window.

## 7. Socket events
Handshake: `auth: { token }` (candidate: wsToken; proctor/admin: accessToken)
| Event | Direction | Payload |
|---|---|---|
| session:join | candidate -> server | {sessionId, token} |
| signals:batch | candidate -> server, with ack {ok} | {sessionId, signals} |
| heartbeat (every 10s) | candidate -> server | {sessionId, focused} |
| proctor:join | proctor -> server | {examId} |
| flag:new | server -> proctors | {flagId, sessionId, candidate:{id,name}, severity, code, score, raisedAt, evidence} |
| session:status | server -> proctors | {sessionId, status, focused, flagCount, maxSeverity} |
| exam:summary (every 3s) | server -> proctors | {examId, online, flaggedCount, bySeverity:{LOW,MED,HIGH}} |

## 8. Signals
Signal = `{ code, t, meta }`. Max 50 per batch. The server ignores any severity or weight sent by the client.
DOM signals carry `meta.nodeKey` (same element = same key). `KNOWN_FINGERPRINT` also carries `meta.fingerprintId`.

| Code | Weight | Class |
|---|---|---|
| KNOWN_FINGERPRINT | from fingerprint (default 10) | fingerprint's severity |
| PERSISTENT_LARGE_OVERLAY | 10 | HIGH |
| FIXED_HIGH_Z_NODE, FIXED_HIGH_Z_SCAN | 5 (count once per node) | MED |
| FOREIGN_ROOT_NODE, OPEN_SHADOW_ROOT | 4 | MED |
| WINDOW_BLUR, TAB_HIDDEN, LARGE_PASTE | 2 | LOW |
| POINTER_LEFT | 1 | LOW |

## 9. Scoring
- Group signals in the window by nodeKey. All signals without a nodeKey form one "behaviour" group.
- Raise a flag when a group's score >= flagScore. A known fingerprint always raises a flag.
- Severity = highest class in the group. Score alone never raises severity.
- Flag code = code of the highest-class signal.
- DOM group: one flag per node per severity for the whole session; only an upgrade raises another.
- Behaviour group: cooldown debounceMs.
- Only signals from a started, not ended session inside the exam window count.

## 10. Environment variables
PORT, NODE_ENV, MONGO_URI, REDIS_URL, JWT_SECRET, JWT_EXPIRES_IN, CLIENT_ORIGIN, SEED_PASSWORD

## 11. Privacy
Metadata only. No keystrokes, pasted text, input values, HTML or screenshots.
