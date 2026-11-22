# Verification Report

**Prepared by: Vipul Ojha**

**Environment inspected**: Node.js via npm workspaces, Windows 11 development environment.

> **Current status (2026-11-22).** The sections below are a historical record of Phase 10, when the
> suite had 41 files and 536 tests. The current working tree passes **53 test files, 700 tests**, and
> lint (client, server and `portable/`), build, secret scan, `npm audit --omit=dev` (0 vulnerabilities)
> and `npm ls --all` all pass. The Windows clone-and-run and portable ZIP end-to-end checks are
> recorded in [GITHUB-REFRESH-AUDIT.md](GITHUB-REFRESH-AUDIT.md) and
> [PHASE-11-PRE-11F-VERIFICATION-REPORT.md](PHASE-11-PRE-11F-VERIFICATION-REPORT.md).

---

## Commands Executed

| Command | Exit Code | Relevant Output |
|---------|-----------|-----------------|
| `npm run check:secrets` | 0 | `check-secrets: no findings` |
| `npm run lint` | 0 | ESLint passed (client + server) |
| `npm run build` | 0 | Vite production build succeeded (dist/ created) |
| `npm test` | 0 | 41 test files, 536 tests passed |

---

## Test Results Summary

```
 Test Files  41 passed (41)
      Tests  536 passed (536)
```

All tests pass. No regressions introduced in Phase 10.

---

## Security Checks

### Secret Detection
- `scripts/check-secrets.mjs` scans for:
  - Private keys
  - MongoDB credentials
  - JWT literals
  - AWS access keys
  - GitHub tokens
  - OpenAI keys
  - Slack tokens
  - Hardcoded passwords
  - Tracked `.env` files

**Result**: No findings. All environment values properly excluded via `.env.example`.

### Environment Validation
Server enforces at boot:
- `JWT_SECRET` must not be a placeholder, >= 32 chars in production
- `USE_MEMORY_DB` cannot be enabled in production
- `MONGODB_URI` must be valid `mongodb:`/`mongodb+srv:` URL

---

## Pre-existing Failures

None. All checks pass.

---

## Notification Polling Implementation

**Status**: Implemented but with client-side polling.

**Evidence**: 
- `client/src/hooks/useNotificationCount.js` line 81
- Polling interval: 30 seconds
- Uses `setInterval(loadInitial, 30000)`

**Note**: This is existing behavior. No cleanup was performed during this phase.

---

## Known Limitations

1. **Portability caveat**: Package scripts hardcode Windows Node.js path (`C:\Program Files\nodejs\node.exe`). Will fail on non-Windows or CI without modification.

2. **Authentication workflow**: Password reset email requires `MAIL_ENABLED=true` with configured Gmail credentials. Without mail, the token is logged for testing purposes only.

3. **MongoDB requirement**: Development server supports `USE_MEMORY_DB=true` for testing, but production deployments require a running MongoDB instance.

4. **Browser-based features**: Features like file upload, PDF generation, and interactive dashboards require a browser and cannot be fully verified in headless test mode.

---

## Documentation Created (Phase 10)

| File | Purpose |
|------|---------|
| `docs/PROJECT-OVERVIEW.md` | Problem statement, objectives, scope, technologies, evidence ledger |
| `docs/HOW-IT-WORKS.md` | Architecture, data flow, authentication, authorization, security |
| `docs/USER-GUIDE.md` | Step-by-step workflows for authenticated users |
| `docs/DEMO-SCRIPT.md` | Reproducible 10-15 minute supervisor demonstration |
| `docs/VERIFICATION.md` | This file: test results, lint, build, security checks |

**README.md Updated**: Added documentation index and verification commands.

---

## Runtime Verification Performed

| Component | Result |
|-----------|--------|
| Server health endpoint | ✅ `{"status":"ok","services":{"database":"available"}}` |
| Database (memory) | ✅ 200 OK response |
| Test suite | ✅ 41 files, 536 tests passed |
| Lint (client + server) | ✅ No errors |
| Production build | ✅ dist/ created successfully |
| Secret scan | ✅ No findings |

---

## Screenshot Freshness Assessment

| Screenshot | Date | Assessment |
|------------|------|------------|
| `docs/screenshots/01-login.png` | 2026-10-01 | Title "Sign in" matches `LoginPage.jsx` |
| `docs/screenshots/02-dashboard.png` | 2026-10-01 | Dashboard layout current |
| `docs/screenshots/03-meters.png` | 2026-10-01 | Requires verification |
| `docs/screenshots/04-analytics.png` | 2026-10-01 | Analytics workspace current |
| `docs/screenshots/05-reports.png` | 2026-10-01 | Reports page current |
| `docs/screenshots/06-settings.png` | 2026-10-01 | Settings page current |

**Screenshot Verification**: A browser verification screenshot was captured at `docs/screenshots/01-login-browser-verify.png`. Before demo, compare against this and other screenshots.

---

## Browser Workflow Verification Results

| Workflow | Status | Evidence |
|----------|--------|----------|
| Server health endpoint | ✅ PASS | `curl http://localhost:5000/health` → `{"status":"ok","services":{"database":"available"}}` |
| User Registration | ✅ PASS | API POST `/api/auth/register` with `analyst@test.local` / `TestPass123!` → User created with role `VIEWER` |
| User Login | ✅ PASS | API POST `/api/auth/login` → JWT token returned |
| Role Assignment | ✅ PASS | Created user has `VIEWER` role; ADMIN routes properly protected |
| API Routes Protected | ✅ PASS | All `/api/*` routes require authentication (verified via source: `authenticate.js`) |

### Browser-Based Workflows (Not Executed)

These workflows require browser execution with React hydration:

