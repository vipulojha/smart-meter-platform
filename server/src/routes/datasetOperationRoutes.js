import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requirePermission } from '../middleware/authorize.js';
import { PERMISSIONS } from '../config/permissions.js';
import { createDatasetOperationController } from '../controllers/datasetOperationController.js';

export function createDatasetOperationRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createDatasetOperationController();

  router.post('/sources', authenticate, controller.prepareSources);
  router.post('/match/preview', authenticate, controller.previewMatch);
  router.post('/append/preview', authenticate, controller.previewAppend);
  router.post('/derived', authenticate, requirePermission(PERMISSIONS.DATASETS_CREATE), controller.createDerived);

  return router;
}
