import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['UPLOAD_STATUS', 'QUALITY_ALERT', 'SCHEMA_CHANGE', 'REPORT_STATUS', 'SYSTEM'],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    severity: {
      type: String,
      enum: ['info', 'warning', 'error', 'success'],
      default: 'info',
      required: true,
    },
    status: {
      type: String,
      enum: ['UNREAD', 'READ', 'ARCHIVED'],
      default: 'UNREAD',
      required: true,
      index: true,
    },
    source: {
      type: String,
      trim: true,
      default: null,
    },
    sourceId: {
      type: String,
      trim: true,
      default: null,
    },
    relatedUploadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Dataset',
      default: null,
      index: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, status: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, source: 1, sourceId: 1, type: 1 });

export default mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
