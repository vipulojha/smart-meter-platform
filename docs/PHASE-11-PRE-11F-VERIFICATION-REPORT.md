# Phase 11 — Pre-11F Verification Report

Date: 2026-11-20. Scope: final verification of Phases 11C–11E before Phase 11F. Phase 11F was **not** started. No ZIP was created, nothing was signed, published or distributed, and nothing was committed or pushed. The earlier report, `docs/PHASE-11C-11E-COMPLETION-REPORT.md`, is kept unchanged except for a dated addendum that points here.

Evidence categories used below. One category never stands in for another.

- **Automated**: Vitest unit and integration tests in `npm test`.
- **Integration**: scripted runs of the staged portable folder (real bundled Node.js 26.13.1 and MongoDB 8.0.38) against isolated synthetic data roots.
- **Real desktop**: real console windows (`conhost.exe` and Windows Terminal) on this machine's interactive session (session 1).
- **Clean machine**: a Windows 11 VM or computer without development tools. **None was available.**
- **Inspection**: code and file review.
- **Owner decision**: legal or business decisions only the owner can make.

## 1. Date, machine and environment

| Item | Value |
|---|---|
| Machine | The owner's development laptop (**not a clean machine**) |
| OS | Windows 11 Home Single Language 10.0.26300, 64-bit (x64) |
| Session | Interactive desktop, session 1; the test process ran at Medium integrity (not elevated) |
| Development tools present | System Node.js, system MongoDB 8.3, Python, Git, so this machine cannot stand in for a clean-machine test |
| Windows Terminal | 1.25.3131.0, no default-terminal override; `.bat` files open in Windows Terminal |
| Bundled runtimes tested | Node.js v26.13.1 (Authenticode: OpenJS Foundation, valid); MongoDB `db version v8.0.38` (not signed) |
| Test data | Synthetic only. Isolated roots `scratchpad\pre11f\runs\r1…r7` via the test-only `SMP_DATA_ROOT`; app port 5000, database port 27917 |

## 2. Initial Git HEAD and working-tree state

- HEAD: `24d95b1db1d6c76d0cc78868726ab4a10189168f` (branch `main`).
- `git status --short --untracked-files=all`: 479 entries, all from earlier phases, preserved. Snapshot: `scratchpad\pre11f\status.txt`.
- Baseline SHA-256:

| File | Before | After |
|---|---|---|
| `package-lock.json` | `f2487f72…6aafac6b` | unchanged |
| `client/package.json` | `2622f839…c4f035` | unchanged |
| `server/package.json` | `42c9279f…f06e01` | unchanged |
| `package.json` | `7aea682e…9ad0020d` | `b72f2439…49f37aae`, an **approved** one-line script change (§3) |

- No pnpm or yarn files existed before or after.

## 3. Changes made

| File | Change | Why |
|---|---|---|
| `eslint.config.mjs` (new) | Root flat config for `portable/**/*.mjs` only, using the installed `@eslint/js` and `eslint-config-prettier`. Ignores `client/`, `server/`, `node_modules`, any `runtime/`, `*.partial` | Puts the portable code under standard lint (§4) |
| `package.json` | `lint` script gains `&& eslint portable`. No dependency or version change. **Approved by the owner on 2026-11-20** | Same |
| `portable/scripts/launcher.mjs` | New `childExitOutcome()`. When the database or server exits with code 0 while the launcher runs, it is logged as a requested stop and the launcher exits 0 | **Verified defect** (§8): closing the window logged `ERROR … stopped unexpectedly (exit code 0)` and exited 21 |
| `portable/scripts/processes.test.mjs` | +2 regression tests for that rule | Proof of the fix |
| `portable/tools/stage-portable.mjs` | The licence inventory now reads the legacy `licenses` array and a `{type}` object, and marks an undeclared licence explicitly | **Verified defect**: busboy, streamsearch and png-js were listed as `Licence: undefined` |
| `portable/README-FIRST.txt` | One line: do not end the application with Task Manager | Required supervisor message; it was in the user guide but missing from the first file a supervisor reads |
| `docs/PHASE-11-LICENSING-DECISIONS.md` (new) | Licensing inventory and decisions (§11) | Task 8 |
| `docs/PHASE-11-PRE-11F-VERIFICATION-REPORT.md` (new) | This report | Task 12 |
| `docs/PHASE-11C-11E-COMPLETION-REPORT.md` | Dated addendum only; historical text unchanged | Traceability |

