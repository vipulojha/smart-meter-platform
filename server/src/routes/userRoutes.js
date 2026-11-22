import { Router } from 'express';
import { createUserController } from '../controllers/userController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requirePermission } from '../middleware/authorize.js';
import { PERMISSIONS } from '../config/permissions.js';

export function createUserRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createUserController();

  router.get('/', authenticate, requirePermission(PERMISSIONS.USERS_MANAGE), controller.list);
  router.post('/', authenticate, requirePermission(PERMISSIONS.USERS_MANAGE), controller.create);
  router.patch('/:userId', authenticate, requirePermission(PERMISSIONS.USERS_MANAGE), controller.update);
  router.patch('/:userId/password', authenticate, requirePermission(PERMISSIONS.USERS_MANAGE), controller.resetPassword);

  return router;
}
