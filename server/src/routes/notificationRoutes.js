import { Router } from 'express';
import { createNotificationController } from '../controllers/notificationController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';

export function createNotificationRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createNotificationController();

  router.get('/', authenticate, controller.list);
  router.get('/unread-count', authenticate, controller.unreadCount);
  router.patch('/read-all', authenticate, controller.markAllRead);
  router.patch('/:notificationId/read', authenticate, controller.markRead);

  return router;
}
