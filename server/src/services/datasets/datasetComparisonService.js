import { ensureParsedDataset } from './datasetPreviewService.js';
import { normalizeHeaderKey } from '../parsing/parsingUtils.js';

export async function compareDatasetSchemas(leftUploadId, rightUploadId, access) {
  const [left, right] = await Promise.all([
    ensureParsedDataset(leftUploadId, access),
    ensureParsedDataset(rightUploadId, access),
  ]);

  return buildComparisonResponse(left.upload, left.parsedDataset, right.upload, right.parsedDataset);
}

function buildComparisonResponse(leftUpload, leftParsedDataset, rightUpload, rightParsedDataset) {
  const leftColumns = normalizeColumns(leftParsedDataset.columns || []);
  const rightColumns = normalizeColumns(rightParsedDataset.columns || []);
  const comparison = compareColumns(leftColumns, rightColumns);

  return {
    leftUpload: buildUploadSummary(leftUpload, leftParsedDataset),
    rightUpload: buildUploadSummary(rightUpload, rightParsedDataset),
    summary: {
      addedColumns: comparison.addedColumns.length,
      removedColumns: comparison.removedColumns.length,
      datatypeChanges: comparison.datatypeChanges.length,
      reorderedColumns: comparison.reorderedColumns.length,
      renamedColumns: 0,
      confidenceChanges: comparison.confidenceChanges.length,
    },
    addedColumns: comparison.addedColumns,
    removedColumns: comparison.removedColumns,
    datatypeChanges: comparison.datatypeChanges,
    reorderedColumns: comparison.reorderedColumns,
    renamedColumns: [],
    confidenceChanges: comparison.confidenceChanges,
  };
}

function buildUploadSummary(upload, parsedDataset) {
  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    uploadedAt: upload.uploadDate,
    parserType: parsedDataset.parserType,
    parserVersion: parsedDataset.parserVersion,
    status: parsedDataset.status,
    rowCount: parsedDataset.rowCount,
    columnCount: parsedDataset.columnCount,
    sheetName: parsedDataset.sheetName || null,
  };
}

function compareColumns(leftColumns, rightColumns) {
  const leftGroups = groupColumns(leftColumns);
  const rightGroups = groupColumns(rightColumns);
  const signatures = new Set([...leftGroups.keys(), ...rightGroups.keys()]);
  const addedColumns = [];
  const removedColumns = [];
  const datatypeChanges = [];
  const reorderedColumns = [];
  const confidenceChanges = [];

  for (const signature of signatures) {
    const leftGroup = leftGroups.get(signature) || [];
    const rightGroup = rightGroups.get(signature) || [];
    const matchedCount = Math.min(leftGroup.length, rightGroup.length);

    for (let index = 0; index < matchedCount; index += 1) {
      const leftColumn = leftGroup[index];
      const rightColumn = rightGroup[index];

      if (leftColumn.position !== rightColumn.position) {
        reorderedColumns.push({
          columnName: rightColumn.label,
          fromPosition: leftColumn.position,
          toPosition: rightColumn.position,
        });
      }

      if (leftColumn.inferredType !== rightColumn.inferredType) {
        datatypeChanges.push({
          columnName: rightColumn.label,
          position: rightColumn.position,
          fromType: leftColumn.inferredType,
          toType: rightColumn.inferredType,
        });
      }
      if (leftColumn.typeConfidence != null && rightColumn.typeConfidence != null && leftColumn.typeConfidence !== rightColumn.typeConfidence) {
        confidenceChanges.push({
          columnName: rightColumn.label,
          fromConfidence: leftColumn.typeConfidence,
          toConfidence: rightColumn.typeConfidence,
          change: Math.round((rightColumn.typeConfidence - leftColumn.typeConfidence) * 100) / 100,
        });
      }
    }

    if (leftGroup.length > matchedCount) {
      leftGroup.slice(matchedCount).forEach((column) => {
        removedColumns.push(buildColumnSummary(column));
      });
    }

    if (rightGroup.length > matchedCount) {
      rightGroup.slice(matchedCount).forEach((column) => {
        addedColumns.push(buildColumnSummary(column));
      });
    }
  }

  return {
    addedColumns,
    removedColumns,
    datatypeChanges,
    reorderedColumns,
    confidenceChanges,
  };
}

function groupColumns(columns) {
  const groups = new Map();

  columns.forEach((column) => {
    const signature = getColumnSignature(column);
    const group = groups.get(signature) || [];
    group.push(column);
    groups.set(signature, group);
  });

  return groups;
}

function getColumnSignature(column) {
  const sourceLabel = column.sourceHeader || column.label || column.key || '';
  return normalizeHeaderKey(sourceLabel, column.position ?? 0);
}

function buildColumnSummary(column) {
  return {
    columnName: column.label,
    position: column.position,
    dataType: column.inferredType,
    nullable: column.nullable,
    typeConfidence: column.typeConfidence ?? null,
    sampleValues: Array.isArray(column.sampleValues) ? column.sampleValues.slice(0, 5) : [],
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
