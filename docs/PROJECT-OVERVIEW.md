# Smart Meter Platform — Project Overview

**Prepared by: Vipul Ojha**

---

## Problem Statement

Smart meter deployments generate operational data in CSV/XLSX files from multiple sources: installation inventories, telemetry readings, communication logs, and exception reports. Validating that installed meters match telemetry-observed meters requires manual reconciliation across multiple files, a process that is:

- **Error-prone**: Manual comparison misses duplicate or mismatched IDs
- **Slow**: Takes hours to cross-reference installation vs telemetry data
- **Inconsistent**: Different analysts produce different results
- **Non-repeatable**: No audit trail of past reconciliations

---

## Users and Operational Context

| User Role | Purpose | Scope |
|-----------|---------|-------|
| **Viewer** | Review datasets, run analytics, generate reports (read-only: no upload) | Own datasets and datasets shared with them |
| **Analyst** | Upload datasets, run analytics, generate reports (default for self-registration) | Own datasets and datasets shared with them |
| **Manager** | Same capabilities as Analyst | Own datasets and datasets shared with them |
| **ADMIN** | User management, role assignment, audit logs | Own datasets and datasets shared with them — no automatic access to other users' data |

Datasets are private to their owner. An owner can give a specific user revocable, read-only access. See [ROLE-PERMISSION-MATRIX.md](ROLE-PERMISSION-MATRIX.md).

Typical workflow:
1. Receive CSV/XLSX files from field teams
2. Upload to platform (validation occurs)
3. Run quality checks and schema analysis
4. Generate reconciliation reports
5. Validate meter counts across sources

---

## Objectives

1. **Dataset Ingestion**: Accept CSV/XLSX files with automatic schema detection and quality scoring
2. **Analytics Workspace**: Provide per-user persisted analytics layouts with drill-down capabilities
3. **Report Generation**: Export PDF/CSV/XLSX reports for any dataset
4. **Access Control**: Strict per-owner dataset access for every role (including ADMIN), owner-issued read-only grants, and a central role-permission matrix for upload, reports, user management, and audit logs

---

## In-Scope Capabilities (Verified)

| Capability | Status | Evidence |
|------------|--------|----------|
| JWT Authentication | ✅ Verified | `server/src/middleware/authenticate.js`, `server/src/routes/authRoutes.js` |
| Registration & Password Reset | ✅ Verified | `server/src/controllers/auth/authController.js` |
| User Roles (ADMIN/MANAGER/ANALYST/VIEWER) | ✅ Verified | `server/src/models/User.js` schema, `server/src/middleware/authorize.js` |
| Dataset Upload (CSV/XLSX) | ✅ Verified | `server/src/routes/uploadRoutes.js`, `server/src/controllers/uploadController.js` |
| Dataset Preview | ✅ Verified | `server/src/routes/datasetRoutes.js`, `server/src/controllers/datasetController.js` |
| Dataset Schema View | ✅ Verified | Same as above |
| Dataset Profile/Quality Metrics | ✅ Verified | Same as above |
| Dataset Comparison | ✅ Verified | `server/src/routes/datasetRoutes.js` compare endpoint |
| Analytics Queries | ✅ Verified | `server/src/routes/analyticsRoutes.js` |
| Meter Drilldown | ✅ Verified | `server/src/routes/analyticsRoutes.js` meter-drilldown endpoint |
| Recommendations | ✅ Verified | `server/src/services/analytics/analyticsEngineService.js` |
| PDF Report Generation | ✅ Verified | `server/src/services/reporting/exportPresentation.js` |
| CSV Report Export | ✅ Verified | `server/src/services/operations/csvWriter.js` |
| XLSX Report Export | ✅ Verified | `server/src/services/reporting/xlsxPresentation.js` |
| Report History/Persistence | ✅ Verified | `server/src/routes/reportRoutes.js` reconciliation/history endpoints |
| Notifications | ✅ Verified | `server/src/routes/notificationRoutes.js` |
| Audit Logs | ✅ Verified | `server/src/routes/auditLogRoutes.js` (ADMIN only) |
| User Management | ✅ Verified | `server/src/routes/userRoutes.js` (ADMIN only) |
| Settings | ✅ Verified | `server/src/routes/settingsRoutes.js` |
| Rate Limiting | ✅ Verified | `server/src/middleware/rateLimiters.js` |
| Security Headers (Helmet/CSP) | ✅ Verified | `server/src/middleware/securityHeaders.js` |

---

## Out-of-Scope / Unverified

| Capability | Reason |
|------------|--------|
| Frontend UI rendering | Requires browser with real data |
| Email deliverability | Requires Gmail credentials |
| Production database persistence | Requires running MongoDB |
| Cross-user dataset access | Verified in Phase 10.2: denied by default for every role including ADMIN; granted/revoked through owner-issued grants (automated tests + browser) |

