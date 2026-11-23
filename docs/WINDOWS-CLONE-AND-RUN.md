# Windows 11 — Clone and Run

This is the way to run the platform straight from a clone of the GitHub repository, for evaluators and developers. Supervisors receive the ready-made ZIP instead and use `START-HERE.bat` (see `PORTABLE-INSTALLATION.md`).

## Requirements

- Windows 11, 64-bit Intel or AMD processor (x64). Windows 10 and ARM computers are not supported.
- The Microsoft Visual C++ 2015-2022 Redistributable (x64), which MongoDB needs. Most Windows 11 computers already have it. If it is missing, the launcher stops with error code 15 and names the Microsoft installer included in MongoDB's download, and Microsoft's direct download link, https://aka.ms/vc14/vc_redist.x64.exe (listed on https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist). It is never downloaded or bundled by this project.
- About 3 GB of free disk space on the drive that holds the clone, for the Node.js download, the build and the assembled application. The first start also needs about 1.5 GB on the system drive for the MongoDB download.
- Internet access for the first setup and first start only: `nodejs.org` for Node.js and `registry.npmjs.org` for `npm ci` during setup, then `fastdl.mongodb.org` when the application downloads MongoDB on its first start. Running the application afterwards needs no internet.
- Git to clone the repository, or GitHub's "Code > Download ZIP" and an extracted folder.

**Not required:** an installed Node.js, npm, MongoDB, Python, Docker Desktop, WSL2, a global package manager, or administrator rights.

## Steps

