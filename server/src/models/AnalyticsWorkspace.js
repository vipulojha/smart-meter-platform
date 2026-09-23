import mongoose from 'mongoose';

const analyticsWorkspaceSchema = new mongoose.Schema(
  {
    uploadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sheetName: { type: String, required: true },
    visuals: { type: [mongoose.Schema.Types.Mixed], default: [] },
    lastVisitedAt: { type: Date, default: null },
    analysisUpdatedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

analyticsWorkspaceSchema.index({ uploadId: 1, userId: 1, sheetName: 1 }, { unique: true });

export default mongoose.models.AnalyticsWorkspace || mongoose.model('AnalyticsWorkspace', analyticsWorkspaceSchema);
