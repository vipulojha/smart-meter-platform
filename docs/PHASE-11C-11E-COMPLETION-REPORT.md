# Phases 11C, 11D and 11E — Completion Report

Date: 2026-11-20 · Machine: Windows 11 Home build 26300, x64 · Base commit: `24d95b1` (working tree with pre-existing changes preserved; nothing committed)

**Final decision: CONDITIONALLY READY FOR PHASE 11F.** The launcher, storage, database security, backup/restore and compatibility infrastructure are implemented and were exercised end to end on this machine with the real bundled Node.js 26.13.1 and MongoDB 8.0.38. Phase 11F cannot produce a distributable package until the external gates in §17, §19 and §21 are cleared: MongoDB SSPL approval, the project's own licence, a clean-machine VM run, and (recommended) code signing.

---

## 1. Executive summary

- A portable application folder is defined and assembled by a staging tool. The tool produces a test layout only; no ZIP is created. The folder contains `START-HERE.bat`, `STOP.bat`, `BACKUP.bat`, `RESTORE.bat`, `DIAGNOSTICS.bat`, the bundled `node.exe` and `mongod.exe`, the server with production dependencies, the built client, the launcher scripts, docs and licences.
- Data lives in `%LOCALAPPDATA%\SmartMeterPlatform`, restricted to the current user and SYSTEM, and never in the application folder. Ran successfully from a read-only application folder whose path contained spaces and non-ASCII characters.
- MongoDB always runs with `--auth`, bound to `127.0.0.1:27917`. A maintenance account (`root`) and a least-privilege application account (`readWrite` on one database) are created on first run. Their credentials exist only in the private secrets file and in process environments, never in command lines or logs. This was verified against live process command lines.
- Processes are tracked by PID + executable path + creation time + command fragment. Nothing is ever killed by image name. A live unrelated process (`explorer.exe`) named in a forged state file was left untouched.
- Backups are cold and checksummed. Restore stages, verifies, keeps the previous data in `recovery\`, proves the restored data by starting it, and rolls back automatically. All of this was demonstrated, including a deliberately mismatched backup.
- Test counts: **696/696** (659 baseline + 37 new launcher unit tests). Lint, build, secret scan, `npm audit --omit=dev` (0 vulnerabilities) and `npm ls --all` all pass. The lockfile and all manifests are byte-identical to the baseline.
- Defects found and fixed during integration (see §20): a server source file imported from the client tree, a missing `seedAdmin.js` import target, non-ASCII paths mangled by PowerShell output encoding, a STOP-during-startup lock race, and an unfriendly raw `EPERM` on restricted folders.

## 2. Launcher architecture

```text
START-HERE.bat ─┐
STOP.bat       ─┤  scripts\run.cmd: certutil SHA-256 of runtime\node\node.exe
BACKUP.bat     ─┼─ must equal runtime\node\node.exe.sha256, then runs
RESTORE.bat    ─┤  runtime\node\node.exe scripts\<command>.mjs
DIAGNOSTICS.bat┘

scripts\
  context.mjs              paths from the script location + %LOCALAPPDATA% (never cwd), errors/exit codes, settings, logging
  windowsCompatibility.mjs Windows 11 x64 detection, VC++ runtime detection, install-location warnings
  integrity.mjs            SHA-256 + PE x64 check of node.exe/mongod.exe, launcher must run on the bundled node, mongod --version
  processManager.mjs       process identity, verified termination, state file, single-instance lock
  ports.mjs                free-port check, Get-NetTCPConnection listener/loopback verification
  mongoManager.mjs         mongod arguments, readiness, user creation/repair, authenticated shutdown
  firstRun.mjs             data folders + ACL, secrets, data-version metadata, admin existence, admin bootstrap
  healthCheck.mjs          backend environment allow-list, start, /health wait, IPC graceful stop
  launcher.mjs             start orchestration, supervision, control channel, crash handling
  stop.mjs  backup.mjs  restore.mjs  diagnostics.mjs
