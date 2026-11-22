# Phase 11A — Portable Windows Packaging: Feasibility & Architecture

**Status:** Proposed (architecture only; nothing implemented)
**Date:** 2026-11-20
**Deciders:** Project owner (items marked **REQUIRES USER APPROVAL**)
**Scope:** Investigation and design. No launcher, runtime download, source change, dependency change, ZIP, or database change was made in this phase.

---

## 0. Summary

A ZIP that a supervisor extracts and launches with `START-HERE.bat` is **technically feasible** and needs no administrator rights. Two conditions apply, and the app first needs a set of small source changes (§1.3).

The two conditions:

1. **MongoDB licensing.** MongoDB Community Server is licensed under the SSPL. Unmodified binaries may be conveyed in object form only if the Corresponding Source is also offered (SSPL §6). This is achievable for an unmodified build, but it is a legal decision for you.
2. **Windows 10 support.** MongoDB 8.0 officially supports **Windows 11 and Windows Server 2022 only**. On Windows 10 it can only be offered as "tested, best effort".

The application as it stands is **not yet offline-ready or production-packaging-ready**:

- Fonts and every UI icon load from Google's CDN.
- The backend does not serve the built frontend.
- The server listens on all network interfaces.
- `db.js` statically imports a devDependency.
- Uploaded files are referenced by absolute path.
- Helmet's default CSP would upgrade `http://127.0.0.1` sub-resources to HTTPS.

All of these are fixable in Phase 11B.

**Recommendation: CONDITIONAL GO** (see §14).

---

## 1. Current application architecture findings

Evidence is taken from the working tree at the time of writing.

| Area | Finding | Packaging impact |
|---|---|---|
| Workspaces | npm workspaces `client`, `server`; a single root `package-lock.json` | The packager must produce a self-contained `server/node_modules` (see §5). |
| Frontend build | `npm run build` gives Vite 7 output in `client/dist` (~1.2 MB of assets) | Static files only. No Vite dev server is needed at runtime. |
| Frontend → API URL | `client/src/services/apiClient.js` uses `VITE_API_BASE_URL \|\| ''`, i.e. same-origin `/api` | Works unchanged if the backend serves the SPA. |
| Frontend serving | `server/src/app.js` has **no** `express.static` and no SPA fallback; unmatched routes return the JSON 404 | **Code change needed** (11B). |
| Backend start | `server/src/server.js`: `dotenv.config()`, then `validateEnv()`, then the Mongo connection (5 retries × 2 s), then `seedAdmin`, then `app.listen(env.port)` | `listen(port)` binds **all interfaces**. **Code change needed** to bind `127.0.0.1`. |
| Health | `GET /health` returns 200 `{status:'ok'}` once Mongo is connected, otherwise 503 | Usable as the launcher's readiness probe. |
| Graceful shutdown | SIGINT/SIGTERM close HTTP, then the DB, with a 10 s forced-exit timer | On Windows, `ChildProcess.kill()` is a hard terminate, so these handlers do not run if the server is killed. Lifecycle design in §6. |
| MongoDB connection | `server/src/config/db.js`: `mongoose.connect(MONGODB_URI)`, `bufferCommands:false`, pool 10, retry wrapper | Plain URI. Works with a local `mongod` child process. |
| **Dev-dependency leak** | `db.js` has a top-level `import { MongoMemoryServer } from 'mongodb-memory-server'`, which is a **devDependency** (`server/package.json`) | A production install (`--omit=dev`) **fails at import time**. **Code change needed:** dynamic import used only when `USE_MEMORY_DB=true`. |
| Schema / migrations | Mongoose models (`User`, `Dataset`, `ParsedDataset`, `AnalyticsSheet`, `AnalyticsChunk`, `AnalyticsWorkspace`, `AuditLog`, `Notification`, `GeneratedReport`, `DatasetGrant`). No migration framework; indexes are built by Mongoose `autoIndex` at startup | Upgrades must stay additive or ship an explicit migration step (§8.6). |
| Admin seeding | `seedAdmin` creates an ADMIN **only when the users collection is empty** and `ADMIN_SEED_ENABLED=true`. The password must be ≥12 characters, and in production it must not be a placeholder | Suitable for a first-run setup (§7.3). |
| Registration | Self-registration creates `ANALYST` accounts | Decision for packaged mode (§7.3). |
| Uploads | `uploadService.getUploadDirectory()` = `path.resolve(process.cwd(), 'uploads')`. Multer stores files there, and **`Dataset.storagePath` stores the absolute path** | cwd-dependent, and relocating or renaming the folder breaks file links. **Code change needed:** configurable data dir, and resolve stored files relative to it. |
| Derived datasets | `DERIVED_DATASET_DIR` env, else `<cwd>/uploads/generated-datasets` | Point at the data dir. |
| Report artifacts | `REPORT_ARTIFACT_DIR` env, else `<cwd>/generated-reports`. History stores the filename only | Point at the data dir. |
| Env requirements | Required: `PORT`, `CLIENT_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `MONGODB_URI`. In production, `JWT_SECRET` must be ≥32 characters and not a placeholder, and `USE_MEMORY_DB` is rejected | The launcher generates these (§7). |
| Rate limits | auth, upload, report, report history, grant, recommendation, analytics; all configurable | Defaults are acceptable locally. |
| Logging | `utils/logger.js` redacts sensitive keys, Windows/Unix paths, and secret-like strings | Good baseline. Logs go to stdout, so the launcher must redirect them to files (§6). |
| Optional Python | `reportExportService.js` probes `python`/`python3`/`py` on PATH for `openpyxl` to add native Excel charts when `?nativeCharts=true`. The JS workbook is always produced; `SMART_METER_PYTHON=off` disables the probe | No Python is required. The packaged launcher sets **`SMART_METER_PYTHON=off`**: no dependence on whatever is on the supervisor's PATH, no PATH-hijack execution, deterministic output. Do not ship `openpyxl_exporter.py` |
| Mail | Password reset via Gmail SMTP (nodemailer), only when `MAIL_ENABLED=true` | Needs the internet. Keep it **disabled** offline; admins use "Reset access" (§7.3). |
| Existing scripts | `run-smart-meter-platform.bat` / `stop-…bat` (development): use the system `npm` on PATH and `C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe` | Not reusable for distribution, but they confirm data under `%LOCALAPPDATA%` works. |

### 1.1 External network dependencies found

| Dependency | Where | Offline effect |
|---|---|---|
| Google Fonts CSS + font files (Inter, JetBrains Mono, **Material Symbols Outlined**) | `client/index.html` (`fonts.googleapis.com`, `fonts.gstatic.com`) | Fonts fall back to system fonts. **Every icon renders as its ligature word** (for example "database" or "electric_meter"), which visibly breaks the UI. **Must be self-hosted (11B).** |
| Gmail SMTP | password-reset mail | Feature unavailable offline. Keep it disabled. |

No other runtime calls to external hosts were found in `client/src` or `server/src`.

### 1.2 CSP / header issue for local HTTP

`helmet` is configured with `useDefaults: true`, and the default directives include `upgrade-insecure-requests` (verified in `node_modules/helmet/index.cjs`). Served over `http://127.0.0.1`, this can force same-origin sub-resource requests to `https://` and break loading. Once fonts are self-hosted, `style-src`/`font-src` must also allow `'self'` only, with no Google hosts. **Code change needed:** a local-mode header profile that drops `upgrade-insecure-requests` and keeps `default-src 'self'`. HSTS is ignored by browsers over HTTP, so it is harmless, but it should also be disabled in local mode for clarity.

### 1.3 Source changes required before packaging (Phase 11B), all small and isolated

1. Serve `client/dist` from Express, with an SPA fallback for non-`/api` GET requests.
2. A `HOST` env (default `127.0.0.1` in packaged mode) passed to `app.listen(port, host)`.
3. Lazy `import('mongodb-memory-server')` only when `USE_MEMORY_DB=true`.
4. A `DATA_DIR` (or `UPLOAD_DIR`) env for uploads. Resolve `storagePath` relative to the data dir, with a fallback by filename for existing absolute paths.
5. A local-mode security-header profile (§1.2).
6. Self-host the fonts and Material Symbols (bundle the font files with the client build).
7. Optionally, a loopback-only control endpoint or shutdown hook for the supervisor (§6).

