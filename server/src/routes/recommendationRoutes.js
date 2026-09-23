import { Router } from 'express';
import { createRecommendationController } from '../controllers/recommendationController.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createRecommendationRateLimiter } from '../middleware/rateLimiters.js';

export function createRecommendationRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const recommendationRateLimiter = createRecommendationRateLimiter(authConfig.rateLimits);
  const controller = createRecommendationController();

  router.get('/datasets/:uploadId', authenticate, recommendationRateLimiter, controller.getForDataset);

  return router;
}