```

`mongod.exe` and the backend (`node.exe app\server\src\server.js`) are child processes attached to the launcher's console. The backend has an IPC channel. The launcher listens on an ephemeral `127.0.0.1` control port protected by a random 256-bit token (stored in `run\state.json`) for STOP.

## 3. Created and modified files

Created (repository):

| Path | Purpose |
|---|---|
| `portable/START-HERE.bat`, `STOP.bat`, `BACKUP.bat`, `RESTORE.bat`, `DIAGNOSTICS.bat` | Supervisor entry points (CRLF) |
| `portable/scripts/run.cmd` | Verifies `node.exe` SHA-256 with `certutil`, then runs a script |
| `portable/scripts/{context,windowsCompatibility,integrity,processManager,ports,mongoManager,firstRun,healthCheck,launcher,stop,backup,restore,diagnostics}.mjs` | Launcher implementation |
| `portable/scripts/{system,processes,data}.test.mjs` | 37 unit tests |
| `portable/tools/stage-portable.mjs` | Dev-only staging of a TEST folder (no ZIP) |
| `portable/config/runtime-sources.json` | Approved archive URLs and SHA-256 (Node.js 26.13.1, MongoDB 8.0.38, source tag r8.0.38) |
| `portable/README-FIRST.txt`, `CHANGELOG.txt`, `VERSION.txt` | Package root text files |
| `portable/licenses/README.txt`, `MONGODB-SOURCE-OFFER.txt`, `pdfkit-afm.txt` | Notices. The npm licence inventories and font licences are generated or copied at staging |
| `docs/PORTABLE-INSTALLATION.md`, `PORTABLE-USER-GUIDE.md`, `PORTABLE-BACKUP-RESTORE.md`, `PORTABLE-TROUBLESHOOTING.md` | Supervisor documentation (also staged into `docs\`) |
| `docs/PHASE-11C-11E-COMPLETION-REPORT.md` | This report |

Modified:

| Path | Change |
|---|---|
| `server/src/config/storagePaths.js` | New data layout (database, uploads, reports, backups, logs, secrets, config, temp, run, recovery) |
| `server/src/config/packagedRuntime.js` | App port 5000, maintenance admin user and password, `buildLocalMongoUri({ username })`, TEMP/TMP inside the data folder |
| `server/src/server.js` | Shutdown on SIGHUP/SIGBREAK, IPC shutdown message and IPC disconnect; closes idle connections |
| `server/src/packagedMode.test.js` | Layout expectations updated |
| `vitest.config.js` | Adds `portable/**/*.test.mjs` |
| `docs/PHASE-11A-PACKAGING-ARCHITECTURE.md` | Phase 11C–11E implementation record and superseded decisions |

Not changed: `package.json` files, `package-lock.json`, `bootstrapAdmin.js`, client code, any existing test assertion.

## 4. Startup lifecycle

1. `run.cmd` verifies `node.exe` against its SHA-256 (exit 11 on mismatch or missing).
2. Windows 11 x64 check from NT build ≥ 22000 and machine architecture (exit 10).
3. Install-location warnings (OneDrive, Program Files, path > 120 characters).
4. Runtime verification: required app files; `node.exe` and `mongod.exe` SHA-256 and PE x64; the launcher must be running on the bundled `node.exe` at the manifest version (exit 11).
5. Data folders are created. The root is ACL-restricted to the current user and SYSTEM when created. Every folder gets a write probe (exit 12).
6. The launcher records its own identity and takes the exclusive single-instance lock. If another live launcher holds it, the browser is opened and the launcher exits 0.
7. Secrets are loaded or created once (exclusive create). A damaged file stops startup (exit 13).
8. Recovery of a crashed previous session: only recorded processes whose identity still matches are stopped.
9. Data-version check. Data from a newer format is refused (exit 30). An application-version change triggers a verified pre-update backup.
10. VC++ runtime DLL check (exit 15). `mongod --version` must equal the manifest version.
11. Ports 27917 and 5000 must be free; the owning program is named on conflict (exit 14).
12. `mongod` starts with `--auth --bind_ip 127.0.0.1`, readiness is checked by ping, then its identity is recorded.
13. Database users are created or verified. A partial setup is completed, a drifted app password is realigned, and foreign credentials stop startup (exit 17).
14. Listener check: port 27917 is open only on 127.0.0.1 and only by our mongod.
15. If no ADMIN exists, `bootstrapAdmin.js` runs in this console (hidden password). Without a console, startup stops with exit 18.
16. The backend starts with an allow-listed environment (secrets in env only, `NODE_OPTIONS` dropped); the launcher waits for `/health` = ok with the database available, then records identity and checks port 5000 is loopback-only.
17. The data version is recorded, `run\state.json` is written (identities, ports, control token), and the browser is opened at `http://127.0.0.1:5000/`.

Measured: first start with database creation ≈ 13 s; warm start 7–8 s.

## 5. Shutdown lifecycle

- **STOP.bat** → authenticated `POST /stop` to the launcher's control port → backend IPC `shutdown` (drains requests, closes DB) → authenticated MongoDB `shutdown` command (connection drop = sent; bounded 10 s) → wait for the mongod process to exit (60 s) → clean `mongod.lock` (0 bytes) confirmed → state removed, lock released. Measured ≈ 4 s.
- **Launcher not reachable** → STOP terminates the recorded backend only after identity re-verification, shuts mongod down via the database command, terminates the launcher record, and re-checks.
- **STOP during startup** → refused with "still starting" (exit 22). The lock is never removed by STOP.
- **Console Ctrl+Break / close** → launcher `SIGBREAK`/`SIGHUP` handler runs the same sequence; mongod also handles the console event itself ("consoleTerminate … mongod shutdown complete" observed).
- **Forced fallback** → only after the graceful timeout, only the exact recorded process, re-verified immediately before `process.kill`.

## 6. Process management safeguards