Test harnesses (scratch only, not in the repository): `scratchpad\pre11f\harness\recon.mjs`, `kill-mongod.mjs`, `console.ps1`, `real-console.ps1`, `wt-close.ps1`, `bat.ps1`, `verify-backup.mjs`.

## 4. Standard lint integration — IMPLEMENTED AND TESTED (automated)

- `npm run lint` now runs `npm run lint --workspace client && npm run lint --workspace server && eslint portable`. The client and server keep their own configs: their scripts run inside those folders, and ESLint uses the nearest config.
- **Proof of coverage:**
  1. `npx eslint --debug portable` listed all 17 files linted: 13 scripts, 3 test files and `tools/stage-portable.mjs`. No `.bat`, `.cmd` or runtime file appeared.
  2. A temporary probe file `portable/scripts/zz-lint-probe.mjs`, containing an unused variable and an undefined call, made **`npm run lint` exit 1** with "2 problems (2 errors)" in that file. The probe was then deleted and `npm run lint` exited 0.
- `npm run lint --workspace client` exit 0; `--workspace server` exit 0; `npm run lint` exit 0.
- Shortcut: the root config resolves `@eslint/js` and `eslint-config-prettier` through npm workspace hoisting, because the root `package.json` does not list them. If hoisting ever changes, add them to the root devDependencies (that needs approval).

## 5. Reconciliation report history, end to end — IMPLEMENTED AND TESTED (integration)

**Behaviour (from code):**
- `POST /api/reports/reconciliation/report/{pdf,csv,xlsx}` (and the multi-source equivalents) store the file in `<data>\reports` and record a `GeneratedReport`.
- `POST …/reconciliation/report` (JSON preview) and the dataset exports `GET /api/reports/:uploadId/:type[/pdf|/csv|/xlsx]` are on-demand and are **not stored, by design**.

**Run (data root `r1`, synthetic admin and synthetic CSVs):**

| Step | Result |
|---|---|
| 1–2 Start, upload `synthetic-installation.csv` (3 meters) and `synthetic-telemetry.csv` (4 readings), open both (parsed) | uploads 201, parse 200 |
| 15 Not confused with on-demand exports | JSON preview 200 → history +0. On-demand dataset PDF `200 %PDF-` → history +0 |
| 3 Generate PDF, CSV and XLSX reconciliation exports | each 200 → history **+3** |
| 4–5 Metadata | each entry: `ready`, `reconciliation`, status `ready_with_limitations`, matched 2/3, sources `synthetic-installation.csv › CSV` + `synthetic-telemetry.csv › CSV`, period 2026-07-14..2026-07-14, mapping confirmed, 4 sections. No paths or artifact filenames in the response |
| 8–9 Download | PDF `application/pdf` `%PDF-` 4155 B; CSV `text/csv` 1376 B; XLSX OOXML `PK` 6434 B; **SHA-256 identical** to the bytes of the original export |
| 10 Isolation | second synthetic user (ANALYST): history count 0; download of each of the admin's reports **404**; no token **401** |
| 6–7 STOP + START (twice) | history unchanged; all three downloads identical; isolation unchanged |
| 11 BACKUP (app running → stopped first) | exit 0, "Backup verified: 79 files"; the 3 report files are in the manifest |
| 12–14 RESTORE into empty root `r3`, START | exit 0, restore self-check passed; history 3 entries; downloads byte-identical; isolation unchanged |

Observed and correct:
- Repeated logins in one run hit the login rate limiter (`429`), and a restart cleared it. The security control is not weakened.
- `RESTORE.bat` with piped (non-console) input cancels unless `--yes` is given. That is the intended safe default.

No defect found and no code changed for this item.

