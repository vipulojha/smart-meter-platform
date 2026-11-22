import { getStoredAuthUser } from './authService';

// Mirrors server/src/config/permissions.js. The server sends each user's
// permissions on login and /api/auth/me; the client only uses them to decide
// what to show. The server enforces every one of them independently.
export const PERMISSIONS = Object.freeze({
  USERS_MANAGE: 'users:manage',
  AUDIT_READ: 'audit:read',
  DATASETS_CREATE: 'datasets:create',
  REPORTS_GENERATE: 'reports:generate',
});

export function can(permission, user = getStoredAuthUser()) {
  return Array.isArray(user?.permissions) && user.permissions.includes(permission);
}
