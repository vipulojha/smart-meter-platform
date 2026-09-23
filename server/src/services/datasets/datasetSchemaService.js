import { ensureParsedDataset } from './datasetPreviewService.js';

export async function getDatasetSchema(uploadId, access) {
  const { upload, parsedDataset } = await ensureParsedDataset(uploadId, access);
  return buildSchemaResponse(upload, parsedDataset);
}

function buildSchemaResponse(upload, parsedDataset) {
  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    uploadedAt: upload.uploadDate,
    parserType: parsedDataset.parserType,
    parserVersion: parsedDataset.parserVersion,
    status: parsedDataset.status,
    rowCount: parsedDataset.rowCount,
    columnCount: parsedDataset.columnCount,
    columns: normalizeColumns(parsedDataset.columns || []),
    sheetName: parsedDataset.sheetName || null,
    sheetNames: parsedDataset.sheetNames || [],
    validation: parsedDataset.validation || { isValid: true, issues: [] },
    parsedAt: parsedDataset.parsedAt || null,
    lastAttemptAt: parsedDataset.lastAttemptAt || null,
    errorMessage: parsedDataset.errorMessage || null,
  };
}

function normalizeColumns(columns) {
  return columns.map((column, index) => ({
    ...column,
    position: column.position ?? index,
    nullable: column.nullable ?? false,
    sampleValues: Array.isArray(column.sampleValues) ? column.sampleValues.slice(0, 5) : [],
  }));
}
