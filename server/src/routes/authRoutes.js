import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createAuthRateLimiter, createRegistrationRateLimiter } from '../middleware/rateLimiters.js';
import { createAuthController } from '../controllers/auth/authController.js';

export function createAuthRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const authRateLimiter = createAuthRateLimiter(authConfig.rateLimits);
  const controller = createAuthController(authConfig);

  router.get('/options', controller.options);
  router.post('/login', authRateLimiter, controller.login);
  router.post('/register', createRegistrationRateLimiter(authConfig.rateLimits), controller.register);
  router.post('/forgot-password', authRateLimiter, controller.forgotPassword);
  router.post('/reset-password', authRateLimiter, controller.resetPassword);
  router.get('/me', authenticate, controller.me);
  router.post('/logout', authenticate, controller.logout);

  return router;
}
