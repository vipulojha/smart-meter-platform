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
    origin: {
      type: new mongoose.Schema(
        {
          _id: false,
          kind: { type: String, enum: ['derived'], required: true },
          operation: { type: String, enum: ['match_combine', 'append'], required: true },
          createdAt: { type: Date, required: true },
          sources: {
            type: [
              new mongoose.Schema(
                {
                  _id: false,
                  datasetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset' },
                  worksheet: { type: String },
                  originalName: { type: String },
                },
                { _id: false },
              ),
            ],
            default: [],
          },
          matchConfig: {
            type: new mongoose.Schema(
              {
                _id: false,
                leftColumn: { type: String },
                rightColumn: { type: String },
                normalization: {
                  type: new mongoose.Schema({ _id: false, trim: { type: Boolean }, caseSensitive: { type: Boolean } }),
                },
                grain: { type: String },
                retention: { type: String },
                aggregations: { type: [mongoose.Schema.Types.Mixed], default: [] },
                missingAggregates: { type: String },
              },
              { _id: false },
            ),
            default: undefined,
          },
          appendConfig: {
            type: new mongoose.Schema(
              {
                _id: false,
                mappings: { type: [mongoose.Schema.Types.Mixed], default: [] },
                typeConversions: { type: mongoose.Schema.Types.Mixed },
                cleaning: { type: mongoose.Schema.Types.Mixed },
                provenance: { type: mongoose.Schema.Types.Mixed },
              },
              { _id: false },
            ),
            default: undefined,
          },
          counts: {
            type: new mongoose.Schema(
              {
                _id: false,
                inputRecords: { type: Number },
                excludedRecords: { type: Number },
                unmatchedRecords: { type: Number },
                outputRecords: { type: Number },
              },
              { _id: false },
            ),
            default: undefined,
          },
          validationFingerprint: { type: String },
          orderingPolicy: { type: String },
        },
        { _id: false },
      ),
      default: undefined,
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
