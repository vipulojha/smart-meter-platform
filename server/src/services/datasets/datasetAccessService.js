import mongoose from 'mongoose';
import Dataset from '../../models/Dataset.js';
import DatasetGrant from '../../models/DatasetGrant.js';

// Every role, ADMIN included, reaches a dataset only as its owner or through an
// active owner-issued grant. Role is deliberately not consulted here.

/** Mongo conditions matching grants that are usable right now. */
export function activeGrantConditions(now = new Date()) {
  return {
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
}

/** A Dataset filter covering the datasets the user owns or holds an active grant for. */
export async function getDatasetAccessFilter({ userId } = {}) {
  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
    return { _id: null };
  }

  const grantedIds = await DatasetGrant.distinct('datasetId', {
    recipientId: userId,
    ...activeGrantConditions(),
  });

  if (!grantedIds.length) {
    return { uploadedBy: userId };
  }

  return { $or: [{ uploadedBy: userId }, { _id: { $in: grantedIds } }] };
}

/**
 * Returns the dataset when the user owns it or (unless requireOwner) holds an
 * active grant. A dataset the user may not see is reported exactly like one
 * that does not exist, so its existence is never disclosed.
 */
export async function assertCanAccessDataset(uploadId, { userId } = {}, { requireOwner = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(uploadId)) {
    throw createHttpError(400, 'Invalid upload id.');
  }

  const upload = await Dataset.findById(uploadId).lean();
  if (!upload || !userId) {
    throw notFound();
  }

  if (upload.uploadedBy?.toString() === String(userId)) {
    return upload;
  }

  if (!requireOwner && (await hasActiveGrant(upload, userId))) {
    return upload;
  }

  throw notFound();
}

/** 'owner', 'shared', or null for a dataset document already loaded. */
export async function describeDatasetAccess(upload, userId) {
  if (upload?.uploadedBy?.toString() === String(userId)) return 'owner';
  return (await hasActiveGrant(upload, userId)) ? 'shared' : null;
}

async function hasActiveGrant(upload, userId) {
  if (!mongoose.Types.ObjectId.isValid(userId)) return false;
  return Boolean(
    await DatasetGrant.exists({
      datasetId: upload._id,
      // A grant only counts while its issuer still owns the dataset.
      ownerId: upload.uploadedBy,
      recipientId: userId,
      ...activeGrantConditions(),
    }),
  );
}

function notFound() {
  return createHttpError(404, 'Uploaded dataset not found.');
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
