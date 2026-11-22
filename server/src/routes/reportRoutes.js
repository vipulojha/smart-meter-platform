import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createReportHistoryRateLimiter, createReportRateLimiter } from '../middleware/rateLimiters.js';
import { requirePermission } from '../middleware/authorize.js';
import { PERMISSIONS } from '../config/permissions.js';
import { createReportController } from '../controllers/reportController.js';

export function createReportRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const reportRateLimiter = createReportRateLimiter(authConfig.rateLimits);
  const reportHistoryRateLimiter = createReportHistoryRateLimiter(authConfig.rateLimits);
  const controller = createReportController();
  const canGenerate = requirePermission(PERMISSIONS.REPORTS_GENERATE);

  router.post('/reconciliation/validate', authenticate, canGenerate, reportRateLimiter, controller.validateReconciliation);
  router.post('/reconciliation/report', authenticate, canGenerate, reportRateLimiter, controller.generateReconciliationReport);
  router.post('/reconciliation/report/pdf', authenticate, canGenerate, reportRateLimiter, controller.exportReconciliationPdf);
  router.post('/reconciliation/report/csv', authenticate, canGenerate, reportRateLimiter, controller.exportReconciliationCsv);
  router.post('/reconciliation/report/xlsx', authenticate, canGenerate, reportRateLimiter, controller.exportReconciliationXlsx);
  router.post('/multi-source/report', authenticate, canGenerate, reportRateLimiter, controller.generateMultiSourceReport);
  router.post('/multi-source/report/pdf', authenticate, canGenerate, reportRateLimiter, controller.exportMultiSourcePdf);
  router.post('/multi-source/report/csv', authenticate, canGenerate, reportRateLimiter, controller.exportMultiSourceCsv);
  router.post('/multi-source/report/xlsx', authenticate, canGenerate, reportRateLimiter, controller.exportMultiSourceXlsx);

  // History routes must precede the /:uploadId/:reportType block below, or
  // "reconciliation/history" would be captured as uploadId/reportType params.
  router.get('/reconciliation/history', authenticate, reportHistoryRateLimiter, controller.listReconciliationHistory);
  router.get('/reconciliation/history/:reportId/download', authenticate, reportHistoryRateLimiter, controller.downloadReconciliationHistory);

  router.get('/:uploadId/:reportType/pdf', authenticate, canGenerate, reportRateLimiter, controller.generatePdf);
  router.get('/:uploadId/:reportType/csv', authenticate, canGenerate, reportRateLimiter, controller.exportCsv);
  router.get('/:uploadId/:reportType/summary/csv', authenticate, canGenerate, reportRateLimiter, controller.exportSummaryCsv);
  router.get('/:uploadId/summary/csv', authenticate, canGenerate, reportRateLimiter, controller.exportSummaryCsv);
  router.get('/:uploadId/:reportType/xlsx', authenticate, canGenerate, reportRateLimiter, controller.exportXlsx);
  router.get('/:uploadId/:reportType', authenticate, canGenerate, reportRateLimiter, controller.generate);

  return router;
}
