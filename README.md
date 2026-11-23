# Smart Meter Platform

Operational analytics platform for smart meter data. Upload Excel/CSV meter
datasets, explore schema and profile quality, run ad-hoc analytics queries, drill
down into individual meters, and export PDF/CSV/XLSX reports — all scoped per user.

## Screenshots

### Login

JWT authentication with registration, password reset, and rate-limited brute-force protection.

![Login screen](docs/screenshots/01-login.png)

### Dashboard

Adaptive dashboard with curated KPI widgets and saved visual layouts.

![Dashboard](docs/screenshots/02-dashboard.png)

### Meters

Meter-level inventory and health view.

![Meters](docs/screenshots/03-meters.png)

### Analytics

Schema-aware analytics workspace with query, recommendations, and meter drill-down.

![Analytics](docs/screenshots/04-analytics.png)

### Reports

PDF, CSV, and XLSX report generation over any dataset.

![Reports](docs/screenshots/05-reports.png)

### Settings

Notification preferences and password management.

![Settings](docs/screenshots/06-settings.png)

## Features

- **Dataset ingestion** — XLSX/CSV upload via Multer with schema detection, schema
  comparison, and per-dataset quality scoring.
- **Analytics workspace** — persisted per-user workspace layouts, ad-hoc queries,
  meter drill-down, and automated recommendations.
- **Reporting** — PDF (PDFKit), CSV, and XLSX exports including summary variants.
- **Access control** — every route requires authentication. A central role-permission
  matrix (`server/src/config/permissions.js`) restricts user management and audit logs
  to `ADMIN` and uploads to `ADMIN`/`MANAGER`/`ANALYST` (`VIEWER` is read-only).
  Datasets are private to their owner for every role, `ADMIN` included; an owner can
  grant a specific user revocable read-only access. See
  [docs/ROLE-PERMISSION-MATRIX.md](docs/ROLE-PERMISSION-MATRIX.md).
- **Password reset** — Gmail app-password transport (nodemailer) with SHA-256 hashed,
  single-use, 32-byte random tokens.
- **Hardening** — Helmet security headers and CSP, origin-pinned CORS, and per-route
  rate limiting (auth, upload, report generation, report history, recommendation, analytics).
- **Report history** — reconciliation and multi-source PDF/CSV/XLSX exports are kept with their
  metadata and can be downloaded again by their owner only.
- **Local-only privacy (Windows packaging)** — the app and MongoDB listen on `127.0.0.1` only,
  MongoDB runs with authentication, the JWT and database secrets are generated on first start and
  stored in the user's data folder (never on command lines or in logs), the data folder is restricted
  to the Windows user, and nothing is sent to external services.

## Stack

- **Frontend**: React 19, Vite 7, Tailwind CSS 3, DaisyUI 4, React Router 7, Axios, Recharts;
  fonts and icons are bundled locally (no CDN, works offline)
- **Backend**: Node.js, Express 5
- **Database**: MongoDB, Mongoose 8
- **Auth**: JWT (`jsonwebtoken`), bcrypt password hashing
- **Security**: Helmet, CORS, express-rate-limit
- **Files/Reports**: Multer, Papa Parse, read-excel-file, write-excel-file, PDFKit
- **Tooling**: npm workspaces (one `package-lock.json`), ESLint, Prettier, Vitest, dotenv
- **Windows packaging**: pinned Node.js 26.13.1 and MongoDB Community Server 8.0.38, checked by SHA-256

## Structure

```
client/                 Vite React app
  src/components/       UI and feature components
  src/pages/            Route-level screens
server/                 Express API
  src/config/           Environment validation
  src/controllers/      HTTP layer
  src/services/         Business logic
  src/repositories/     Data access
  src/middleware/       Auth, authorization, rate limits, security headers
  src/models/           Mongoose schemas
portable/               Windows launcher, BAT files, staging tool, licence notices
docs/                   Guides, reports and README imagery
```

## Run it on Windows 11 (clone and run)

