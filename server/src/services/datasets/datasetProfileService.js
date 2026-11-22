import { ensureParsedDataset } from './datasetPreviewService.js';
import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';

export async function getDatasetProfile(uploadId, access) {
  const { upload, parsedDataset } = await ensureParsedDataset(uploadId, access);
  const profile = hydrateColumnMetadata(parsedDataset);
  // Earlier versions are separate datasets; only their owner may see them compared.
  const previousUploadComparison = upload.uploadedBy?.toString() === String(access?.userId)
    ? await buildPreviousUploadComparison(upload, profile)
    : null;

  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    uploadedAt: upload.uploadDate,
    parserType: parsedDataset.parserType,
    parserVersion: parsedDataset.parserVersion,
    status: parsedDataset.status,
    profile,
    validation: parsedDataset.validation || { isValid: true, issues: [] },
    sheetName: parsedDataset.sheetName || null,
    sheetNames: parsedDataset.sheetNames || [],
    parsedAt: parsedDataset.parsedAt || null,
    lastAttemptAt: parsedDataset.lastAttemptAt || null,
    previousUploadComparison,
  };
}

export async function getColumnProfiles(uploadId, access) {
  const { parsedDataset } = await ensureParsedDataset(uploadId, access);
  return hydrateColumnMetadata(parsedDataset)?.columns || [];
}

function hydrateColumnMetadata(parsedDataset) {
  if (!parsedDataset.profile) {
    return null;
  }

  const schemaByKey = new Map((parsedDataset.columns || []).map((column) => [column.key, column]));

  return {
    ...parsedDataset.profile,
    dataset: {
      ...parsedDataset.profile.dataset,
      freshnessFields: (parsedDataset.profile.dataset?.freshnessFields || []).map((field) => ({
        ...field,
        ageDays: Math.floor((Date.now() - new Date(field.latestObservedAt).getTime()) / 86400000),
      })),
    },
    columns: (parsedDataset.profile.columns || []).map((entry) => {
      const schema = schemaByKey.get(entry.key);
      return {
        ...entry,
        inferredType: entry.inferredType || schema?.inferredType || null,
        typeConfidence: entry.typeConfidence ?? schema?.typeConfidence ?? null,
        nullable: entry.nullable ?? schema?.nullable ?? false,
      };
    }),
  };
}

async function buildPreviousUploadComparison(upload, currentProfile) {
  if (!upload.version || upload.version <= 1) return null;
  const previousUpload = await Dataset.findOne({
    uploadedBy: upload.uploadedBy,
    originalName: upload.originalName,
    version: { $lt: upload.version },
  }).sort({ version: -1, uploadDate: -1 }).lean();
  if (!previousUpload) return null;
  const previousParsed = await ParsedDataset.findOne({ uploadId: previousUpload._id, status: 'PARSED' }).lean();
  if (!previousParsed?.profile?.dataset) return null;
  const current = currentProfile?.dataset || {};
  const previous = previousParsed.profile.dataset;
  return {
    previousUpload: { uploadId: previousUpload._id.toString(), version: previousUpload.version, uploadedAt: previousUpload.uploadDate },
    currentVersion: upload.version,
    metrics: {
      rowCount: delta(previous.totalRows, current.totalRows),
      columnCount: delta(previous.totalColumns, current.totalColumns),
      completeness: delta(previous.completenessPercentage, current.completenessPercentage),
      missingValues: delta(previous.missingValues, current.missingValues),
      duplicateRows: delta(previous.duplicateRows, current.duplicateRows),
      qualityScore: delta(previous.overallQualityScore, current.overallQualityScore),
    },
  };
}

function delta(previous, current) {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return null;
  const absolute = current - previous;
  return { previous, current, absolute, percentage: previous === 0 ? null : Math.round((absolute / previous) * 10000) / 100 };
}
