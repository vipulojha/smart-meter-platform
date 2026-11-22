import mongoose from 'mongoose';

/**
 * Metadata for a generated report artifact. The artifact file itself lives in
 * private server storage; only its server-generated filename is stored here
 * and that filename is never returned by public API responses.
 */
const generatedReportSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reportType: {
      type: String,
      required: true,
      enum: ['reconciliation', 'multi-source'],
      default: 'reconciliation',
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    format: {
      type: String,
      required: true,
      enum: ['pdf', 'csv', 'xlsx'],
    },
    status: {
      type: String,
      required: true,
      enum: ['ready', 'failed'],
      default: 'ready',
    },
    sources: {
      type: [
        new mongoose.Schema(
          {
            _id: false,
            role: { type: String, required: true },
            datasetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset' },
            worksheet: { type: String, default: '' },
            originalName: { type: String, default: '' },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    sections: {
      type: [String],
      default: [],
    },
    telemetryPeriod: {
      type: new mongoose.Schema(
        {
          _id: false,
          from: { type: String },
          to: { type: String },
        },
        { _id: false },
      ),
      default: undefined,
    },
    mappingConfirmed: {
      type: Boolean,
      default: false,
    },
    summary: {
      type: new mongoose.Schema(
        {
          _id: false,
          overallStatus: { type: String },
          uniqueInstalledMeters: { type: Number },
          matchedInstalledMeters: { type: Number },
          installedNotObserved: { type: Number },
          telemetryOnlyMeters: { type: Number },
          matchPercentage: { type: Number },
        },
        { _id: false },
      ),
      default: undefined,
    },
    artifact: {
      type: new mongoose.Schema(
        {
          _id: false,
          filename: { type: String },
          contentType: { type: String },
          size: { type: Number },
        },
        { _id: false },
      ),
      default: undefined,
    },
    errorSummary: {
      type: String,
      maxlength: 500,
    },
    generatedAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true },
);

generatedReportSchema.index({ userId: 1, createdAt: -1 });
generatedReportSchema.index({ userId: 1, generatedAt: -1 });

export default mongoose.models.GeneratedReport ||
  mongoose.model('GeneratedReport', generatedReportSchema);
