import { Router } from 'express';
import { createAuditLogController } from '../controllers/auditLogController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requirePermission } from '../middleware/authorize.js';
import { PERMISSIONS } from '../config/permissions.js';

export function createAuditLogRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createAuditLogController();

  router.get('/', authenticate, requirePermission(PERMISSIONS.AUDIT_READ), controller.list);

  return router;
}
