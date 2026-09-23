import { sendErrorResponse } from './errorHandler.js';

export function authorize(allowedRoles = []) {
  return function authorizeRole(req, res, next) {
    if (!req.user) {
      return sendErrorResponse(res, createAuthorizationError(401, 'Unauthorized.'));
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(req.user.role)) {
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
