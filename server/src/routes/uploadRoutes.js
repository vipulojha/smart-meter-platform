import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createUploadController } from '../controllers/uploadController.js';
import { createMulterUploader } from '../services/upload/uploadService.js';

export function createUploadRoutes(authConfig) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  const controller = createUploadController();
  const upload = createMulterUploader();

  router.post('/', authenticate, upload.single('file'), controller.upload);

  router.use((error, req, res, next) => {
    if (error && (error.code === 'LIMIT_FILE_SIZE' || error.message.includes('Only CSV and XLSX files are supported.'))) {
      return controller.handleError(error, req, res, next);
    }

    return next(error);
  });

  return router;
}
