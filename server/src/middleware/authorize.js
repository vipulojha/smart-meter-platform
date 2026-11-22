import { hasPermission } from '../config/permissions.js';
import { sendErrorResponse } from './errorHandler.js';

/** Allows the request only when the authenticated user's role grants `permission`. */
export function requirePermission(permission) {
  return function authorizePermission(req, res, next) {
    if (!req.user) {
      return sendErrorResponse(res, createAuthorizationError(401, 'Unauthorized.'));
    }

    if (!hasPermission(req.user.role, permission)) {
      return sendErrorResponse(res, createAuthorizationError(403, 'Forbidden.'));
    }

    return next();
  };
}

function createAuthorizationError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.errorCode = statusCode === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN';
  return error;
}