- Identity = PID + executable path (case-insensitive) + creation time (exact, from `Win32_Process`) + command fragment (`launcher.mjs`, `server.js`, or the database path).
- No `taskkill /IM`, no name-based matching anywhere. `terminateVerified` re-queries immediately before terminating.
- The lock file is created with `wx`. A stale lock is replaced only when its holder's identity is no longer alive, never based on age.
- PowerShell output is forced to UTF-8 so non-ASCII paths compare correctly. This was a defect found by the non-ASCII path test.
- Tests: PID reuse (different creation time), different executable, different command line, missing process, live holder, stale holder (unit). A forged state file and lock naming live `explorer.exe` with a wrong start time: STOP and START both left `explorer.exe` running (integration).

## 7. MongoDB initialization and authentication

- Version: MongoDB Community 8.0.38 (`mongodb-windows-x86_64-8.0.38.zip`, SHA-256 `85147ae3…3d3de`, verified). Only `mongod.exe` and its licence files are staged; the `.pdb` symbols are left out. Driver `mongodb@6.20` supports server ≤ 8.2.
- Arguments: `--dbpath <data>\database --port 27917 --bind_ip 127.0.0.1 --auth --logpath <data>\logs\mongod.log --logappend --wiredTigerCacheSizeGB 0.25 --setParameter diagnosticDataCollectionEnabled=false`. No credentials appear on any command line; this was checked against live `Win32_Process.CommandLine` (only the non-secret `version: 1` field matched, by digit).
- First run: the localhost exception creates `smart_meter_admin` (`root`). Then `smart_meter_app` is created with `readWrite` on `smart_meter_platform` only.
- Verified: fresh init, re-run with existing users, app user dropped (re-created), app password drifted (realigned with warning), foreign secrets ("saved credentials do not match", exit 17, nothing changed), unclean shutdown recovery (mongod killed → `mongod.lock` 6 bytes → next start recovered, data intact), listeners only on `127.0.0.1`.

## 8. Persistent storage design

`%LOCALAPPDATA%\SmartMeterPlatform\` → `database`, `uploads` (incl. `generated-datasets`), `reports`, `backups`, `logs`, `secrets`, `config` (`settings.json`, `data-version.json`), `temp`, `run` (`state.json`, `launcher.lock`), `recovery`.

- ACL check: `icacls` shows only `NT AUTHORITY\SYSTEM` and the current user, with inheritance removed. Diagnostics reports "Access limited to this user: yes".
- The app folder was fully read-only (4,340 files): the application ran, and zero files in it were modified.
- Data-root relocation: a backup was restored into a different, empty data root. Uploads, users, grants and audit logs were all present, and file-backed operations worked (analytics 200, PDF, XLSX) through the base-name fallback.
- Persistence across restart was verified for uploads, users, grants and audit logs.

## 9. Backup and restore verification

| Scenario | Result |
|---|---|
| BACKUP.bat while running | App stopped first, 75 files / 206 MB copied, SHA-256 manifest written and re-verified, exit 0 |
| Manifest | `appVersion`, `dataFormatVersion`, `databaseVersion` 8.0.38, `createdAt`, per-file size + SHA-256, `consistency: cold` |
| Unique names | `smp-backup-<yyyyMMdd-HHmmss>[-label][-n]`; partial work kept as `.partial`, never presented as a good backup |
| Restore | Uploads went from 2 back to 1, as in the backup. Previous data moved to `recovery\pre-restore-…`. Restored data proved by a real mongod + backend start |
| Tampered backup (one upload changed) | Refused before any change ("size differs"), exit 24, recovery folder untouched |
| Backup with foreign keys (manifest re-hashed) | Restored data failed the auth check; automatic rollback; previous keys byte-identical afterwards; failed copy kept in `recovery\failed-restore-…`; exit 24 |
| Restore onto an empty data root ("new computer") | Exit 0; all records present afterwards |
| Pre-update backup | Starting a copy with `appVersion` 1.0.1 created `…-pre-update-1.0.0`; `data-version.json` records `createdWithAppVersion 1.0.0`, `lastRunAppVersion 1.0.1` |
| Unclean database before backup | Handled by `ensureDatabaseClosed` (start, journal recovery, clean shutdown) — code path implemented; exercised implicitly only (see §21) |

Backups include `secrets`, so a backup is as sensitive as the data. The guides say so.

## 10. First-run administrator setup

- `bootstrapAdmin.js` (unchanged from 11B) is run by the launcher in the same console with `stdio: inherit`. The launcher never sees the password. It prompts for name, e-mail, a hidden password (≥ 12 characters, ≤ 72 bytes) and confirmation. The password is hashed with bcrypt by the user service. If an administrator already exists, nothing changes.
- Packaged mode rejects `ADMIN_SEED`; self-registration is off (`/api/auth/options` → `registrationEnabled: false`, verified live).
- Tested: first launch without a console stops at exit 18 with nothing partial left behind; administrator created through the real `bootstrapAdministrator()` with scripted answers; second attempt reports "already exists. Nothing was changed."; restart does not prompt again.
- Not tested: typing into a real interactive console. There is no pseudo-terminal in this environment (see §21).

## 11. Windows 11 compatibility results

| Check | Result |
|---|---|
| Windows 11 x64 detection | Build 26300 AMD64 accepted; build 19045 (Windows 10), ARM64 and x64-on-ARM64 emulation, and non-Windows rejected (unit) |
| Spaces + non-ASCII install path (`Relocated Ünïcødé 測試`) | Pass after the UTF-8 fix |
| Long path (135–150 characters) | Runs; warning shown |
| Read-only application folder | Pass |
| Restricted data permissions (write denied on `uploads`) | Clear error, exit 12, nothing started |
| OneDrive / Program Files location | Warning logic unit-tested; not run from a real OneDrive folder |
| Desktop | Not run literally (would write to the user's real Desktop). An equivalent user-profile path was exercised |
| Non-ASCII Windows user name | Not available on this machine |
| VC++ runtime | Detection, guidance text and exit-code mapping unit-tested; present on this machine, so the "missing" path was not run for real |
| Defender | Real-time protection on; `MpCmdRun -Scan -ScanType 3` of the staged folder: no threats |
| Signatures | `node.exe` valid (OpenJS Foundation). `mongod.exe` NotSigned (as shipped by MongoDB). `.bat`/`.mjs` unsigned |

**Windows 10 is not supported and is not claimed.**

## 12. Offline operation results

Microsoft Edge was driven by Playwright with **every request to a host other than 127.0.0.1 aborted and recorded**:

- external requests attempted: **0**; failed local requests: 0; console errors: 0
- fonts loaded locally: Inter, JetBrains Mono, Material Symbols Outlined
- login succeeded and the dashboard rendered with the synthetic dataset (screenshot captured in the session scratchpad)

API checks on the same instance: upload 201, analytics workspace 200, profile PDF 200 (`%PDF`), dashboard XLSX 200 (`PK`), notifications 200, user creation 201, grant creation 201. CSP: `default-src 'self'`, `connect-src 'self' http://127.0.0.1:5000`, no `upgrade-insecure-requests`, no HSTS.

