import mongoose from 'mongoose';
import AuditLog from '../../models/AuditLog.js';
import { logger } from '../../utils/logger.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const VALID_STATUSES = new Set(['SUCCESS', 'FAILURE']);

export function buildAuditContext(req) {
  return {
    ipAddress: req?.ip || req?.socket?.remoteAddress || null,
    userAgent: req?.get?.('user-agent') || null,
  };
}

export async function createAuditLog({
  actorId = null,
  actorEmail = null,
  action,
  entityType,
  entityId = null,
  status = 'SUCCESS',
  ipAddress = null,
  userAgent = null,
  metadata = {},
}) {
  try {
    if (!action || !entityType) {
      return null;
    }

    const log = await AuditLog.create({
      actorId: normalizeObjectId(actorId),
      actorEmail: actorEmail || null,
      action,
      entityType,
      entityId: entityId ? String(entityId) : null,
      status: VALID_STATUSES.has(status) ? status : 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: sanitizeMetadata(metadata),
    });

    return serializeAuditLog(log);
  } catch (error) {
    logger.error('Unable to create audit log', { error });
    return null;
  }
}

export async function listAuditLogs({ actorId, action, status, limit } = {}) {
  const query = {};

  if (actorId) {
    if (!mongoose.Types.ObjectId.isValid(actorId)) {
      throw createHttpError(400, 'Invalid actor id.');
    }
    query.actorId = actorId;
  }

  if (action) {
    query.action = String(action).trim().slice(0, 120);
  }

  if (status) {
    if (!VALID_STATUSES.has(status)) {
      throw createHttpError(400, 'Invalid audit status.');
    }
    query.status = status;
  }

  const rows = await AuditLog.find(query)
    .sort({ createdAt: -1 })
    .limit(normalizeLimit(limit))
    .lean();

  return rows.map((row) => serializeAuditLog(row));
}

function normalizeObjectId(value) {
  if (!value || !mongoose.Types.ObjectId.isValid(value)) {
    return null;
  }

  return value;
}

function normalizeLimit(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_LIMIT;
  }

  return Math.min(parsed, MAX_LIMIT);
}

function sanitizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [String(key).slice(0, 80), normalizeMetadataValue(value)]),
  );
}

function normalizeMetadataValue(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => normalizeMetadataValue(item));
  }

  if (typeof value === 'object') {
    return sanitizeMetadata(value);
  }

  return String(value).slice(0, 500);
}

function serializeAuditLog(log) {
  return {
    id: log._id.toString(),
    actorId: log.actorId ? log.actorId.toString() : null,
    actorEmail: log.actorEmail || null,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId || null,
    status: log.status,
    ipAddress: log.ipAddress || null,
    userAgent: log.userAgent || null,
    metadata: log.metadata || {},
    createdAt: log.createdAt,
    updatedAt: log.updatedAt,
  };
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
