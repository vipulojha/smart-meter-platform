import mongoose from 'mongoose';
import User from '../../models/User.js';

const DEFAULT_PREFERENCES = {
  uploads: true,
  qualityAlerts: true,
  reportStatus: true,
  schemaChanges: true,
  system: true,
};

const TYPE_TO_PREFERENCE = {
  UPLOAD_STATUS: 'uploads',
  QUALITY_ALERT: 'qualityAlerts',
  REPORT_STATUS: 'reportStatus',
  SCHEMA_CHANGE: 'schemaChanges',
  SYSTEM: 'system',
};

export async function getNotificationPreferences(userId) {
  assertValidObjectId(userId, 'Invalid user id.');

  const user = await User.findById(userId).select('notificationPreferences').lean();
  if (!user) {
    throw createHttpError(404, 'User not found.');
  }

  return normalizePreferences(user.notificationPreferences);
}

export async function updateNotificationPreferences(userId, preferences) {
  assertValidObjectId(userId, 'Invalid user id.');

  const nextPreferences = normalizePreferences(preferences);
  const user = await User.findByIdAndUpdate(
    userId,
    {
      notificationPreferences: nextPreferences,
    },
    {
      new: true,
    },
  )
    .select('notificationPreferences')
    .lean();

  if (!user) {
    throw createHttpError(404, 'User not found.');
  }

  return normalizePreferences(user.notificationPreferences);
}

export async function shouldCreateNotification(userId, notificationType) {
  const preferences = await getNotificationPreferences(userId);
  const preferenceKey = TYPE_TO_PREFERENCE[notificationType];

  if (!preferenceKey) {
    return true;
  }

  return preferences[preferenceKey] !== false;
}

function normalizePreferences(preferences = {}) {
  return Object.fromEntries(
    Object.entries(DEFAULT_PREFERENCES).map(([key, defaultValue]) => [
      key,
      typeof preferences[key] === 'boolean' ? preferences[key] : defaultValue,
    ]),
  );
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
