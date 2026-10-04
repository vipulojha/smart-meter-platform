import axios from 'axios';
import { authStorage } from './authStorage';

export const apiClient = axios.create({
  // Empty default = same-origin requests (/api), which work through the Vite
  // dev proxy in development and any reverse proxy in production. Set
  // VITE_API_BASE_URL only when the API lives on a different origin.
  baseURL: import.meta.env.VITE_API_BASE_URL || '',
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = authStorage.getToken();

  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const normalizedError = normalizeApiError(error);

    if (error?.response?.status === 401 && !isLoginRequest(error?.config?.url)) {
      authStorage.clearAll();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new window.Event('smart-meter-platform:unauthorized'));
      }
    }

    return Promise.reject(normalizedError);
  },
);

export function normalizeApiError(error) {
  const status = error?.response?.status || 0;
  const data = error?.response?.data;
  const normalized = data?.error && typeof data.error === 'object'
    ? {
        code: data.error.code || codeFromStatus(status),
        message: data.error.message || data.message || messageFromStatus(status),
        details: data.error.details || null,
      }
    : {
        code: codeFromStatus(status),
        message: data?.message || messageFromStatus(status),
        details: null,
      };

  const safeError = error instanceof Error ? error : new Error(normalized.message);
  safeError.normalized = normalized;
  safeError.userMessage = normalized.message;

  if (safeError.response) {
    safeError.response.data = {
      ...data,
      success: false,
      error: normalized,
      message: normalized.message,
    };
  }

  return safeError;
}

export function getApiErrorMessage(error, fallback = 'Unable to complete the request.') {
  return error?.userMessage || error?.response?.data?.error?.message || error?.response?.data?.message || fallback;
}

function codeFromStatus(status) {
  const codes = {
    400: 'BAD_REQUEST',
    401: 'UNAUTHORIZED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CONFLICT',
    422: 'VALIDATION_ERROR',
    429: 'RATE_LIMITED',
    500: 'INTERNAL_SERVER_ERROR',
  };

  return codes[status] || (status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_FAILED');
}

function messageFromStatus(status) {
  const messages = {
    400: 'The request is invalid.',
    401: 'Please sign in to continue.',
    403: 'You do not have permission to perform this action.',
    404: 'The requested resource was not found.',
    409: 'The request conflicts with existing data.',
    422: 'The submitted data could not be processed.',
    429: 'Too many requests. Please wait and try again.',
  };

  return messages[status] || (status >= 500 ? 'The server could not complete the request.' : 'Unable to complete the request.');
}

function isLoginRequest(url = '') {
  return String(url).endsWith('/api/auth/login') || String(url).endsWith('/auth/login');
}
