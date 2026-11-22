import { loginUser, registerUser, requestPasswordReset, resetPasswordWithToken } from '../../services/auth/authService.js';
import { buildAuditContext, createAuditLog } from '../../services/audit/auditLogService.js';
import { sendErrorResponse } from '../../middleware/errorHandler.js';
import { permissionsForRole } from '../../config/permissions.js';
import { createPasswordResetEmailService } from '../../services/auth/passwordResetEmailService.js';
import { createLogger } from '../../utils/logger.js';

function createAuthPayload(user, token) {
  return {
    user,
    token,
  };
}

export function createAuthController(authConfig) {
  const passwordResetEmail = createPasswordResetEmailService({
    ...authConfig.mail,
    clientUrl: authConfig.clientUrl,
  });
  const logger = createLogger({ nodeEnv: authConfig.nodeEnv });
  // Absent in older configs and tests, so only an explicit false turns it off.
  const registrationEnabled = authConfig.registrationEnabled !== false;

  return {
    options(_req, res) {
      return res.status(200).json({ registrationEnabled });
    },

    async register(req, res, next) {
      if (!registrationEnabled) {
        const error = new Error('Account registration is turned off. Ask your administrator to create an account for you.');
        error.statusCode = 403;
        error.errorCode = 'REGISTRATION_DISABLED';
        return sendErrorResponse(res, error);
      }
      try {
        const user = await registerUser(req.body ?? {});
        return res.status(201).json({ user, message: 'Account created successfully. Please sign in.' });
      } catch (error) {
        return next(error);
      }
    },

    async login(req, res, next) {
      try {
        const { email, password } = req.body ?? {};

        if (!email || !password) {
          return sendErrorResponse(res, createControllerError(400, 'Email and password are required.'));
        }

        const result = await loginUser({ email, password }, authConfig);

        if (!result.user || !result.token) {
          await createAuditLog({
            actorEmail: email,
            action: 'AUTH_LOGIN_FAILED',
            entityType: 'AUTH',
            status: 'FAILURE',
            ...buildAuditContext(req),
          });

          return sendErrorResponse(res, createControllerError(401, 'Invalid email or password.'));
        }

        await createAuditLog({
          actorId: result.user.id,
          actorEmail: result.user.email,
          action: 'AUTH_LOGIN',
          entityType: 'AUTH',
          status: 'SUCCESS',
          ...buildAuditContext(req),
        });

        return res.status(200).json(createAuthPayload(result.user, result.token));
      } catch (error) {
        return next(error);
      }
    },

    async me(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        return res.status(200).json({
          user: {
            id: req.user.id,
            email: req.user.email,
            role: req.user.role,
            status: req.user.status,
            permissions: permissionsForRole(req.user.role),
          },
        });
      } catch (error) {
        return next(error);
      }
    },

    async logout(req, res) {
      if (req.user) {
        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'AUTH_LOGOUT',
          entityType: 'AUTH',
          status: 'SUCCESS',
          ...buildAuditContext(req),
        });
      }

      return res.status(200).json({ message: 'Logged out.' });
    },

    async forgotPassword(req, res, next) {
      try {
        const identifier = req.body?.email || req.body?.username;
        if (!identifier || typeof identifier !== 'string') {
          return sendErrorResponse(res, createControllerError(400, 'Email or username is required.'));
        }

        const reset = await requestPasswordReset(identifier);

        if (reset._rawToken && passwordResetEmail.enabled) {
          try {
            await passwordResetEmail.send({ email: reset._recipientEmail, token: reset._rawToken });
          } catch (error) {
            logger.error('Password reset email delivery failed', { error });
          }
        }

        await createAuditLog({
          actorEmail: identifier,
          action: 'AUTH_PASSWORD_RESET_REQUESTED',
          entityType: 'AUTH',
          status: 'SUCCESS',
          ...buildAuditContext(req),
        });

        return res.status(200).json({
          success: true,
          message: 'If an account exists for this address, password reset instructions have been generated.',
        });
      } catch (error) {
        if (error.statusCode) return sendErrorResponse(res, error);
        return next(error);
      }
    },

    async resetPassword(req, res, next) {
      try {
        const { token, password } = req.body ?? {};
        const result = await resetPasswordWithToken({ token, newPassword: password });

        await createAuditLog({
          action: 'AUTH_PASSWORD_RESET_COMPLETED',
          entityType: 'AUTH',
          status: 'SUCCESS',
          ...buildAuditContext(req),
        });

        return res.status(200).json(result);
      } catch (error) {
        if (error.statusCode) return sendErrorResponse(res, error);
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
