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
  },
  {
    timestamps: true,
  },
);

export default mongoose.models.Dataset || mongoose.model('Dataset', datasetSchema);
