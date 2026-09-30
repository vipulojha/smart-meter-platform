import { sendErrorResponse } from '../middleware/errorHandler.js';
import { getAnalyticsMetadata, queryAnalytics, recommendVisuals } from '../services/analytics/analyticsEngineService.js';
import { getMeterDrilldown } from '../services/analytics/meterDrilldownService.js';
import { getWorkspace, saveWorkspace } from '../services/analytics/analyticsWorkspaceService.js';

export function createAnalyticsController() {
  const access = (req) => ({ userId: req.user.id, role: req.user.role });
  const handle = (action) => async (req, res, next) => {
    try {
      if (!req.user) return sendErrorResponse(res, createError(401, 'Unauthorized.'));
      const data = await action(req, access(req));
      return res.status(200).json({ data });
    } catch (error) {
      if (error.statusCode) return sendErrorResponse(res, error);
      return next(error);
    }
  };

  return {
    metadata: handle((req, userAccess) => getAnalyticsMetadata(req.params.uploadId, userAccess)),
    recommendations: handle((req, userAccess) => recommendVisuals(req.params.uploadId, req.query.sheet, userAccess)),
    meterDrilldown: handle((req, userAccess) => getMeterDrilldown(req.params.uploadId, req.query || {}, userAccess)),
    query: handle((req, userAccess) => queryAnalytics(req.params.uploadId, req.body || {}, userAccess)),
    workspace: handle((req, userAccess) => getWorkspace(req.params.uploadId, req.query.sheet, userAccess)),
    saveWorkspace: handle((req, userAccess) => saveWorkspace(req.params.uploadId, req.body?.sheet, req.body?.visuals, userAccess)),
  };
}

function createError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
