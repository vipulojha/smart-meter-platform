import { buildAuditContext, createAuditLog } from '../services/audit/auditLogService.js';
import {
  createUser,
  listUsers,
  resetUserPassword,
  updateUser,
} from '../services/users/userManagementService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createUserController() {
  return {
    async list(_req, res, next) {
      try {
        const users = await listUsers();
        return res.status(200).json({ data: users });
      } catch (error) {
        return next(error);
      }
    },

    async create(req, res, next) {
      try {
        const user = await createUser(req.body || {});

        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'USER_CREATED',
          entityType: 'USER',
          entityId: user.id,
          status: 'SUCCESS',
          metadata: {
            role: user.role,
            status: user.status,
          },
          ...buildAuditContext(req),
        });

        return res.status(201).json({ data: user });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async update(req, res, next) {
      try {
        const user = await updateUser({
          userId: req.params.userId,
          currentUserId: req.user.id,
          ...req.body,
        });

        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'USER_UPDATED',
          entityType: 'USER',
          entityId: user.id,
          status: 'SUCCESS',
          metadata: {
            role: user.role,
            status: user.status,
          },
          ...buildAuditContext(req),
        });

        return res.status(200).json({ data: user });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async resetPassword(req, res, next) {
      try {
        const user = await resetUserPassword({
          userId: req.params.userId,
          password: req.body?.password,
        });

        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'USER_PASSWORD_RESET',
          entityType: 'USER',
          entityId: user.id,
          status: 'SUCCESS',
          ...buildAuditContext(req),
        });

        return res.status(200).json({ data: user });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },
  };
}
