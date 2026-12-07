# Contributor Work Report

## Scope and attribution

This report summarizes the commit history of [Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16), reviewed on 2026-12-07. The history available at review time contains 14 commits and five merged pull requests, from 2026-12-03 through 2026-12-04.

Attribution below follows the individual commit's author field and changed-file list, rather than assigning a pull request's work to its merge commit. In particular, commits authored by Kritagya Shukla appear under the GitHub account `rishu162006s`. Some commits include a Copilot co-author trailer; that is recorded as tooling assistance, not as another project contributor. The report uses commit messages and changed paths to describe work; it does not infer effort, ownership beyond those changes, or unrecorded contributions.

## Contributors

### Ajay Pratap Singh — `Ajay-Pratap-Singh2411`

- **Defined the initial product and technical direction.** The project-start commit added the PRD, SPEC, README, prompt templates, environment example, ignore rules, and a load-test report template. A follow-up clarified authorization, validation, and how detection signals are classified. [Project setup commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/5a27b2b014a5614853bc78d08d39f1c3aa67a755) · [Specification clarification](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/d1740a2dbd5e616f62aa50276bbf79d88218f601)
- **Built the first client foundation.** The initial React/Vite/TypeScript client added the app/router, API and auth helpers, role-protected route component, shared dashboard components, and candidate, admin, login, and registration pages. It also laid down the first detector modules: observers, scanning, fingerprints, and signal batching. [Client scaffold commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/23e968d0ec97ea58bbca6d5200915d6381288b9a)
- **Refined the interface and role-specific screens.** The Figma-alignment commit changed the shared layout, status/session/flag components, and the admin, candidate, proctor, and report pages. It added a preview-data fallback at that point in the history. The later role-workflow commit removed that fallback while connecting the actual authenticated workflows, so the preview fallback should be understood as an intermediate state, not the final behavior. [UI refinement commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/5bde6566838cc93857189fac798350ebbfb80757) · [Later workflow integration](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/940a2df7effa7c52609fe32f5dac2b79dcdfa9e2)

### Aaditya Hridaya — `Aadi768`

- **Turned the initial detector scaffold into a fuller, tested client subsystem.** The detector commit revised the batcher, fingerprints, detector lifecycle, observers, scanner, and signal types; added a DOM-shape classifier and a small detector test page; and documented detector behavior.
- **Added focused regression coverage.** New tests cover batcher behavior, detection/observer scenarios, and fingerprint matching, with shared test helpers. The commit modified the candidate exam page to connect the detector to that workflow. These changes were merged in PR #2. [Detector and test commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/617d6f9067aaa5c3f5b3716c28c21caf0425fd11) · [PR #2](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/pull/2)

### Kritika Jain — `kritika-jain006`

- **Implemented the realtime scoring and coordination backend.** The server changes add signal ingestion and payload validation, rate limiting, a queued/batched persistence path, signal scoring, Redis-backed sliding windows and debounce keys, presence/heartbeat state, and exam-summary counters.
- **Tested the behavior at module boundaries.** The same contribution introduced tests for realtime ingestion, Redis scoring/presence, and signal scoring. It was submitted as PR #3 and merged before the wider frontend/backend integration. [Realtime/scoring commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/af618fb71fdc844303c85913c7e4008283fb28cd) · [PR #3](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/pull/3)

### Kritagya Shukla — `rishu162006s`

- **Started the cross-component contract.** The initial contract commit added `CONTRACT.md`, defining ownership boundaries and the interfaces needed between the client, server, and realtime work. GitHub lists the web flow as committer for this upload; the commit author is Kritagya Shukla. [Contract commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/5b2736bcf603b721fdb07761f25d170bbc672f23) · [PR #1](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/pull/1)
- **Integrated the initial backend and local-development setup.** The integration commit added the Express application and server entry point, environment validation, MongoDB and Redis clients, Mongoose models, shared auth/token/permission/error helpers, middleware, seed data, and route mounts for auth, exams, users, realtime signals, reviews, and reports. It also added the backend package/tooling and health test, client proxy configuration, contract documentation, and local setup instructions. This was merged as PR #4. [Integration commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/e20cd534ce1b43877667907fa4a189670cbeb95c) · [PR #4](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/pull/4)
- **Completed the role-based exam workflow.** The later integration updated auth and protected-route behavior, removed preview-only data, and filled out admin exam/user/fingerprint screens, candidate exam taking, proctor console and session drill-down, and reports. On the backend it added/expanded session and exam routes, user/admin/auth routes, model behavior, and authorization tests. The recorded behavior includes matching the selected login role to the account, candidate-only public registration, admin-managed elevated accounts and assignments, and candidate/proctor access constrained by role and exam assignment. This was merged as PR #5. [Workflow commit](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/commit/940a2df7effa7c52609fe32f5dac2b79dcdfa9e2) · [PR #5](https://github.com/Ajay-Pratap-Singh2411/BTech_ICP_IA_R_16/pull/5)

## Delivery sequence in the history

1. **PR #1 — contract:** captured the component boundaries.
2. **PR #2 — detector:** expanded browser detection and added client tests.
3. **PR #3 — realtime backend:** added scoring, Redis coordination, presence, ingestion, and tests.
4. **PR #4 — integration foundation:** joined the client/server contract to the backend, data models, local setup, and health check.
5. **PR #5 — role workflows:** connected the UI and API around admin, candidate, and proctor roles, and added authorization coverage.

The sequence above is based on the upstream commit/PR metadata. Merge commits are not counted as separate individual implementation contributions.
