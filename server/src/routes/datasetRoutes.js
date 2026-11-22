import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createDatasetController } from '../controllers/datasetController.js';
import { createGrantRateLimiter } from '../middleware/rateLimiters.js';

export function createDatasetRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createDatasetController();

  router.get('/compare', authenticate, controller.compare);
  router.get('/:uploadId', authenticate, controller.details);
  router.get('/:uploadId/lineage', authenticate, controller.lineage);
  router.get('/:uploadId/preview', authenticate, controller.preview);
  router.get('/:uploadId/schema', authenticate, controller.schema);
  router.get('/:uploadId/profile', authenticate, controller.profile);
  router.get('/:uploadId/columns', authenticate, controller.columns);
  // Sharing: the service only lets the dataset owner list, create, or revoke grants.
  router.get('/:uploadId/grants', authenticate, controller.listGrants);
  router.post('/:uploadId/grants', authenticate, createGrantRateLimiter(authConfig.rateLimits), controller.createGrant);
  router.delete('/:uploadId/grants/:grantId', authenticate, controller.revokeGrant);

  return router;
}
