# Phase 11B.5: Security Audit, Penetration Testing and Hardening

**Date:** 2026-11-20
**HEAD:** `24d95b1` (plus an uncommitted working tree from Phases 10–11B; 219 changed/untracked paths at the start)
**Scope:** Express 5 API, React 19 client, and packaged-mode configuration of the Smart Meter Analytics Platform
**Environment:** Node v26.4.0, npm 12.0.1, synthetic users and synthetic data only, local loopback only

---

## 1. Executive summary

The audit found **10 confirmed vulnerabilities**: **0 Critical, 1 High, 3 Medium, 6 Low**. It also made 2 informational hardenings. All of them are fixed, and each has a regression test that fails against the original code and passes against the fix (11 tests failed before the fixes; the 30-test suite now passes).

The most serious finding was an **XLSX zip bomb**. A 1.7 MB upload inflated to 200 MB and pushed the parser to 1.2 GB RSS, despite a 512 MB heap cap, which is enough to take down the single server process. A pre-parse archive guard now rejects such files. The CSV exports were vulnerable to **formula injection**, and login had an **account-existence timing oracle**. An **admin-only mass-assignment** bug let a request body replace the acting user's id.

The dataset isolation model held under every manipulation attempted: owner or grant only, with ADMIN getting no implicit access.

No change touched the role-permission matrix, dataset-sharing semantics, the database schema, analytics calculations or dependencies.

**Recommendation: GO for Phase 11C** (§15). One environment issue needs your decision first (§11, R1).

## 2. Scope and methodology

- **Static review** of:
  - authentication (`authenticate.js`, `authService.js`, `authController.js`);
  - authorization (`authorize.js`, `config/permissions.js`);
  - dataset access (`datasetAccessService.js`, `datasetGrantService.js`);
  - uploads and parsing (`uploadService.js`, `spreadsheetParser.js`, `read-excel-file` 9.3.10 with `saxen` and `fflate`/`unzipper-esm`);
  - reports and exports (`reportExportService.js`, `reportPdfService.js`, history);
  - models and queries;
  - Helmet, CORS and rate limiters;
  - packaged-mode configuration;
  - JWT;
  - password reset.
- **Regex inventory:** all 108 regular-expression sites in the server were scanned for nested or overlapping quantifiers. The input-facing ones were exercised with pathological strings.
- **Hostile-input testing:**
  - JWTs forged with other algorithms, secrets and payloads.
  - NoSQL operator objects.
  - `__proto__` and `constructor` payloads.
  - Template payloads.
  - CSV formula payloads.
  - XLSX fixtures: an XXE file entity, an XXE network entity, a billion-laughs chain, an internal entity, traversal entries, malformed XML and a zip bomb. These were parsed in isolated child processes with `--max-old-space-size=512` and a 60 s timeout.
  - Path-traversal file names and ids.
  - Spoofed forwarding headers.
  - Raw-socket request smuggling, and oversized headers and bodies.
- **Every role** was tested: ADMIN, MANAGER, ANALYST and VIEWER.
- **Browser verification** used real Edge sessions through Playwright: ADMIN, an ANALYST owner, and a VIEWER created through the Users page.
- **No external systems** were tested, nothing uncontrolled ran, and no customer data was used. The only network listener was loopback.

## 3. Attack-surface inventory

| Surface | Entry points | Trust boundary |
|---|---|---|
| Authentication | `POST /api/auth/{login,register,forgot-password,reset-password}`, `GET /api/auth/{me,options}` | Unauthenticated JSON |
| Authorization | Bearer JWT (HS256) re-checked against the DB on every request | Token, role re-read from the DB |
| Datasets | `/api/upload`, `/api/datasets/*`, `/api/datasets/operations/*`, grants | Owner or active grant (`assertCanAccessDataset`) |
| File parsing | CSV (Papa Parse, whole file ≤25 MB), XLSX (`read-excel-file`, full inflate) | Untrusted file content |
| Analytics | `/api/analytics/*` (metadata, query, workspace, drilldown) | Owner or grant |
| Reports | `/api/reports/*` (JSON/PDF/CSV/XLSX), reconciliation and multi-source, history | Owner or grant; per-user history |
| Administration | `/api/users`, `/api/audit-logs` | `users:manage` / `audit:read` (ADMIN) |
| Static SPA | packaged mode only, `client/dist` | Read-only build folder |
| HTTP layer | Node `http` (HTTP/1.1 only), `express.json` (100 KB), multer (25 MB, 1 file) | Raw requests |

