import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createDatasetController } from '../controllers/datasetController.js';

export function createDatasetRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createDatasetController();

  router.get('/compare', authenticate, controller.compare);
  router.get('/:uploadId', authenticate, controller.details);
  router.get('/:uploadId/preview', authenticate, controller.preview);
  router.get('/:uploadId/schema', authenticate, controller.schema);
  router.get('/:uploadId/profile', authenticate, controller.profile);
  router.get('/:uploadId/columns', authenticate, controller.columns);

  return router;
}