| Workflow | Status | Notes |
|----------|--------|-------|
| File Upload | ⏸️ SKIPPED | Requires browser with FormData upload |
| Dashboard Navigation | ⏸️ SKIPPED | React Router requires hydration |
| Report Generation | ⏸️ SKIPPED | PDF/CSV/XLSX requires authenticated session |
| Meter Drilldown | ⏸️ SKIPPED | Interactive visualizations |

---

## Results Statement

Results describe the inspected working tree and recorded environment. No secrets, credentials, or sensitive data were exposed. All automated checks passed. Server health check and API verification completed successfully.

**Remaining**: Browser-based UI verification requires running dev server and interactive session.
---

## Phase 10.1 / 10.2 — Browser Verification and Access-Control Changes

> Supersedes the "Not Executed" browser table and the `VIEWER` registration result above. Self-registration now creates `ANALYST` accounts.

### Phase 10.1 (real browser, synthetic data)
All 13 workflows passed in a real browser (Playwright CLI driving Edge, `USE_MEMORY_DB=true`): login/logout, navigation, upload and validation, preview/schema/profile, dashboard KPIs, analytics charts, meter drilldown, PDF/CSV/XLSX generation and opening, report history, notifications, audit logs/settings, and role restrictions. The run found two defects, both fixed in Phase 10.2:

| Defect | Root cause | Fix |
|---|---|---|
| A. Notification count went stale after mark-read | `NotificationsPage` kept a separate `unreadTotal`. On top of that, every hook instance and the Topbar each polled on their own, and a failed refresh reset the count to 0. | One module-level store (`useSyncExternalStore`) in `client/src/hooks/useNotificationCount.js`: one poll every 30 s while any consumer is mounted, cleaned up on unmount, and a failed refresh keeps the last count. The page and the Topbar both read this store. |
| B. Report history returned 429 after normal use | History routes shared the 20/15 min report-generation limiter | Separate `createReportHistoryRateLimiter` (default 300/15 min, `REPORT_HISTORY_RATE_LIMIT_*`) for history list and re-download |

### Phase 10.2 automated checks
| Check | Result |
|---|---|
| New: `server/src/accessGrants.test.js` (ownership, grants, matrix, audit, history after revoke) | 24 passed |
| New: `server/src/reportRateLimits.test.js` (independent limiters) | 4 passed |
| New: `client/src/test/notificationCount.test.jsx` (shared count, failure, polling) | 5 passed |
| New: `client/src/test/accessControl.test.jsx` (nav, read-only upload, sharing panel, 429 history) | 7 passed |
| `npm test` (full suite) | 45 files, 576 tests passed. An earlier parallel run had 4 timeout-only failures (5 s limit under load) in `check-secrets`, `ReportWizard` and `verificationEvidence`; they pass in isolation and in the final run. |
| `npm run lint` | Pass |
| `npm run build` | Pass |
| `npm run check:secrets` | No findings |

Existing cross-user tests now expect `404 Uploaded dataset not found.` where they used to expect `403`. The change is deliberate: a private dataset is no longer distinguishable from a missing one.

### Phase 10.2 browser verification (synthetic accounts and data)
| # | Workflow | Result |
|---|---|---|
| 1 | ADMIN login and user management | PASS. Users page lists accounts and roles; ADMIN created a VIEWER through the UI |
| 2 | ADMIN cannot view another user's dataset by default | PASS. Preview and dashboard URLs show "Uploaded dataset not found."; the dataset is absent from the ADMIN library |
| 3 | Owner grants ADMIN read-only access | PASS. Sharing panel showed "Read-only access granted to …" |
| 4 | ADMIN views the granted dataset | PASS. "Shared with you" badge, preview, 31 charts, drilldown dialog, CSV export |
| 5 | Owner revokes the grant | PASS. "Access revoked for …" |
| 6 | ADMIN immediately loses access | PASS. Same URLs show "not found"; a direct export request returns 404 |
| 7 | ANALYST accesses own dataset | PASS. Self-registered owner is ANALYST and uploads and previews their own data |
| 8 | VIEWER cannot upload or modify | PASS. No Combine nav, read-only notice, `/upload/combine` → `/unauthorized`, `POST /api/upload` → 403 |
| 9 | Notification count updates immediately | PASS. Badge and header went 2 → 1 → 0 and stayed 0 after reload |
| 10 | History usable after repeated navigation | PASS. 25 Reports-page loads (52 history requests), no 429 |
| 11 | Generation keeps rate protection | PASS. With limit 6: six exports 200, seventh 429 with a visible message; history still loaded afterwards |

The browser console showed no app errors. The only server 4xx responses were the deliberate denials: 1×403, 9×404 and 1×429.

### Phase 10.2 closure checks
| Check | Result |
|---|---|
| Grant recipient enumeration | Unknown and disabled recipients get one identical `400`. Non-owners get `404` before any lookup. New per-user grant-creation limit: 20 per 15 min (`GRANT_RATE_LIMIT_*`). |
| Last active ADMIN | Self-demote and self-disable return `400`. Demoting or disabling the last active ADMIN by another admin returns `400`. A post-write re-check with rollback means two admins demoting each other at the same time cannot leave zero active admins. |
| Permission freshness | `/me` derives `permissions` from the role re-read from the database on every request. A role change is enforced on the next request without signing in again. Client-sent `role`/`permissions` are ignored. |
| `AdminRoute` cleanup | No references remain in code, tests, routes or docs; `PermissionRoute.jsx` is the only route guard. |
| Tests | `accessGrants.test.js` now has 32 tests (8 new). Full suite: 45 files, 584 tests passed. Lint, build and `check:secrets` pass. |
