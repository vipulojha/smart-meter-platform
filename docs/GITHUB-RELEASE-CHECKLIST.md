# GitHub and Release Checklist

> **Historical (2026-11-22).** Superseded by `RELEASE-v1.0.0-CHECKLIST.md`. Item B1 no longer applies, because MongoDB is no longer distributed.

Status on 2026-11-22, second pass: **source refresh ready for owner approval; nothing staged; release blocked.** Nothing has been staged, committed, pushed, tagged or published.

## A. Source refresh (commit and pull request)

| # | Step | Status |
|---|---|---|
| A1 | Audit the local and remote heads, the working tree and the exclusions (`GITHUB-REFRESH-AUDIT.md`) | Done |
| A2 | Every sensitive and generated path confirmed ignored with `git check-ignore` | Done |
| A3 | Secret scan (`npm run check:secrets`) after the final changes | Done, no findings |
| A4 | Every binary in the allowlist reviewed (fonts, synthetic screenshots) | Done |
| A5 | Owner decisions applied: audit folder excluded; `CLAUDE.md` and `.claude/commands` reviewed, corrected and included; proprietary draft kept out of the commit | Done |
| A6 | Data-folder permission fix and tests; concurrency check | Done |
| A7 | Lint, tests (53 files, 700/700), build, `npm audit --omit=dev`, `npm ls --all` | Done, all pass (Prettier check fails as at `HEAD`; pre-existing) |
| A8 | Two fresh-clone tests of the allowlisted tree (`autocrlf=false`; paths with spaces, Latin and CJK characters; stripped `PATH`) | Done |
| A9 | One proposed deletion inspected: `client/src/components/auth/AdminRoute.jsx` | Done (see the release manifest) |
| A10 | **Owner approves the allowlist (287 paths), the exclusions and the commit message** | **Waiting** |
| A11 | Create branch `release/windows-portable-refresh` from `main` (`24d95b1`) | After A10 |
| A12 | `git add --pathspec-from-file=<allowlist>` (never `git add .` or `-A`), then review `git diff --cached --stat`, `--name-status`, the full `git diff --cached` and `git status --short` | After A11 |
| A13 | Commit, `git push -u origin release/windows-portable-refresh`, open a pull request into `main` | After A12 |
| A14 | Review the pull request on GitHub; merge only with approval | After A13 |

### Proposed commit message

```
feat(windows): portable Windows 11 package, clone-and-run setup and access controls

Brings GitHub up to date with the verified local work since 24d95b1:

- Strict per-owner dataset access for every role, owner-issued read-only grants,
  role-permission matrix, last-active-admin guard, report history.
- Portable Windows 11 x64 application (Phases 11A-11E): launcher BAT files, pinned
  and SHA-256-verified Node.js 26.13.1 and MongoDB 8.0.38, MongoDB authentication on
  127.0.0.1, first-run secrets and administrator setup, process-identity safe
  shutdown, backup/restore, diagnostics; offline fonts.
- START-WINDOWS.bat: clone-and-run without installed Node.js, MongoDB or Python.
- Data folder: an existing %LOCALAPPDATA%\SmartMeterPlatform keeps its permissions
  and other contents; only the folders the application creates are restricted.
- Staging fixes: npm's masking of UUID-like path segments produced an app without
  server packages; workspace-local packages were missing from the licence
  inventory; tar.exe failed on folder names outside the ANSI code page.
- Third-party licence texts collected from upstream; .gitattributes keeps CRLF for
  Windows scripts; contributor instructions; documentation and verification reports.

The application code remains proprietary (no licence granted). No distributable ZIP
is included or released: MongoDB SSPL redistribution is not authorised, and brotli
and dfa still lack upstream licence texts.
```

### Push target

- Remote: `origin` (`https://github.com/vipulojha/smart-meter-platform.git`)
- Branch: `release/windows-portable-refresh`, new, created from `main` at `24d95b1`
- Integration: a pull request into `main`. No direct push to `main`, no force-push, no history rewrite.

## B. Supervisor ZIP release (GitHub Release asset)

| # | Gate | Status |
|---|---|---|
| B1 | MongoDB SSPL obligations accepted; written offer or bundled source chosen; real contact entered in `portable/licenses/MONGODB-SOURCE-OFFER.txt` | **Not authorised by the owner (2026-11-22). REQUIRES USER APPROVAL** |
| B2 | Application terms: proprietary decided; wording, holder and contact approved; notice added to the repository and `licenses\` | **Decision made; wording REQUIRES USER APPROVAL** (`docs/PROPOSED-PROPRIETARY-NOTICE.md`) |
| B3 | brotli 1.3.3 and dfa 1.2.0 licence texts | **REQUIRES USER APPROVAL**: evidence and four options in `PHASE-11-LICENSING-DECISIONS.md` §C |
| B4 | Remaining third-party texts collected (6 packages, 13 vendored d3 modules, daisyui) | Done |
| B5 | Visual C++ runtime: detected, not bundled, official Microsoft link given | Done; not bundled |
| B6 | Clean Windows 11 x64 machine acceptance (`PHASE-11-PRE-11F-VERIFICATION-REPORT.md` §15) | Optional for this phase; not done (no VM or second PC) |
| B7 | Internal test ZIP: extraction to a Unicode path, start, workflow, crash recovery, backup and restore | Done in the first pass. The package is NOT FOR DISTRIBUTION and predates the permission and `tar` fixes, which were verified on clone2's assembled application. |
| B8 | Code signing | Deferred by the owner |
| B9 | Build the release ZIP from the merged commit, compute its SHA-256, and upload it as a Release asset with the hash in the release notes | Only after B1-B3 and owner approval |

The ZIP is never committed to Git (`*.zip` is ignored).
