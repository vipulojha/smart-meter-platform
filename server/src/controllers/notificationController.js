import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../services/notifications/notificationService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createNotificationController() {
  return {
    async list(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const notifications = await listNotifications({
          userId: req.user.id,
          status: req.query.status,
          limit: req.query.limit,
        });

        return res.status(200).json({ data: notifications });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async unreadCount(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const count = await getUnreadNotificationCount(req.user.id);

        return res.status(200).json({ data: { count } });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async markRead(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const notification = await markNotificationAsRead({
          notificationId: req.params.notificationId,
          userId: req.user.id,
        });

        return res.status(200).json({ data: notification });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async markAllRead(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const result = await markAllNotificationsAsRead(req.user.id);

        return res.status(200).json({ data: result });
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