---

## 2. Runtime compatibility findings

| Item | Finding | Source |
|---|---|---|
| Node engine floor (production deps) | Highest declared floors: `nodemailer` `>=20.0.0`, `react-router(-dom)` `>=20.0.0`, `saxen` `>=20.12`, `node-addon-api` `^18 \|\| ^20 \|\| >=21`. The root `package.json` declares no `engines` field | `package-lock.json` |
| Node version actually tested | Full suite (45 files, 584 tests), lint and build pass on **Node v26.4.0** on this machine | Phase 10.2 runs |
| Native modules | **Only `bcrypt@6.0.0`**. It ships N-API prebuilds including `prebuilds/win32-x64`, loaded with `node-gyp-build`. The prebuilt `.node` imports only `KERNEL32.dll`, so no compiler, no VC++ runtime, and no rebuild per Node version | `node_modules/bcrypt` |
| `node.exe` dependencies | Official `node.exe` imports only Windows system DLLs (no `MSVCP140`/`VCRUNTIME140`) | PE import table of local `node.exe` |
| `mongod.exe` dependencies | Imports **`MSVCP140.dll`, `MSVCP140_1.dll`, `VCRUNTIME140.dll`, `VCRUNTIME140_1.dll`** (Visual C++ 2015–2022 runtime) plus system DLLs | PE import table of local `mongod.exe` 8.3.7 |
| MongoDB driver compatibility | `mongoose@8.24.9` uses `mongodb@6.20.0`. Driver constants: `MIN_SUPPORTED_SERVER_VERSION='4.2'`, **`MAX_SUPPORTED_SERVER_VERSION='8.2'`** | `node_modules/mongodb/lib/cmap/wire_protocol/constants.js` |
| Dev/prod drift | The dev machine runs MongoDB **8.3.7**, which is above the driver's supported maximum (it works, but is outside the support range) | `mongod --version` |
| Admin privileges | Not needed. `node.exe` and `mongod.exe` run as normal child processes with user-writable `--dbpath`/log paths. Loopback-only listeners on ports above 1024 need no elevation | Design |
| Frontend served by backend | Yes, once change 1.3(1) is made. This removes the Vite dev server entirely | — |
| Internet | Only Google Fonts (must fix) and optional Gmail | §1.1 |

---

## 3. Node.js recommendation

**Recommend Node.js v26.13.1 (Active LTS "Lithium"), official Windows x64 ZIP, shipping `node.exe` plus `LICENSE` only (npm not shipped).**

| Fact | Value | Source |
|---|---|---|
| Release line status (2026-11-20) | v26 entered **Active LTS 2026-10-28**, maintenance from 2027-10-20, **end of life 2029-04-30**. v24 is in maintenance (EOL 2028-04-30). v22 reaches EOL 2027-04-30 | https://github.com/nodejs/Release/blob/main/schedule.json |
| Latest v26 | `v26.13.1` (2026-11-10). `win-x64-zip` artifact is available | https://nodejs.org/dist/index.json |
| Windows support | x64 **≥ Windows 10 / Server 2016, Tier 1** | https://github.com/nodejs/node/blob/v26.13.1/BUILDING.md |
| Artifact | `node-v26.13.1-win-x64.zip`, 41,166,246 bytes | https://nodejs.org/dist/v26.13.1/ |
| SHA-256 | `e2edda75bfb089654705cf65a13b58933bfd5f57148e8ebda916f58a2474f1f7` | https://nodejs.org/dist/v26.13.1/SHASUMS256.txt |
| License | MIT, plus the bundled third-party notices in the same `LICENSE` file (2,923 lines). Ship the full file | https://github.com/nodejs/node/blob/v26.13.1/LICENSE |

Why this version:

- It is the line the project is already tested on (v26.x).
- It has the longest remaining support window.
- It satisfies every production engine floor.
- `bcrypt`'s N-API prebuild is ABI-independent.

Integrity rules for the build:

- Verify the ZIP against `SHASUMS256.txt`. Ideally also verify the GPG-signed `SHASUMS256.txt.sig` against the Node release keys.
- Record the hash in the build manifest.
- Optional extra: verify the Authenticode signature on `node.exe`.

Fallback: v24.22.3 (maintenance LTS). It is not preferred, because it is in maintenance and the project has not been tested on it.

---

## 4. MongoDB licensing and redistribution analysis

### 4.1 Facts

- **License:** MongoDB Community Server is licensed under the **Server Side Public License v1 (SSPL)**. The install directory contains `LICENSE-Community.txt` (SSPL), `MPL-2`, and `THIRD-PARTY-NOTICES` (local install, v8.3.7). Reference: https://www.mongodb.com/licensing/server-side-public-license.
- **Conveying object code (SSPL §6):** "You may convey a covered work in object code form … provided that you also convey the machine-readable Corresponding Source … in one of these ways." The options are:
  - (a) ship the source with the binary;
  - (b) a written offer valid for ≥3 years;
  - (d) offer access from the same place, where the source may be on a third-party server "provided you maintain clear directions next to the object code saying where to find the Corresponding Source"; you remain obligated to ensure it stays available.
- **Section 13 (service condition):** this applies if you "make the functionality of the Program … available to third parties as a service", including "enabling third parties to interact with the functionality … remotely through a computer network". **It is not triggered** by a supervisor running the database locally, bound to `127.0.0.1`, for their own use.
- **"Convey" (SSPL §0):** "any kind of propagation that enables other parties to make or receive copies". Handing a ZIP to a supervisor **is conveying**, so §4–§6 apply.
- **"Freely downloadable" does not mean "freely redistributable without obligations".** §6 obligations attach as soon as you hand over a copy.

### 4.2 Conclusion

- Bundling **unmodified** `mongod.exe` inside a private ZIP is **permissible under the SSPL's own terms, provided the conveyance obligations are met.** This analysis is not legal advice.
- No modification is planned. Shipping only `mongod.exe` and omitting `.pdb` symbols and `mongos` does not modify the binary.

Compliance package (recommended):

- `licenses/mongodb/LICENSE-Community.txt`, `MPL-2` and `THIRD-PARTY-NOTICES`, copied unaltered from the same release archive.
- `licenses/mongodb/SOURCE-OFFER.txt`, containing:
  - the exact version and build;
  - a link to the Corresponding Source at the matching tag (`https://github.com/mongodb/mongo/tree/r<version>`);
  - a written offer to provide the source on request for 3 years (§6b). §6d alone relies on a third-party host remaining available, so the 6b offer is the safer choice.
- No feature that exposes the database or app to other users over a network (keeps §13 out of scope).

**REQUIRES USER APPROVAL:** accept SSPL §6 obligations, including the 3-year written source offer. Optionally obtain legal review.

### 4.3 Compliant alternatives if bundling is not approved

| Option | Offline | Admin | Notes |
|---|---|---|---|
| A. Bundle `mongod.exe` with §6 compliance (recommended) | Yes | No | §4.2 |
| B. Launcher runs the official MongoDB MSI/ZIP that the supervisor downloads themselves | No (first run needs internet) | MSI: yes; ZIP: no | Shifts "conveyance" to MongoDB, but breaks the offline requirement |
| C. Supervisor installs MongoDB Community separately; launcher detects it | Yes after install | MSI: yes | Contradicts "no separate installs" |
| D. Replace MongoDB | — | — | **Out of scope; needs your explicit approval.** Not proposed |

### 4.4 Technical choice

**Recommend MongoDB Community 8.0.x (currently 8.0.38).**

