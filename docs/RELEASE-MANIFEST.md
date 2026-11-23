# Release Manifest

> **Historical (2026-11-22).** Superseded by `RELEASE-v1.0.0-CHECKLIST.md`. Since v1.0.0 the ZIP no longer contains `runtime\mongodb\` or `MONGODB-SOURCE-OFFER.txt`, because MongoDB is downloaded on first start.

Date: 2026-11-22. **No release has been made.** This manifest describes the proposed Git commit and the planned supervisor ZIP, as measured on the internal test package. That package is labelled NOT FOR DISTRIBUTION and exists only in a scratch folder on the development computer.

## Supervisor ZIP (planned contents)

The ZIP is built by `portable/tools/stage-portable.mjs` from the merged source, with the two pinned runtime archives.

| Item | Measured on the internal test package |
|---|---|
| Compressed size | 83.5 MB |
| Unpacked size | 219.4 MB, 4,351 files |
| `runtime\node\node.exe` | Node.js 26.13.1, 95.5 MB. Official archive SHA-256 `e2edda75…a2474f1f7`; executable SHA-256 recorded in `config\runtime-manifest.json` and `runtime\node\node.exe.sha256`, and checked at every start. |
| `runtime\mongodb\bin\mongod.exe` | MongoDB Community Server 8.0.38, 74.3 MB, the only file taken from the archive (no other tools, no debug symbols). Archive SHA-256 `85147ae3…811883d3de`. |
| `runtime\mongodb\` notices | `LICENSE-Community.txt` (SSPL v1), `MPL-2`, `THIRD-PARTY-NOTICES`, `README`, unchanged |
| `app\server\` | Server source (no tests) plus production `node_modules`: 147 packages in 136 top-level folders, 48.8 MB with the client |
| `app\client\dist\` | Built web client, 5.3 MB, with bundled fonts (no CDN) |
| `scripts\` | Launcher scripts (no tests) and `run.cmd` |
| Root files | `START-HERE.bat`, `STOP.bat`, `BACKUP.bat`, `RESTORE.bat`, `DIAGNOSTICS.bat`, `README-FIRST.txt`, `VERSION.txt` (1.0.0), `CHANGELOG.txt` |
| `docs\` | `PORTABLE-INSTALLATION.md`, `PORTABLE-USER-GUIDE.md`, `PORTABLE-BACKUP-RESTORE.md`, `PORTABLE-TROUBLESHOOTING.md` |
| `licenses\` | `README.txt`, `MONGODB-SOURCE-OFFER.txt` (contact **not yet filled**), `npm-server-licenses.txt` (147 entries), `npm-client-licenses.txt` (84 entries, with 13 vendored d3 licences), `pdfkit-afm.txt`, `fonts\` (OFL and Apache-2.0), `upstream\` (6 collected texts) |
| `config\runtime-manifest.json` | App version, runtime versions and executable hashes |

**Not in the ZIP:** `.env` files or generated secrets, database files, uploads, reports, backups, logs, diagnostics, development dependencies, application tests or fixtures, customer data, `.git`, agent configuration, PDB symbols, Visual C++ DLLs. All of these were checked on the test package. Third-party npm packages keep the files they publish, for example papaparse's own sample CSVs and source maps.

**Data** is created on first start in `%LOCALAPPDATA%\SmartMeterPlatform`, never inside the extracted folder.

**Prerequisite not bundled:** the Microsoft Visual C++ 2015-2022 Redistributable (x64). The launcher detects it (exit 15) and links to Microsoft's official page.

The internal test package had a SHA-256 of `A83D1901B315CC88BB5EE5EDBBFFA187CCA06F541985610E9B8B3A0FACC6851B`. That hash identifies only that test build; a release build will differ.

## Git commit inventory

Status is relative to `HEAD` `24d95b1`: `M` modified, `D` deleted, `A` new. The list was generated from the allowlist used for the fresh-clone test.

Total 287 paths (A=169, M=117, D=1).

    A  .claude/.gitignore
    A  .claude/commands/explore.md
    A  .claude/commands/fix.md
    A  .claude/commands/implement.md
    A  .claude/commands/plan.md
    A  .claude/commands/verify.md
    M  .env.example
    A  .gitattributes
    M  .gitignore
    A  CLAUDE.md
    M  client/index.html
    M  client/package.json
    A  client/public/robots.txt
    M  client/src/App.jsx
    A  client/src/assets/fonts/files/inter-cyrillic.woff2
    A  client/src/assets/fonts/files/inter-cyrillic-ext.woff2
    A  client/src/assets/fonts/files/inter-greek.woff2
    A  client/src/assets/fonts/files/inter-greek-ext.woff2
    A  client/src/assets/fonts/files/inter-latin.woff2
    A  client/src/assets/fonts/files/inter-latin-ext.woff2
    A  client/src/assets/fonts/files/inter-vietnamese.woff2
    A  client/src/assets/fonts/files/jetbrains-mono-cyrillic.woff2
    A  client/src/assets/fonts/files/jetbrains-mono-cyrillic-ext.woff2
    A  client/src/assets/fonts/files/jetbrains-mono-greek.woff2
    A  client/src/assets/fonts/files/jetbrains-mono-latin.woff2
    A  client/src/assets/fonts/files/jetbrains-mono-latin-ext.woff2
    A  client/src/assets/fonts/files/jetbrains-mono-vietnamese.woff2
    A  client/src/assets/fonts/files/material-symbols-outlined-fallback.woff2
    A  client/src/assets/fonts/fonts.css
    A  client/src/assets/fonts/LICENSES/Inter-OFL.txt
    A  client/src/assets/fonts/LICENSES/JetBrainsMono-OFL.txt
    A  client/src/assets/fonts/LICENSES/MaterialSymbols-Apache-2.0.txt
    M  client/src/components/analytics/VisualizationCard.jsx
    D  client/src/components/auth/AdminRoute.jsx
    M  client/src/components/auth/AuthCard.jsx
    M  client/src/components/auth/AuthHeader.jsx
    A  client/src/components/auth/PermissionRoute.jsx
    A  client/src/components/datasets/DatasetLineage.jsx
    A  client/src/components/datasets/DatasetSharing.jsx
    M  client/src/components/datasets/DatasetWorkflow.jsx
    M  client/src/components/layout/Sidebar.jsx
    M  client/src/components/layout/Topbar.jsx
    A  client/src/components/reports/MultiSourceReportWizard.jsx
    A  client/src/components/reports/MultiSourceReportWizard.test.jsx
    A  client/src/components/reports/ReportWizard.jsx
    A  client/src/components/reports/ReportWizard.test.jsx
    M  client/src/components/ui/Button.jsx
    A  client/src/components/ui/ConfirmDialog.jsx
    M  client/src/components/ui/DataTable.jsx
    M  client/src/components/ui/EmptyState.jsx
    M  client/src/components/ui/index.js
    M  client/src/components/ui/Input.jsx
    M  client/src/components/ui/Modal.jsx
    M  client/src/components/ui/Select.jsx
    M  client/src/components/upload/FileDropzone.jsx
    M  client/src/components/upload/UploadEmptyState.jsx
    M  client/src/components/upload/UploadProgress.jsx
    A  client/src/hooks/useConfirmDialog.jsx
    A  client/src/hooks/useNotificationCount.js
    A  client/src/hooks/useRegistrationEnabled.js
    M  client/src/index.css
    M  client/src/layouts/AppShell.jsx
    M  client/src/layouts/AuthLayout.jsx
    M  client/src/main.jsx
    M  client/src/pages/AnalyticsPage.jsx
    M  client/src/pages/AuditLogsPage.jsx
    M  client/src/pages/auth/ForgotPasswordPage.jsx
    M  client/src/pages/auth/LoginPage.jsx
    M  client/src/pages/auth/RegisterPage.jsx
    M  client/src/pages/auth/ResetPasswordPage.jsx
    M  client/src/pages/auth/UnauthorizedPage.jsx
    A  client/src/pages/CombinePage.jsx
    M  client/src/pages/DashboardPage.jsx
    M  client/src/pages/DatasetComparePage.jsx
    M  client/src/pages/DatasetPreviewPage.jsx
    M  client/src/pages/DatasetProfilePage.jsx
    M  client/src/pages/DatasetSchemaPage.jsx
    M  client/src/pages/GeneratedDashboardPage.jsx
    M  client/src/pages/NotFoundPage.jsx
    M  client/src/pages/NotificationsPage.jsx
    M  client/src/pages/RecommendationsPage.jsx
    M  client/src/pages/ReportsPage.jsx
    A  client/src/pages/ReportsPage.test.jsx
    M  client/src/pages/SettingsPage.jsx
    M  client/src/pages/upload/UploadPageView.jsx
    M  client/src/pages/UploadPage.jsx
    M  client/src/pages/UsersPage.jsx
    M  client/src/routes/AppRoutes.jsx
    M  client/src/services/authService.js
    M  client/src/services/authStorage.js
    A  client/src/services/datasetOperationService.js
    M  client/src/services/datasetService.js
    M  client/src/services/notificationService.js
    A  client/src/services/permissions.js
    M  client/src/services/reportService.js
    A  client/src/test/accessControl.test.jsx
    A  client/src/test/authForgotPassword.test.jsx
    A  client/src/test/authResetPassword.test.jsx
    A  client/src/test/authStorage.test.js
    M  client/src/test/criticalFlows.test.jsx
    M  client/src/test/generatedDashboard.test.jsx
    A  client/src/test/notificationCount.test.jsx
    A  client/src/test/offlineFonts.test.js
    M  client/src/test/registration.test.jsx
    A  client/src/test/registrationDisabled.test.jsx
    A  client/src/test/theme.test.js
    A  client/src/test/uiPrimitives.test.jsx
    A  client/src/test/VisualizationCard.test.jsx
    M  client/src/utils/dashboardPrioritizer.js
    A  client/src/utils/themeChecks.js
    A  client/src/utils/themeContract.js
    M  client/tailwind.config.js
    A  docs/DEMO-SCRIPT.md
    A  docs/GITHUB-REFRESH-AUDIT.md
    A  docs/GITHUB-RELEASE-CHECKLIST.md
    A  docs/HOW-IT-WORKS.md
    A  docs/PHASE-11A-PACKAGING-ARCHITECTURE.md
    A  docs/PHASE-11B-SECURITY-AUDIT.md
    A  docs/PHASE-11C-11E-COMPLETION-REPORT.md
    A  docs/PHASE-11-LICENSING-DECISIONS.md
    A  docs/PHASE-11-PRE-11F-VERIFICATION-REPORT.md
    A  docs/PORTABLE-BACKUP-RESTORE.md
    A  docs/PORTABLE-INSTALLATION.md
    A  docs/PORTABLE-TROUBLESHOOTING.md
    A  docs/PORTABLE-USER-GUIDE.md
    A  docs/PROJECT-OVERVIEW.md
    A  docs/RELEASE-MANIFEST.md
    A  docs/ROLE-PERMISSION-MATRIX.md
    M  docs/screenshots/01-login.png
    A  docs/screenshots/01-login-browser-verify.png
    M  docs/screenshots/02-dashboard.png
    M  docs/screenshots/03-meters.png
    M  docs/screenshots/04-analytics.png
    M  docs/screenshots/05-reports.png
    M  docs/screenshots/06-settings.png
    A  docs/USER-GUIDE.md
    A  docs/VERIFICATION.md
    A  docs/WINDOWS-CLONE-AND-RUN.md
    A  eslint.config.mjs
    M  package.json
    M  package-lock.json
    A  portable/BACKUP.bat
    A  portable/CHANGELOG.txt
    A  portable/config/runtime-sources.json
    A  portable/DIAGNOSTICS.bat
    A  portable/licenses/MONGODB-SOURCE-OFFER.txt
    A  portable/licenses/pdfkit-afm.txt
    A  portable/licenses/README.txt
    A  portable/licenses/upstream/agent-base@6.0.2.txt
    A  portable/licenses/upstream/fontkit@2.0.4.txt
    A  portable/licenses/upstream/https-proxy-agent@5.0.1.txt
    A  portable/licenses/upstream/sift@17.1.3.txt
    A  portable/licenses/upstream/victory-vendor@37.3.6.txt
    A  portable/licenses/upstream/worker-f@0.1.20.txt
    A  portable/README-FIRST.txt
    A  portable/RESTORE.bat
    A  portable/scripts/backup.mjs
    A  portable/scripts/context.mjs
    A  portable/scripts/data.test.mjs
    A  portable/scripts/diagnostics.mjs
    A  portable/scripts/firstRun.mjs
    A  portable/scripts/healthCheck.mjs
    A  portable/scripts/integrity.mjs
    A  portable/scripts/launcher.mjs
    A  portable/scripts/mongoManager.mjs
    A  portable/scripts/ports.mjs
    A  portable/scripts/processes.test.mjs
    A  portable/scripts/processManager.mjs
    A  portable/scripts/restore.mjs
    A  portable/scripts/run.cmd
    A  portable/scripts/stop.mjs
    A  portable/scripts/system.test.mjs
    A  portable/scripts/windowsCompatibility.mjs
    A  portable/START-HERE.bat
    A  portable/STOP.bat
    A  portable/tools/setup-from-clone.ps1
    A  portable/tools/stage-portable.mjs
    A  portable/VERSION.txt
    M  README.md
    A  scripts/check-secrets.mjs
    A  scripts/check-secrets.test.js
    A  scripts/check-theme.mjs
    M  server/.env.example
    M  server/package.json
    A  server/src/accessGrants.test.js
    M  server/src/app.js
    M  server/src/app.test.js
    M  server/src/config/db.js
    M  server/src/config/env.js
    A  server/src/config/packagedRuntime.js
    A  server/src/config/permissions.js
    A  server/src/config/storagePaths.js
    M  server/src/controllers/auth/authController.js
    M  server/src/controllers/datasetController.js
    A  server/src/controllers/datasetOperationController.js
    M  server/src/controllers/reportController.js
    M  server/src/controllers/userController.js
    M  server/src/crossUserIsolation.test.js
    M  server/src/exportOverhaul.test.js
    A  server/src/httpServer.js
    M  server/src/middleware/authenticate.js
    M  server/src/middleware/authorize.js
    M  server/src/middleware/rateLimiters.js
    M  server/src/middleware/securityHeaders.js
    M  server/src/models/Dataset.js
    A  server/src/models/DatasetGrant.js
    A  server/src/models/GeneratedReport.js
    M  server/src/models/User.js
    A  server/src/packagedMode.test.js
    A  server/src/reportRateLimits.test.js
    M  server/src/routes/auditLogRoutes.js
    M  server/src/routes/authRoutes.js
    A  server/src/routes/clientRoutes.js
    A  server/src/routes/datasetOperationRoutes.js
    M  server/src/routes/datasetRoutes.js
    M  server/src/routes/reportRoutes.js
    M  server/src/routes/uploadRoutes.js
    M  server/src/routes/userRoutes.js
    A  server/src/scripts/bootstrapAdmin.js
    M  server/src/scripts/seedAdmin.js
    A  server/src/securityAudit.test.js
    M  server/src/server.js
    M  server/src/services/analytics/analyticsEngineService.js
    M  server/src/services/analytics/domainMetrics.js
    M  server/src/services/analytics/domainMetrics.test.js
    M  server/src/services/analytics/meterDrilldownService.js
    M  server/src/services/auth/authService.js
    M  server/src/services/datasets/datasetAccessService.js
    A  server/src/services/datasets/datasetGrantService.js
    A  server/src/services/datasets/datasetLineage.test.js
    A  server/src/services/datasets/datasetLineageService.js
    M  server/src/services/datasets/datasetPreviewService.js
    M  server/src/services/datasets/datasetProfileService.js
    M  server/src/services/domains/domainResolution.test.js
    M  server/src/services/domains/profiles/sgm/telemetryFlags.js
    A  server/src/services/domains/telemetryFields.js
    A  server/src/services/domains/telemetryFields.test.js
    A  server/src/services/operations/appendPreview.test.js
    A  server/src/services/operations/appendPreviewService.js
    A  server/src/services/operations/csvWriter.js
    A  server/src/services/operations/datasetSourceService.js
    A  server/src/services/operations/derivedDataset.test.js
    A  server/src/services/operations/derivedDatasetService.js
    A  server/src/services/operations/matchPreview.test.js
    A  server/src/services/operations/matchPreviewService.js
    M  server/src/services/parsing/spreadsheetParser.js
    A  server/src/services/parsing/spreadsheetParser.test.js
    A  server/src/services/parsing/xlsxArchiveGuard.js
    M  server/src/services/recommendations/recommendationService.js
    A  server/src/services/reporting/dashboardSummary.test.js
    M  server/src/services/reporting/exportPresentation.js
    M  server/src/services/reporting/exportPresentation.test.js
    A  server/src/services/reporting/exportReliability.test.js
    A  server/src/services/reporting/generatedReportHistoryService.js
    A  server/src/services/reporting/generatedReportPersistence.test.js
    A  server/src/services/reporting/meterReconciliationService.js
    A  server/src/services/reporting/meterReconciliationService.test.js
    A  server/src/services/reporting/meterReconciliationValidationService.js
    A  server/src/services/reporting/meterReconciliationValidationService.test.js
    A  server/src/services/reporting/multiSourceReport.test.js
    A  server/src/services/reporting/multiSourceReportService.js
    A  server/src/services/reporting/numberFormatPolicy.js
    M  server/src/services/reporting/openpyxl_exporter.py
    A  server/src/services/reporting/reconciliationReportGenerationService.js
    A  server/src/services/reporting/reconciliationReportGenerationService.test.js
    A  server/src/services/reporting/reconciliationReportGenerationService.unit.test.js
    A  server/src/services/reporting/reportArtifactStorageService.js
    A  server/src/services/reporting/reportArtifactStorageService.unit.test.js
    A  server/src/services/reporting/reportExportPythonOff.test.js
    M  server/src/services/reporting/reportExportService.js
    M  server/src/services/reporting/reportGenerationService.js
    M  server/src/services/reporting/reportPdfService.js
    M  server/src/services/reporting/reportTypes.js
    A  server/src/services/reporting/syntheticVerification.test.js
    A  server/src/services/reporting/verificationEvidence.test.js
    A  server/src/services/reporting/xlsxPresentation.js
    M  server/src/services/upload/uploadService.js
    M  server/src/services/users/userManagementService.js
    M  server/src/test/fixtureFactory.js
    M  server/src/test/fixtures/malformed.csv
    M  server/src/test/fixtures/valid.csv
    A  server/src/test/pdfReader.js
    A  server/src/test/pdfReader.test.js
    A  server/src/test/zipReader.js
    A  START-WINDOWS.bat
    A  STOP-WINDOWS.bat
    M  vitest.config.js

### The one deletion

`client/src/components/auth/AdminRoute.jsx`: a 12-line ADMIN-only route guard. It was replaced by `PermissionRoute.jsx`, which checks permissions from the central matrix and is used in `AppRoutes.jsx` and covered by `criticalFlows.test.jsx`. No file in `client/src` or `server/src` still references `AdminRoute`.

### Comparison with the tested clone

Compared ignoring line endings, the final 287 paths match the second fresh clone (`Clone2 Über 測試`). The only differences are 7 documentation files edited after the test: `README.md`, `docs/GITHUB-REFRESH-AUDIT.md`, `docs/GITHUB-RELEASE-CHECKLIST.md`, `docs/PHASE-11-LICENSING-DECISIONS.md`, `docs/RELEASE-MANIFEST.md`, `docs/VERIFICATION.md` and `docs/WINDOWS-CLONE-AND-RUN.md`.

## Excluded untracked paths (not proposed for Git)

The paths below are not ignored by `.gitignore` and are deliberately left out of the proposed commit. Ignored paths, such as customer files, `.env` files, `node_modules`, `build/`, `graphify-out/` and agent state, are listed in `GITHUB-REFRESH-AUDIT.md` §5.

    docs/PROPOSED-PROPRIETARY-NOTICE.md
    reports/export-verification/ (whole folder)
    run-smart-meter-platform.bat
    scripts/search_repo.ps1
    scripts/search_repo.sh
    scripts/setup_search.ps1
    scripts/setup_search.sh
    scripts/validate-agents.ps1
    scripts/validate-agents.sh
    scripts/validate-all.ps1
    scripts/validate-all.sh
    scripts/validate-encoding.ps1
    scripts/validate-encoding.sh
    scripts/validate-skills.ps1
    scripts/validate-skills.sh
    scripts/validate-templates.ps1
    scripts/validate-templates.sh
    scripts/validate-workflows.ps1
    scripts/validate-workflows.sh
    server/create-accounts.js
    smart-meter-platform-audit/ (whole folder)
    stop-smart-meter-platform.bat
