import { logger } from '../utils/logger.js';

const defaultErrorCodes = new Map([
  [400, 'BAD_REQUEST'],
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
  [404, 'NOT_FOUND'],
  [409, 'CONFLICT'],
  [413, 'PAYLOAD_TOO_LARGE'],
  [415, 'UNSUPPORTED_MEDIA_TYPE'],
  [422, 'VALIDATION_ERROR'],
  [429, 'RATE_LIMITED'],
]);

export function errorHandler(error, req, res, _next) {
  const statusCode = getStatusCode(error);
  const code = getErrorCode(error, statusCode);
  const message = getSafeMessage(error, statusCode);

  if (statusCode >= 500) {
    logger.error('Request failed', {
      requestId: req.requestId,
      method: req.method,
      route: req.path,
      statusCode,
      code,
      userId: req.user?.id,
      error,
    });
  }

  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
    },
    message,
  });
}

export function sendErrorResponse(res, error, fallbackStatusCode = 500) {
  const statusCode = getStatusCode(error, fallbackStatusCode);
  const code = getErrorCode(error, statusCode);
  const message = getSafeMessage(error, statusCode);

  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
    },
    message,
  });
}

function getStatusCode(error, fallbackStatusCode = 500) {
  const statusCode = Number(error?.statusCode || error?.status || fallbackStatusCode);
  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    return 500;
  }
  return statusCode;
}

function getErrorCode(error, statusCode) {
  if (typeof error?.errorCode === 'string') {
    return error.errorCode;
  }
  if (typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)) {
    return error.code;
  }
  return defaultErrorCodes.get(statusCode) || 'INTERNAL_SERVER_ERROR';
}

function getSafeMessage(error, statusCode) {
  if (statusCode >= 500) {
    return 'Internal server error.';
  }
  return error?.message || 'Request failed.';
}
