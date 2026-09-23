import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createUploadRateLimiter } from '../middleware/rateLimiters.js';
import { createUploadController } from '../controllers/uploadController.js';
import { createMulterUploader } from '../services/upload/uploadService.js';

export function createUploadRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const uploadRateLimiter = createUploadRateLimiter(authConfig.rateLimits);
  const controller = createUploadController();
  const upload = createMulterUploader();

  router.get('/', authenticate, controller.list);
  router.get('/:uploadId', authenticate, controller.getById);
  router.post('/', authenticate, uploadRateLimiter, upload.single('file'), controller.upload);

  router.use((error, req, res, next) => {
    if (
      error &&
      (error.code === 'LIMIT_FILE_SIZE' ||
        error.isUploadValidationError ||
        error.message.includes('Only CSV and XLSX files are supported.'))
    ) {
      return controller.handleError(error, req, res, next);
    }

    return next(error);
  });

  return router;
}