## 4. Assessment of the 20 attack classes

| # | Attack | Status | Evidence |
|---|---|---|---|
| 1 | HTTP/2 Rapid Reset | **NOT APPLICABLE** | The server is Node `http` (HTTP/1.1). No `http2` module is used anywhere. Packaged mode listens on loopback only |
| 2 | 52-character username | **PROTECTED** | There is no username/password concatenation; bcrypt hashes the password only. The 72-byte bcrypt limit is now enforced on every hashing path (V7). Test: a 52-character local part registers normally |
| 3 | SAML bypass | **NOT APPLICABLE** | No SAML or SSO |
| 4 | nOAuth email spoof | **NOT APPLICABLE** | No OAuth or OIDC providers; accounts are local only |
| 5 | GraphQL aliases | **NOT APPLICABLE** | REST only, no GraphQL |
| 6 | 2FA code replay | **NOT APPLICABLE** | No 2FA |
| 7 | ReDoS | **PROTECTED** | Static scan of 108 regex sites: only one repeated group (the logger's Unix-path pattern), which is linear because its segments are delimited by a character the class excludes. User search uses `includes()`, not regex. Test: 60k-character pathological strings through the email validation and log redaction finish in under 2 s |
| 8 | JWT algorithm confusion | **FIXED** (V5) | Signing and verification are pinned to HS256. Test: HS384, HS512, `alg:none`, RS256, a foreign secret, expired, malformed and tampered tokens are all 401 |
| 9 | HTTP request smuggling | **PROTECTED** | Node's `llhttp` rejects `Content-Length` combined with `Transfer-Encoding`. Test: a raw-socket request gets `400` and the smuggled request is never served. Headers over 16 KB get `431`; JSON over 100 KB gets `413`. There is no reverse proxy in the packaged architecture |
| 10 | Cache poisoning | **FIXED** (V10) | `/api` responses now send `Cache-Control: no-store`. Authorization runs per request with no shared cache layer. Test plus browser network check |
| 11 | Spoofed IP headers | **PROTECTED** | `trust proxy` is off, so `req.ip` is the socket address. Test: varying `X-Forwarded-For`, `X-Real-IP` and `Forwarded` still trips the login limit after 3 attempts |
| 12 | RLS/view bypass | **PROTECTED** | Application-level access goes through one service for every dataset path. Tests: `accessGrants.test.js` (32), `crossUserIsolation.test.js`, report-id guessing, cross-user notifications. Browser: ADMIN gets 404 before the grant, sees the dataset with the grant, and gets 404 after revocation |
| 13 | `Math.random` tokens | **FIXED** (I2) | Every security value uses `crypto` (JWT secret, reset tokens, grant secrets, upload names via `randomUUID`). The one `Math.random`, a temp filename on the disabled Python path, now uses `randomUUID`. Test: no server module uses `Math.random` |
| 14 | Timing attacks | **FIXED** (V3) | Unknown-email logins now cost a bcrypt comparison. Before: about 4 ms vs 186 ms; after, the timing test shows equivalent medians. Reset-token lookup is a SHA-256 hash equality query, so no secret is compared in JS |
| 15 | Padding oracle | **NOT APPLICABLE** | No CBC decryption of attacker-supplied data. JWTs are HMAC, passwords are bcrypt, reset tokens are SHA-256 hashed, and there is no TLS termination on loopback |
| 16 | Prototype pollution | **PROTECTED** | `express.json` uses `JSON.parse`, which keeps `__proto__` as a plain own key. Services copy only allowlisted fields. The query parser is Express 5's `simple` parser (no nesting). Test: `__proto__` and `constructor.prototype` payloads on register, settings and user update leave `{}` unpolluted and roles unchanged |
| 17 | Template injection | **PROTECTED** | No template engines; PDFs use PDFKit text APIs; React escapes everything; no `dangerouslySetInnerHTML`. Test: `{{7*7}}`, `#{7*7}`, `<%= 7*7 %>` and `<i>x</i>` in dataset names, titles and values render literally in the PDF and CSV |
| 18 | XXE file read | **PROTECTED** | The `saxen` parser never resolves DTD entities. Test and isolated probe: a file entity (controlled marker), a network entity (`127.0.0.1:9`), a billion-laughs chain and internal entities all stay literal (`&ext;`); no file read, no request, no expansion. Traversal entries inside the archive are never extracted |
| 19 | WebSocket hijacking | **NOT APPLICABLE** | No WebSockets (no `ws`, no `socket.io`) |
| 20 | Unicode spoofing | **PROTECTED** | Emails are trimmed and lowercased; the unique index blocks case variants (409). A Cyrillic-"о" lookalike is a different mailbox and a different account, never merged. Control characters are rejected in names and emails (V8) |

## 5–8. Confirmed vulnerabilities, severity, root cause and fix

| ID | Severity | Finding | Root cause | Fix | Files |
|---|---|---|---|---|---|
| V1 | **High** | XLSX zip bomb takes down the server (1.7 MB → 200 MB XML → 1.2 GB RSS) | The reader inflates every part fully in memory, and nothing bounded the uncompressed size | `assertSafeXlsxArchive()` walks the ZIP central directory and **stream-inflates** each entry with `zlib.createInflateRaw`, counting real output bytes, so forged size fields cannot hide a bomb. It rejects totals over 150 MB, more than 5,000 entries, ZIP64, encrypted entries, other compression methods, unsafe names (`..`, absolute paths, drive letters, NUL) and truncated data. It runs before parsing at upload time and on every later parse. Built-in `zlib` only, no dependency | `server/src/services/parsing/xlsxArchiveGuard.js` (new), `uploadService.js`, `spreadsheetParser.js` |
| V2 | **Medium** | CSV formula injection in every CSV export (analytics, report, summary, reconciliation, multi-source) | `Papa.unparse` wrote dataset-controlled strings as they were | `unparseCsv()` prefixes `'` to text cells starting with `=`, `+`, `-`, `@`, tab or CR. Real numbers and numeric strings (`-12.5`) are untouched. Derived-dataset storage CSVs, which are internal data and not exports, are deliberately left alone | `reportExportService.js` |
| V3 | **Medium** | Login timing reveals whether an account exists (about 4 ms vs 186 ms) | An unknown email returned before any bcrypt work | A bcrypt comparison against a lazily created dummy hash (cost 12) for unknown users | `authService.js` |
| V4 | **Medium** (admin-only) | Mass assignment in `PATCH /api/users/:userId`: the body could override `currentUserId` (bypassing the self-demotion and self-disable guard) or `userId` (redirecting the update) | `{ userId, currentUserId, ...req.body }`, with the spread placed last | Only `name`, `role` and `status` are taken from the body; the target comes from the route and the actor from the token. Last-admin protection was never bypassable: the count check before the write and the rollback after it still held | `userController.js` |
| V5 | Low | JWT verification accepted HS384/HS512 (no explicit allowlist) | `jwt.verify` was called without `algorithms` | `algorithm: 'HS256'` on sign and `algorithms: ['HS256']` on verify | `authService.js` |
| V6 | Low | Non-string login credentials (operator objects) caused a 500 | `email.toLowerCase()` on an object threw an unhandled `TypeError` | Credentials are type-checked and return a 400 before any query | `authService.js` |
| V7 | Low | Passwords over 72 bytes were silently truncated by bcrypt on admin create, admin reset and token reset | Only registration enforced the limit | One shared `assertAcceptablePassword()` (8 characters minimum, 72 UTF-8 bytes maximum) used by every hashing path | `userManagementService.js`, `authService.js` |
| V8 | Low | Unbounded email length; control characters accepted in names and emails | No length or character validation | Email limited to 254 characters (RFC 5321); control characters rejected in names and emails. Names keep their existing 120-character bound | `userManagementService.js` |
| V9 | Low | A malformed multipart request (for example a NUL in the part header) caused a 500 | Busboy and multer errors outside a few known codes fell through to the generic error handler | Multer and busboy malformed-request errors now map to 400 | `uploadRoutes.js` |
| V10 | Low | Private API responses carried no cache directive | No `Cache-Control` on the API | `Cache-Control: no-store` on every `/api` response | `app.js` |
| I1 | Info | `seedAdmin` hashed with bcrypt cost 10; everything else uses 12 | It called `bcrypt.hash` directly | It now uses `hashPassword()` (cost 12) | `scripts/seedAdmin.js` |
| I2 | Info | `Math.random` in the temp filename of the (disabled) Python export | Predictable temp path | `crypto.randomUUID()` | `reportExportService.js` |

No fix needed a migration, an API-breaking change, a dependency change, a permission change, a sharing-semantics change or a new auth feature.

## 9. Regression tests

`server/src/securityAudit.test.js`: **30 tests**. Before the fixes, 11 failed against the original code (V1–V10 and I2); all 30 pass after.

They cover:

- **JWT:** algorithm pinning, a client-supplied role being ignored, tokens dying after reset and disable.
- **Login:** operator-object rejection, timing equivalence.
- **Passwords:** the 72-byte limit on all paths; reset-token reuse, expiry and invalid values.
- **Account input:** name and email bounds, control characters, case duplicates, confusable emails.
- **Mass assignment:** 3 tests.
- **Injection:** prototype pollution, query-string operators, CSV formulas, templates.
- **XLSX:** bomb, forged sizes, truncated, traversal and non-ZIP archives, upload rejection of a bomb, XXE and billion laughs.
- **Path traversal:** file names and ids.
- **Other users' data:** report-id guessing, cross-user notifications.
- **HTTP:** forwarded-header spoofing, `no-store`, smuggling, header and body limits.
- **Other:** sensitive-field exposure, log redaction, ReDoS, `Math.random`.

Existing suites that already cover isolation were reused rather than duplicated: `accessGrants.test.js` (32), `crossUserIsolation.test.js`, `reportRateLimits.test.js` and `packagedMode.test.js`.

## 10. False positives and non-applicable items

- **NoSQL injection through query strings:** not possible. Express 5's `simple` query parser never builds nested objects (`?status[$ne]=x` becomes the literal key `status[$ne]`). Repeated keys produce arrays, which never cause a 5xx (tested).
- **XXE:** the parser does not resolve entities, so no configuration change was needed.
- **`uuid` advisory (GHSA-w5hq-g745-h8pq):** reached only through `exceljs@4.4.0`, a **devDependency** used by tests. The production audit reports 0. The advisory concerns v3/v5/v6 with a caller-supplied buffer, which is not used. Its only "fix" is a breaking `exceljs` downgrade, so it is documented rather than applied.
- **Grant-recipient enumeration:** already mitigated in Phase 10.2 with a generic error, owner-only access and a rate limit.
- **Not applicable:** SAML, OAuth, GraphQL, 2FA, WebSockets, HTTP/2 and padding oracles. None of these technologies is present, and none was added.

## 11. Remaining risks

| ID | Risk | Status |
|---|---|---|
| R1 | **Environment:** the shell's RTK command-rewrite hook turns `npm run lint` into `rtk lint`, which runs **pnpm** because the leftover `pnpm-lock.yaml` and `pnpm-workspace.yaml` exist. That rebuilt `node_modules` in a mixed npm/pnpm layout at 11:40 and again at 12:45, which caused two React copies and 110 spurious client-test failures. The fix was `npm ci` from the unchanged lockfile, with every later command run through `rtk proxy`. **Needs your decision:** delete the untracked `pnpm-lock.yaml` and `pnpm-workspace.yaml`, or configure RTK so it never runs pnpm here | NEEDS MITIGATION (tooling, not application) |
| R2 | The login limiter is keyed per IP+email, so password spraying (one password across many emails from one IP) is not throttled per IP. Exposure is low because the packaged app is loopback and single-supervisor; a networked deployment should add a per-IP ceiling (a configuration addition that needs approval) | Low, documented |
| R3 | Forgot-password does a DB write only when the account exists, a small timing difference. Mail is disabled offline and the response is generic | Informational |
| R4 | Neutralised CSV cells show a leading apostrophe in some spreadsheet apps, including negative range labels such as `'-12.5 – -11` (otherwise Excel would evaluate them to `#NAME?`) | Accepted trade-off |
| R5 | Packaged MongoDB `--auth` and `--bind_ip 127.0.0.1` are enforced by app-side configuration (`buildLocalMongoUri`, `validateEnv` rejects non-loopback URIs), but the actual `mongod` flags belong to the Phase 11C launcher | NOT VERIFIED until 11C |
| R6 | The 150 MB uncompressed XLSX cap may reject extremely large legitimate workbooks; it is a constant (`MAX_XLSX_UNCOMPRESSED_BYTES`) | Documented |

## 12. Dependency audit

| Check | Result |
|---|---|
| Authoritative package manager | npm (Phase 11B closure); `package-lock.json` is unchanged (SHA-256 verified) |
| `npm audit --omit=dev` | **0 vulnerabilities** |
| `npm audit` (including dev) | 2 moderate (`uuid` through `exceljs`, dev only; see §10) |
| `npm ls --all` | exit 0 after the `npm ci` restore |
| Native modules | `bcrypt@6.0.0` only. Its N-API `win32-x64` prebuild imports only `KERNEL32.dll` and loads on Node 26 (verified). The ABI-independent prebuild applies to 26.13.1 |
| Install scripts | npm 12 blocks them by default. `bcrypt` (prebuild present), `esbuild` (platform binary present) and `mongodb-memory-server` (dev) all work without them |
| Dev-only runtime dependency | `mongodb-memory-server` is loaded lazily only in memory mode (Phase 11B; resolve-hook test) |
| Upgrades proposed | None required |

## 13. Browser verification (Edge via Playwright, synthetic data)

| Check | Result |
|---|---|
| Authentication | Owner registered (ANALYST) and signed in; ADMIN (seeded) signed in; VIEWER (created by ADMIN in the Users dialog) signed in |
| Role restrictions | VIEWER: read-only upload notice; `/users`, `/audit-logs` and `/upload/combine` all go to `/unauthorized` |
| Dataset isolation | ADMIN opening the owner's dataset URL sees "Uploaded dataset not found." |
| Sharing / revocation | Owner granted read access, ADMIN then saw a "Shared with you" badge and the data; owner revoked, and ADMIN's reload showed "not found" again |
| Upload validation | Zip bomb (163 KB → 160 MB) rejected with "The workbook is too large when uncompressed."; not stored; server healthy |
| Report downloads | Analytics CSV export: `'=HYPERLINK(...)`, `'@SUM(A1)`, `'+1+1` neutralised; `-12.5` intact |
| Cache headers | Every API response observed: `Cache-Control: no-store` |
| Notifications | Owner: 5 unread, then 0 after "Mark all read" |
| Administrative operations | Users list; user creation; audit log shows `DATASET_ACCESS_GRANTED`/`DATASET_ACCESS_REVOKED`/`UPLOAD_CREATED` |
| Errors | 0 browser console errors in all three sessions; 0 server 5xx; 0 error-level log lines |

## 14. Final verification (commands run through `rtk proxy` to avoid the R1 rewrite)

| Command | Result |
|---|---|
| `npm run lint --workspace client` | exit 0 |
| `npm run lint --workspace server` | exit 0 |
| `npm test` | exit 0; **50 files, 659 tests passed** |
| `npm run build` | exit 0 |
| `npm run check:secrets` | exit 0, no findings |
| `npm audit --omit=dev` | exit 0, 0 vulnerabilities |

## 15. Go / no-go

**GO for Phase 11C.** No Critical or High findings remain open. The one High (V1) and all Medium findings are fixed and regression-tested, and the isolation model held under every attempted bypass.

Before 11C, please decide R1: remove the stray pnpm files, or adjust RTK. Otherwise the launcher work will keep tripping over a corrupted `node_modules`.
