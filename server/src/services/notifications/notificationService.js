import mongoose from 'mongoose';
import Notification from '../../models/Notification.js';
import { shouldCreateNotification } from '../settings/notificationPreferenceService.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const VALID_STATUSES = new Set(['UNREAD', 'READ', 'ARCHIVED']);

export async function createNotification({
  userId,
  type,
  title,
  message,
  severity = 'info',
  source = null,
  sourceId = null,
  relatedUploadId = null,
  metadata = {},
}) {
  assertValidObjectId(userId, 'Invalid user id.');

  if (relatedUploadId) {
    assertValidObjectId(relatedUploadId, 'Invalid related upload id.');
  }

  if (!(await shouldCreateNotification(userId, type))) {
    return null;
  }

  const payload = {
    userId,
    type,
    title,
    message,
    severity,
    source,
    sourceId,
    relatedUploadId,
    metadata: sanitizeMetadata(metadata),
  };

  if (source && sourceId) {
    const notification = await Notification.findOneAndUpdate(
      {
        userId,
        source,
        sourceId,
        type,
      },
      {
        $setOnInsert: payload,
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      },
    ).lean();

    return serializeNotification(notification);
  }

  const notification = await Notification.create(payload);

  return serializeNotification(notification);
}

export async function listNotifications({ userId, status, limit } = {}) {
  assertValidObjectId(userId, 'Invalid user id.');

  const filter = { userId };

  if (status) {
    if (!VALID_STATUSES.has(status)) {
      throw createHttpError(400, 'Invalid notification status.');
    }
    filter.status = status;
  }

  const rows = await Notification.find(filter)
    .sort({ createdAt: -1 })
    .limit(normalizeLimit(limit))
    .lean();

  return rows.map((notification) => serializeNotification(notification));
}

export async function getUnreadNotificationCount(userId) {
  assertValidObjectId(userId, 'Invalid user id.');
  return Notification.countDocuments({ userId, status: 'UNREAD' });
}

export async function markNotificationAsRead({ notificationId, userId }) {
  assertValidObjectId(notificationId, 'Invalid notification id.');
  assertValidObjectId(userId, 'Invalid user id.');

  const notification = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      userId,
    },
    {
      status: 'READ',
      readAt: new Date(),
    },
    {
      new: true,
    },
  ).lean();

  if (!notification) {
    throw createHttpError(404, 'Notification not found.');
  }

  return serializeNotification(notification);
}

export async function markAllNotificationsAsRead(userId) {
  assertValidObjectId(userId, 'Invalid user id.');

  const now = new Date();
  const result = await Notification.updateMany(
    {
      userId,
      status: 'UNREAD',
    },
    {
      status: 'READ',
      readAt: now,
    },
  );

  return {
    modifiedCount: result.modifiedCount ?? 0,
  };
}

function normalizeLimit(limit) {
  const parsed = Number(limit || DEFAULT_LIMIT);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_LIMIT;
  }

  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

function sanitizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .slice(0, 20)
      .map(([key, value]) => [String(key).slice(0, 80), sanitizeMetadataValue(value)]),
  );
}

function sanitizeMetadataValue(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (['string', 'number', 'boolean'].includes(typeof value)) {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value).slice(0, 500);
}

function serializeNotification(notification) {
  if (!notification) {
    return null;
  }

  return {
    id: notification._id.toString(),
    userId: notification.userId?.toString(),
    type: notification.type,
    title: notification.title,
    message: notification.message,
    severity: notification.severity,
    status: notification.status,
    source: notification.source || null,
    sourceId: notification.sourceId || null,
    relatedUploadId: notification.relatedUploadId?.toString() || null,
    metadata: notification.metadata || {},
    readAt: notification.readAt || null,
    createdAt: notification.createdAt,
    updatedAt: notification.updatedAt,
  };
}

function assertValidObjectId(value, message) {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw createHttpError(400, message);
  }
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
