import AnalyticsSheet from '../../models/AnalyticsSheet.js';
import { getAnalyticsMetadata } from '../analytics/analyticsEngineService.js';
import { assertCanAccessDataset } from '../datasets/datasetAccessService.js';

/**
 * Shared dataset-source loading for multi-dataset operations.
 *
 * Identity parsing, worksheet resolution and column normalization live here so
 * report preparation, match preview and future append/derive operations share
 * one ownership-checked, sheet-aware path. Row access itself stays with the
 * existing AnalyticsChunk cursor helpers; nothing here mutates source data.
 */

export function requireNonEmptyString(value, message) {
  if (typeof value !== 'string' || !value.trim()) {
    throw createHttpError(400, message);
  }
  return value;
}

/** The one canonical form of a client-supplied dataset id; authorization checks must use it too. */
export function normalizeDatasetId(value) {
  return typeof value === 'string' ? value.trim() : value;
}

export function parseSourceIdentity(raw, label) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw createHttpError(400, `${label} must be an object.`);
  }
  const datasetId = requireNonEmptyString(raw.datasetId, `${label} requires a datasetId.`);
  const worksheet = requireNonEmptyString(raw.worksheet, `${label} requires a worksheet name.`);
  return { datasetId: normalizeDatasetId(datasetId), worksheet: worksheet.trim() };
}

export function resolveSourceSheet(metadata, worksheet) {
  const sheet = (metadata.sheets || []).find((candidate) => candidate.sheetName === worksheet);
  if (!sheet) {
    const available = (metadata.sheets || []).map((candidate) => candidate.sheetName).filter(Boolean);
    throw createHttpError(
      400,
      `Worksheet "${worksheet}" does not exist in dataset "${metadata.originalName}". ` +
        `Available worksheets: ${available.slice(0, 10).join(', ') || 'none'}.`,
    );
  }
  return sheet;
}

export function normalizeSourceColumns(fields) {
  return (fields || []).map((field) => ({
    key: field.key,
    label: field.label,
    inferredType: field.inferredType,
  }));
}

export function findSourceColumn(columns, key, { label, role }) {
  const column = (columns || []).find((candidate) => candidate.key === key);
  if (!column) {
    throw createHttpError(400, `Unknown ${role} field "${key}" on ${label}.`);
  }
  return column;
}

export async function loadSourceContext({ datasetId, worksheet, access, metadataCache }) {
  let metadata = metadataCache?.get(datasetId);
  if (!metadata) {
    metadata = await getAnalyticsMetadata(datasetId, access);
    metadataCache?.set(datasetId, metadata);
  }
  const upload = await assertCanAccessDataset(datasetId, access);
  const sheet = resolveSourceSheet(metadata, worksheet);
  const sheetRecord = await AnalyticsSheet.findOne({ uploadId: upload._id, sheetName: sheet.sheetName }).lean();
  return {
    metadata,
    upload,
    sheet,
    columns: normalizeSourceColumns(sheet.fields || []),
    sheetRecord,
  };
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