1. Clone the repository to a normal, writable, short path, for example `C:\Projects\smart-meter-platform`. Avoid OneDrive-synchronised folders and `Program Files`.
2. Double-click `START-WINDOWS.bat` (or run it in a terminal).
3. The first run takes a few minutes. It:
   - downloads `node-v26.13.1-win-x64.zip` into `build\downloads`, and refuses it unless its SHA-256 matches `portable\config\runtime-sources.json` (taken from the Node.js project's published checksums);
   - unpacks that Node.js into `build\` and puts only it and the Windows system folders on `PATH`, so no globally installed Node.js, npm or Python is used;
   - runs `npm ci` from the committed `package-lock.json`;
   - builds the web client;
   - assembles the portable application in `build\portable-app` with `portable\tools\stage-portable.mjs`. This is the same tool and layout as the supervisor ZIP.
4. The application then starts from `build\portable-app\START-HERE.bat`. As with the supervisor ZIP, the first start downloads MongoDB 8.0.38 from `fastdl.mongodb.org` into `%LOCALAPPDATA%\SmartMeterPlatform\runtime`. `runtime-sources.json` pins the archive's SHA-256 and the SHA-256 of the `mongod.exe` inside it. On the first start, the black window asks for the administrator's name, e-mail and password; the password is not shown. The browser opens `http://127.0.0.1:5000/`.
5. Stop with `STOP-WINDOWS.bat`, or by closing the black window. Both shut the database down cleanly.

Later starts skip the setup and start immediately. After pulling new code, run `START-WINDOWS.bat rebuild` with the application stopped.

## Where things are

| What | Where | In Git? |
|---|---|---|
| Downloads, build Node.js, assembled application | `<clone>\build\` | No (ignored) |
| Dependencies | `<clone>\node_modules\` | No (ignored) |
| Database, uploads, reports, keys, logs, backups | `%LOCALAPPDATA%\SmartMeterPlatform` | No; outside the clone |

The clone-and-run application and the supervisor ZIP **intentionally** use the same data folder. They are the same product for the same Windows user, so a supervisor-style ZIP and a clone show the same data. Setup and `rebuild` never read, change or delete that folder. Secrets (the JWT key and the database passwords) are generated on the first start inside it, and never appear on command lines, in logs or in the repository.

**Concurrent use is prevented.** Every launcher takes the lock `run\launcher.lock` in the data folder. The lock file is created exclusively and records the holder's process ID, executable, start time and command line. A second launcher, from the ZIP or from a clone, finds the holder alive and identity-matched, reports "already running", opens the browser and exits without starting anything. MongoDB also locks its own database files (`mongod.lock`), so a second `mongod` could not open them in any case. This was tested with the ZIP running and `START-WINDOWS.bat` started on the same data: there was one `mongod`, and the second launcher exited 0.

**Windows permissions.** The launcher runs one permission command, `icacls <folder> /inheritance:r /grant:r <user>:(OI)(CI)F /grant:r SYSTEM:(OI)(CI)F`. It applies it as follows:
- If `%LOCALAPPDATA%\SmartMeterPlatform` does not exist yet, as on a supervisor's computer, the launcher creates it and restricts the whole folder.
- If the folder already exists (for example, on a developer computer whose older developer launcher keeps its own database in `SmartMeterPlatform\mongodb`), the folder's permissions are **left unchanged**. Only the application folders the launcher creates inside it are restricted: `database`, `uploads`, `reports`, `backups`, `logs`, `secrets`, `config`, `temp`, `run` and `recovery`.
- Anything else in the folder is never opened, moved, backed up, restored or deleted. `BACKUP.bat` and `RESTORE.bat` handle only `database`, `uploads`, `reports`, `secrets` and `config`.

This is covered by automated tests: a mock test of which folders are restricted, and a real-`icacls` test showing the legacy folder's permissions and files are unchanged and it is still writable. It was also checked by starting the real launcher on a data folder containing a synthetic legacy `mongodb\` folder. A pre-existing application folder (for example `logs`) keeps its permissions.

## Safety properties

- Pinned versions only, verified by SHA-256 before use. A failed or altered download is discarded and setup stops. Nothing is ever "latest".
- Interrupted steps are redone safely. Downloads go to `*.partial` and Node.js unpacks into `*.partial` before being renamed. `npm ci` is rerun until it completes. The application is assembled into `build\portable-app.new` and only replaces `build\portable-app` when it is complete.
- If the application is running from the folder, `rebuild` refuses to replace it.
- Setup checks free disk space first, and checks for x64 Windows 11.
- MongoDB listens on 127.0.0.1 with authentication. The launcher never falls back to an in-memory or unauthenticated database.

## Offline or restricted networks

Copy the Node.js archive from the URL in `portable\config\runtime-sources.json` into `build\downloads` yourself; setup still checks its hash. For MongoDB, copy its archive into `%LOCALAPPDATA%\SmartMeterPlatform\runtime\downloads` (see *Database download* in `PORTABLE-TROUBLESHOOTING.md`). `npm ci` still needs access to the npm registry, or to a mirror configured with `npm config`.

## Troubleshooting

| Message | Meaning and action |
|---|---|
| `Could not download ...` | Network or proxy problem. Retry, or copy the archive into `build\downloads` (see above). |
| `... does not match the approved checksum` | The file was altered or truncated in transit. Retry; if it persists, do not use that network path. |
| `Not enough free disk space` | Free space on the clone's drive, or clone to another drive. |
| `The application is running from this folder` | Run `STOP-WINDOWS.bat`, then `START-WINDOWS.bat rebuild`. |
| `npm ci` failed | Usually network access to `registry.npmjs.org`. Retry. |
| Error code 15 when starting | Visual C++ Redistributable missing; run the installer named in the message, or use the Microsoft link above. |
| Error code 25 when starting | The MongoDB download failed, or there was not enough disk space. Start again to continue it (see `PORTABLE-TROUBLESHOOTING.md`). |
| Other error codes | See `PORTABLE-TROUBLESHOOTING.md`; the codes are the same as the supervisor ZIP's. |
| "application folder path is long" warning | Clone to a shorter path such as `C:\Projects\smp`. |

## What has been tested

Tested on the development computer (Windows 11, x64), on two fresh `git clone`s (`core.autocrlf=false`). The paths contained spaces, Latin and CJK characters (`Clone2 Über 測試`). `PATH` was reduced to the Windows folders, so the globally installed Node.js, Python and MongoDB on that computer could not be used. Covered:
- real downloads of both pinned archives (Node.js 41,166,246 bytes; MongoDB 809,171,598 bytes), both verified against the pinned SHA-256 (MongoDB was downloaded by setup at that time; since v1.0.0 the launcher downloads it on first start);
- replacement of a corrupt cached archive;
- setup killed during the MongoDB download (the partial file was discarded and the download redone on the next run);
- setup killed during `npm ci` (`npm ci` was redone, and the downloaded archives reused);
- `npm ci`, the build and assembly, then first start;
- the low-disk-space stop, using a test copy of the script with the threshold raised (clean message; existing application untouched);
- a failed download (clean stop, no partial file, existing application and archive untouched);
- the duplicate-start guard, and concurrent use with the ZIP on the same data;
- synthetic data upload and exports, report history, and isolation from a second user;
- stop, and restart with persisted data;
- `npm test` inside the clone.

Not yet tested: a separate clean Windows 11 computer without the Visual C++ Redistributable.

Fixed during testing: on folder names outside the Windows ANSI code page (for example Chinese characters on a Western-European system), `tar.exe` could not open the archive. Setup and assembly now run `tar` with a relative path.
