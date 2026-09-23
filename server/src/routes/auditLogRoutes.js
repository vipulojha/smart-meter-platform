import { Router } from 'express';
import { createAuditLogController } from '../controllers/auditLogController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';

export function createAuditLogRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createAuditLogController();

  router.get('/', authenticate, authorize(['ADMIN']), controller.list);

  return router;
}