| Version | Windows ZIP size | SHA-256 (from `downloads.mongodb.org/full.json`) | Driver support (`mongodb@6.20`, max 8.2) |
|---|---|---|---|
| **8.0.38** | 809,171,598 B | `85147ae32f9bb9a2e5a0a3875b0ffcc4423ab7a49bc4f75cb4bbc9811883d3de` | Yes |
| 8.2.12 | 820,489,913 B | `a45fca0ea0ff5dd8ab00bc10b103df33177cb519839e05f36dfe841a84cd21cd` | Yes (at the edge) |
| 8.3.17 | — | `a858f6140a640aab173c96d6ba9e7d321c666746185c994a91a22dcc3fb2a266` | **No**: beyond the driver maximum |
| 9.0.8 | 992,283,654 B | `ee18c81847efebd869564e8ec42ca37b0cac7fe353c321969c5db16c3b7e4e8e` | **No** |

- The archives are large mainly because of `.pdb` debug symbols. For example, locally for 8.3: `mongod.exe` is 86 MB and `mongod.pdb` is 1.33 GB. **Ship `mongod.exe` only.**
- Upgrading past 8.2 requires upgrading Mongoose/driver first. That is a separate, tested change.
- **REQUIRES USER APPROVAL:** MongoDB 8.0.x for the package, while development uses 8.3.7. Recommend that clean-machine and CI testing use the same 8.0.x.

### 4.5 Operational design

- **Mode:** a child process, **not** a Windows service. A service needs admin and survives the app; a child process needs neither.
- **Command line (proposed):**
  - `mongod --dbpath "<DATA>\mongodb" --bind_ip 127.0.0.1 --port <MONGO_PORT> --logpath "<LOGS>\mongod.log" --logappend --wiredTigerCacheSizeGB 0.5 --setParameter diagnosticDataCollectionEnabled=false`
  - plus `--auth` if approved (§7.4).
- **Cache cap:** the 0.5 GB WiredTiger cache cap keeps memory modest on laptops.
- **Readiness:** poll `hello`/`ping` with the bundled Node driver, with a bounded timeout (for example 30 s), then fail with the log path.
- **Graceful shutdown:** send the `shutdown` admin command over the loopback connection (Windows has no `mongod --shutdown`). Wait up to 30 s for the process to exit. Hard-terminate only the recorded PID as a last resort.
- **Crash recovery:** WiredTiger journaling (on by default) recovers automatically on the next start after an unclean exit. A stale `mongod.lock` with no matching live process is handled by `mongod` itself. The launcher must **never** delete data files to "fix" a start failure; it shows the log instead.
- **Ports:** use non-default ports to avoid clashing with an existing local MongoDB (this dev machine already has one on 27017). Proposed: Mongo `27917`, app `5050`. Both are checked before start and configurable in `config\settings.json`.
- **Storage:** an empty WiredTiger instance plus journal needs tens to ~100+ MB. Growth roughly tracks the parsed datasets. Require ≥2 GB free at first launch and warn below 1 GB.

---

## 5. Recommended portable folder structure

Data lives **outside** the extracted folder, in a per-user, non-synced location. This avoids OneDrive/Desktop sync corruption of live database files, survives re-extraction during upgrades, and needs no admin rights.

```
SmartMeterPlatform-<version>\            (extracted anywhere writable; read-mostly)
├── START-HERE.bat                       thin wrapper -> runtime\node\node.exe launcher\launcher.mjs start
├── STOP.bat                             thin wrapper -> launcher.mjs stop
├── BACKUP.bat / RESTORE.bat             thin wrappers -> launcher.mjs backup|restore
├── README-FIRST.txt                     plain-language instructions, no secrets
├── VERSION.txt                          app version, Node/Mongo versions, build SHA-256 manifest
├── launcher\                            launcher.mjs and helpers (bundled)
├── app\
│   ├── server\                          src\ (no *.test.js, no src\test), package.json, node_modules\ (prod only)
│   └── client\                          dist\ (built SPA + self-hosted fonts)
├── runtime\
│   ├── node\                            node.exe, LICENSE
│   └── mongodb\                         mongod.exe [+ VC++ runtime DLLs if approved, §9]
└── licenses\                            see §10

%LOCALAPPDATA%\SmartMeterPlatform\        (persistent; created on first run; user-only ACL)
├── config\
│   ├── settings.json                    ports, data paths (non-secret)
│   └── secrets.json                     JWT secret, Mongo app credentials (ACL: current user only)
├── data\
│   ├── mongodb\                         WiredTiger files
│   ├── uploads\                         uploaded datasets (+ generated-datasets\)
│   └── reports\                         generated report artifacts
├── backups\                             timestamped backup folders
├── logs\                                launcher.log, server.log, mongod.log (rotated)
└── run\state.json                       PIDs, exe paths, start times, control port/token (runtime only)
```

