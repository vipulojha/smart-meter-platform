import mongoose from 'mongoose';

export const GRANT_SCOPES = Object.freeze(['READ']);

/**
 * An owner-issued, revocable permission for one other user to read one dataset.
 * A grant is active while revokedAt is null and expiresAt is null or in the future.
 */
const datasetGrantSchema = new mongoose.Schema(
  {
    datasetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    grantedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    scope: { type: String, enum: GRANT_SCOPES, default: 'READ', required: true },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

datasetGrantSchema.index({ recipientId: 1, revokedAt: 1, datasetId: 1 });
datasetGrantSchema.index({ datasetId: 1, revokedAt: 1, createdAt: -1 });

export default mongoose.models.DatasetGrant || mongoose.model('DatasetGrant', datasetGrantSchema);