The machine itself was not disconnected from the network. Isolation was enforced at the browser level, and the server binds only to loopback.

## 13. Runtime integrity verification

- `.bat` layer: `certutil -hashfile node.exe SHA256` must equal `runtime\node\node.exe.sha256` before any JavaScript runs.
- Launcher layer: `config\runtime-manifest.json` (generated at staging from the staged files): SHA-256 + PE machine type for `node.exe` and `mongod.exe`, `process.execPath` must be the bundled `node.exe`, version must be `v26.13.1`, `mongod --version` must be `8.0.38`.
- Staging layer: the archives must match `runtime-sources.json` SHA-256 before extraction.
- Tested: flipped byte in `mongod.exe` → 11; flipped byte in `node.exe` → 11 (blocked by `run.cmd`); missing `mongod.exe` → 11; missing `server.js` → 11.
- Limitation: the manifest and `.sha256` files are not signed, so they protect against corruption and accidental replacement, not against a deliberate attacker who can write to the folder. Code signing (§17) is the stronger control.

## 14. Diagnostics and recovery

DIAGNOSTICS.bat reports: Windows build/architecture/support, memory, VC++ presence, app/Node/MongoDB versions, runtime integrity, the bundled mongod's reported version, data folder location, ACL privacy, free space, folder sizes, clean-shutdown state, key-file completeness (without values), data version, backups, process states, live `/health` (database availability), port owners, and log tails. Every secret value, URL-encoded copies of them, and the password part of any MongoDB connection string are replaced with `[REDACTED]` before the report is written. Verified: 0 secret values in the report and 0 in any log file.

Recovery instructions (PORTABLE-TROUBLESHOOTING) cover: port conflict, missing/changed runtime, missing VC++, MongoDB start failure, MongoDB auth failure, backend failure, disk space, damaged configuration/keys, damaged backup, interrupted shutdown, missing uploaded files, antivirus/SmartScreen. No path resets or deletes data automatically.

## 15. Test results and exact counts

| Command | Result |
|---|---|
| `npm ci` | exit 0 (lockfile install; npm 12 install-script notice as in 11B) |
| `npm run lint --workspace client` | exit 0 |
| `npm run lint --workspace server` | exit 0 |
| `npm run lint` | exit 0 |
| `npm test` | exit 0 — **53 files, 696 tests passed** (baseline 50 / 659; +3 files / +37 tests) |
| `npm run build` | exit 0 |
| `npm run check:secrets` | exit 0, no findings (it caught credential-URI test literals during development; fixed by building them at runtime) |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `npm ls --all` | exit 0 |
| ESLint on `portable/**/*.mjs` (temporary config, recommended rules) | exit 0. Not part of `npm run lint`; see §21 |

