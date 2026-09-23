import { Router } from 'express';
import { createSettingsController } from '../controllers/settingsController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';

export function createSettingsRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createSettingsController();

  router.get('/notifications', authenticate, controller.getNotificationPreferences);
  router.patch('/notifications', authenticate, controller.updateNotificationPreferences);

  return router;
}
