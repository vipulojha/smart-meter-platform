import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import { createAuditLog } from '../audit/auditLogService.js';
import { createNotification } from '../notifications/notificationService.js';
import { resolveParser } from '../parsing/parserRegistry.js';
import { assertCanAccessDataset } from './datasetAccessService.js';
import { logger } from '../../utils/logger.js';
import { resolveDatasetFilePath } from '../../config/storagePaths.js';

const PARSER_VERSION = '1.1.1';
const PREVIEW_LIMIT = 25;
const LOW_QUALITY_THRESHOLD = 80;

export async function getDatasetPreview(uploadId, access) {
  const { upload, parsedDataset } = await ensureParsedDataset(uploadId, access);
  return buildPreviewResponse(upload, parsedDataset);
}

export async function ensureParsedDataset(uploadId, access) {
  if (!mongoose.Types.ObjectId.isValid(uploadId)) {
    throw createHttpError(400, 'Invalid upload id.');
  }

  const upload = access
    ? await assertCanAccessDataset(uploadId, access)
    : await Dataset.findById(uploadId).lean();

  if (!upload) {
    throw createHttpError(404, 'Uploaded dataset not found.');
  }

  // The stored absolute path may predate a move of the data folder; locate the file first.
  const located = { ...upload, storagePath: await resolveDatasetFilePath(upload.storagePath) };
  const fileExists = await doesFileExist(located.storagePath);
  if (!fileExists) {
    await persistParsedDataset(upload._id, {
      parserType: getFileExtension(upload.originalName) === '.csv' ? 'CSV' : 'XLSX',
      status: 'FAILED',
      errorMessage: 'Uploaded file is missing from storage.',
    });
    await createParseFailureNotification(upload, 'Uploaded file is missing from storage.');
    await createAuditLog({
      actorId: upload.uploadedBy,
      action: 'DATASET_PARSE_FAILED',
      entityType: 'DATASET',
      entityId: upload._id.toString(),
      status: 'FAILURE',
      metadata: {
        originalName: upload.originalName,
        reason: 'Uploaded file is missing from storage.',
      },
    });

    throw createHttpError(404, 'Uploaded file is missing from storage.');
  }

  const parser = resolveParser({
    fileExtension: getFileExtension(upload.originalName),
    mimeType: upload.mimeType,
    storagePath: located.storagePath,
  });

  if (!parser) {
    throw createHttpError(415, 'This file type cannot be parsed.');
  }

  const existing = await ParsedDataset.findOne({ uploadId: upload._id }).lean();
  if (existing && existing.status === 'PARSED' && existing.parserVersion === PARSER_VERSION) {
    return { upload, parsedDataset: existing };
  }

  const parsedDataset = await parseAndPersist(located, parser);
  return { upload, parsedDataset };
}