Integration runs on the staged folder with the real Node.js 26.13.1 and MongoDB 8.0.38, against isolated data roots `scratchpad\p11c\data1..5` via the test-only `SMP_DATA_ROOT` override; the development database was never used: first launch, admin bootstrap, repeat launch, duplicate launch, STOP ×2, STOP when stopped, STOP during startup, persistence, port conflict, backend crash, mongod crash + journal recovery, launcher crash + recovery, stale/forged state with a live unrelated PID, damaged secrets, four runtime-integrity failures, backup, restore, tampered backup, rollback, new-computer restore, upgrade, relocation (spaces, non-ASCII, read-only), restricted permissions, partial init (dropped user, drifted password), Ctrl+Break console shutdown, diagnostics, offline browser.

## 16. npm dependency and lockfile status

- npm only; no pnpm files present; no dependency added, removed or upgraded.
- `package-lock.json`, root/client/server `package.json`: SHA-256 identical to the pre-phase baseline.
- Packaged production tree: 147 server packages from `npm ls --omit=dev --workspace server`. No dev packages are staged. The packaged server ran with only those (`mongodb-memory-server`, Vite, ESLint, Vitest absent).
- Single React copy: the client build and its tests pass, and the RTK/pnpm duplicate-React incident from 11B has not recurred.

## 17. Licensing blockers

| Item | Status | What exists | What remains | Blocks 11F packaging? |
|---|---|---|---|---|
| MongoDB SSPL §6 | **REQUIRES USER APPROVAL** | Licence files copied unaltered from the 8.0.38 archive; `MONGODB-SOURCE-OFFER.txt` with exact version, archive hash and source tag `r8.0.38`; 3-year written offer text; no modification; no network service | Owner approval of SSPL obligations; distributor contact in the offer (placeholder present); optional legal review | **Yes** |
| Project code licence | **REQUIRES USER APPROVAL** | `licenses\README.txt` states that no licence is granted until decided | Owner decides the supervisor's terms | **Yes** |
| npm dependency licences | IMPLEMENTED AND TESTED | `npm-server-licenses.txt` / `npm-client-licenses.txt` generated at staging with full texts | Re-generate at release from the exact lockfile | No |
| Fonts / icons | IMPLEMENTED AND TESTED | OFL 1.1 (Inter, JetBrains Mono), Apache-2.0 (Material Symbols) copied | — | No |
| PDFKit AFM (Adobe) | IMPLEMENTED AND TESTED | `pdfkit-afm.txt`; AFM headers kept intact in `node_modules` | — | No |
| Node.js | IMPLEMENTED AND TESTED | `runtime\node\LICENSE` from the official archive | — | No |

## 18. Visual C++ prerequisite status

`mongod.exe` imports `MSVCP140`, `MSVCP140_1`, `VCRUNTIME140` and `VCRUNTIME140_1`. The DLLs are **not bundled**, because redistribution rights are not confirmed. The launcher checks `System32` for all four before starting mongod. If any is missing, or mongod exits with `STATUS_DLL_NOT_FOUND`, it stops with exit 15, names the missing files, and links the official Microsoft page. Nothing is downloaded or installed. The documentation states the requirement honestly ("most Windows 11 computers already have it"; installing needs admin rights). Status: IMPLEMENTED AND TESTED (unit), real missing-DLL run BLOCKED BY EXTERNAL REQUIREMENT (needs a clean VM).

## 19. Clean-machine test evidence

**None. This item is pending.** No clean Windows 11 VM was available. The development machine has a system Node.js (v26.4.0), a system MongoDB 8.3 and Python. The integration runs prove the package uses its own runtimes (the launcher refuses any `node.exe` other than the bundled one, and the backend environment is an allow-list without `PATH`), but that is not the same as a clean machine.

Reproducible procedure for Phase 11F:

1. Create a Windows 11 x64 VM (23H2 or 24H2) from Microsoft's evaluation image. No Node.js, MongoDB, Python, Docker, Git or Visual Studio. Take a snapshot.
2. Check `where node`, `where mongod`, `where python`, `where git` → none. Check for `C:\Windows\System32\vcruntime140_1.dll` and record whether it is present.
3. Copy the staged folder (or the 11F candidate ZIP) in and extract it to `C:\SmartMeterPlatform`. Repeat later at `%USERPROFILE%\Desktop\Smart Meter Ünï`.
4. If the VC++ DLLs are absent: run `START-HERE.bat` → expect exit 15 with the official link. Install the redistributable, then continue.
5. Run START-HERE.bat → SmartScreen prompt expected → create the admin interactively, typing the password twice (hidden) → browser opens → sign in.
6. Disconnect the VM network adapter. Upload a synthetic CSV; open analytics, reports (PDF/XLSX), notifications, users; create a VIEWER and a grant.
7. STOP.bat → confirm `mongod.lock` is 0 bytes. START again → data is present.
8. Close the console window with the X button → restart → confirm a clean recovery. Sign out of Windows while running → sign in → START → confirm.
9. BACKUP.bat, then RESTORE.bat of that backup, then run DIAGNOSTICS.bat and attach the report.
10. Revert to the snapshot and repeat steps 3–9 from a OneDrive-synced folder (warning expected) and as a standard (non-admin) user.

## 20. Remaining risks

