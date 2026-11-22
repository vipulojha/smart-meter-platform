import { verifyJWT } from '../services/auth/authService.js';
import User from '../models/User.js';
import { sendErrorResponse } from './errorHandler.js';

export function createAuthenticateMiddleware(authConfig) {
  return async function authenticate(req, res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

      if (!token) {
        return sendErrorResponse(res, createAuthError());
      }

      const decoded = verifyJWT(token, authConfig.jwtSecret);
      const user = await User.findById(decoded.sub).select('+tokenVersion').lean();

      if (!user || user.status !== 'ACTIVE') {
        return sendErrorResponse(res, createAuthError());
      }

      if (typeof user.tokenVersion !== 'undefined' && user.tokenVersion !== decoded.tokenVersion) {
        return sendErrorResponse(res, createAuthError());
      }

      req.user = {
        id: user._id.toString(),
        email: user.email,
        role: user.role,
        status: user.status,
        tokenVersion: user.tokenVersion ?? 0,
      };

      return next();
    } catch {
      return sendErrorResponse(res, createAuthError());
    }
  };
}

function createAuthError() {
  const error = new Error('Unauthorized.');
  error.statusCode = 401;
  error.errorCode = 'UNAUTHORIZED';
  return error;
}