import express from 'express';
import cors from 'cors';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createAuditLogRoutes } from './routes/auditLogRoutes.js';
import { createAnalyticsRoutes } from './routes/analyticsRoutes.js';
import { createDatasetRoutes } from './routes/datasetRoutes.js';
import { createNotificationRoutes } from './routes/notificationRoutes.js';
import { createRecommendationRoutes } from './routes/recommendationRoutes.js';
import { createReportRoutes } from './routes/reportRoutes.js';
import { createSettingsRoutes } from './routes/settingsRoutes.js';
import { createUploadRoutes } from './routes/uploadRoutes.js';
import { createUserRoutes } from './routes/userRoutes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createSecurityHeadersMiddleware } from './middleware/securityHeaders.js';
import { requestDiagnostics } from './middleware/requestDiagnostics.js';
import mongoose from 'mongoose';

export function createApp(env) {
  const app = express();

  app.use(createSecurityHeadersMiddleware(env));
  app.use(requestDiagnostics);
  app.use(cors({ origin: env.clientUrls ?? env.clientUrl }));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    const databaseAvailable = mongoose.connection.readyState === 1;
    res.status(databaseAvailable ? 200 : 503).json({
      status: databaseAvailable ? 'ok' : 'unhealthy',
      services: { database: databaseAvailable ? 'available' : 'unavailable' },
    });
  });

  app.use('/api/auth', createAuthRoutes(env));
  app.use('/api/analytics', createAnalyticsRoutes(env));
  app.use('/api/audit-logs', createAuditLogRoutes(env));
  app.use('/api/datasets', createDatasetRoutes(env));
  app.use('/api/notifications', createNotificationRoutes(env));
  app.use('/api/recommendations', createRecommendationRoutes(env));
  app.use('/api/reports', createReportRoutes(env));
  app.use('/api/settings', createSettingsRoutes(env));
  app.use('/api/upload', createUploadRoutes(env));
  app.use('/api/users', createUserRoutes(env));

  app.use((req, _res, next) => {
    const error = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
    error.statusCode = 404;
    error.errorCode = 'NOT_FOUND';
    next(error);
  });

  app.use(errorHandler);

  return app;
}