For evaluators on Windows 11 x64. Node.js, MongoDB, Python, Docker and WSL do **not** need to be
installed; Git (or GitHub's "Download ZIP") and an internet connection for the first start are enough.
The first start downloads MongoDB Community Server 8.0.38 from MongoDB's official server and verifies its SHA-256;
MongoDB is not included in this repository or in the Windows package.

```bat
git clone https://github.com/vipulojha/smart-meter-platform.git
cd smart-meter-platform
START-WINDOWS.bat
```

`START-WINDOWS.bat` downloads the pinned Node.js and MongoDB archives, refuses them unless their SHA-256
matches `portable/config/runtime-sources.json`, runs `npm ci` from the committed lockfile with that Node.js,
builds the client, and assembles the same application the supervisor ZIP contains in `build\portable-app`
(ignored by Git). It then starts it: the first start asks for the administrator account in the console
window, and the browser opens `http://127.0.0.1:5000/`. Stop with `STOP-WINDOWS.bat` or by closing the
window. After pulling new code, run `START-WINDOWS.bat rebuild`. Details, requirements and troubleshooting:
[docs/WINDOWS-CLONE-AND-RUN.md](docs/WINDOWS-CLONE-AND-RUN.md).

## Supervisor ZIP

The supervisor receives a self-contained ZIP (bundled runtimes, production dependencies, built client,
licence notices) and double-clicks `START-HERE.bat`. See
[docs/PORTABLE-INSTALLATION.md](docs/PORTABLE-INSTALLATION.md) and
[docs/PORTABLE-USER-GUIDE.md](docs/PORTABLE-USER-GUIDE.md). **No distributable ZIP has been released
yet**: the open licensing decisions in [docs/PHASE-11-LICENSING-DECISIONS.md](docs/PHASE-11-LICENSING-DECISIONS.md)
and a clean-machine test must be completed first ([docs/GITHUB-RELEASE-CHECKLIST.md](docs/GITHUB-RELEASE-CHECKLIST.md)).

**Data location** (both ways of running): `%LOCALAPPDATA%\SmartMeterPlatform` — database, uploads,
reports, keys, logs and backups. It is outside the application and source folders, restricted to the
Windows user, and is never deleted by setup, rebuilds or updates. `BACKUP.bat` writes checked backups to
its `backups` folder; `RESTORE.bat` moves current data to `recovery` before restoring
([docs/PORTABLE-BACKUP-RESTORE.md](docs/PORTABLE-BACKUP-RESTORE.md)).

**Requirements and limits**: Windows 11 x64 only (no Windows 10, no ARM); the Microsoft Visual C++
2015-2022 Redistributable (x64), which MongoDB needs and which is detected but not bundled; about 2 GB
for the ZIP install, about 5 GB free for clone-and-run setup; single computer, local use only
(`127.0.0.1`). Behaviour on a clean Windows 11 machine has not yet been verified.

## Developer setup (any OS)

```bash
npm install          # installs both workspaces
cp .env.example .env # then edit values (see below)
npm run dev          # Vite client on :5173
npm start            # Express API on :5000
```

### Environment

Copy `.env.example` to `.env` and fill in the blanks. Only `JWT_SECRET` is
mandatory for development; `MONGODB_URI` is required unless
`USE_MEMORY_DB=true`.

| Variable | Required | Notes |
| --- | --- | --- |
| `PORT` | yes | API port, default `5000` |
| `CLIENT_URL` | yes | Validated URL; also the CORS origin and CSP connect-src |
| `EXTRA_CLIENT_URLS` | no | Comma-separated extra browser origins for CORS/CSP (e.g. the deployed frontend origin) |
| `JWT_SECRET` | yes | Must be non-placeholder and >= 32 chars in production |
| `JWT_EXPIRES_IN` | yes | e.g. `1d` |
| `MONGODB_URI` | yes\* | \*Not needed when `USE_MEMORY_DB=true` |
| `ADMIN_SEED_*` | no | Set `ADMIN_SEED_ENABLED=true` to create a bootstrap admin |
| `MAIL_ENABLED`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` | no | Required only to send password-reset mail |
| `REPORT_RATE_LIMIT_*`, `REPORT_HISTORY_RATE_LIMIT_*` | no | Separate generation (default 20/15 min) and history (default 300/15 min) limits |

`server/.env.example` and `client/.env.example` mirror this for the two workspaces.

### Deployment

The frontend defaults to same-origin API requests (`/api`). Deploy the built
`client/dist` behind a reverse proxy that serves the static files and forwards
`/api` to the API server — no frontend environment variable is required. If the
API instead lives on a different origin, build the client with
`VITE_API_BASE_URL=https://api.example.com` and add the frontend origin to
`EXTRA_CLIENT_URLS` on the server so CORS and CSP allow it. Never use a
wildcard origin.

> Production hardening is enforced at boot: `validateEnv()` refuses to start if
> `JWT_SECRET` is a known placeholder, is shorter than 32 characters, if
> `USE_MEMORY_DB` is enabled, or if `MONGODB_URI` is not a valid
> `mongodb:`/`mongodb+srv:` URL. See `server/src/config/env.js`.

## Scripts

| Command | Action |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Production client build |
| `npm start` | Start the API |
| `npm test` | Vitest run (client + server) |
| `npm run test:watch` | Vitest watch mode |
| `npm run test:coverage` | Vitest with V8 coverage |
| `npm run lint` | ESLint for client, server and `portable/` |
| `npm run format` | Prettier check |
| `npm run check:secrets` | Scan the repository for accidental secrets |

## Testing

Server-side integration tests use Supertest against the Express app, including
cross-user isolation, owner-issued dataset grants, the role-permission matrix,
separate report rate limits, admin authorization, registration, and export regression
suites.

## Licence

Proprietary. Copyright (c) 2026 Vipul Ojha. All rights reserved. See [NOTICE.md](NOTICE.md). Third-party
components keep their own licences (`portable/licenses/`).

## Documentation

- [Project Overview](docs/PROJECT-OVERVIEW.md) — Problem statement, objectives, scope, technologies
- [How It Works](docs/HOW-IT-WORKS.md) — Architecture, data flow, authentication, authorization
- [User Guide](docs/USER-GUIDE.md) — Step-by-step workflows for authenticated users
- [Demo Script](docs/DEMO-SCRIPT.md) — Reproducible 10-15 minute supervisor demonstration
- [Verification Report](docs/VERIFICATION.md) — Test results, lint, build, security checks
- [Role & Permission Matrix](docs/ROLE-PERMISSION-MATRIX.md) — Roles, dataset ownership, sharing grants, ADMIN limits
- [Windows Clone and Run](docs/WINDOWS-CLONE-AND-RUN.md) — `START-WINDOWS.bat` setup, requirements, troubleshooting
- [Portable Installation](docs/PORTABLE-INSTALLATION.md), [User Guide](docs/PORTABLE-USER-GUIDE.md),
  [Backup and Restore](docs/PORTABLE-BACKUP-RESTORE.md), [Troubleshooting](docs/PORTABLE-TROUBLESHOOTING.md) — supervisor ZIP
- [Packaging Architecture](docs/PHASE-11A-PACKAGING-ARCHITECTURE.md), [Security Audit](docs/PHASE-11B-SECURITY-AUDIT.md),
  [Portable Completion Report](docs/PHASE-11C-11E-COMPLETION-REPORT.md), [Pre-release Verification](docs/PHASE-11-PRE-11F-VERIFICATION-REPORT.md)
- [Licensing Decisions](docs/PHASE-11-LICENSING-DECISIONS.md) — MongoDB SSPL, project licence, third-party notices
- [Release Checklist](docs/GITHUB-RELEASE-CHECKLIST.md) and [Release Manifest](docs/RELEASE-MANIFEST.md)

## Verification

Run the full verification suite:

```bash
npm run check:secrets   # Scan for exposed credentials
npm run lint            # ESLint for client, server and portable/
npm run build           # Production client build
npm test                # Vitest: client, server and portable launcher
```

**Test results (2026-11-22, this working tree)**: 53 test files, 700 tests passing; lint, build and
secret scan clean; `npm audit --omit=dev` 0 vulnerabilities. Evidence and the Windows end-to-end checks:
[docs/GITHUB-REFRESH-AUDIT.md](docs/GITHUB-REFRESH-AUDIT.md). A clean Windows 11 machine has not yet been tested.