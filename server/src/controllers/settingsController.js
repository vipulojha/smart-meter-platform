import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from '../services/settings/notificationPreferenceService.js';
import { buildAuditContext, createAuditLog } from '../services/audit/auditLogService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createSettingsController() {
  return {
    async getNotificationPreferences(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const preferences = await getNotificationPreferences(req.user.id);

        return res.status(200).json({ data: preferences });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async updateNotificationPreferences(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const preferences = await updateNotificationPreferences(req.user.id, req.body || {});
        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'SETTINGS_UPDATED',
          entityType: 'SETTINGS',
          entityId: req.user.id,
          status: 'SUCCESS',
          metadata: {
            setting: 'notificationPreferences',
          },
          ...buildAuditContext(req),
        });

        return res.status(200).json({ data: preferences });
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
