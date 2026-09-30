import mongoose from 'mongoose';

const fieldSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    inferredType: { type: String, required: true },
    classification: {
      type: String,
      enum: ['numeric', 'categorical', 'datetime', 'boolean', 'text', 'identifier', 'other'],
      required: true,
    },
    position: { type: Number, required: true },
    nullable: { type: Boolean, default: false },
    cardinality: { type: Number, default: 0 },
    nullPercentage: { type: Number, default: 0 },
    minValue: { type: mongoose.Schema.Types.Mixed, default: null },
    maxValue: { type: mongoose.Schema.Types.Mixed, default: null },
    typeConfidence: { type: Number, default: null },
    percentiles: { type: mongoose.Schema.Types.Mixed, default: null },
    outlierCount: { type: Number, default: null },
    timeSeriesSuitable: { type: Boolean, default: false },
    categoricalSuitable: { type: Boolean, default: false },
  },
  { _id: false },
);

const analyticsSheetSchema = new mongoose.Schema(
  {
    uploadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true },
    sheetName: { type: String, required: true },
    sheetIndex: { type: Number, required: true },
    headerRowIndex: { type: Number, default: 0 },
    rowCount: { type: Number, required: true },
    columnCount: { type: Number, required: true },
    fields: { type: [fieldSchema], default: [] },
    parserVersion: { type: String, required: true },
  },
  { timestamps: true },
);

analyticsSheetSchema.index({ uploadId: 1, sheetName: 1 }, { unique: true });
analyticsSheetSchema.index({ uploadId: 1, parserVersion: 1, sheetIndex: 1 });

export default mongoose.models.AnalyticsSheet || mongoose.model('AnalyticsSheet', analyticsSheetSchema);