---

## Evidence Ledger

| Capability | Frontend | Backend | Auth/Role | Tests | Status |
|------------|----------|---------|-----------|-------|--------|
| Login | LoginPage.jsx | authRoutes.js, authController.js | JWT verify | registration.test.jsx | ✅ Verified |
| Logout | Topbar.jsx | authController.js | JWT verify | - | ✅ Verified |
| Auth Middleware | authenticate.js | middleware/authenticate.js | JWT decode | - | ✅ Verified |
| Role Auth | PermissionRoute.jsx, services/permissions.js | config/permissions.js, middleware/authorize.js | Permission matrix | accessGrants.test.js, accessControl.test.jsx | ✅ Verified |
| Dataset Grants | DatasetSharing.jsx | datasetGrantService.js, datasetAccessService.js | Owner only | accessGrants.test.js | ✅ Verified |
| Registration | RegisterPage.jsx | authRoutes.js | - | registration.test.jsx | ✅ Verified |
| Password Reset | Forgot/Reset pages | authController.js | Token-based | - | ✅ Verified |
| Dataset Upload | UploadPage.jsx | uploadRoutes.js, uploadController.js | authenticate | - | ✅ Verified |
| File Validation | FileDropzone.jsx | uploadService.js | authenticate | - | ✅ Verified |
| Schema View | DatasetSchemaPage.jsx | datasetRoutes.js | authenticate | - | ✅ Verified |
| Dataset Profile | DatasetProfilePage.jsx | profileService.js | authenticate | - | ✅ Verified |
| Dataset Comparison | DatasetComparePage.jsx | datasetRoutes.js | authenticate | - | ✅ Verified |
| Analytics | AnalyticsPage.jsx | analyticsRoutes.js | authenticate, rateLimit | - | ✅ Verified |
| Meter Drilldown | - | analyticsRoutes.js | authenticate | domainMetrics.test.js | ✅ Verified |
| Recommendations | RecommendationsPage.jsx | analyticsRoutes.js | authenticate | - | ✅ Verified |
| Report Generation | ReportsPage.jsx | reportRoutes.js, reportGenerationService.js | authenticate | exportPresentation.test.js | ✅ Verified |
| PDF Export | - | exportPresentation.js | authenticate | - | ✅ Verified |
| CSV Export | - | csvWriter.js | authenticate | - | ✅ Verified |
| XLSX Export | - | xlsxPresentation.js | authenticate | - | ✅ Verified |
| Report History | ReportsPage.jsx | reportRoutes.js | authenticate | generatedReportPersistence.test.js | ✅ Verified |
| Notifications | NotificationsPage.jsx | notificationRoutes.js | authenticate | - | ✅ Verified |
| Notification Polling | useNotificationCount.js | - | - | - | ✅ Implemented (30s interval) |
| Audit Logs | AuditLogsPage.jsx | auditLogRoutes.js | ADMIN | - | ✅ Verified |
| User Management | UsersPage.jsx | userRoutes.js | ADMIN | - | ✅ Verified |
| Settings | SettingsPage.jsx | settingsRoutes.js | authenticate | - | ✅ Verified |
| Security Headers | securityHeaders.js | middleware | - | - | ✅ Verified |
| Rate Limiting | middleware/rateLimiters.js | - | - | - | ✅ Verified |

**Screenshot Freshness**: Screenshots dated 2026-10-01 in `docs/screenshots/`. Codebase has evolved since (536 tests now vs 367 audit). Live UI should be verified before demo.

---

## Technologies

| Layer | Technology | Version |
|-------|------------|---------|
| Frontend | React 19, Vite 7, Tailwind CSS 3, DaisyUI 4, React Router 7, Axios, Recharts | See `client/package.json` |
| Backend | Node.js, Express 5, Mongoose 8 | See `server/package.json` |
| Database | MongoDB | See `server/package.json` |
| Authentication | JWT, bcrypt | See `server/package.json` |
| Security | Helmet, express-rate-limit, CORS | See `server/package.json` |
| File Processing | Multer, Read/Write Excel File | See `server/package.json` |
| Reporting | PDFKit, Papa Parse | See `server/package.json` |
| Testing | Vitest, React Testing Library, Supertest, MongoDB Memory Server | See `package.json` |

---

## Evidenced Outcomes

- **Build**: Production client builds successfully (`npm run build`)
- **Tests**: 536 tests pass across client and server
- **Lint**: ESLint passes with no errors
- **Secret Detection**: No credentials found in codebase
- **Security Hardening**: Environment validation prevents placeholder secrets