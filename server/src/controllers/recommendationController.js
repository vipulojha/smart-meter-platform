import { buildAuditContext, createAuditLog } from '../services/audit/auditLogService.js';
import { getDatasetRecommendations } from '../services/recommendations/recommendationService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createRecommendationController() {
  return {
    async getForDataset(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const recommendations = await getDatasetRecommendations({
          uploadId: req.params.uploadId,
          userId: req.user.id,
          role: req.user.role,
        });

        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'RECOMMENDATIONS_GENERATED',
          entityType: 'DATASET',
          entityId: req.params.uploadId,
          status: 'SUCCESS',
          metadata: {
            totalRecommendations: recommendations.summary.totalRecommendations,
            engine: recommendations.engine.type,
          },
          ...buildAuditContext(req),
        });

        return res.status(200).json({ data: recommendations });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },
  };
}

function createControllerError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
