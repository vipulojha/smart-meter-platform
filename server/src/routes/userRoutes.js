import { Router } from 'express';
import { createUserController } from '../controllers/userController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';

export function createUserRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createUserController();

  router.get('/', authenticate, authorize(['ADMIN']), controller.list);
  router.post('/', authenticate, authorize(['ADMIN']), controller.create);
  router.patch('/:userId', authenticate, authorize(['ADMIN']), controller.update);
  router.patch('/:userId/password', authenticate, authorize(['ADMIN']), controller.resetPassword);

  return router;
}
