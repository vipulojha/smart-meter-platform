/**
 * Central role-permission matrix. Route guards, the /me response, and the
 * client's navigation all read from here, so a role's capabilities are defined
 * in exactly one place. See docs/ROLE-PERMISSION-MATRIX.md.
 *
 * Dataset access is NOT a role permission: every role, ADMIN included, reaches
 * a dataset only as its owner or through an owner-issued grant
 * (services/datasets/datasetAccessService.js).
 */
export const ROLES = Object.freeze(['ADMIN', 'MANAGER', 'ANALYST', 'VIEWER']);

export const PERMISSIONS = Object.freeze({
  USERS_MANAGE: 'users:manage',
  AUDIT_READ: 'audit:read',
  DATASETS_CREATE: 'datasets:create',
  REPORTS_GENERATE: 'reports:generate',
});

const P = PERMISSIONS;

const ROLE_PERMISSIONS = Object.freeze({
  ADMIN: Object.freeze([P.USERS_MANAGE, P.AUDIT_READ, P.DATASETS_CREATE, P.REPORTS_GENERATE]),
  MANAGER: Object.freeze([P.DATASETS_CREATE, P.REPORTS_GENERATE]),
  ANALYST: Object.freeze([P.DATASETS_CREATE, P.REPORTS_GENERATE]),
  VIEWER: Object.freeze([P.REPORTS_GENERATE]),
});

/** The role new self-registered accounts receive. */
export const DEFAULT_REGISTRATION_ROLE = 'ANALYST';

export function permissionsForRole(role) {
  return [...(ROLE_PERMISSIONS[role] || [])];
}

export function hasPermission(role, permission) {
  return Boolean(ROLE_PERMISSIONS[role]?.includes(permission));
}
