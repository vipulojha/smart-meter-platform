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
- **Access control** — every route requires authentication; user management and audit
  logs are restricted to `ADMIN`. Datasets are ownership-scoped, so users cannot read
  each other's uploads.
- **Password reset** — Gmail app-password transport (nodemailer) with SHA-256 hashed,
  single-use, 32-byte random tokens.
- **Hardening** — Helmet security headers and CSP, origin-pinned CORS, and per-route
  rate limiting (auth, upload, report, recommendation, analytics).

## Stack

- **Frontend**: React 19, Vite, Tailwind CSS, DaisyUI, React Router, TanStack Query,
  Axios, React Hook Form, Zod, Recharts
- **Backend**: Node.js, Express 5
- **Database**: MongoDB, Mongoose 8
- **Auth**: JWT (`jsonwebtoken`), bcrypt password hashing
- **Security**: Helmet, CORS, express-rate-limit
- **Files/Reports**: Multer, PDFKit, SheetJS (xlsx)
- **Tooling**: npm workspaces, ESLint, Prettier, Vitest, dotenv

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
docs/screenshots/       README imagery
```

## Getting Started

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
| `npm run lint` | ESLint both workspaces |
| `npm run format` | Prettier check |

> **Portability caveat:** the `scripts` in the root `package.json` currently
> hardcode a Windows Node path (`C:\Progra~1\nodejs\node.exe`). They work on this
> machine but will fail on other platforms and in CI. Replace them with the plain
> equivalents (`vite`, `node src/server.js`, `vitest`) to make the repo portable.

## Testing

Server-side integration tests use Supertest against the Express app, including
cross-user isolation, admin authorization, registration, and export regression
suites.