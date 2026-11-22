import mongoose from 'mongoose';
import DatasetGrant from '../../models/DatasetGrant.js';
import User from '../../models/User.js';
import { createAuditLog } from '../audit/auditLogService.js';
import { activeGrantConditions, assertCanAccessDataset } from './datasetAccessService.js';

const MAX_GRANT_DAYS = 366;
const RECIPIENT_UNAVAILABLE = 'That person cannot receive access. Check the email address and try again.';

/**
 * Owner-controlled read-only sharing. Every function first proves the caller
 * owns the dataset (anyone else sees the same 404 as a missing dataset), so a
 * recipient cannot re-share, and nobody can grant themselves access.
 */
export async function listDatasetGrants(uploadId, { userId }) {
  const dataset = await assertCanAccessDataset(uploadId, { userId }, { requireOwner: true });
  const grants = await DatasetGrant.find({ datasetId: dataset._id, ...activeGrantConditions() })
    .sort({ createdAt: -1 })
    .populate('recipientId', 'name email role')
    .lean();
  return grants.map(serializeGrant);
}

export async function createDatasetGrant(uploadId, { userId }, { recipientEmail, expiresAt } = {}, auditContext = {}) {
  const dataset = await assertCanAccessDataset(uploadId, { userId }, { requireOwner: true });
  const email = typeof recipientEmail === 'string' ? recipientEmail.trim().toLowerCase() : '';
  if (!email) {
    throw createHttpError(400, 'Recipient email is required.');
  }
  const expiry = parseExpiry(expiresAt);

  const recipient = await User.findOne({ email }).select('_id name email role status').lean();
  if (!recipient || recipient.status !== 'ACTIVE') {
    throw createHttpError(400, RECIPIENT_UNAVAILABLE);
  }
  if (recipient._id.toString() === String(userId)) {
    throw createHttpError(400, 'You already own this dataset.');
  }

  const existing = await DatasetGrant.exists({
    datasetId: dataset._id,
    recipientId: recipient._id,
    ...activeGrantConditions(),
  });
  if (existing) {
    throw createHttpError(409, 'This person already has access to the dataset.');
  }

  const grant = await DatasetGrant.create({
    datasetId: dataset._id,
    ownerId: dataset.uploadedBy,
    recipientId: recipient._id,
    grantedBy: userId,
    scope: 'READ',
    expiresAt: expiry,
  });

  await createAuditLog({
    actorId: userId,
    action: 'DATASET_ACCESS_GRANTED',
    entityType: 'Dataset',
    entityId: dataset._id,
    metadata: { grantId: grant._id.toString(), recipientId: recipient._id.toString(), scope: grant.scope, expiresAt: expiry },
    ...auditContext,
  });

  return serializeGrant({ ...grant.toObject(), recipientId: recipient });
}

export async function revokeDatasetGrant(uploadId, grantId, { userId }, auditContext = {}) {
  const dataset = await assertCanAccessDataset(uploadId, { userId }, { requireOwner: true });
  if (!mongoose.Types.ObjectId.isValid(grantId)) {
    throw createHttpError(404, 'Access grant not found.');
  }

  const grant = await DatasetGrant.findOneAndUpdate(
    { _id: grantId, datasetId: dataset._id, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedBy: userId } },
    { new: true },
  ).lean();
  if (!grant) {
    throw createHttpError(404, 'Access grant not found.');
  }

  await createAuditLog({
    actorId: userId,
    action: 'DATASET_ACCESS_REVOKED',
    entityType: 'Dataset',
    entityId: dataset._id,
    metadata: { grantId: grant._id.toString(), recipientId: grant.recipientId.toString() },
    ...auditContext,
  });

  return { id: grant._id.toString(), revokedAt: grant.revokedAt };
}

function parseExpiry(value) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  const now = Date.now();
  if (Number.isNaN(date.getTime()) || date.getTime() <= now) {
    throw createHttpError(400, 'Expiry must be a future date.');
  }
  if (date.getTime() > now + MAX_GRANT_DAYS * 24 * 60 * 60 * 1000) {
    throw createHttpError(400, `Expiry must be within ${MAX_GRANT_DAYS} days.`);
  }
  return date;
}

function serializeGrant(grant) {
  const recipient = grant.recipientId && typeof grant.recipientId === 'object' && grant.recipientId.email
    ? grant.recipientId
    : null;
  return {
    id: grant._id.toString(),
    datasetId: grant.datasetId.toString(),
    scope: grant.scope,
    expiresAt: grant.expiresAt,
    createdAt: grant.createdAt,
    recipient: recipient
      ? { id: recipient._id.toString(), name: recipient.name, email: recipient.email, role: recipient.role }
      : null,
  };
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
