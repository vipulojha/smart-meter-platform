import mongoose from 'mongoose';

const datasetSchema = new mongoose.Schema(
  {
    filename: {
      type: String,
      required: true,
    },
    originalName: {
      type: String,
      required: true,
    },
    uploadDate: {
      type: Date,
      default: Date.now,
      required: true,
    },
    size: {
      type: Number,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['UPLOADED', 'FAILED'],
      default: 'UPLOADED',
      required: true,
    },
    version: {
      type: Number,
      default: 1,
      required: true,
    },
    storagePath: {
      type: String,
      required: true,
    },
    uploadRequestId: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

datasetSchema.index({ uploadedBy: 1, uploadDate: -1, createdAt: -1 });
datasetSchema.index({ uploadDate: -1, createdAt: -1 });
datasetSchema.index({ uploadedBy: 1, originalName: 1 });
datasetSchema.index(
  { uploadedBy: 1, uploadRequestId: 1 },
  { unique: true, partialFilterExpression: { uploadRequestId: { $type: 'string' } } },
);

export default mongoose.models.Dataset || mongoose.model('Dataset', datasetSchema);
