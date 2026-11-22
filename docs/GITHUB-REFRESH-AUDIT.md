# GitHub Refresh Audit

Date: 2026-11-22. Repository: https://github.com/vipulojha/smart-meter-platform. Local path: the owner's development laptop, branch `main`.

**Nothing has been committed, pushed, tagged or released.** No distributable ZIP exists. This document records the audit, the changes made in the working tree, the evidence, and the proposed synchronisation, which is waiting for the owner's approval.

## 1. Heads

| | Commit |
|---|---|
| Local `HEAD` (`main`) | `24d95b1db1d6c76d0cc78868726ab4a10189168f`: "fix(auth): use neutral platform login branding" |
| GitHub `main` (`git ls-remote origin refs/heads/main`) | `24d95b1db1d6c76d0cc78868726ab4a10189168f` |

The local and remote branches point at the same commit, so GitHub has nothing the local repository lacks. **All work after Phase 10 exists only as uncommitted changes in the local working tree.** That covers the Phase 10.1/10.2 access-control work and Phases 11A to 11E plus the pre-11F fixes. The GitHub repository is missing all of it: the portable launcher, report history, dataset grants, the role-permission matrix, bundled fonts, the licence notices, and every Phase 11 document.

Baseline recorded before any change:
- `git status`: 202 tracked files, 118 changed or deleted relative to `HEAD`, and 349 untracked files that are not ignored.
- `git log -5`: `24d95b1`, `7947476`, `e3ac964`, `cf64427`, `945b5a5`.
- Remote: `origin` at `https://github.com/vipulojha/smart-meter-platform.git`.
- Index: empty (nothing staged).

## 2. Implementation milestones present in the working tree

| Milestone | Evidence in the tree |
|---|---|
| Phases 1-10: analytics, exports, dashboard, synthetic fixtures, UI, auth, audit, docs | `client/src`, `server/src`, `docs/*.md`, tests |
| Phase 10.1/10.2: strict per-owner dataset access, owner-issued read grants, role-permission matrix, last-admin guard | `server/src/config/permissions.js`, `models/DatasetGrant.js`, `services/datasets/datasetGrantService.js`, `accessGrants.test.js`, `docs/ROLE-PERMISSION-MATRIX.md` |
| Report history (persisted reconciliation and multi-source exports) | `models/GeneratedReport.js`, `services/reporting/generatedReportHistoryService.js`, tests |
| Phase 11A architecture, 11B portable foundation, 11B.5 security audit | `docs/PHASE-11A-*.md`, `docs/PHASE-11B-SECURITY-AUDIT.md`, `server/src/config/packagedRuntime.js`, `storagePaths.js`, `securityAudit.test.js`, local fonts |
| Phases 11C-11E: launcher, bundled runtimes, MongoDB authentication, backup and restore, process identity, diagnostics | `portable/**`, `docs/PORTABLE-*.md`, `docs/PHASE-11C-11E-COMPLETION-REPORT.md` |
| Pre-11F verification | `docs/PHASE-11-PRE-11F-VERIFICATION-REPORT.md`, `docs/PHASE-11-LICENSING-DECISIONS.md`, root `eslint.config.mjs` |

## 3. Changes made in this refresh (uncommitted)

| File | Change | Why |
|---|---|---|
| `START-WINDOWS.bat`, `STOP-WINDOWS.bat`, `portable/tools/setup-from-clone.ps1` | New | Windows 11 clone-and-run: pinned, SHA-256-verified runtimes, `npm ci`, build, and the same assembled app as the ZIP. No global Node.js, MongoDB or Python is used. |
| `portable/tools/stage-portable.mjs` | Fixed and extended | **Defect:** npm masks UUID-like path segments as `***`, so staging from such a path shipped **0 server packages**. Paths are now relative to npm's first output line, and an empty result is a hard error. **Defect:** workspace-local packages (`client\node_modules\daisyui`) were silently left out of the licence inventory. Upstream licence texts and the vendored d3 licences are now included. A guard was added against two package versions mapping to one folder. |
| `portable/licenses/upstream/*.txt` (6 files) | New | Licence texts collected from upstream, each with its source. |
| `portable/licenses/README.txt` | One entry | Describes the new folder. |
| `.gitattributes` | New | `.bat`, `.cmd` and `.ps1` files keep CRLF in any clone. A batch file with LF endings can misbehave in `cmd.exe`. |
| `.gitignore` | Extended | `__pycache__/`, `*.pyc`, `graphify-out/`, `skill-observations/`, `tw-check.css`, `*.zip`. |
| `README.md` | Updated | Clone-and-run, supervisor ZIP, data location, requirements, privacy design, corrected stack list, current test counts. The obsolete "hard-coded Node path" caveat is removed. |
| `docs/WINDOWS-CLONE-AND-RUN.md`, this file, `docs/GITHUB-RELEASE-CHECKLIST.md`, `docs/RELEASE-MANIFEST.md` | New | Requested documentation. |
| `docs/PHASE-11-LICENSING-DECISIONS.md`, `docs/VERIFICATION.md` | Dated updates | Licence-gap results; current verification status. |