**REQUIRES USER APPROVAL:** data under `%LOCALAPPDATA%\SmartMeterPlatform`. The alternative is a fully self-contained `data\` inside the extracted folder, which is more "portable" but risks OneDrive sync and makes upgrades error-prone. A `--data-dir` override can support either.

| Category | Contents |
|---|---|
| Bundled | `launcher\`, `app\`, `runtime\`, `licenses\`, `.bat` wrappers, README, VERSION |
| Generated at runtime | everything under `%LOCALAPPDATA%\SmartMeterPlatform` |
| Persist across upgrades | `config\`, `data\`, `backups\` (`logs\` optional) |
| Sensitive | `config\secrets.json`, `data\` (customer datasets, password hashes, audit logs), `backups\`, `logs\` (redacted, but they still contain e-mails and dataset names) |

### 5.1 Build allowlist (only these enter the ZIP)

- `server/src/**` excluding `**/*.test.js`, `server/src/test/**` and `**/*.py`
- `server/package.json`, plus a production `node_modules` produced by `npm ci --omit=dev` in a clean staging copy
- `client/dist/**` from a clean build
- launcher files, `.bat` wrappers, README, VERSION, licenses
- verified `node.exe` and `mongod.exe`

### 5.2 Never package (explicit denylist, checked by the build)

- **Env and credentials:**
  - `.env`, `server/.env`, any `*.env*` except examples
  - `mongodb-connections.json`
  - any `secrets.json`
- **Customer or real data:**
  - `Daily_SGM-HES Communication_Report.xlsx`, `SGM Data-6-14 Jul 2026.xlsx`, `analytics-report.xlsx`
  - `test_data_*.csv`
  - `uploads/`, `server/uploads/`
  - `generated-reports/`, `reports/`, `output/`
- **Artifacts and tooling:**
  - `smart-meter-platform-audit/`, `test-evidence/`, `scratch/`, `graphify-out/`
  - `.claude/`, `.playwright-cli/`, `skill-observations/`, `chrome-devtools-mcp/`
  - `.git/`, `node_modules/` from the dev tree
  - `pnpm-lock.yaml`, `tw-check.css`, `e2e-seed.mjs`, `query`
  - dev `.bat` files
- **Tests and dev dependencies:** test files and fixtures, `mongodb-memory-server` and its downloaded `mongod` binaries, Vite/Tailwind/ESLint/Vitest.
- **Debug and unused binaries:** MongoDB `.pdb` files, `mongos.exe`, npm/npx/corepack from the Node ZIP.

The build must fail if any denylisted path or a secret pattern (`npm run check:secrets`) appears in the staging tree.

---

## 6. Launcher architecture and process lifecycle

**Design principle:** the `.bat` files are 3-line wrappers. All logic lives in `launcher\launcher.mjs`, run by the bundled `node.exe`. Batch cannot reliably track PIDs, perform graceful shutdown, or handle paths with spaces and non-ASCII characters; Node can, and needs nothing installed.

**Process model (recommended):** the launcher process **hosts the Express server in-process** (it imports the server entry) and spawns `mongod` as its only child.

- This avoids Windows' hard-kill `ChildProcess.kill()` on the server.
- One console window means one lifecycle.

`START-HERE.bat` → `"%~dp0runtime\node\node.exe" "%~dp0launcher\launcher.mjs" start`. `%~dp0` resolves the script's own directory, independent of the current working directory.

**Start sequence:**

1. Check the OS: Windows x64 build ≥ 10.0.19045 (Windows 10 22H2) or Windows 11. Show a warning about Windows 10 support (§9).
2. Resolve the install root from `import.meta.url`. Never use cwd.
3. Verify the bundled files exist and their SHA-256 values match `VERSION.txt` (`node.exe`, `mongod.exe`, `app\`).
4. Check the VC++ runtime is loadable (§9). If not, show plain instructions and exit.
5. Create the `%LOCALAPPDATA%\SmartMeterPlatform\…` directories. On first creation, restrict the ACL of `config\` and `data\` to the current user (`icacls`, no admin needed for owned files).
6. Load or create `settings.json` and `secrets.json` (§7). Validate ports, paths and free disk space.
7. If `run\state.json` exists and its PIDs are alive and match the bundled exe paths **and** recorded start times, the app is already running: open the browser and exit. If they are dead, the state is stale: remove only `state.json`.
8. Check ports: attempt a bind on `127.0.0.1:<port>` for the app and Mongo. If either is busy, explain which port is busy, how to change it, and exit. **Never kill the occupant.**
9. Spawn `mongod` (§4.5) with `windowsHide`, stdout/stderr to `logs\mongod.log`. Record its PID, exe path and start time.
10. Wait for Mongo readiness, bounded at 30 s.
11. First run only: create the Mongo app user (if auth is approved) and run the admin setup (§7.3).
12. Start the server in-process with `NODE_ENV=production`, `HOST=127.0.0.1`, `SMART_METER_PYTHON=off`, `MAIL_ENABLED=false`, generated env, and data dirs. Wait for `GET /health` = 200, bounded at 30 s.
13. Open `http://127.0.0.1:<port>/` with the default browser (`explorer.exe "<url>"`).
14. Print "Running. Keep this window open. Close it or run STOP.bat to stop." with log paths.

**Stop sequence** (Ctrl+C, closing the console window, or `STOP.bat`):

- The launcher handles `SIGINT`, `SIGBREAK` and `SIGHUP`. Windows emits `SIGHUP` on console close, with roughly 10 s before termination.
- `STOP.bat` → `launcher.mjs stop` reads `run\state.json` and sends a POST to a **loopback-only control endpoint** on the launcher (random port and random token, both stored in `state.json` under the user-only ACL).
- Order: stop accepting HTTP connections, close Mongoose, send Mongo `shutdown`, wait for `mongod` to exit (bounded), remove `state.json`.
- Last resort: terminate **only** recorded PIDs whose image path equals the bundled `runtime\…` executable and whose start time matches. Never kill by process name.

**Never:**

- modify PATH;
- require global installs;
- require admin;
- delete or reset `data\`;
- kill unrelated `node.exe`/`mongod.exe`.

**Logs:** `logs\launcher.log`, `server.log`, `mongod.log`. Rotation: rename when larger than 10 MB, keep 5. Errors on the console always end with the log path.

---

## 7. Security design

### 7.1 Secrets

- On first run the launcher generates:
  - a `JWT_SECRET` of 48 random bytes (`crypto.randomBytes`, base64url, ≥64 characters, which satisfies the production validator);
  - if auth is approved, a Mongo app-user password the same way.
- Both are stored in `config\secrets.json` (ACL: current user only).
- They are passed to the server through in-process env, never on a command line (other processes can read command lines), never printed, and never in the ZIP or README.
- Rotation: deleting `secrets.json` rotates the JWT secret (it signs everyone out). The Mongo password rotation procedure is documented.

### 7.2 Network exposure

- `mongod --bind_ip 127.0.0.1` (the dev install already does this).
- Express listens on `127.0.0.1` only (needs change 1.3(2)). This also prevents the Windows Firewall "allow access" prompt: loopback-only listeners do not trigger it, while all-interface listeners do.
- `CLIENT_URL`/CORS = `http://127.0.0.1:<port>`. The SPA is same-origin, so CORS is effectively unused.
- Browsers treat `127.0.0.1` as a potentially trustworthy origin, so login over plain HTTP on loopback carries no network exposure. There is no TLS on loopback.
- **LAN or multi-user access is out of scope.** Enabling it would need TLS and would raise SSPL §13 considerations.

### 7.3 Initial administrator

- **Recommended: a first-run console setup.** On first launch with an empty users collection, the launcher asks for the administrator e-mail and password (twice). Password input is hidden: masked raw-mode stdin in Node, no echo.
- It enforces ≥12 characters, then calls the existing `seedAdmin` path in-process.
- The password is never written to disk, never logged, and never shown again.
- The supervisor chooses the credentials themselves, so nothing has to be transmitted to them.
- Alternative: generate a random one-time password, display it once in the console, and force a change at first login. That needs a new "must change password" feature, so it is **not** recommended.
- **REQUIRES USER APPROVAL:** the first-run console setup.
- **REQUIRES USER APPROVAL:** whether self-registration stays enabled in packaged mode. Recommend **disabled** for a single-supervisor install (an env flag in 11B), so the admin creates accounts.
- Password reset by e-mail stays disabled (offline). The README says "ask your administrator to use Users → Reset access".

### 7.4 Database authentication

- Recommend enabling `--auth`. Without it, any process or other Windows user on the same PC can read the database over loopback.
- On first run, the launcher uses MongoDB's **localhost exception** to create one app user with `readWrite` on the app DB plus `clusterManager` (needed for the `shutdown` command). It stores the password in `secrets.json` and from then on always starts with `--auth`.
- **REQUIRES USER APPROVAL:** adds first-run complexity, but is the recommended defence in depth.

### 7.5 Application hardening in packaged mode

- `NODE_ENV=production` activates the existing production validation (no memory DB, strong JWT, placeholder rejection).
- Local header profile per §1.2. CSP `default-src 'self'`; no third-party origins once fonts are self-hosted.
- Existing protections stay unchanged:
  - upload limits (25 MB, CSV/XLSX signature checks);
  - rate limits;
  - bcrypt cost 10;
  - token versioning;
  - ownership and grant rules (Phase 10.2).
- Logs keep the existing redaction. `MAIL_ENABLED=false`.

### 7.6 Backup protection

- Backups contain all data and the secrets (needed for a full restore). They are stored under the user-only ACL.
- The README warns that copying a backup off the machine copies customer data.
- Optional later: password-protected export. Not needed for v1.

---

## 8. Data persistence and backup design

### 8.1 What persists and where

| Item | Location |
|---|---|
| Users, passwords (bcrypt), datasets metadata, parsed data, workspaces, notifications, report history, grants, audit logs | `data\mongodb` |
| Uploaded and derived files | `data\uploads` |
| Report artifacts | `data\reports` |
| Settings and secrets | `config\` |

### 8.2 Backup (`BACKUP.bat`)

**Recommended: a consistent cold backup.** It needs no extra binaries; `mongodump` would need MongoDB Database Tools as an additional download.

1. If the app is running, stop it gracefully (§6).
2. Copy `data\` and `config\` to `backups\backup-YYYYMMDD-HHMMSS\` with in-box `robocopy /E /COPY:DAT`. Robocopy handles files >2 GB, unlike PowerShell 5.1 `Compress-Archive`.
3. Write `manifest.json` (versions, file count, total size).
4. Report the size. Restart the app if it had been running.
5. Keep the last N backups (default 10). Never delete the newest.

### 8.3 Restore (`RESTORE.bat`)

1. Stop the app.
2. Move the current `data\` and `config\` to `backups\pre-restore-<ts>\`. Move, never delete.
3. Copy the chosen backup back.
4. Start, and verify `/health`.
5. If the Mongo version in the manifest is newer than the bundled one, refuse.

### 8.4 Shutdown and crash

- A graceful `shutdown` is the default.
- An unclean exit (power loss, killed console) is recovered by WiredTiger journal replay on the next start.
- The launcher logs that "recovery may take longer". It never auto-repairs: `--repair` is a manual, documented step after taking a file copy.

### 8.5 `USE_MEMORY_DB`

Never set in the package. The production validator already rejects it.

### 8.6 Upgrades

- A new version is extracted to a **new folder**. Data stays in `%LOCALAPPDATA%`, so nothing is overwritten.
- The launcher compares `VERSION.txt` with `config\settings.json.lastRunVersion`. On a version change it takes an automatic pre-upgrade backup, then runs any bundled migration scripts (none exist today; additive schema only).
- MongoDB major upgrades later must follow MongoDB's FCV (featureCompatibilityVersion) steps. Never skip majors.
- Downgrade is not supported, except by restoring a pre-upgrade backup.

---

## 9. Windows 10/11 compatibility strategy

| Topic | Assessment |
|---|---|
| Supported OS | Node v26: Windows 10/Server 2016+ x64, Tier 1. **MongoDB 8.0: officially Windows 11 and Windows Server 2022 only** (https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-windows/); 7.0 also lists Server 2019. Windows 10 is **not listed**. **REQUIRES USER APPROVAL:** officially support Windows 11, and offer Windows 10 22H2 as "tested, best effort, unsupported by MongoDB". The alternative is Windows 11 only. Microsoft ended mainstream Windows 10 support in Oct 2025 (ESU exists). |
| Architecture | x64 only. No 32-bit. ARM64 Windows is not targeted (`mongod` x86_64 under emulation is untested). |
| VC++ runtime | `mongod.exe` needs the VC++ 2015–2022 x64 runtime. Microsoft: "Distribution of the Visual C++ Runtime Redistributable package, merge modules, and individual binaries is limited to licensed Visual Studio users and is subject to Microsoft Software License Terms" (https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files). Options: (a) app-local copies of the four DLLs next to `mongod.exe`, which needs the packager to hold a VS license (Community qualifies for individuals; verify the terms); (b) ship `vc_redist.x64.exe` and ask the supervisor to run it once, which **needs admin**; (c) detect and instruct. **REQUIRES USER APPROVAL.** Recommend (a), with (c) as a fallback message. |
| Permissions | Extract to a user-writable folder (for example `C:\Users\<name>\SmartMeterPlatform` or `D:\…`). **Not** `Program Files`. Avoid OneDrive-synced Desktop/Documents for the app folder; data is already outside them. |
| Long paths | The production `node_modules` is shallow (148 packages, hoisted). Keep the install root short. The launcher warns if the root path is longer than 100 characters. Do not rely on `LongPathsEnabled`. |
| Spaces / non-ASCII paths | The Node launcher passes argv arrays (no shell quoting). `.bat` wrappers quote `%~dp0`. **Test** a root with spaces and with non-ASCII characters (for example `C:\Users\José\…`) for `mongod --dbpath`. If non-ASCII fails, fall back to an ASCII-only data path and document it. |
| SmartScreen / Mark of the Web | Files from a downloaded ZIP inherit MOTW, so `.bat` files may show "Open File – Security Warning". `node.exe` (OpenJS) and `mongod.exe` (MongoDB) are Authenticode-signed. README: right-click the ZIP → Properties → Unblock **before** extracting, or deliver on USB/internal share. Do **not** wrap in an unsigned self-extracting EXE or `pkg`/`nexe` single binary, which increase AV false positives. |
| Antivirus | Signed runtimes and plain scripts are low risk. Defender may scan WiredTiger files, which slows them but is safe. Test on a clean Defender-only machine. |
| Firewall | No prompt, because both listeners are loopback-only (needs change 1.3(2)). |
| Disk | ~250 MB extracted, plus data. Require ≥2 GB free at first run. |
| RAM | Recommend ≥8 GB. The Mongo cache is capped at 0.5 GB. Node needs ~150–400 MB under report generation. |
| Clean-machine testing | Fresh Windows 11 23H2/24H2 VM **and** Windows 10 22H2 VM, both with no VC++ runtime, no Node, no Mongo, Defender on, a standard (non-admin) user, offline, a path with spaces, and a non-ASCII user profile. |

---

## 10. Dependency licensing inventory

| Component | License | Obligations | Ship to `licenses\` |
|---|---|---|---|
| Node.js v26.13.1 `node.exe` | MIT, plus bundled third-party licenses in the same file | Include the full `LICENSE` | `node\LICENSE` |
| MongoDB Community 8.0.x `mongod.exe` | SSPL v1 (+ MPL-2 parts, third-party notices) | §4.2: notices plus Corresponding Source offer | `mongodb\LICENSE-Community.txt`, `MPL-2`, `THIRD-PARTY-NOTICES`, `SOURCE-OFFER.txt` |
| VC++ runtime DLLs (if option 9(a)) | Microsoft Software License Terms (VS redistributable) | Only licensed VS users may redistribute; follow the REDIST terms | `microsoft-vcredist\NOTICE.txt` (terms reference) |
| Server production npm deps (148 packages) | MIT 128, ISC 6, Apache-2.0 6 (`mongodb`, `bson`, `kareem`, `mongodb-connection-string-url`, `ecdsa-sig-formatter`, `@swc/helpers`), BSD-3-Clause 2 (`qs`, `buffer-equal-constant-time`), BSD-2-Clause 2 (`dotenv`, `webidl-conversions`), 0BSD 1 (`tslib`), MIT-0 1, `(MIT AND Zlib)` 1 (`pako`) | Keep copyright and license texts. Apache-2.0: include the license and any NOTICE files (none present in these packages). BSD: keep notices | `npm\THIRD-PARTY-LICENSES.txt`, generated from `node_modules` at build time |
| Client deps bundled into `dist` (85 packages) | MIT 70 (React, React DOM, React Router, Recharts, axios, DaisyUI, …), ISC 12 (d3 modules), BSD-3-Clause 2 (`d3-ease`, `source-map-js`), `MIT AND ISC` 1 (`victory-vendor`) | Minified bundles still need notices | Same generated file. Optionally also `vite-plugin-license` output |
| PDFKit standard-font AFM files (Helvetica, Times, Courier, Symbol, ZapfDingbats metrics) | Adobe Core14 AFM notice ("Copyright … Adobe Systems Incorporated"); redistributed by `pdfkit` | Keep the AFM headers intact | Covered by the npm notices file; mention Adobe AFM |
| Inter font | SIL OFL 1.1 (https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt) | Include OFL. Don't sell the font alone | `fonts\Inter-OFL.txt` |
| JetBrains Mono font | SIL OFL 1.1 (https://github.com/google/fonts/blob/main/ofl/jetbrainsmono/OFL.txt) | Include OFL | `fonts\JetBrainsMono-OFL.txt` |
| Material Symbols Outlined | Apache-2.0 (https://github.com/google/material-design-icons/blob/master/LICENSE) | Include the license | `fonts\MaterialSymbols-LICENSE.txt` |
| Project code | Project's own (no `license` field in the workspace `package.json`) | Decide the owner's terms | `PROJECT-LICENSE.txt` (**REQUIRES USER APPROVAL**: what terms the supervisor receives) |

Not shipped: `mongodb-memory-server` (MIT, dev only) and its downloaded `mongod`, Vite/Tailwind/ESLint/Vitest (dev only), npm/corepack.

No production dependency was found with a license that forbids redistribution. Two items need care beyond attribution: **SSPL (MongoDB)** and **the Microsoft VC++ terms**. The inventory must be regenerated and re-checked at build time from the exact lockfile. These counts are from the current tree and are not a guarantee for future versions.

---

## 11. Estimated final ZIP size

| Part | Extracted | In ZIP (deflate, estimated) |
|---|---|---|
| `node.exe` (v26) | ~103 MB | ~35–40 MB |
| `mongod.exe` (8.0.x; 8.3 is 86 MB) | ~80–90 MB | ~25–30 MB |
| Server prod `node_modules` (measured 44.9 MB) + `src` | ~46 MB | ~12–15 MB |
| Client `dist` + self-hosted fonts | ~2–6 MB | ~2–5 MB |
| VC++ DLLs (if 9(a)), licenses, launcher | ~2 MB | ~1 MB |
| **Total** | **≈ 235–250 MB** | **≈ 75–95 MB** |

Shipping MongoDB `.pdb` files or `mongos` would add over 1 GB. That is excluded.

---

## 12. Risks and mitigations

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| R1 | SSPL obligations misunderstood | High | §4.2 compliance package, 3-year written offer, optional legal review |
| R2 | MongoDB 8.0 not supported on Windows 10 | High | Windows 11 official; Windows 10 22H2 best effort after a clean-VM test; launcher warning |
| R3 | VC++ runtime missing on a clean PC | High | App-local DLLs (license permitting) or a clear prerequisite message; detect before starting `mongod` |
| R4 | Offline UI breakage (CDN fonts/icons) | High | Self-host fonts (11B); offline test gate |
| R5 | `mongodb-memory-server` import crash in a prod install | High | Lazy import (11B); test a prod-only install |
| R6 | Absolute `storagePath` breaks if the data dir moves | Medium | Data-dir-relative resolution with a filename fallback (11B) |
| R7 | CSP `upgrade-insecure-requests` on HTTP loopback | Medium | Local header profile (11B); browser test |
| R8 | App reachable from the LAN / firewall prompt | Medium | Bind `127.0.0.1` (11B) |
| R9 | Unclean shutdown (console closed, power loss) | Medium | SIGHUP handling, Mongo `shutdown`, journaling; never auto-delete data |
| R10 | Port conflicts with an existing Mongo/app | Medium | Non-default ports, pre-bind check, configurable, never kill occupants |
| R11 | OneDrive / AV interference with DB files | Medium | Data in `%LOCALAPPDATA%`; README guidance |
| R12 | Secrets leakage through backups or logs | Medium | User-only ACL, redaction, README warning |
| R13 | Driver/server drift (dev 8.3 vs package 8.0) | Low–Med | Test CI and the clean VM on 8.0.x; upgrade the driver before any Mongo >8.2 |
| R14 | Non-ASCII/space paths | Low–Med | argv-based spawn; explicit tests; ASCII fallback |
| R15 | Upgrade overwrites data | Low | Data outside the app folder; auto pre-upgrade backup |
| R16 | MOTW/SmartScreen confusion | Low | Unblock instructions; signed runtimes; no repacked EXE |

---

## 13. Proposed implementation stages

| Phase | Scope | Exit criteria |
|---|---|---|
| **11B — App production-readiness** | Changes §1.3(1–7): static SPA serving and fallback, `HOST` binding, lazy memory-DB import, `DATA_DIR` + relative storage resolution, local header profile, self-hosted fonts (dependency or vendored files: **REQUIRES USER APPROVAL**), optional disable-registration flag | Full suite, lint and build green; app runs with `NODE_ENV=production` against a real `mongod` with only prod deps installed; UI fully works with the network disabled |
| **11C — Launcher** | `launcher.mjs` (start/stop/status), first-run secrets, admin setup, Mongo auth (if approved), port checks, PID/state handling, logs, `.bat` wrappers | Automated launcher tests (port busy, stale state, crash recovery, never kills foreign PIDs); manual run on the dev machine |
| **11D — Packaging build** | Reproducible staging build: allowlist copy, `npm ci --omit=dev`, client build, verified runtime fetch (SHA-256 + signature), denylist and secret scan gate, licenses generation, ZIP + manifest | Build fails on any denylisted file or secret; ZIP size within estimate; manifest hashes recorded |
| **11E — Backup / restore / upgrade** | `BACKUP.bat`, `RESTORE.bat`, version-change pre-upgrade backup, retention | Round-trip restore test; upgrade from N to N+1 preserves all data |
| **11F — Clean-machine verification & docs** | Windows 11 and Windows 10 22H2 VMs, standard user, offline, VC++ absent, spaces/non-ASCII paths, Defender on; README-FIRST, supervisor guide | All Phase 10 browser workflows pass from the ZIP on both VMs; no admin prompt; no firewall prompt; no network calls |

---

## 14. Go / No-Go

**CONDITIONAL GO.**

Proceed to Phase 11B only when these decisions are approved:

1. **REQUIRES USER APPROVAL:** bundle unmodified MongoDB Community `mongod.exe` under SSPL §6 with the notices and a 3-year written source offer (or choose alternative B or C from §4.3).
2. **REQUIRES USER APPROVAL:** MongoDB **8.0.x** (driver-supported) as the packaged version.
3. **REQUIRES USER APPROVAL:** Windows 11 officially supported; Windows 10 22H2 "best effort / unsupported by MongoDB" (or Windows 11 only).
4. **REQUIRES USER APPROVAL:** VC++ runtime strategy: app-local DLLs under a VS license, or a prerequisite installer that needs admin, or detect-and-instruct.
5. **REQUIRES USER APPROVAL:** data location `%LOCALAPPDATA%\SmartMeterPlatform` (or in-folder `data\`).
6. **REQUIRES USER APPROVAL:** first-run console admin setup; self-registration disabled in packaged mode.
7. **REQUIRES USER APPROVAL:** MongoDB `--auth` with a generated app user.
8. **REQUIRES USER APPROVAL:** self-host fonts and icons, either through new npm font packages (dependency change) or vendored font files with licenses.
9. **REQUIRES USER APPROVAL:** the license terms under which the project code itself is given to the supervisor.

**NO-GO** for an "offline, no-install, Windows 10 and 11, fully supported" promise as literally stated. MongoDB does not support Windows 10 for 8.0, and the VC++ runtime cannot be assumed present.

---

### Sources

- Node.js release schedule: https://github.com/nodejs/Release/blob/main/schedule.json
- Node.js releases index: https://nodejs.org/dist/index.json
- Node.js v26.13.1 checksums: https://nodejs.org/dist/v26.13.1/SHASUMS256.txt
- Node.js supported platforms (v26.13.1): https://github.com/nodejs/node/blob/v26.13.1/BUILDING.md
- Node.js license: https://github.com/nodejs/node/blob/v26.13.1/LICENSE
- MongoDB downloads metadata: https://downloads.mongodb.org/full.json
- MongoDB Community download page: https://www.mongodb.com/try/download/community
- MongoDB SSPL: https://www.mongodb.com/licensing/server-side-public-license (text also verified from the `LICENSE-Community.txt` shipped with MongoDB 8.3.7)
- MongoDB 8.0 Windows platforms: https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-windows/
- MongoDB 7.0 Windows platforms: https://www.mongodb.com/docs/v7.0/tutorial/install-mongodb-on-windows/
- Microsoft, redistributing Visual C++ files: https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files
- Inter OFL: https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt
- JetBrains Mono OFL: https://github.com/google/fonts/blob/main/ofl/jetbrainsmono/OFL.txt
- Material Design Icons license: https://github.com/google/material-design-icons/blob/master/LICENSE

*Licensing statements summarize the cited license texts and are not legal advice.*

---

## Phase 11B — Implementation record (2026-11-20)

Approved target: **Windows 11 x64 only**, Node 26.13.1, MongoDB 8.0.x on port 27917, data under `%LOCALAPPDATA%\SmartMeterPlatform`, MongoDB auth on, `127.0.0.1` only, registration off, Python off.

This phase changes the application only. No launcher, `.bat` file, bundled runtime, VC++ DLL or ZIP was created. No database or user data was migrated, and no existing upload, report or database was touched.

### 11B.1 What changed

| Area | Change | Files |
|---|---|---|
| Production DB startup | `mongodb-memory-server` is loaded with a dynamic `import()` inside `startInMemoryDatabase()` only. Production never resolves it. There is no fallback to memory: an unreachable database exits with code 1 after the bounded retries | `server/src/config/db.js` |
| Packaged mode | `PACKAGED_MODE=true` turns on packaged validation in `validateEnv()`: `NODE_ENV=production` required; `HOST` must be unset or `127.0.0.1`; `MONGODB_URI` must point at `127.0.0.1`/`localhost`; `ADMIN_SEED_ENABLED` is rejected (no admin password in env); `DATA_DIR` or `LOCALAPPDATA` required; the built frontend must exist. New env fields: `packaged`, `host`, `registrationEnabled`, `serveClient`, `clientDistDir` | `server/src/config/env.js` |
| Loopback binding | `startHttpServer(app, { port, host })` binds to `host` when given (always `127.0.0.1` when packaged). Development keeps the previous all-interfaces default unless `HOST` is set. A busy port now rejects clearly (`EADDRINUSE`) | `server/src/httpServer.js`, `server/src/server.js` |
| `.env` loading | `dotenv` is skipped when `PACKAGED_MODE=true`, so a stray `.env` in the working directory cannot change a packaged install | `server/src/server.js` |
| Built frontend | `createClientRoutes(clientDistDir)` serves only the build folder (`dotfiles` ignored, no directory index). GET/HEAD browser navigations without a file extension get `index.html` with `Cache-Control: no-cache` (SPA deep links). `/api/*`, `/health`, dot-paths, missing assets and non-GET requests fall through to the JSON 404. Enabled when packaged or `SERVE_CLIENT=true`; the Vite dev workflow is unchanged | `server/src/routes/clientRoutes.js`, `server/src/app.js` |
| Offline fonts | Google Fonts links removed from `index.html`. The exact woff2 files that Google served for the previous request were copied into `client/src/assets/fonts/files/`: Inter ×7 subsets, JetBrains Mono ×6, Material Symbols Outlined ×1 (3.8 MB), 4.4 MB in total. `fonts.css` keeps Google's declarations (including the `.material-symbols-outlined` ligature class) with local URLs, and is imported from `main.jsx`. License texts are in `client/src/assets/fonts/LICENSES/` (Inter OFL 1.1, JetBrains Mono OFL 1.1, Material Symbols Apache-2.0). No npm dependency was added | `client/index.html`, `client/src/main.jsx`, `client/src/assets/fonts/**` |
| Storage root | New `config/storagePaths.js`: `getStorageRoot` (`DATA_DIR`, else `%LOCALAPPDATA%\SmartMeterPlatform` when packaged, else `null` = development), `getStorageLayout` (config, mongodb, uploads, derived datasets, reports, logs, backups, run), and the upload/derived/report directory getters. The existing service getters delegate to it. `DERIVED_DATASET_DIR`/`REPORT_ARTIFACT_DIR` overrides still win. Development paths are unchanged | `server/src/config/storagePaths.js`, `uploadService.js`, `derivedDatasetService.js`, `reportArtifactStorageService.js` |
| Moved data folders | `resolveDatasetFilePath(storagePath)` uses the stored absolute path if the file is there; otherwise it looks up the same **base name** in the current upload and derived directories (it cannot escape them). Used where files are read: `ensureParsedDataset` and analytics materialisation. Stored records are **not** rewritten | `storagePaths.js`, `datasetPreviewService.js`, `analyticsEngineService.js` |
| Python | `applyPackagedRuntimeDefaults(env)` forces `SMART_METER_PYTHON=off` in packaged mode, so no interpreter on PATH is probed or run. XLSX exports still use the JavaScript workbook | `server/src/config/env.js` |
| Headers | Packaged profile: CSP drops `upgrade-insecure-requests` and sets `font-src 'self' data:` (Vite inlines one 1.6 KB font subset). HSTS is off over loopback HTTP. All other Helmet defaults stay on (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'self'`, X-Frame-Options DENY, nosniff, no-referrer). Non-packaged production headers are unchanged | `server/src/middleware/securityHeaders.js` |
| Registration | `POST /api/auth/register` returns `403 REGISTRATION_DISABLED` when `registrationEnabled === false`. New public `GET /api/auth/options` returns `{ registrationEnabled }`. Login hides "Create an account" ("Need an account? Ask your administrator."), and `/register` explains instead of showing the form | `authController.js`, `authRoutes.js`, `client/src/services/authService.js`, `client/src/hooks/useRegistrationEnabled.js`, `LoginPage.jsx`, `RegisterPage.jsx` |
| First-run config | `loadOrCreateRuntimeSecrets(configDir)` creates `secrets.json` once (exclusive create), holding a 64-character JWT secret and a 43-character MongoDB app password. A damaged file is an error and is **never** regenerated. `buildLocalMongoUri()` builds the URI for `127.0.0.1:27917/smart_meter_platform?authSource=admin` with encoded credentials. `buildPackagedServerEnv()` is the exact environment the launcher will start the server with | `server/src/config/packagedRuntime.js` |
| Admin bootstrap | `node server/src/scripts/bootstrapAdmin.js` (with `MONGODB_URI` set) runs an interactive first-run setup: name, email, and the password twice with **no echo** (raw-mode reader, no asterisks; Ctrl+C cancels). Password rules: ≥12 characters, ≤72 bytes, no leading or trailing space. The password is stored only as a bcrypt hash through the normal user service, audited as `ADMIN_BOOTSTRAPPED`, and never logged. If any ADMIN exists it changes nothing and exits. It refuses to run without an interactive console | `server/src/scripts/bootstrapAdmin.js` |

### 11B.2 Configuration variables

| Variable | Packaged value (set by the launcher) | Development default |
|---|---|---|
| `PACKAGED_MODE` | `true` | unset |
| `NODE_ENV` | `production` | `development` |
| `HOST` | `127.0.0.1` (anything else is rejected) | unset = all interfaces |
| `PORT` / `CLIENT_URL` | launcher port, `http://127.0.0.1:<port>` | `.env` |
| `MONGODB_URI` | `buildLocalMongoUri()` (loopback with credentials) | `.env` |
| `JWT_SECRET` | from `secrets.json` | `.env` |
| `DATA_DIR` | `%LOCALAPPDATA%\SmartMeterPlatform` (optional; this is also the default) | unset = working-directory paths |
| `CLIENT_DIST_DIR` | optional; default `<app>/client/dist` resolved from the server's own location | unset |
| `SERVE_CLIENT` | implied by `PACKAGED_MODE` | unset (Vite serves the client) |
| `SMART_METER_PYTHON` | forced `off` | unset = probe PATH |
| `MAIL_ENABLED` | `false` | `.env` |

### 11B.3 Storage layout (packaged)

```
%LOCALAPPDATA%\SmartMeterPlatform\
  config\secrets.json    data\mongodb\    data\uploads\    data\uploads\generated-datasets\
  data\reports\          logs\            backups\         run\
```

The app creates `data\uploads` and `data\reports` on demand. The launcher (11C) creates the rest and sets user-only ACLs. Uploaded file names stay randomised. API responses never contain file paths; the relocation test asserts this.

### 11B.4 Verification

| Check | Result |
|---|---|
| Full suite | **49 files, 629 tests, all passed** (final run). An earlier parallel run had one 5-second timeout in the secret-scanner test, which passes on its own |
| Lint | After the npm restore (§11B.8): `npm run lint --workspace client`, `--workspace server` and `npm run lint` all exit 0 |
| New tests | `server/src/packagedMode.test.js` (36: production import without the dev package, explicit memory mode, unreachable-DB failure without fallback, packaged validation ×7, loopback binding, `EADDRINUSE`, SPA deep links ×7, static safety, API 404, dev no-serve, packaged and production headers, storage root and overrides, relocation lookup, secrets, URI redaction, registration off, admin bootstrap ×3, hidden prompt ×2, folder relocation end-to-end); `server/src/services/reporting/reportExportPythonOff.test.js` (2); `client/src/test/offlineFonts.test.js` (4); `client/src/test/registrationDisabled.test.jsx` (3) |
| Build | pass (13 woff2 files emitted plus 1 inlined; no Google references in `dist`) |
| `npm run check:secrets` | no findings |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Live packaged smoke test | Real `mongod` (dev machine's 8.3.7 binary, scratch dbpath, `127.0.0.1:27917`), server started from an unrelated working directory with a resolve hook that throws on `mongodb-memory-server`. Results: listening on `127.0.0.1:5050` only (LAN IP refused); `/login`, `/dashboard`, `/reports`, `/audit-logs` returned HTML; `/api/nope`, `/.env`, `/assets/nope.js` returned JSON 404; CSP without `upgrade-insecure-requests` and no HSTS; registration 403; upload written to `DATA_DIR\data\uploads` with the working directory left empty; XLSX export valid |
| Offline browser | Every non-`127.0.0.1` request blocked: **0 external requests attempted**, 0 failed requests, 0 console errors. Inter and Material Symbols loaded (`document.fonts.check`). Icons render as glyphs (for example `notifications`: 18 px wide at 18 px font size) |
| Unreachable DB | Packaged start against a closed port: exit code 1 after about 35 s of bounded retries, no listener, no memory fallback, dev package never resolved |

### 11B.5 Data migration risk

None applied. Existing `Dataset.storagePath` values (absolute) are left as they are. If a stored path no longer exists, the file is found again by base name in the configured directories. Existing development data stays in the working-directory paths because development has no storage root. Moving development data into `%LOCALAPPDATA%` would be a separate, explicit copy step and was **not** done.

### 11B.6 Remaining launcher work (Phase 11C)

1. Create `%LOCALAPPDATA%\SmartMeterPlatform\…` and restrict `config\`, `data\` and `backups\` to the current user (`icacls`).
2. Run `loadOrCreateRuntimeSecrets(config)`.
3. Start the bundled `mongod --bind_ip 127.0.0.1 --port 27917 --auth --dbpath …\data\mongodb …`. On first run, use the localhost exception to create a MongoDB admin and the `smart_meter_app` user (`readWrite` on `smart_meter_platform`, `clusterManager` for shutdown).
4. When no ADMIN exists, run `bootstrapAdmin.js` in the launcher console.
5. Start the server with `buildPackagedServerEnv()` (environment variables, never command-line arguments), wait for `/health`, then open `http://127.0.0.1:<port>`.
6. Stop: graceful server shutdown, then send MongoDB `shutdown` **without waiting for a reply** (the connection drops, as observed in the smoke test), then wait for the `mongod` process to exit.
7. Port checks, PID/state tracking, logs, Windows 11 version check.

### 11B.7 Licensing status

| Item | Status |
|---|---|
| Inter, JetBrains Mono (OFL 1.1), Material Symbols (Apache-2.0) | Bundled in source with their license texts. Redistribution is permitted with notices |
| MongoDB 8.0.x (SSPL) | **Not bundled.** The SSPL §6 compliance package (notices plus written source offer) must exist before any redistribution (Phase 11D) |
| VC++ runtime DLLs | **Not bundled.** Redistribution rights (a Visual Studio license holder) must be confirmed first |
| Project code distribution terms | Separate release decision (open) |

### 11B.8 Environment change observed during this phase

At 2026-11-20 11:40, a `pnpm install` that was not part of this phase rewrote `node_modules` into pnpm's isolated layout and updated `pnpm-lock.yaml`. Under that layout `npm run lint --workspace server` fails with `Cannot find package '@eslint/js'`, because `@eslint/js` is declared only in `client/package.json` and npm hoisting had been hiding the gap. Nothing was reinstalled or changed here. The fix is your choice: reinstall with npm (`npm install`), or add `@eslint/js` to `server/package.json` devDependencies (a dependency change that needs approval).

**Resolution (Phase 11B closure, 2026-11-20).** npm is the authoritative package manager:

- commit `945b5a5` ("Project uses npm workspaces; tracking a second lockfile invites resolution drift");
- `.gitignore` ignores `pnpm-lock.yaml`;
- only `package-lock.json` is tracked;
- the root `package.json` declares `workspaces`;
- CLAUDE.md says to use npm workspaces.

`package-lock.json` matched all three manifests' `dependencies`/`devDependencies`. Dependencies were restored with `npm ci` (npm 12.0.1, Node 26.4.0), which installs exactly from the lockfile. The lockfile and all `package.json` files are byte-identical before and after (SHA-256 checked). No dependency was added, removed or upgraded.

npm 12 blocks install scripts by default; three were skipped:

- `bcrypt`: its `node-gyp-build` install script only compiles when no prebuild exists, and the `win32-x64` N-API prebuild loads and hashes correctly.
- `esbuild`: its `postinstall` only validates; the `@esbuild/win32-x64` binary is present and transforms correctly.
- `mongodb-memory-server` (dev only): its `postinstall` pre-downloads `mongod`; tests start it without the script.

None is needed.

After the reinstall, every command passed:

| Command | Result |
|---|---|
| `npm run lint --workspace client` | exit 0 |
| `npm run lint --workspace server` | exit 0 |
| `npm run lint` | exit 0 |
| `npm test` | exit 0, 49 files / 629 tests |
| `npm run build` | exit 0 |
| `npm run check:secrets` | exit 0, no findings |
| `npm audit --omit=dev` | exit 0, 0 vulnerabilities |

The untracked `pnpm-workspace.yaml` (created 2026-11-20 11:39 by the stray pnpm run) and the ignored `pnpm-lock.yaml` were left in place under the "preserve untracked files" rule. npm ignores both. Delete them to remove any remaining invitation to use pnpm.

The server's `eslint.config.js` imports `@eslint/js`, which `server/package.json` does not declare; it resolves through npm workspace hoisting from `client`. That is valid under npm. Declaring it in the server workspace would make the server lint self-contained (a lockfile change, deferred).

---

## Phases 11C–11E — Implementation record (2026-11-20)

The launcher described in §6 and §11B.6 is implemented in `portable/`. Full evidence, test counts and the requirement checklist are in `docs/PHASE-11C-11E-COMPLETION-REPORT.md`. This section records where the implementation differs from the earlier plan.

### Decisions that supersede earlier sections

| Topic | Earlier plan | Implemented | Reason |
|---|---|---|---|
| Application port | 5050 (§4.5) | **5000**, configurable in `config\settings.json` | Phase 11C requirement |
| WiredTiger cache | 0.5 GB (§4.5) | **0.25 GB** | Predictable memory on small laptops; the dataset sizes in scope fit easily |
| Data layout | `config\`, `data\mongodb`, `data\uploads`, … (§5) | `%LOCALAPPDATA%\SmartMeterPlatform\{database, uploads, reports, backups, logs, secrets, config, temp, run, recovery}` (`getStorageLayout`) | Phase 11D requirement; one folder per kind of data, so backups and ACLs are simple |
| Database shutdown privilege | `clusterManager` on the app user (§11B.6) | Separate maintenance account `smart_meter_admin` (`root`), created first through the localhost exception. The app user `smart_meter_app` has only `readWrite` on `smart_meter_platform` | Least privilege: the web server's account cannot shut down or administer the database |
| Secrets file | `jwtSecret`, `mongoAppPassword` | adds `mongoAdminPassword`; all three required | Needed for the maintenance account. A file without it is treated as damaged (never regenerated) |
| Launcher technology | — | `.bat` entry points verify `node.exe` with `certutil` SHA-256, then run `scripts\*.mjs` on the bundled Node.js | No PowerShell execution-policy dependency; the bundled runtime is checked before any JavaScript runs |
| STOP channel | — | Loopback-only control port with a random 256-bit token stored in `run\state.json` (user-only ACL); fallback to identity-verified termination | STOP never kills by image name |
| Backups | §8 | Cold backups only: the database is shut down cleanly (or recovered and shut down) before copying; per-file SHA-256 manifest; verify before reporting success | A live copy of WiredTiger files is not consistent |

### Server changes made in this phase

- `server/src/config/storagePaths.js`: `getStorageLayout()` returns the new layout.
- `server/src/config/packagedRuntime.js`: `PACKAGED_APP_PORT = 5000`, `PACKAGED_MONGO_ADMIN_USER`, `mongoAdminPassword`, `buildLocalMongoUri({ username })`, `TEMP`/`TMP` pointed into the data folder.
- `server/src/server.js`: graceful shutdown on `SIGHUP`, `SIGBREAK`, an IPC `{ type: 'shutdown' }` message and IPC disconnect (launcher gone); idle keep-alive connections are closed so shutdown is prompt.

### Known behaviour

- If the launcher process itself is killed (Task Manager), Node.js on Windows ends its child processes with it (libuv job object). The database then recovers from its journal on the next start; this was tested. Closing the console window or pressing Ctrl+Break shuts everything down cleanly.
- `server/src/services/reporting/exportPresentation.js` imports `client/src/utils/dashboardPrioritizer.js` by relative path, so the staging tool copies that one client module into `app\client\src\utils\`.

### Release gates still open (unchanged)

MongoDB SSPL §6 obligations (approval and distributor contact for the written source offer), the project's own licence, code signing, the clean-machine VM test, and the Visual C++ runtime prerequisite (detected and explained; not bundled). See the completion report.