async function parseAndPersist(upload, parser) {
  const timestamp = new Date();
  const parseStarted = Date.now();

  try {
    const parsed = await parser.parse(
      {
        storagePath: upload.storagePath,
        fileExtension: getFileExtension(upload.originalName),
        mimeType: upload.mimeType,
      },
      {
        previewLimit: PREVIEW_LIMIT,
        sheetName: null,
      },
    );

    const parsingDurationMs = Date.now() - parseStarted;

    const parsedDataset = await persistParsedDataset(upload._id, {
      parserType: parser.type,
      status: 'PARSED',
      rowCount: parsed.rowCount,
      columnCount: parsed.columnCount,
      columns: parsed.columns,
      previewRows: parsed.previewRows,
      sheetName: parsed.sheetName,
      sheetNames: parsed.sheetNames,
      excludedSheets: parsed.excludedSheets ?? [],
      validation: parsed.validation,
      profile: {
        dataset: {
          totalRows: parsed.rowCount,
          totalColumns: parsed.columnCount,
          fileSize: upload.size,
          parsingDurationMs,
          duplicateRows: parsed.profile?.dataset?.duplicateRows ?? 0,
          emptyRows: parsed.profile?.dataset?.emptyRows ?? 0,
          missingValues: parsed.profile?.dataset?.missingValues ?? 0,
          inconsistentTypes: parsed.profile?.dataset?.inconsistentTypes ?? 0,
          completenessPercentage: parsed.profile?.dataset?.completenessPercentage ?? 100,
          validityPercentage: parsed.profile?.dataset?.validityPercentage ?? 100,
          overallQualityScore: parsed.profile?.dataset?.overallQualityScore ?? 100,
          freshnessFields: parsed.profile?.dataset?.freshnessFields ?? [],
        },
        columns: parsed.profile?.columns ?? [],
      },
      errorMessage: null,
      parsedAt: timestamp,
      lastAttemptAt: timestamp,
      parserVersion: PARSER_VERSION,
    });

    await createQualityNotifications(upload, parsedDataset);
    await createAuditLog({
      actorId: upload.uploadedBy,
      action: 'DATASET_PARSED',
      entityType: 'DATASET',
      entityId: upload._id.toString(),
      status: 'SUCCESS',
      metadata: {
        originalName: upload.originalName,
        rowCount: parsedDataset.rowCount,
        columnCount: parsedDataset.columnCount,
        qualityScore: parsedDataset.profile?.dataset?.overallQualityScore ?? 100,
      },
    });

    return parsedDataset;
  } catch (error) {
    const parsedDataset = await persistParsedDataset(upload._id, {
      parserType: parser.type,
      status: 'FAILED',
      rowCount: 0,
      columnCount: 0,
      columns: [],
      previewRows: [],
      sheetName: null,
      sheetNames: [],
      excludedSheets: [],
      validation: {
        isValid: false,
        issues: [],
      },
      profile: {
        dataset: {
          totalRows: 0,
          totalColumns: 0,
          fileSize: upload.size,
          parsingDurationMs: Date.now() - parseStarted,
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
      errorMessage: error.message || 'Unable to parse uploaded file.',
      parsedAt: null,
      lastAttemptAt: timestamp,
      parserVersion: PARSER_VERSION,
    });

    await createParseFailureNotification(upload, error.message || 'Unable to parse uploaded file.');
    await createAuditLog({
      actorId: upload.uploadedBy,
      action: 'DATASET_PARSE_FAILED',
      entityType: 'DATASET',
      entityId: upload._id.toString(),
      status: 'FAILURE',
      metadata: {
        originalName: upload.originalName,
        reason: error.message || 'Unable to parse uploaded file.',
      },
    });

    const parseError = createHttpError(error.statusCode || 422, error.message || 'Unable to parse uploaded file.');
    parseError.parsedDataset = parsedDataset;
    throw parseError;
  }
}

async function persistParsedDataset(uploadId, payload) {
  return ParsedDataset.findOneAndUpdate(
    { uploadId },
    {
      uploadId,
      parserType: payload.parserType,
      parserVersion: payload.parserVersion || PARSER_VERSION,
      status: payload.status,
      rowCount: payload.rowCount ?? 0,
      columnCount: payload.columnCount ?? 0,
      columns: payload.columns ?? [],
      previewRows: payload.previewRows ?? [],
      profile: payload.profile ?? {
        dataset: {
          totalRows: payload.rowCount ?? 0,
          totalColumns: payload.columnCount ?? 0,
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
      sheetName: payload.sheetName ?? null,
      sheetNames: payload.sheetNames ?? [],
      excludedSheets: payload.excludedSheets ?? [],
      validation: payload.validation ?? { isValid: true, issues: [] },
      errorMessage: payload.errorMessage ?? null,
      parsedAt: payload.parsedAt ?? null,
      lastAttemptAt: payload.lastAttemptAt ?? new Date(),
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  ).lean();
}

function buildPreviewResponse(upload, parsedDataset) {
  const previewRows = parsedDataset.previewRows || [];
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
    previewRows,
    sampling: {
      sampled: parsedDataset.rowCount > previewRows.length,
      sampleSize: previewRows.length,
      totalRows: parsedDataset.rowCount,
      strategy: 'first_rows',
    },
    profile: parsedDataset.profile || null,
    sheetName: parsedDataset.sheetName || null,
    sheetNames: parsedDataset.sheetNames || [],
    excludedSheets: parsedDataset.excludedSheets || [],
    validation: parsedDataset.validation || { isValid: true, issues: [] },
    errorMessage: parsedDataset.errorMessage || null,
    parsedAt: parsedDataset.parsedAt || null,
    lastAttemptAt: parsedDataset.lastAttemptAt || null,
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

async function doesFileExist(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function getFileExtension(filename) {
  return path.extname(filename || '').toLowerCase();
}

async function createQualityNotifications(upload, parsedDataset) {
  const qualityScore = parsedDataset.profile?.dataset?.overallQualityScore ?? 100;
  const issueCount = parsedDataset.validation?.issues?.length ?? 0;

  if (qualityScore < LOW_QUALITY_THRESHOLD) {
    await createNotificationSafely({
      userId: upload.uploadedBy,
      type: 'QUALITY_ALERT',
      title: 'Low dataset quality detected',
      message: `${upload.originalName} has a quality score of ${qualityScore}%.`,
      severity: 'warning',
      source: 'dataset-profile',
      sourceId: `${upload._id}:low-quality:${PARSER_VERSION}`,
      relatedUploadId: upload._id,
      metadata: {
        originalName: upload.originalName,
        qualityScore,
        threshold: LOW_QUALITY_THRESHOLD,
      },
    });
  }

  if (issueCount > 0) {
    await createNotificationSafely({
      userId: upload.uploadedBy,
      type: 'QUALITY_ALERT',
      title: 'Dataset validation notes found',
      message: `${upload.originalName} has ${issueCount} validation note${issueCount === 1 ? '' : 's'}.`,
      severity: 'warning',
      source: 'dataset-validation',
      sourceId: `${upload._id}:validation:${PARSER_VERSION}`,
      relatedUploadId: upload._id,
      metadata: {
        originalName: upload.originalName,
        issueCount,
      },
    });
  }
}

async function createParseFailureNotification(upload, message) {
  await createNotificationSafely({
    userId: upload.uploadedBy,
    type: 'QUALITY_ALERT',
    title: 'Dataset parsing failed',
    message: `${upload.originalName} could not be parsed.`,
    severity: 'error',
    source: 'dataset-parse',
    sourceId: `${upload._id}:parse-failed:${PARSER_VERSION}`,
    relatedUploadId: upload._id,
    metadata: {
      originalName: upload.originalName,
      reason: message,
    },
  });
}

async function createNotificationSafely(payload) {
  try {
    await createNotification(payload);
  } catch (error) {
    logger.error('Unable to create dataset notification', { error });
  }
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
