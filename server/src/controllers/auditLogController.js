import { listAuditLogs } from '../services/audit/auditLogService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createAuditLogController() {
  return {
    async list(req, res, next) {
      try {
        const logs = await listAuditLogs({
          actorId: req.query.actorId,
          action: req.query.action,
          status: req.query.status,
          limit: req.query.limit,
        });

        return res.status(200).json({ data: logs });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },
  };
}
