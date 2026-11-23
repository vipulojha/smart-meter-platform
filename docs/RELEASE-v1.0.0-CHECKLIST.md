# Release v1.0.0 — Internship Submission — Checklist and Evidence

Updated 2026-11-23. Scope: private repository; one Windows 11 x64 ZIP for the internship supervisor and Indus University; private GitHub Release. No public release, no paid code signing.

## 1. Distribution model (owner decision, 2026-11-23)

- **Bundled:** Node.js 26.13.1 (`runtime\node`, Authenticode-signed by the OpenJS Foundation) and every production dependency of the application.
- **Not bundled:** MongoDB. On first start the launcher downloads `mongodb-windows-x86_64-8.0.38.zip` from `https://fastdl.mongodb.org/` with Windows' `curl.exe`. It uses HTTPS only, including redirects, and resumes interrupted downloads. Before anything is unpacked, it refuses the archive unless the SHA-256 is `85147ae32f9bb9a2e5a0a3875b0ffcc4423ab7a49bc4f75cb4bbc9811883d3de`.
- **Installed:** it extracts only `bin\mongod.exe`, `bin\vc_redist.x64.exe` and MongoDB's licence files. It refuses `mongod.exe` unless the SHA-256 is `33f04b3c295ba02d39683507c39132a27d38d2d19e5d0711971f3cb2569bca68`. It then renames the folder into place as `%LOCALAPPDATA%\SmartMeterPlatform\runtime\mongodb-8.0.38` and deletes the archive.
- **Licensing:** see `PHASE-11-LICENSING-DECISIONS.md` §A (first row) and `portable/licenses/MONGODB.txt`. No MongoDB source archive is distributed, and none is called Corresponding Source.

## 2. Verification evidence

Source: commit `43c131a` on `main`, from a fresh `git clone` (`core.autocrlf=false`) into `…\rel2\Build Ünï 測試\smp`, built by `portable\tools\setup-from-clone.ps1` with `PATH` reduced to the Windows folders. The test ZIP was made from `build\portable-app` with `tar -a` and extracted with `Expand-Archive` to `…\Supervisor Ünï 測試\SmartMeterPlatform`. Every run used an isolated `SMP_DATA_ROOT` and synthetic data only.

| Check | Result |
|---|---|
| Clone checks | `npm test` 54 files, 706 passed and 3 skipped (native Excel charts need Python, which the stripped `PATH` excludes); lint, build, `check:secrets`, `npm audit --omit=dev` (0 vulnerabilities) and `npm ls --all` all exit 0. Main tree: 709/709. |
| Package contents | 4,349 files, 144.9 MB unpacked; ZIP about 57.6 MB. No MongoDB binary: the only MongoDB file is `licenses\MONGODB.txt`. `runtime\` contains only `node\`. |
| Corrupt download | A test copy whose URL served other bytes was refused: exit 11, "does not match the official SHA-256 checksum", partial file deleted, nothing installed, download lock released. |
| First download, interrupted | A real download from fastdl.mongodb.org was killed at 214,872,064 bytes. The `.partial` file was kept, no runtime was installed, and the stale lock was left behind. |
| Resume | Re-run: the stale lock was cleared and the download continued and was verified. `mongod.exe` SHA-256 `33F04B3C…BCA68`; exactly 6 files installed; archive deleted. Resume offset proven separately: a 400 MB partial file of zeros was continued from byte 400 MB (18 s), failed the checksum (exit 11) and was deleted. |
| First start | Keys and database accounts created; exit 18 without a console (by design). Administrator created with the launcher's own bootstrap code. |
| Second start | No download; `mongod.exe` unchanged; `/health` 200, app page 200, unauthenticated API 401. |
| Workflows | 2 synthetic CSV uploads and parsing; analytics 200; profile PDF and dashboard XLSX 200. Reconciliation PDF/CSV/XLSX saved to history; downloads byte-identical; another user sees 0 entries and gets 404. Viewer: 404 before the grant, 200 after, 404 on an ungranted dataset, 404 after revocation; 403 on upload, users and audit logs. Notifications 200; audit logs recorded; wrong password 401. The login rate limit answered 429 after repeated harness logins (by design). |
| Network | Listeners 127.0.0.1 only (5000, 27917, control port); 0 non-loopback connections. |
| Duplicate start, stop, restart | "already running", one mongod, exit 0. STOP exit 0, 0 leftover processes, empty `mongod.lock`. Restart: no download; history, uploads, users, grants and audit logs intact. |
| Crash recovery | mongod terminated after the identity check; launcher exit 21, 0 leftovers, state and lock removed. |
| Backup and restore | BACKUP after the crash recovered the database first and verified 79 files; the backup contains no `runtime`. RESTORE into an empty data root, with the official archive pre-copied to `runtime\downloads` (offline path, no network download), installed MongoDB, restored and verified the data (2 uploads, 6 users, 1 grant). |
| Damaged runtime | An altered `mongod.exe` was detected on start, removed, downloaded again, verified, and the application started. |
| Real data folder | `%LOCALAPPDATA%\SmartMeterPlatform` listing identical before and after (it holds only the old developer `mongodb\` folder). |
| Not tested end to end | A machine without the Visual C++ runtime (unit-tested: the message names `runtime\mongodb-8.0.38\bin\vc_redist.x64.exe`, Microsoft-signed, and the aka.ms link); a clean Windows 11 computer; a proxy that requires authentication. |

## 3. Prerequisites (release notes)

- Windows 11, 64-bit Intel or AMD (x64). Not Windows 10 or ARM.
- **Internet on the first start only**: about 810 MB from `fastdl.mongodb.org`, and about 1.5 GB free disk space for a short time. Offline alternative: see *Database download* in `PORTABLE-TROUBLESHOOTING.md`.
- Microsoft Visual C++ 2015-2022 Redistributable (x64). Usually present. If missing, the launcher stops with code 15 and names Microsoft's installer, which is included in MongoDB's download, or the direct link https://aka.ms/vc14/vc_redist.x64.exe.
- About 2 GB free; extract to a normal folder (not OneDrive, not Program Files).
- SmartScreen: choose "More info", then "Run anyway" (the package is unsigned by choice).

## 4. Release steps

1. Commit these files to `main` with an explicit allowlist; push without force; verify the remote SHA.
2. Fresh clone of that commit, `setup-from-clone.ps1`, ZIP as `SmartMeterPlatform-1.0.0-Windows-x64.zip`; smoke-test the extracted ZIP; write `SHA256SUMS.txt`.
3. Tag `v1.0.0` on that commit; create the private release "Smart Meter Analytics Platform v1.0.0 — Internship Submission" with the ZIP and `SHA256SUMS.txt` only. Do not upload the internal test ZIPs or `mongodb-src-r8.0.38.tar.gz`.
4. Download the assets again and compare their SHA-256; confirm an unauthenticated request gets 404.

## 5. Known limitations

Local, single-computer use only (127.0.0.1); Windows 11 x64 only; internet needed for the first start; the Visual C++ runtime is installed separately; the package is unsigned, so SmartScreen warns; the optional native Excel charts need Python, which is not included; not verified on a clean Windows 11 computer.
