import mongoose from 'mongoose';

const analyticsChunkSchema = new mongoose.Schema(
  {
    uploadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true },
    sheetName: { type: String, required: true },
    chunkIndex: { type: Number, required: true },
    rows: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

analyticsChunkSchema.index({ uploadId: 1, sheetName: 1, chunkIndex: 1 }, { unique: true });

export default mongoose.models.AnalyticsChunk || mongoose.model('AnalyticsChunk', analyticsChunkSchema);