No dependency was added, removed or upgraded. `package-lock.json` and all three `package.json` files are unchanged in this refresh. Their pending differences from `HEAD` come from earlier, already-reported phases. No business logic changed.

## 4. Proposed repository allowlist (287 paths, about 7.8 MB; final list after the owner decisions, see §10)

The full list is in [RELEASE-MANIFEST.md](RELEASE-MANIFEST.md#git-commit-inventory). It contains:
- all **118** tracked files that differ from `HEAD`, including one deletion (`client/src/components/auth/AdminRoute.jsx`, replaced by `PermissionRoute.jsx`);
- **169** new files, including `CLAUDE.md`, `.claude/.gitignore` and the five `.claude/commands/*.md` files (added on 2026-11-22 after review):
  - `client/src/**` (45), `server/src/**` (52; the untracked `__pycache__` file is excluded), `client/public/robots.txt`;
  - `portable/**` (37);
  - `docs/*.md` (19 new documents) and `docs/screenshots/01-login-browser-verify.png`;
  - `scripts/check-secrets.mjs`, `scripts/check-secrets.test.js`, `scripts/check-theme.mjs`;
  - `eslint.config.mjs`, `.gitattributes`, `START-WINDOWS.bat`, `STOP-WINDOWS.bat`.

Binary files, each inspected:
- the 14 bundled font files (`client/src/assets/fonts/files/*.woff2`). Inter and JetBrains Mono are under the OFL; Material Symbols, at 3.9 MB, is Apache-2.0. The licences are in `client/src/assets/fonts/LICENSES`.
- 7 screenshots in `docs/screenshots`. Each was viewed: they show only synthetic data (`SYN-101`..`103`, `synthetic-*.csv`, `sample-meters.csv`), no personal e-mail addresses, and match the current UI.

## 5. Explicit exclusions (not proposed for Git)

| Path | Reason |
|---|---|
| Root `*.xlsx` and `*.csv` customer files, `mongodb-connections.json`, `.env` files, `server/uploads`, `server/data`, `server/generated-reports`, `backups/`, `output/`, `scratch/` | Customer data, credentials or runtime data; all already ignored (checked with `git check-ignore`) |
| `node_modules/`, `client/dist/`, `build/` (clone-and-run output), `coverage/`, logs | Dependencies and build output; ignored |
| `graphify-out/`, `skill-observations/`, `.claude/settings.local.json`, `.claude/worktrees/`, `.mimosa/`, `.gsd/`, `.playwright-cli/`, `chrome-devtools-mcp/` | Local agent and tool state; ignored |
| `smart-meter-platform-audit/` (untracked) | **Excluded by owner decision (2026-11-22).** Left in place, not modified. Historical audit evidence and throw-away browser-QA scripts, including a sample login payload. |
| `reports/export-verification/*.pdf`, `*-metadata.json`, `manifest.json`, `verification.md` | Generated test output, regenerated by the export suite |
| `run-smart-meter-platform.bat`, `stop-smart-meter-platform.bat` | Old developer launchers with machine-specific paths to an installed MongoDB 8.3; replaced by `START-WINDOWS.bat` |
| `scripts/validate-*.{ps1,sh}`, `scripts/search_repo.*`, `scripts/setup_search.*` | Generic agent-tooling validators unrelated to this project, referenced nowhere |
| `server/create-accounts.js` | Ad-hoc developer helper, referenced nowhere; `bootstrapAdmin.js` replaces it |
| `server/src/services/reporting/__pycache__/*.pyc`, `tw-check.css` | Generated |
| `docs/PROPOSED-PROPRIETARY-NOTICE.md` | Draft legal wording for owner review; not committed until approved |
| Any release ZIP | `*.zip` is ignored; a release ZIP belongs in a GitHub Release asset after approval |

Other lockfiles: only the root `package-lock.json` is part of the repository. No `pnpm-lock.yaml`, `yarn.lock` or `npm-shrinkwrap.json` exists at the repository root or in either workspace. The copies inside the ignored `.claude/worktrees/` and `chrome-devtools-mcp/` are not part of this repository.

## 6. Historical exposure (report only; history is not rewritten)

A pattern scan of the full Git history (connection strings with credentials, `JWT_SECRET=`, private keys, AWS/GitHub tokens, `PASSWORD=`/`SECRET=`/`TOKEN=` literals) found:
- empty `JWT_SECRET=` lines in the `.env.example` files;
- a placeholder demo secret in `docs/DEMO-SCRIPT.md` examples;
- synthetic test literals (`security-audit-secret-key-long-enough-for-tests`, `synthetic-verification-…`, `synthetic-evidence-…`).

No real credential, private key, token or customer data file was found in any commit. The only data files ever committed are the three synthetic fixtures under `server/src/test/fixtures/`. The scan is pattern-based, so it is evidence, not proof.

## 7. Validation evidence (2026-11-22)

**Main working tree** (`npm` from the installed Node.js 26.4.0):

| Command | Result |
|---|---|
| `npm run lint` (client, server, `portable/`) | exit 0 |
| `npm test` | **53 files, 698 passed**, 0 failed |
| `npm run build` | exit 0 |
| `npm run check:secrets` | no findings |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `npm ls --all` | exit 0 (only UNMET OPTIONAL entries, which is normal) |
| `npm run format` (Prettier check) | **exit 1, pre-existing**: committed `HEAD` already fails it (92 client and 90 server files); not reformatted, because that would be an unrelated whole-codebase change |

**Fresh clone.** A throwaway repository was built from `HEAD` plus the allowlisted paths, and cloned with `core.autocrlf=false` into a path containing spaces and non-ASCII characters. `PATH` was reduced to the Windows folders, so the installed Node.js 26.4, Python 3.14 and MongoDB 8.3 were unreachable.

| Check | Result |
|---|---|
| `.bat`/`.cmd` endings after clone | CRLF (via `.gitattributes`) |
| `START-WINDOWS.bat` first run | Corrupt cached Node archive was re-downloaded (41,166,246 bytes) and passed SHA-256. MongoDB archive pre-seeded (documented offline option) and passed SHA-256. `npm ci` added 717 packages. Build OK. Assembly 147 server packages after the fix (**0 before the fix**). First start created keys and database accounts, then stopped with code 18 because no console was attached, as designed. |
| `npm test` inside the clone, pinned Node.js 26.13.1 | 53 files: **695 passed, 3 skipped**. The 3 are the optional Python/openpyxl native-chart tests, which skip when Python is absent; the app does not need Python. |
| Start, duplicate start, processes | Launcher, backend and mongod all run from `build\portable-app\runtime\...`. A second `START-WINDOWS.bat` reports "already running", exit 0. |
| Synthetic workflow | Upload, analytics, PDF/XLSX export, notifications, user creation and a read grant all pass. |
| Report history | 3 entries, downloads byte-identical; another user sees 0 entries and gets 404; unauthenticated 401. |
| Stop, restart | `STOP-WINDOWS.bat` exit 0, 0 leftover processes, `mongod.lock` empty; after restart the history is intact. |
| Failed download | Clean error, no `.partial` file left, existing app and cached archive untouched. |
| `rebuild` with unchanged lockfile | `npm ci` skipped by its lockfile-hash stamp; data folder preserved. |

**Internal test ZIP** (labelled NOT FOR DISTRIBUTION; scratch folder only). It was extracted with `Expand-Archive` to `...\Zip Test Ünïcødé 測試\SmartMeterPlatform`.

| Check | Result |
|---|---|
| Contents scan | no `.env`, `.git`, logs, database files, secrets, `.pyc`, PDBs or ZIPs; no app tests, fixtures or data files. No development packages (vitest, eslint, vite, mongodb-memory-server, jsdom, supertest, testing-library, prettier, tailwind, daisyui). Third-party packages keep their own published test folders and samples, for example papaparse's sample CSVs. |
| Default data location | `resolveDataRoot()` with no override returns `%LOCALAPPDATA%\SmartMeterPlatform`. It was computed only; tests used isolated roots, and the real folder was not touched. |
| First start, admin, start | Exit 18 without a console (as designed), then the synthetic admin was created and the app started from the Unicode path; backend and mongod ran from the extracted folder. |
| Workflow, exports, history, isolation | Pass, as for the clone. |
| Crash recovery | Only the identity-verified mongod of the test instance was ended. The launcher stopped everything with exit 21 and 0 leftovers. `BACKUP.bat` let the database recover first, then made a verified backup (79 files, no problems). |
| Restore | `RESTORE.bat <backup> --yes` into an empty data root, then start: 2 uploads, 4 users, 1 grant, audit log and 3 history downloads, all byte-identical; clean stop. |
| Offline | The built client references no external host; the URLs present are library documentation strings. CSP `default-src 'self'`. Fonts are bundled. |
| Development database | Never used. `%LOCALAPPDATA%\SmartMeterPlatform` still contains only the old developer `mongodb\` folder. |

After the test, only 8 documentation files changed: the 4 new documents, `README.md`, `VERIFICATION.md`, `PHASE-11-LICENSING-DECISIONS.md` and `portable/licenses/README.txt`. Every code, script and configuration file in the final 280-path allowlist is identical to the tested clone (compared ignoring line endings).

Not tested here: a separate clean Windows 11 machine (missing VC++ runtime, a human typing the password, Windows sign-out); the low-disk-space branch of `setup-from-clone.ps1`; a full real download of the 809 MB MongoDB archive (the archive's checksum was verified, but it came from the cache).

## 8. Remaining blockers

1. **MongoDB SSPL**: accept the obligations, choose a written offer or bundled source, and supply the real contact for `MONGODB-SOURCE-OFFER.txt`. REQUIRES USER APPROVAL.
2. **Licence of this project's own code**: none yet. REQUIRES USER APPROVAL.
3. **brotli 1.3.3 and dfa 1.2.0**: upstream publishes no licence text, only "MIT". Accept that, or obtain a text from the author. REQUIRES USER APPROVAL.
4. **Clean Windows 11 machine test**: BLOCKED BY EXTERNAL REQUIREMENT (a VM or second PC). The procedure is in `PHASE-11-PRE-11F-VERIFICATION-REPORT.md` §15.
5. Recommended: code signing. Unsigned batch files trigger SmartScreen.

## 9. Proposed synchronisation (not executed)

1. Owner reviews this audit, the allowlist and the open decisions.
2. Create a branch from the current `main`, for example `release/windows-portable-refresh`. Nothing goes directly to `main`.
3. Stage only the allowlist: `git add --pathspec-from-file=<allowlist>`. Never use `git add .` or `-A`. Then inspect `git diff --cached --stat`, `--name-status` and the full diff.
4. Commit with the message in `GITHUB-RELEASE-CHECKLIST.md`.
5. `git push -u origin release/windows-portable-refresh`, then open a pull request into `main` and review it on GitHub.
6. Merge only after approval. Create a release tag and upload the ZIP as a Release asset **only** after the licensing decisions and the clean-machine test.

## 10. Owner decisions and pre-staging closure (2026-11-22, second pass)

### Decisions applied
| Decision | Applied |
|---|---|
| Exclude `smart-meter-platform-audit/` | Excluded from the allowlist. The folder was not modified or deleted. |
| Include `CLAUDE.md` after review | Reviewed: no secrets, credentials or private data. Fixed: a home-directory skill path (`~/.claude/skills/...`), the stale layout entry for the excluded audit folder (replaced with `portable/`), the lint command (now includes `portable/`), and graph instructions that assumed `graphify-out/` exists (it is ignored and absent in a clone). `START-WINDOWS.bat` added to the commands list. |
| Include `.claude/commands` after review | All 5 files reviewed (`explore`, `fix`, `implement`, `plan`, `verify`): no local configuration, credentials or sensitive paths, and all relevant to this project. Fixed: references to the user-level `karpathy-skills` skill (not in the repository) now point to the rules in `CLAUDE.md`; `plan.md` uses graphify only when `graphify-out/` exists; a garbled arrow (`â†’`) in `explore.md`. `.claude/.gitignore` contains only `settings.local.json`. |
| Proprietary code | No licence file added. Draft notices for review only: `docs/PROPOSED-PROPRIETARY-NOTICE.md` (not in the proposed commit). |
| SSPL redistribution not authorised | Any package with `mongod.exe` stays NOT FOR DISTRIBUTION; no distributable ZIP was created. |
| brotli and dfa | Investigated (metadata, file headers, upstream repositories, issues). Evidence and four options: `PHASE-11-LICENSING-DECISIONS.md` §C. Not accepted. |
| Code signing | Deferred. |

### Data directory and permission findings
- **Every permission change** is one `icacls <dir> /inheritance:r /grant:r <user SID>:(OI)(CI)F /grant:r S-1-5-18:(OI)(CI)F`, made by `restrictToCurrentUser` in `portable/scripts/firstRun.mjs`. It is called only from `prepareDataDirectories`. No other launcher script, BAT file or setup script changes permissions.
- **Before this pass:** the data root was restricted only when the launcher created it. On a computer where `%LOCALAPPDATA%\SmartMeterPlatform` already existed, which is the case on the development laptop with the older developer launcher's `mongodb\` database:
  - the root and the legacy data kept their permissions, so nothing was ever changed there;
  - but the application's own folders (`database`, `secrets` and the rest) were not restricted either, and inherited the parent's permissions.

  (The earlier report that a start "would apply the app's folder permissions to that whole folder" was wrong.)
- **Fix:** when the root already exists, its permissions stay untouched, and each application folder the launcher **creates** is restricted to the user and SYSTEM, with inheritance removed. Pre-existing folders keep their permissions. A new root is restricted whole, as before.
- **Legacy data:** nothing outside `database`, `uploads`, `reports`, `backups`, `logs`, `secrets`, `config`, `temp`, `run` and `recovery` is ever opened, moved, backed up, restored or deleted. `BACKUP_PARTS` is `database`, `uploads`, `reports`, `secrets` and `config`. The legacy `mongodb\` folder runs on a different port (27017 against 27917) and a different database folder.
- **Tests added** (`portable/scripts/data.test.mjs`):
  - Mocked: an existing root with legacy `mongodb\` data. The root, the legacy folder and a pre-existing app folder are never restricted; the legacy files are unchanged; a second run restricts nothing.
  - Real `icacls`, Windows only: the root and legacy ACLs are identical before and after, the legacy file is still writable, and the new `database`, `secrets` and `uploads` folders are private with no inherited entries.
- **Real launcher check:** the staged app was started on an isolated data root containing a synthetic legacy `mongodb\` folder. The root ACL, the legacy ACL and the legacy file hashes were unchanged; the new folders gave access to only the user and SYSTEM. The real user data folder was not used.
- **Sharing and concurrency:** clone-and-run and the ZIP intentionally share `%LOCALAPPDATA%\SmartMeterPlatform`. Concurrent use is blocked by the identity-checked `run\launcher.lock` and by MongoDB's own `mongod.lock`. Tested: with the ZIP app running, `START-WINDOWS.bat` on the same data reported "already running" and exited 0; one `mongod` ran, from the ZIP. The process identity checks are unchanged.

### New defect found and fixed
`tar.exe` reads its arguments in the ANSI code page (1252 here). With a clone path containing CJK characters, `setup-from-clone.ps1` failed with "Unpacking Node.js failed", and `stage-portable.mjs` would have failed in the same way. Both now run `tar` inside the destination folder with a relative archive path.

### Additional verification (second fresh clone)
A new throwaway repository was built from `HEAD` plus the 287-path allowlist, and cloned with `core.autocrlf=false` to `...\Clone2 Über 測試\smart meter platform`. `PATH` was stripped as before. Nothing was pre-seeded.

| Check | Result |
|---|---|
| Real downloads | Node.js 41,166,246 bytes and MongoDB 809,171,598 bytes, both SHA-256 equal to the pins |
| Killed during the MongoDB download | 158 MB `.partial` left; next run deleted it and re-downloaded; Node archive reused |
| Killed during `npm ci` | No stamp written; next run reran `npm ci` (717 packages), built, assembled 147 server packages, first start (exit 18 without console, as designed) |
| Low disk space (test copy of the script with a 500,000 GB threshold, `rebuild`) | "Not enough free disk space: 196.3 GB free…", exit 1, existing app untouched, no `.new` folder |
| Failed download with a valid runtime present | Covered in the first pass: existing app and archive untouched. A valid cached archive is never re-downloaded or replaced. |
| ACL behaviour and concurrency | See above |

The final 287-path tree was compared with clone2, ignoring line endings. Code and configuration are identical apart from documentation edits made after the test: see the release manifest.

### Final regression (main working tree, after all changes in this pass)
`npm run lint` exit 0; `npm test` **53 files, 700 passed** (698 + the 2 new data-folder tests); `npm run build` exit 0; `npm run check:secrets` no findings; `npm audit --omit=dev` 0 vulnerabilities; `npm ls --all` exit 0. Prettier check still fails as at `HEAD` (pre-existing).
