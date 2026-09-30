import mongoose from 'mongoose';

const validationIssueSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    severity: {
      type: String,
      enum: ['info', 'warning', 'error'],
      default: 'warning',
      required: true,
    },
    rowNumber: {
      type: Number,
      default: null,
    },
    columnName: {
      type: String,
      default: null,
    },
  },
  { _id: false },
);

const columnSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
    },
    label: {
      type: String,
      required: true,
    },
    sourceHeader: {
      type: String,
      default: null,
    },
    inferredType: {
      type: String,
      required: true,
    },
    typeConfidence: { type: Number, default: null },
    nullable: {
      type: Boolean,
      default: false,
      required: true,
    },
    position: {
      type: Number,
      required: true,
    },
    sampleValues: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
  },
  { _id: false },
);

const datasetProfileSchema = new mongoose.Schema(
  {
    totalRows: {
      type: Number,
      default: 0,
      required: true,
    },
    totalColumns: {
      type: Number,
      default: 0,
      required: true,
    },
    fileSize: {
      type: Number,
      default: 0,
      required: true,
    },
    parsingDurationMs: {
      type: Number,
      default: 0,
      required: true,
    },
    duplicateRows: {
      type: Number,
      default: 0,
      required: true,
    },
    emptyRows: {
      type: Number,
      default: 0,
      required: true,
    },
    missingValues: {
      type: Number,
      default: 0,
      required: true,
    },
    inconsistentTypes: {
      type: Number,
      default: 0,
      required: true,
    },
    completenessPercentage: {
      type: Number,
      default: 100,
      required: true,
    },
    validityPercentage: {
      type: Number,
      default: 100,
      required: true,
    },
    overallQualityScore: {
      type: Number,
      default: 100,
      required: true,
    },
    freshnessFields: {
      type: [{
        _id: false,
        fieldKey: { type: String, required: true },
        fieldLabel: { type: String, required: true },
        earliestObservedAt: { type: Date, required: true },
        latestObservedAt: { type: Date, required: true },
      }],
      default: [],
    },
  },
  { _id: false },
);

const columnProfileSchema = new mongoose.Schema(
  {
    nullCount: {
      type: Number,
      default: 0,
      required: true,
    },
    nullPercentage: {
      type: Number,
      default: 0,
      required: true,
    },
    uniqueCount: {
      type: Number,
      default: 0,
      required: true,
    },
    duplicateCount: {
      type: Number,
      default: 0,
      required: true,
    },
    minValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    maxValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    mean: {
      type: Number,
      default: null,
    },
    median: {
      type: Number,
      default: null,
    },
    stddev: {
      type: Number,
      default: null,
    },
    percentiles: {
      type: new mongoose.Schema({
        p10: { type: Number, default: null },
        p25: { type: Number, default: null },
        p50: { type: Number, default: null },
        p75: { type: Number, default: null },
        p90: { type: Number, default: null },
      }, { _id: false }),
      default: null,
    },
    outlierCount: { type: Number, default: null },
    outlierMethod: { type: String, default: null },
    sampleValues: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    outliers: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    completenessScore: {
      type: Number,
      default: 100,
      required: true,
    },
  },
  { _id: false },
);

const columnProfileEntrySchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
    },
    label: {
      type: String,
      required: true,
    },
    inferredType: {
      type: String,
      required: true,
    },
    typeConfidence: { type: Number, default: null },
    nullable: {
      type: Boolean,
      default: false,
      required: true,
    },
    profile: {
      type: columnProfileSchema,
      required: true,
    },
  },
  { _id: false },
);

const parsedDatasetSchema = new mongoose.Schema(
  {
    uploadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Dataset',
      required: true,
      unique: true,
      index: true,
    },
    parserType: {
      type: String,
      required: true,
    },
    parserVersion: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'PARSED', 'FAILED'],
      default: 'PENDING',
      required: true,
    },
    rowCount: {
      type: Number,
      default: 0,
      required: true,
    },
    columnCount: {
      type: Number,
      default: 0,
      required: true,
    },
    columns: {
      type: [columnSchema],
      default: [],
    },
    previewRows: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    profile: {
      type: new mongoose.Schema(
        {
          dataset: {
            type: datasetProfileSchema,
            required: true,
          },
          columns: {
            type: [columnProfileEntrySchema],
            default: [],
          },
        },
        { _id: false },
      ),
      default: {
        dataset: {
          totalRows: 0,
          totalColumns: 0,
          fileSize: 0,
          parsingDurationMs: 0,
          duplicateRows: 0,
          emptyRows: 0,
          missingValues: 0,
          inconsistentTypes: 0,
          completenessPercentage: 100,
          validityPercentage: 100,
          overallQualityScore: 100,
        },
        columns: [],
      },
      required: true,
    },
    sheetName: {
      type: String,
      default: null,
    },
    sheetNames: {
      type: [String],
      default: [],
    },
    excludedSheets: {
      type: [{
        _id: false,
        sheetName: { type: String, required: true },
        sheetIndex: { type: Number, required: true },
        exclusionReason: { type: String, required: true },
        detail: { type: String, default: null },
      }],
      default: [],
    },
    validation: {
      isValid: {
        type: Boolean,
        default: true,
        required: true,
      },
      issues: {
        type: [validationIssueSchema],
        default: [],
      },
    },
    errorMessage: {
      type: String,
      default: null,
    },
    parsedAt: {
      type: Date,
      default: null,
    },
    lastAttemptAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

export default mongoose.models.ParsedDataset || mongoose.model('ParsedDataset', parsedDatasetSchema);
