import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      index: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    resetPasswordToken: {
      type: String,
      select: false,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
    },
    role: {
      type: String,
      enum: ['ADMIN', 'MANAGER', 'ANALYST', 'VIEWER'],
      default: 'VIEWER',
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'DISABLED'],
      default: 'ACTIVE',
      required: true,
    },
    notificationPreferences: {
      uploads: {
        type: Boolean,
        default: true,
        required: true,
      },
      qualityAlerts: {
        type: Boolean,
        default: true,
        required: true,
      },
      reportStatus: {
        type: Boolean,
        default: true,
        required: true,
      },
      schemaChanges: {
        type: Boolean,
        default: true,
        required: true,
      },
      system: {
        type: Boolean,
        default: true,
        required: true,
      },
    },
    tokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
  },
  {
    timestamps: true,
  },
);

export default mongoose.models.User || mongoose.model('User', userSchema);