| Risk | Impact | Mitigation / note |
|---|---|---|
| Launcher killed from Task Manager | libuv's job object ends mongod abruptly; journal recovery on next start (tested, data intact). Writes in the last ~100 ms before the kill could be lost | Use STOP.bat or close the window. Detached children would avoid this but would no longer receive the console close event. Current trade-off documented |
| Window close and logoff not exercised with a real GUI | Unverified on a real desktop session | Equivalent Ctrl+Break console event tested; mongod's own console handler confirmed. Clean-VM steps 8 cover it |
| Integrity files not signed | Protects against corruption, not a determined local attacker | Code signing in 11F |
| SmartScreen / unsigned scripts | Supervisor sees an "unknown publisher" warning | Authenticode-sign the bat/cmd launchers or a small signed EXE stub; EV or OV certificate; submit to Microsoft for reputation |
| Backup size | ~200 MB minimum (WiredTiger journal pre-allocation) | Documented; old backups deleted by the user only |
| Only one administrator who forgets the password | Locked out of administration | Documented: create a second admin; restore a backup |
| `server` → `client/src/utils` import | Packaging must keep copying that module | Staging tool copies it; a later refactor could move it to a shared folder |
| `npm run lint` does not cover `portable/` | Lint drift | Run ad hoc today; adding it to a workspace lint config is a small follow-up |
| Restore across database minor versions | Refused by design (8.0 ↔ 8.0 only) | Upgrades past 8.0 need a tested FCV upgrade path |

## 21. Incomplete requirements

| Requirement | Status | Reason | Done so far | Remaining / who | Blocks 11F? |
|---|---|---|---|---|---|
| Clean-machine validation | BLOCKED BY EXTERNAL REQUIREMENT | No clean VM | Procedure in §19 | Run on a VM (you or a tester) | **Yes** |
| Interactive admin prompt typed in a real console | IMPLEMENTED BUT NOT TESTED | No TTY or pseudo-terminal available to automation | Logic tested through `bootstrapAdministrator()`; TTY guard tested | Clean-VM step 5 | No (code from 11B unchanged and unit-tested) |
| Console window X-close and Windows logoff | IMPLEMENTED BUT NOT TESTED | No interactive desktop | Ctrl+Break path tested end to end | Clean-VM step 8 | No |
| Missing VC++ runtime (real) | BLOCKED BY EXTERNAL REQUIREMENT | DLLs present system-wide here; removing them would harm the machine | Unit tests and exit mapping | Clean-VM step 4 | No |
| OneDrive folder, Desktop, non-ASCII user name | IMPLEMENTED BUT NOT TESTED | Would write into the user's real OneDrive/Desktop; no such account | Warning logic unit-tested; non-ASCII path tested | Clean-VM step 10 | No |
| Unclean DB before BACKUP (live run) | IMPLEMENTED BUT NOT TESTED | Not separately staged; launcher-level recovery was tested | Code path reviewed; same primitives tested | Add one scripted run in 11F | No |
| Report-history persistence (reconciliation reports) | IMPLEMENTED BUT NOT TESTED | Synthetic run used on-demand PDF/XLSX, which are not stored | `reports` folder is part of storage, backup and restore | Generate a reconciliation report in a 11F run | No |
| Code signing | REQUIRES USER APPROVAL | Needs a certificate and a publisher identity | Recommendations in §20 | Owner decision / purchase | Recommended, not strictly blocking |
| MongoDB redistribution | REQUIRES USER APPROVAL | SSPL obligations | Compliance package prepared | Approval + contact details | **Yes** |
| Project licence | REQUIRES USER APPROVAL | Owner decision | Placeholder statement | Decision | **Yes** |

## 22. Phase 11F readiness assessment

**CONDITIONALLY READY FOR PHASE 11F.**

Ready: launcher, lifecycle, process safety, database security, first-run setup, storage, backup/restore/rollback, upgrade backup, diagnostics, offline operation, integrity checks, documentation, licence inventory, regression (696/696).

Conditions before a distributable package is built:

1. Approve the MongoDB SSPL obligations and fill in the source-offer contact.
2. Decide the project's licence terms for the supervisor.
3. Run the clean-machine procedure in §19 and record the results.
4. Recommended: obtain a code-signing certificate.

---

## Requirement checklist

Statuses: **IAT** = IMPLEMENTED AND TESTED · **IBNT** = IMPLEMENTED BUT NOT TESTED · **BLOCKED** = BLOCKED BY EXTERNAL REQUIREMENT · **APPROVAL** = REQUIRES USER APPROVAL · **N/A** = NOT APPLICABLE.

### Part 0 — Baseline and safety

