import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createReportRateLimiter } from '../middleware/rateLimiters.js';
import { createReportController } from '../controllers/reportController.js';

export function createReportRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const reportRateLimiter = createReportRateLimiter(authConfig.rateLimits);
  const controller = createReportController();

  router.get('/:uploadId/:reportType/pdf', authenticate, reportRateLimiter, controller.generatePdf);
  router.get('/:uploadId/:reportType/csv', authenticate, reportRateLimiter, controller.exportCsv);
  router.get('/:uploadId/:reportType/summary/csv', authenticate, reportRateLimiter, controller.exportSummaryCsv);
  router.get('/:uploadId/summary/csv', authenticate, reportRateLimiter, controller.exportSummaryCsv);
  router.get('/:uploadId/:reportType/xlsx', authenticate, reportRateLimiter, controller.exportXlsx);
  router.get('/:uploadId/:reportType', authenticate, reportRateLimiter, controller.generate);

  return router;
}