## 6. Unexpected MongoDB shutdown before backup — IMPLEMENTED AND TESTED (integration)

| Step | Result |
|---|---|
| 1–3 Start `r1`; upload a third synthetic CSV | 201; counts uploads 3, users 2, audit 20 |
| 4–5 Terminate only the recorded mongod | `kill-mongod.mjs` read `run\state.json` and checked identity with the project's `isSameProcess` (pid + exe + creation time + command). `identityMatches true`, then `terminateVerified` → `{terminated:true}`. No image-name termination was used |
| 6 Detection | the launcher window printed `ERROR: The database stopped unexpectedly (exit code 1). Shutting down the rest safely.` and exited **21**. `/health` unreachable; **0 leftover processes**; `mongod.lock` 6 bytes (unclean) |
| 7–8 BACKUP.bat | exit 0: "The database was not shut down cleanly last time; letting it recover first…", then "Backup verified: 80 files". `mongod.lock` 0 bytes afterwards (clean). Manifest `consistency: cold (database cleanly shut down before copying)` |
| 9 Manifest | `verifyBackup()` → `ok:true`, `problems:[]`, 80 files with SHA-256, `databaseVersion 8.0.38`; it includes the upload made just before the kill |
| 10–12 RESTORE into empty root `r4`, START | restore self-check "3 uploaded files present"; login works; counts uploads 3, users 2, audit 21 (one more audit entry from the verification login); report history and downloads byte-identical; other user still 404 |
| 13 Development database untouched | every instance used port 27917 and a scratch data root. After the tests, no `mongod.exe` was running on the machine at all; the development MongoDB (system install) was never started or contacted |

## 7. Administrator setup in a real console — IMPLEMENTED AND TESTED (real desktop, keystrokes injected by a harness)

**Method:**
1. `START-HERE.bat` was started in a real `conhost.exe` window with the fresh root `r7`.
2. A separate process attached to that console and wrote **key events into the console input buffer** (`WriteConsoleInputW`), the same channel keyboard input uses.
3. It read the screen back with `ReadConsoleOutputCharacterW`.

The password was synthetic, generated at run time, and written only to a scratch file.