| Requirement | Status | Evidence |
|---|---|---|
| Inspect repo and 11A/11B/11B.5 docs | IAT | Read before implementation |
| Record HEAD and working tree | IAT | HEAD `24d95b1`, 444 entries (untracked-files=all) recorded |
| npm authoritative, lockfile authoritative, no pnpm | IAT | Hashes unchanged; no pnpm files |
| Baseline test/lint/build/secrets | IAT | 659 tests, lint 0, build 0, secrets 0, audit 0 |
| Compatibility of Node/Mongo/bcrypt/Mongoose | IAT | Node 26.13.1 runs bcrypt prebuild and Mongoose against mongod 8.0.38 |
| Preserve user changes; no destructive git; no commits | IAT | Only files listed in §3 touched |
| Dev database untouched; synthetic data only | IAT | Isolated `SMP_DATA_ROOT`; `example.test` accounts; generated CSV |

### Part 1 — Application structure

| Requirement | Status | Evidence |
|---|---|---|
| Root files (START/STOP/BACKUP/RESTORE, README-FIRST, VERSION, CHANGELOG) | IAT | Staged folder |
| `app\server`, `app\client` | IAT | Staged; server ran |
| `runtime\node\node.exe`, `runtime\mongodb\bin\mongod.exe` | IAT | Staged from verified archives |
| `scripts\` (launcher, process, mongo, first run, backup, restore, health, diagnostics, compatibility) | IAT | §2 |
| `config\`, `licenses\` | IAT | Manifest + notices |
| Data in `%LOCALAPPDATA%\SmartMeterPlatform` with all subfolders | IAT | §8 |
| User-only ACL | IAT | icacls output |
| OneDrive warning | IAT (unit) | `installLocationWarnings` test |
| No secrets in app folder; cwd never decides paths | IAT | Read-only folder run; paths from `import.meta.url` |

### Part 2 — Phase 11C launcher

| Requirement | Status | Evidence |
|---|---|---|
| START-HERE.bat (runtime check, no PATH use, keeps errors visible) | IAT | Runs; pause on error |
| Windows 11 detection by build + architecture; no Windows 10 claim | IAT | Unit + live |
| Runtime SHA-256 verification | IAT | 4 tamper scenarios |
| Ports 27917 / 5000, 127.0.0.1 only, conflict detection, configurable | IAT | Listener check; exit 14 with owner |
| Process ownership (PID, path, start time, command, instance id) | IAT | `state.json`; unit tests |
| No `taskkill /IM`, no broad termination | IAT | Code review; explorer.exe untouched |
| Launcher crash | IAT | Recovery verified |
| Backend crash | IAT | Exit 21, clean DB |
| mongod crash | IAT | Exit 21, journal recovery |
| Browser closure | IAT | The app keeps running; browser reopen is not required |
| Logoff / window close | IBNT | §21 |
| Repeated START / STOP | IAT | Duplicate start → opens browser; STOP twice |
| 17-step startup sequence | IAT | §4 |
| Secrets only in environment | IAT | Command lines checked |
| Browser only after health | IAT | Opened after `/health` + listener check |
| STOP.bat graceful, handles dropped connection, verified forced fallback | IAT | §5; unit test for hanging/dropped shutdown |

### Part 3 — Phase 11D MongoDB

| Requirement | Status | Evidence |
|---|---|---|
| MongoDB 8.0.x (8.0.38), driver-compatible | IAT | `mongod --version` check |
| `--auth` from first start, 127.0.0.1, port 27917, logs in data folder, memory cap | IAT | Args + listener |
| Admin + least-privilege app user | IAT | Roles as in §7 |
| Credentials never displayed, logged or in argv | IAT | Log and argv scan |
| Partial-init detection / completion | IAT | Dropped and drifted user runs |
| Persistence, recovery after interruption, never reset DB | IAT | §7, §8 |

### Part 4 — First-run setup

| Requirement | Status | Evidence |
|---|---|---|
| JWT secret generated once, outside app folder, user ACL | IAT | `secrets.json` inherits root ACL |
| No secrets in argv or logs | IAT | Scans |
| Damaged secrets stop startup | IAT | Exit 13, file untouched |
| Restart preserves secret | IAT | Sessions persisted across restarts |
| Hidden prompt, confirmation, bcrypt, existing-admin detection | IAT (logic) / IBNT (real console) | §10 |
| No default or env admin password; no self-registration; no auto re-creation | IAT | `registrationEnabled:false`; ADMIN_SEED rejected (11B tests); "already exists" |
| First, second, failed, interrupted setup | IAT (failed/interrupted = no console, exit 18, nothing created) | §10 |
| Supervisor instructions for each task | IAT | README-FIRST + four guides |

### Part 5 — Persistent data

| Requirement | Status | Evidence |
|---|---|---|
| Data directory layout | IAT | §8 |
| Storage relocation | IAT | New-root restore; file ops worked |
| Consistent cold backups | IAT | §9 |
| Backups include uploads, reports, secrets, config | IAT | Manifest |
| Manifest with versions, date, format | IAT | §9 |
| Integrity verification; unique names; protected | IAT | Verify step; ACL inherited |
| Restore: verify, compatibility, disk space, stop app, recovery copy, new working dir, verify start/auth/uploads/health, rollback, never delete | IAT | §9 |
| Upgrade metadata, compatibility check, pre-update backup, no destructive migration | IAT | Upgrade run; newer-format refusal unit-tested |

### Part 6 — Phase 11E compatibility

| Requirement | Status | Evidence |
|---|---|---|
| Clean-machine run | BLOCKED | §19 |
| VC++ detection, clear message, official link, no auto-install, honest docs | IAT (unit) / BLOCKED (real) | §18 |
| Spaces, non-ASCII path, long path, read-only app dir, writable LOCALAPPDATA, restricted permissions | IAT | §11 |
| Non-ASCII user name, Desktop, OneDrive | IBNT | §21 |
| Outside Program Files | IAT | All runs |
| AV / SmartScreen evaluation; no AV disabling; signing recommendations | IAT | Defender scan clean; signatures listed; §20 |
| Offline: start, fonts, icons, login, uploads, analytics, reports, notifications, DB, no external requests | IAT | §12 |

### Part 7 — Diagnostics and recovery

| Requirement | Status | Evidence |
|---|---|---|
| Report contents (all listed items) | IAT | §14 live run |
| No secrets in report | IAT | Value scan |
| Recovery instructions for all listed failures | IAT | PORTABLE-TROUBLESHOOTING |
| No automatic reset or deletion | IAT | Rollback and damaged-secrets runs |

### Part 8 — Tests

| Area | Status | Evidence |
|---|---|---|
| Launcher (first/repeat/duplicate/missing/corrupted/port/backend/mongod/launcher crash/STOP/stale PID/PID reuse/unrelated process/graceful/forced) | IAT | Unit (mocks) + integration |
| MongoDB (init/auth/wrong credentials/restart/partial init/interrupted shutdown/recovery/storage path/version) | IAT | Integration + unit |
| Data (upload/user/grant/audit persistence; backup; verify; restore; rollback; relocation) | IAT | §8, §9 |
| Report persistence | IBNT | §21 |
| Windows (detection, architecture, VC++, spaces, non-ASCII, permissions, offline) | IAT (VC++ real run BLOCKED) | §11, §18 |

### Part 9 — Regression

| Requirement | Status | Evidence |
|---|---|---|
| All nine commands | IAT | §15 |
| 659 baseline passing + new tests | IAT | 696/696 |
| No duplicate React; no dev package needed in production | IAT | §16 |
| No secrets exposed; no regression in analytics/uploads/sharing/exports/auth | IAT | Full suite + live API checks |

### Part 10 — Documentation

| Requirement | Status | Evidence |
|---|---|---|
| README-FIRST.txt and four PORTABLE guides | IAT | Created, staged into `docs\` |
| 11A architecture doc updated | IAT | Phase 11C–11E record |
| Non-technical language; no dev instructions in supervisor guides; no Windows 10 claim | IAT | Reviewed |

### Part 11 — Licensing

| Requirement | Status | Evidence |
|---|---|---|
| MongoDB redistribution blocked; notices; source-offer plan; exact source | APPROVAL | §17 |
| VC++ not bundled; detection + instructions | IAT | §18 |
| No invented project licence; no publication | IAT (decision itself: APPROVAL) | `licenses\README.txt` |
| Third-party inventory (Node, MongoDB, fonts, npm, icons, binaries) | IAT | Staged `licenses\` |

### Part 12 / safety rules

| Rule | Status |
|---|---|
| No ZIP, no release, no push/commit/branch/PR | IAT (none created) |
| No PATH changes, no global installs, no dependency changes, no pnpm | IAT |
| No AV disabling, no security weakening, no hardcoded passwords, no broad kills, no automatic DB deletion | IAT |

---

## Addendum — 2026-11-20 pre-11F verification

The text above is kept as the historical record. A later verification is in `docs/PHASE-11-PRE-11F-VERIFICATION-REPORT.md`, with licensing details in `docs/PHASE-11-LICENSING-DECISIONS.md`. It changes these statuses:

| Earlier item | New status |
|---|---|
| §15 / §20 `npm run lint` does not cover `portable/` | Covered: root `eslint.config.mjs` + `lint` script (owner-approved). IMPLEMENTED AND TESTED |
| §21 Report-history persistence | IMPLEMENTED AND TESTED (integration, including restart and backup/restore) |
| §21 Unclean DB before BACKUP | IMPLEMENTED AND TESTED (integration) |
| §21 Admin prompt in a real console | IMPLEMENTED AND TESTED with key events injected into a real console. Human typing still pending on the clean machine |
| §21 Window X-close | IMPLEMENTED AND TESTED (conhost and Windows Terminal). Fixed defect: a normal close was logged as a crash (exit 21) |
| §21 Windows logoff | Still IMPLEMENTED BUT NOT TESTED |
| §17 npm licence inventory | Fixed `Licence: undefined` for legacy-format packages. 8 upstream MIT texts and vendored d3 texts still to collect |
| §15 Test count | 698/698 (+2 regression tests) |

The decision is unchanged: **CONDITIONALLY READY FOR PHASE 11F**. The clean-machine test and the two licence decisions remain mandatory gates.
