# Smart Meter Platform — Architecture & Data Flow

**Prepared by: Vipul Ojha**

---

## Frontend Architecture

### Entry Point
```
client/src/main.jsx → client/src/App.jsx → client/src/routes/AppRoutes.jsx
```

### Routing
Routes are protected by React Router 7 with:
- `GuestRoute`: Redirects authenticated users away from login/register
- `ProtectedRoute`: Requires JWT authentication
- `PermissionRoute`: Requires a role permission (`users:manage`, `audit:read`, `datasets:create`); the list comes from the server on login and `/api/auth/me`

### Data Flow
```
Client Page → Client Service → API Client (axios) → Backend API → Service → Model
```

### UI Components
Located in `client/src/components/`:
- `ui/`: Reusable primitives (Button, Input, Modal, DataTable, etc.)
- `auth/`: Authentication components (AuthCard, AuthDivider, RememberMe)
- `layout/`: AppShell, Topbar, Sidebar
- `upload/`: FileDropzone, UploadToolbar, ValidationAlert
- `datasets/`, `analytics/`, `reports/`: Feature-specific components

---

## Backend Architecture

### Application Factory Pattern
All backend tests use `createApp(env)` to instantiate isolated Express apps:

```
server/src/app.js: createApp(env)
  └─ Express app with injected authConfig
  └─ Security headers via createSecurityHeadersMiddleware()
  └─ CORS restricted to configured origins
```

### Route → Controller → Service Pattern

| Route | Controller | Service | Model |
|-------|------------|---------|-------|
| `GET /api/auth/me` | authController.me | authService | User |
| `POST /api/auth/login` | authController.login | authService | User |
| `GET /api/datasets/:uploadId` | datasetController.details | datasetAccessService | Dataset |
| `GET /api/datasets/:uploadId/schema` | datasetController.schema | datasetSchemaService | Dataset |
| `GET /api/datasets/:uploadId/profile` | datasetController.profile | datasetProfileService | Dataset |
| `GET /api/datasets/:uploadId/lineage` | datasetController.lineage | datasetLineageService | Dataset |
| `POST /api/analytics/:uploadId/query` | analyticsController.query | analyticsEngineService | - |
| `GET /api/reports/:uploadId/:reportType` | reportController.generate | reportGenerationService | Dataset |

---

## Authentication Flow

### JWT Token Lifecycle
```
1. User submits credentials (POST /api/auth/login)
2. authService.loginUser() → verifies password + generates JWT
3. JWT includes: sub (userId), email, role, tokenVersion
4. Token expires per JWT_EXPIRES_IN (default: 1d)
5. Client stores token in memory (httpOnly cookie or localStorage)
6. Each protected request: Authorization: Bearer <token>
7. authenticate middleware verifies JWT and attaches req.user
8. requirePermission(<permission>) checks the role against server/src/config/permissions.js, returns 403 if denied
```

### Token Revocation
- `tokenVersion` in user document increments on password change
- JWT includes `tokenVersion` claim
- Mismatch = invalid token (forces re-login)

---

## Dataset Upload & Parsing Flow

```
File selection (browser)
    ↓
Multer (multipart) → server/src/services/upload/uploadService.js
    ↓
File saved to temp storage with Dataset record
    ↓
ParseService (CSV via PapaParse, XLSX via read-excel-file)
    ↓
Schema validation & quality scoring
    ↓
Dataset status: UPLOADED or FAILED
```

**Validation**: File size limits, MIME type check (CSV/XLSX only), malformed file detection.

---

## Analytics Data Flow

```
User uploads dataset
    ↓
Dataset stored in MongoDB with ownership (uploadedBy)
    ↓
Analytics service reads dataset columns
    ↓
Domain metrics calculated (min/max/count/null ratio)
    ↓
Meter drilldown: groups by meter ID, computes per-meter stats
    ↓
Recommendations: suggest visualizations based on data types
```

---

## Report Generation Flow

### Report Types (from `client/src/services/reportService.js`)
- `profile`: Dataset Summary Report
- `quality`: Data Quality Report  
- `analytics`: Dataset Insights Report
- `schema-comparison`: Column Comparison Report
- `dashboard`: Dashboard Summary Report

### Export Formats
- PDF (`pdfkit`): Full formatted reports
- CSV (`papaparse`): Tabular data exports
- XLSX (`write-excel-file`): Spreadsheet with multiple sheets

### Export Pipeline
```
POST /api/reports/reconciliation/report
    ↓
reportGenerationService.generateReport()
    ↓
Export presentation layer (PDF/CSV/XLSX builders)
    ↓
File streamed to client as download
```

---

## Authorization Boundaries

### Dataset Ownership and Grants
Every dataset path (details, preview, schema, profile, lineage, analytics, drilldown, recommendations, comparison, reconciliation/multi-source sources, reports, exports, report history) goes through one service:

```javascript
// server/src/services/datasets/datasetAccessService.js
assertCanAccessDataset(uploadId, { userId }, { requireOwner })
// owner → allowed
// active owner-issued READ grant (not revoked, not expired) → allowed unless requireOwner
// anything else → 404 'Uploaded dataset not found.' (same as a missing dataset)
getDatasetAccessFilter({ userId }) // owned + actively granted datasets, for lists and counts
```

Role is not consulted: ADMIN has no implicit dataset access. Grants are created and revoked only by the owner (`/api/datasets/:uploadId/grants`), are re-checked on every request, and are audited. Derived datasets require ownership of every source.

### Role Permissions
Defined once in `server/src/config/permissions.js` and enforced by `requirePermission()`:

| Permission | Roles |
|---|---|
| `users:manage` | ADMIN |
| `audit:read` | ADMIN |
| `datasets:create` (upload, derived datasets) | ADMIN, MANAGER, ANALYST |
| `reports:generate` | ADMIN, MANAGER, ANALYST, VIEWER |

Self-registration creates ANALYST accounts. See [ROLE-PERMISSION-MATRIX.md](ROLE-PERMISSION-MATRIX.md) for the full matrix.

---

## Error Handling

### API Error Contract
```javascript
{
  success: false,
  error: string,
  details?: { code?: string }
}
```

### Middleware Chain
```
Request → Security Headers → Diagnostics → CORS → JSON body parser
    ↓
Route handler → authenticate → authorize → controller
    ↓
ErrorHandler middleware (catches all errors)
```

---

## Database Models

### User (server/src/models/User.js)
- `name`, `email`, `passwordHash`, `role`, `status`
- `notificationPreferences`: uploads, qualityAlerts, reportStatus, schemaChanges, system
- `tokenVersion`: for JWT revocation

### Dataset (server/src/models/Dataset.js)
- `filename`, `originalName`, `size`, `mimeType`, `status`
- `uploadedBy`: ObjectId ref to User
- `uploadRequestId`: optional external tracking ID
- `storagePath`: temp file location

---

## Rate Limiting

Applied per-route via `middleware/rateLimiters.js`:
- Auth: 5 requests / 15 min (`AUTH_RATE_LIMIT_MAX=5`)
- Upload: 10 requests / 1 hour (`UPLOAD_RATE_LIMIT_MAX=10`)
- Report generation/export: 20 requests / 15 min (`REPORT_RATE_LIMIT_MAX=20`)
- Report history (list + re-download): 300 requests / 15 min, separate counter (`REPORT_HISTORY_RATE_LIMIT_MAX=300`)
- Analytics: 600 requests / 15 min (`ANALYTICS_RATE_LIMIT_MAX=600`)
- Recommendation: 20 requests / 15 min