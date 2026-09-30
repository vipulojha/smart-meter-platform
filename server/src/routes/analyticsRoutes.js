import { Router } from 'express';
import { createAnalyticsController } from '../controllers/analyticsController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createAnalyticsRateLimiter } from '../middleware/rateLimiters.js';

export function createAnalyticsRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const rateLimit = createAnalyticsRateLimiter(authConfig.rateLimits);
  const controller = createAnalyticsController();

  router.get('/:uploadId/metadata', authenticate, rateLimit, controller.metadata);
  router.get('/:uploadId/recommendations', authenticate, rateLimit, controller.recommendations);
  router.get('/:uploadId/meter-drilldown', authenticate, rateLimit, controller.meterDrilldown);
  router.post('/:uploadId/query', authenticate, rateLimit, controller.query);
  router.get('/:uploadId/workspace', authenticate, rateLimit, controller.workspace);
  router.put('/:uploadId/workspace', authenticate, rateLimit, controller.saveWorkspace);
  return router;
}