**Result:**
- The prompts appeared as written: name, email, `Password (at least 12 characters, not shown):`, `Repeat the password:`.
- The screen buffer showed the name and email, and **nothing** after either password prompt (`PASSWORD_ON_SCREEN=False`).
- "Administrator account created for console.admin@example.test", then "Smart Meter Platform is running".
- The password was absent from all 5 process command lines and from `launcher.log`, `backend.log`, `mongod.log`, the diagnostics report, `config\`, `run\` and the captured window output.
- After a restart, there was no administrator prompt.
- **Browser sign-in:** Microsoft Edge (Playwright, every non-127.0.0.1 request blocked) signed in and reached `/dashboard`, with 0 external requests, 0 failed requests and 0 console errors. Fonts Inter, JetBrains Mono and Material Symbols loaded.
- No screenshot shows a password. The single screenshot is the post-login dashboard.

**Limit:** the keys were injected, not typed by a person. A human typing the password on the clean VM is still part of §15.

## 8. Window close (X) and Windows sign-out

### X-close — IMPLEMENTED AND TESTED (real desktop)

The test sent `WM_CLOSE`, the message the X button sends, to the application's own window.

| Run | Result |
|---|---|
| conhost, during administrator setup (`r5`) | the launcher stopped what it had started; 0 leftover processes; `mongod.lock` 0 bytes |
| conhost, running (`r6`), before the fix | window gone in 1.3 s; mongod logged `ctx: consoleTerminate … mongod shutdown complete`; 0 leftovers; `mongod.lock` 0. **Defect:** `launcher.log` recorded `ERROR The application server stopped unexpectedly (exit code 0)`, and the exit code was 21 |
| conhost, running (`r7`), after the fix | window gone in 0.5 s; `INFO The application server shut down on request (for example, the window was closed)`, then "Stopped. The database was shut down cleanly."; 0 leftovers; `mongod.lock` 0 |
| **Windows Terminal** (the Windows 11 default), running (`r7`) | a new WT window with a unique title was closed. The same clean result: 0 leftovers, `mongod.lock` 0. A restart and upload afterwards worked |

**Cause of the defect:** closing the window delivers the close event to the launcher, the server and mongod at the same time. The server finished its own graceful exit before the launcher's handler ran.

**Fix:** `childExitOutcome()` treats exit code 0 as a requested stop. Any other code is still a crash, exit 21. The live mongod-kill run in §6 (exit code 1) still reported a crash.

Only test windows were touched:
- The first WT attempt did not find its window and **closed nothing**, and the instance was stopped with STOP.bat.
- No Windows Terminal window was open before the test.

### Windows sign-out — NOT RUN (status: IMPLEMENTED BUT NOT TESTED)

Signing out would end the owner's real session on the development machine. Windows sends the same console close/logoff events to console processes, so the shutdown path is the one tested above, but sign-out itself was not exercised. Instructions: §15 step 8.

## 9. Missing Visual C++ runtime — BLOCKED BY EXTERNAL REQUIREMENT

- The four DLLs that `mongod.exe` needs are present system-wide on this machine.
- They were not removed or altered, per the rules.
- Detection is unit-tested in `system.test.mjs` (automated). That does not replace the real test.
- Instructions: §15 step 2 and step 4.

## 10. Clean Windows 11 machine acceptance — BLOCKED BY EXTERNAL REQUIREMENT (mandatory release gate)

- No clean Windows 11 VM or separate computer was available.
- None of the 21 clean-machine checks has been run on a clean machine. Phase 11E is **not** validated on a clean machine.
- The integration and real-desktop runs above show the package uses only its own runtimes on this machine, but they do not replace the gate.
- OneDrive, Desktop and non-ASCII user-name locations were not tested, so that the owner's real OneDrive and Desktop were not written to.

## 11. Licensing — see `docs/PHASE-11-LICENSING-DECISIONS.md`

| Item | Status |
|---|---|
| MongoDB 8.0.38 SSPL: obligations accepted, source offer or bundled source, distributor contact (placeholder still present) | **REQUIRES USER APPROVAL** (release gate) |
| Project's own licence (none exists; no `LICENSE`, no `license` fields) | **REQUIRES USER APPROVAL** (release gate) |
| npm and font inventory (server 147, client 83 packages; fonts OFL-1.1/Apache-2.0; Node.js MIT) | IMPLEMENTED AND TESTED |
| 8 MIT packages without licence text (server: brotli, dfa, fontkit, sift, worker-f; client: agent-base, https-proxy-agent, victory-vendor) and victory-vendor's vendored d3 ISC texts | BLOCKED BY EXTERNAL REQUIREMENT (upstream texts must be collected) |
| VC++ DLLs | NOT APPLICABLE (not bundled; official install link kept) |

## 12. Code-signing plan — REQUIRES USER APPROVAL (recommended, not a mandatory gate)

Nothing was purchased or signed, and no runtime binary was modified.

| Topic | Plan |
|---|---|
| Current state | `node.exe`: valid signature (OpenJS Foundation). `mongod.exe`: **not signed**. `START-HERE.bat` and the other `.bat`/`.cmd`/`.mjs` files: no signature. Batch files and `.mjs` scripts cannot carry an Authenticode signature. |
| What to sign | The entry point the supervisor double-clicks. Because batch files cannot be signed, the effective option is a **small signed launcher EXE** (`SmartMeterPlatform.exe`) that only starts `runtime\node\node.exe scripts\launcher.mjs <command>` (and the same for stop, backup, restore and diagnostics). Building it needs a compiler or tool choice, which is a new tooling decision for 11F. |
| Do not sign | `mongod.exe` or `node.exe`. Signing them would change MongoDB's binary (and break `runtime-manifest.json`), or replace the OpenJS signature, and would name the distributor as publisher of software it did not write. `mongod.exe` stays unsigned. Its integrity is enforced by the SHA-256 manifest check (exit 11). |
| OV vs EV | Both identify the publisher. An OV certificate builds SmartScreen reputation gradually through downloads. Microsoft stopped giving EV certificates immediate SmartScreen reputation in 2024; **check Microsoft's current SmartScreen documentation before buying**. Cloud signing services (for example Microsoft's managed signing service) are an alternative to a hardware token. |
| Timestamping | Always sign with an RFC 3161 timestamp, for example `signtool sign /fd sha256 /tr <TSA URL> /td sha256 /f <cert> SmartMeterPlatform.exe`, so signatures stay valid after the certificate expires. |
| Verification | `signtool verify /pa /v SmartMeterPlatform.exe` and PowerShell `Get-AuthenticodeSignature <file>` (expect `Valid`). Publish the ZIP's SHA-256 next to the download, because ZIP files cannot be signed. |
| SmartScreen expectations | Unsigned: "Windows protected your PC", then **More info**, then **Run anyway**. This is documented for the supervisor and has not been observed here; confirm on the clean VM. Signed but new: the publisher name is shown and a warning may remain until reputation builds. |

## 13. Full regression — run after all code changes

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | lockfile install |
| 2 | `npm run lint --workspace client` | 0 | — |
| 3 | `npm run lint --workspace server` | 0 | — |
| 4 | `npm run lint` | 0 | includes `eslint portable` (§4) |
| 5 | `npm test` | 0 | **53 files, 698 tests passed** (696 before; +2 regression tests) |
| 6 | `npm run build` | 0 | — |
| 7 | `npm run check:secrets` | 0 | "no findings" (whole repository, including the changes) |
| 8 | `npm audit --omit=dev` | 0 | 0 vulnerabilities |
| 9 | `npm ls --all` | 0 | — |

Also verified:
- `package-lock.json` and the client/server manifests are byte-identical; the root `package.json` has only the approved script change; no pnpm/yarn files.
- A final stage (`scratchpad\pre11f\stage3`) has 147 server packages and no dev packages (vitest, eslint, supertest, mongodb-memory-server, jsdom, Testing Library, vite, prettier all absent). The only `*.test.*` files inside it ship with upstream production packages (write-excel-file, read-excel-file, bcrypt).
- That stage runs `node v26.13.1` and `mongod v8.0.38`. A smoke run on root `r1` started, logged in, and kept its counts and report-history downloads; it stopped cleanly with 0 leftovers.

## 14. Remaining risks

| Risk | Note |
|---|---|
| No clean-machine evidence | Mandatory gate; §10 and §15 |
| Licence decisions open | Mandatory gates; §11 |
| Ending the launcher with Task Manager | mongod is stopped abruptly and recovers from its journal on the next start (tested again in §6). Documented in README-FIRST and the user guide |
| Unsigned entry point | SmartScreen warning; §12 |
| Human typing at the password prompt | Injected key events were tested; a human run is part of §15 |
| Windows sign-out | Not run; §8 |
| Lint dependencies resolved through hoisting | §4 shortcut note |
| Incomplete notice set | 8 MIT texts and the vendored d3 texts; §11 |

## 15. Manual tests that remain (clean Windows 11 x64 VM or separate PC)

1. **Prepare the VM.** Install Windows 11 x64 (23H2 or later). Create a **standard (non-administrator)** account. Confirm that `where node`, `where mongod`, `where python`, `where git` and `where docker` find nothing, and that no Visual Studio is installed. Take a snapshot.
2. **Record the environment.** Record the OS build (`winver`), the architecture, the account type and the free space on C:. Record the presence of `MSVCP140.dll`, `MSVCP140_1.dll`, `VCRUNTIME140.dll` and `VCRUNTIME140_1.dll` in `C:\Windows\System32`.
3. **Copy the folder.** Copy the staged folder (or the 11F candidate) to `C:\SmartMeterPlatform`. Later, also use `C:\Smart Meter Test\` (spaces) and `C:\Smärt Mëter 測試\` (non-ASCII).
4. **Missing VC++ runtime.** If the DLLs are missing: double-click `START-HERE.bat` and expect **error code 15**, a message naming the missing files, and the link https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist. Confirm nothing was downloaded. If authorised in the VM, install the official redistributable and retry.
5. **First launch.** Expect SmartScreen: choose **More info**, then **Run anyway**. **Type** the name, email and a synthetic password of 12 or more characters, twice. Confirm nothing is shown while typing. The browser opens; sign in.
6. **Offline use.** Disable the network adapter. Upload a synthetic CSV. Check preview, analytics, the dashboard, notifications, PDF and XLSX exports, a reconciliation PDF export (it must appear in report history), a new VIEWER user and a dataset grant.
7. **STOP and START.** STOP.bat, then STOP.bat again ("not running"). START-HERE.bat twice; the second one only reopens the browser. Confirm the data persists.
8. **Port conflict.** With the application stopped, open a separate PowerShell window and occupy port 5000:

   ```powershell
   $l = [System.Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 5000); $l.Start()
   ```

   Run START-HERE.bat. Expect error code 14 naming `powershell.exe`, and confirm that the PowerShell window keeps running. Then run `$l.Stop()`.
9. **X-close.** Close the window with **X** while running, restart, and check the data. **Sign out of Windows** while running, sign back in, START, and check the data.
10. **Backup, restore and diagnostics.** BACKUP.bat; RESTORE.bat (choose the backup, type RESTORE); DIAGNOSTICS.bat. Attach the report after checking it contains no passwords.
11. **Locations.** Repeat steps 3, 5 and 7 from a OneDrive-synced folder (a warning is expected) and from the Desktop, using a **test** account, never the owner's real OneDrive or Desktop.
12. **Save the evidence.** Save screenshots and logs with synthetic data only, and redact anything sensitive.

## 16. Final checklist

| # | Requirement | Status | Evidence category |
|---|---|---|---|
| 0.1 | Baseline recorded (status, HEAD, hashes) before changes | IMPLEMENTED AND TESTED | Inspection |
| 0.2 | No destructive Git, no commit or push, files preserved | IMPLEMENTED AND TESTED | Inspection |
| 1.1 | Portable scripts in standard `npm run lint` | IMPLEMENTED AND TESTED | Automated (probe proved failure is caught) |
| 1.2 | Client/server lint unchanged; bat/cmd/runtime not linted | IMPLEMENTED AND TESTED | Automated + `--debug` file list |
| 1.3 | Manifest change only with approval | IMPLEMENTED AND TESTED | Owner approval 2026-11-20; hashes |
| 2.1 | Reconciliation report persisted (PDF, CSV, XLSX) with correct metadata | IMPLEMENTED AND TESTED | Integration |
| 2.2 | History survives STOP/START | IMPLEMENTED AND TESTED | Integration |
| 2.3 | Download bytes and type correct | IMPLEMENTED AND TESTED | Integration (SHA-256 match) |
| 2.4 | Owner-only access (other user 404, anonymous 401) | IMPLEMENTED AND TESTED | Integration |
| 2.5 | History survives backup and restore into a new root | IMPLEMENTED AND TESTED | Integration |
| 2.6 | On-demand exports and JSON preview are not stored | IMPLEMENTED AND TESTED | Integration + inspection |
| 3.1 | Exact mongod terminated via identity safeguards | IMPLEMENTED AND TESTED | Integration |
| 3.2 | Failure detected; rest stopped; no leftovers | IMPLEMENTED AND TESTED | Integration |
| 3.3 | BACKUP recovers the database, stops it cleanly and makes a cold backup | IMPLEMENTED AND TESTED | Integration |
| 3.4 | Manifest and checksums verify | IMPLEMENTED AND TESTED | Integration |
| 3.5 | Restore to a new root keeps records, uploads, authentication, audit and reports | IMPLEMENTED AND TESTED | Integration |
| 3.6 | Development database untouched | IMPLEMENTED AND TESTED | Inspection (ports, roots, process list) |
| 4.1 | Admin created through a real console, password hidden | IMPLEMENTED AND TESTED | Real desktop (injected key events) |
| 4.2 | Human typing at the hidden prompt | IMPLEMENTED BUT NOT TESTED | Clean-machine step 5 |
| 4.3 | Browser sign-in; no second bootstrap after restart | IMPLEMENTED AND TESTED | Real desktop + integration |
| 4.4 | Password absent from command lines, logs, diagnostics and screenshots | IMPLEMENTED AND TESTED | Integration |
| 5.1 | X-close (conhost and Windows Terminal): clean shutdown, no leftovers, data intact | IMPLEMENTED AND TESTED | Real desktop |
| 5.2 | X-close logged as a normal stop (defect fixed) | IMPLEMENTED AND TESTED | Automated + real desktop |
| 5.3 | Windows sign-out while running | IMPLEMENTED BUT NOT TESTED | Not run (would end the owner's session) |
| 5.4 | No unrelated process terminated | IMPLEMENTED AND TESTED | Real desktop + integration |
| 6.1 | Real missing VC++ runtime | BLOCKED BY EXTERNAL REQUIREMENT | Needs a clean VM |
| 6.2 | Missing-runtime detection logic | IMPLEMENTED AND TESTED | Automated only |
| 7.1 | Clean Windows 11 acceptance (all 21 checks) | BLOCKED BY EXTERNAL REQUIREMENT | Needs a clean VM or PC |
| 7.2 | OneDrive / Desktop / non-ASCII user name | IMPLEMENTED BUT NOT TESTED | Needs a test account |
| 8.1 | MongoDB SSPL approval and contact | REQUIRES USER APPROVAL | Owner decision |
| 8.2 | Project licence | REQUIRES USER APPROVAL | Owner decision |
| 8.3 | Third-party inventory | IMPLEMENTED AND TESTED | Inspection + staging |
| 8.4 | Missing upstream MIT and d3 notice texts | BLOCKED BY EXTERNAL REQUIREMENT | Inspection |
| 8.5 | VC++ DLLs not bundled | NOT APPLICABLE | Inspection |
| 9.1 | Code-signing plan | IMPLEMENTED AND TESTED | Inspection (signatures checked) |
| 9.2 | Certificate and signing | REQUIRES USER APPROVAL | Owner decision |
| 10.1 | Full npm regression | IMPLEMENTED AND TESTED | Automated (exit codes in §13) |
| 10.2 | Lockfile and manifests unchanged except the approved script | IMPLEMENTED AND TESTED | Hashes |
| 10.3 | No secrets in the diff | IMPLEMENTED AND TESTED | `check:secrets` |
| 10.4 | Staging tree excludes dev dependencies | IMPLEMENTED AND TESTED | Inspection of stage3 |
| 10.5 | Staged app runs on Node.js 26.13.1 and MongoDB 8.0.38 | IMPLEMENTED AND TESTED | Integration |
| 11.1 | Supervisor docs reviewed; README-FIRST Task Manager line added | IMPLEMENTED AND TESTED | Inspection |
| 12.1 | ZIP, publishing, signing, Phase 11F | NOT APPLICABLE | Not authorised; not done |

## 17. Final decision

**CONDITIONALLY READY FOR PHASE 11F.**

The technical gaps that could be closed safely on this machine are closed and evidenced:
- standard lint coverage;
- report history end to end;
- crash before backup;
- the real-console administrator setup;
- X-close in both terminal hosts.

Two defects were found and fixed: the false crash on window close, and the licence-inventory field.

Conditions. Each must be met before a package is distributed:

1. **Clean Windows 11 machine acceptance** (§15). Mandatory gate, not done. This includes the real missing-VC++ run, a human typing the password, Windows sign-out, and the OneDrive/Desktop locations.
2. **MongoDB SSPL decision** and distributor contact. Mandatory gate, owner decision.
3. **Project licence decision.** Mandatory gate, owner decision.
4. **Complete the notice set** with the 8 upstream MIT texts and the vendored d3 ISC texts, collected from the upstream projects.
5. **Recommended:** a code-signing certificate and a signed launcher EXE (§12).

Phase 11F was not started. Waiting for explicit owner approval.
