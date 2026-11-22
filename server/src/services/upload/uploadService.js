import { Buffer } from 'node:buffer';
import fs from 'fs';
import { promises as fsPromises } from 'fs';
import path from 'path';
import multer from 'multer';
import crypto from 'crypto';
import readExcelFile from 'read-excel-file/node';
import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import AnalyticsWorkspace from '../../models/AnalyticsWorkspace.js';
import { createAuditLog } from '../audit/auditLogService.js';
import { getDatasetAccessFilter } from '../datasets/datasetAccessService.js';
import { createNotification } from '../notifications/notificationService.js';
import { logger } from '../../utils/logger.js';
import { getUploadDirectory as getConfiguredUploadDirectory } from '../../config/storagePaths.js';
import { assertSafeXlsxArchive } from '../parsing/xlsxArchiveGuard.js';

const allowedExtensions = new Set(['.csv', '.xlsx']);
const allowedMimeTypes = new Set([
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);
const allowedMimeTypesByExtension = new Map([
  ['.csv', new Set(['text/csv', 'application/vnd.ms-excel'])],
  ['.xlsx', new Set(['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'])],
]);
const zipSignature = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const emptyZipSignature = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const DEFAULT_HISTORY_PAGE_SIZE = 25;
const MAX_HISTORY_PAGE_SIZE = 100;

export function getUploadDirectory() {
  return getConfiguredUploadDirectory();
}

export function ensureUploadDirectory(uploadDirectory = getUploadDirectory()) {
  fs.mkdirSync(uploadDirectory, { recursive: true });
  return uploadDirectory;
}

export function createMulterUploader(uploadDirectory = getUploadDirectory()) {
  ensureUploadDirectory(uploadDirectory);

  const storage = multer.diskStorage({
    destination: (_req, _file, callback) => {
      callback(null, uploadDirectory);
    },
    filename: (_req, file, callback) => {
      const extension = path.extname(file.originalname).toLowerCase();
      const safeBase = path
        .basename(file.originalname, extension)
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
      const uniqueSuffix = `${Date.now()}-${crypto.randomUUID()}`;
      callback(null, `${safeBase || 'upload'}-${uniqueSuffix}${extension}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: 25 * 1024 * 1024,
    },
    fileFilter: (_req, file, callback) => {
      const extension = path.extname(file.originalname).toLowerCase();
      const isValidExtension = allowedExtensions.has(extension);
      const isValidMimeType = allowedMimeTypes.has(file.mimetype);

      if (!isValidExtension || !isValidMimeType) {
        return callback(new Error('Only CSV and XLSX files are supported.'));
      }

      callback(null, true);
    },
  });
}

export async function saveUploadedDataset({ file, uploadedBy, uploadRequestId = null }) {
  if (uploadRequestId) {
    const existing = await Dataset.findOne({ uploadedBy, uploadRequestId }).lean();
    if (existing) {
      await removeUploadedFileSafely(file);
      return serializeDataset(existing);
    }
  }

  await validateUploadedFileContent(file);

  const currentVersion = await Dataset.countDocuments({ originalName: file.originalname, uploadedBy });
  let dataset;
  try {
    dataset = await Dataset.create({
      filename: file.filename,
      originalName: file.originalname,
      uploadDate: new Date(),
      size: file.size,
      mimeType: file.mimetype,
      uploadedBy,
      status: 'UPLOADED',
      version: currentVersion + 1,
      storagePath: file.path,
      uploadRequestId,
    });
  } catch (error) {
    if (error?.code !== 11000 || !uploadRequestId) throw error;
    const existing = await Dataset.findOne({ uploadedBy, uploadRequestId }).lean();
    if (!existing) throw error;
    await removeUploadedFileSafely(file);
    return serializeDataset(existing);
  }

  await createNotificationSafely({
    userId: uploadedBy,
    type: 'UPLOAD_STATUS',
    title: 'Dataset uploaded',
    message: `${file.originalname} was uploaded successfully.`,
    severity: 'success',
    source: 'upload',
    sourceId: dataset._id.toString(),
    relatedUploadId: dataset._id,
    metadata: {
      originalName: file.originalname,
      size: file.size,
      version: dataset.version,
    },
  });

  await createAuditLogSafely({
    actorId: uploadedBy,
    action: 'UPLOAD_CREATED',
    entityType: 'DATASET',
    entityId: dataset._id.toString(),
    status: 'SUCCESS',
    metadata: {
      originalName: file.originalname,
      size: file.size,
      version: dataset.version,
    },
  });

  return {
    ...serializeDataset(dataset),
  };
}

export async function listUploadedDatasets({ userId, role, page = 1, pageSize = DEFAULT_HISTORY_PAGE_SIZE } = {}) {
  const normalizedPage = normalizePositiveInteger(page, 1);
  const normalizedPageSize = Math.min(MAX_HISTORY_PAGE_SIZE, normalizePositiveInteger(pageSize, DEFAULT_HISTORY_PAGE_SIZE));
  const filter = await getDatasetAccessFilter({ userId, role });
  const [datasets, total] = await Promise.all([
    Dataset.find(filter)
    .select('_id originalName uploadDate size mimeType uploadedBy status version createdAt updatedAt')
    .sort({ uploadDate: -1, createdAt: -1 })
      .skip((normalizedPage - 1) * normalizedPageSize)
      .limit(normalizedPageSize)
      .lean(),
    Dataset.countDocuments(filter),
  ]);

  const uploadIds = datasets.map((dataset) => dataset._id);
  const [parsedDatasets, workspaces] = uploadIds.length
    ? await Promise.all([
      ParsedDataset.find({ uploadId: { $in: uploadIds } })
        .select('uploadId status rowCount columnCount sheetName sheetNames profile.dataset.overallQualityScore parsedAt updatedAt')
        .lean(),
      AnalyticsWorkspace.find({ uploadId: { $in: uploadIds }, userId })
        .select('uploadId sheetName visuals lastVisitedAt analysisUpdatedAt updatedAt')
        .lean(),
    ])
    : [[], []];
  const parsedByUpload = new Map(parsedDatasets.map((parsed) => [parsed.uploadId.toString(), parsed]));
  const workspacesByUpload = new Map();
  workspaces.forEach((workspace) => {
    const key = workspace.uploadId.toString();
    workspacesByUpload.set(key, [...(workspacesByUpload.get(key) || []), workspace]);
  });

  return {
    items: datasets.map((dataset) => ({
      ...serializeDataset(
        dataset,
        parsedByUpload.get(dataset._id.toString()),
        workspacesByUpload.get(dataset._id.toString()) || [],
      ),
      // The list holds only owned or actively granted datasets.
      access: dataset.uploadedBy.toString() === String(userId) ? 'owner' : 'shared',
    })),
    pagination: {
      page: normalizedPage,
      pageSize: normalizedPageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / normalizedPageSize)),
    },
  };
}

function normalizePositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function serializeDataset(dataset, parsedDataset = null, workspaces = []) {
  const preferredWorkspace = [...workspaces].sort((left, right) => dateValue(right.lastVisitedAt) - dateValue(left.lastVisitedAt))[0];
  const lastAnalyzedAt = workspaces.reduce((latest, workspace) => (
    dateValue(workspace.analysisUpdatedAt) > dateValue(latest) ? workspace.analysisUpdatedAt : latest
  ), null);
  const isAvailable = dataset.status === 'UPLOADED';
  return {
    id: dataset._id.toString(),
    originalName: dataset.originalName,
    uploadDate: dataset.uploadDate,
    size: dataset.size,
    mimeType: dataset.mimeType,
    uploadedBy: dataset.uploadedBy.toString(),
    status: dataset.status,
    version: dataset.version,
    fileType: path.extname(dataset.originalName).slice(1).toUpperCase() || 'UNKNOWN',
    parseStatus: parsedDataset?.status || 'NOT_PARSED',
    rowCount: parsedDataset?.rowCount ?? null,
    columnCount: parsedDataset?.columnCount ?? null,
    sheetNames: parsedDataset?.sheetNames?.length
      ? parsedDataset.sheetNames
      : parsedDataset?.sheetName ? [parsedDataset.sheetName] : [],
    qualityScore: parsedDataset?.profile?.dataset?.overallQualityScore ?? null,
    parsedAt: parsedDataset?.parsedAt || null,
    lastAnalyzedAt,
    lastSheet: preferredWorkspace?.sheetName || null,
    savedWorkspaceCount: workspaces.filter((workspace) => workspace.analysisUpdatedAt).length,
    capabilities: {
      open: isAvailable,
      preview: isAvailable,
      schema: isAvailable,
      profile: isAvailable,
      analytics: isAvailable,
      reports: isAvailable,
    },
  };
}

function dateValue(value) {
  return value ? new Date(value).getTime() : 0;
}

export function uploadErrorMessage(error) {
  if (!error) {
    return 'Unable to upload file.';
  }

  if (error.code === 'LIMIT_FILE_SIZE') {
    return 'File size must be 25 MB or smaller.';
  }

  return error.message || 'Unable to upload file.';
}

export async function removeUploadedFileSafely(file) {
  if (!file?.path) {
    return;
  }

  await fsPromises.rm(file.path, { force: true }).catch(() => {});
}

async function validateUploadedFileContent(file) {
  if (!file?.path) {
    throw createUploadValidationError('A CSV or XLSX file is required.');
  }

  const extension = path.extname(file.originalname).toLowerCase();
  const validMimeTypes = allowedMimeTypesByExtension.get(extension);

  if (!allowedExtensions.has(extension) || !validMimeTypes?.has(file.mimetype)) {
    throw createUploadValidationError('Only CSV and XLSX files are supported.');
  }

  if (extension === '.csv') {
    await validateCsvContent(file.path);
    return;
  }

  await validateXlsxContent(file.path);
}

async function validateCsvContent(filePath) {
  const content = await fsPromises.readFile(filePath, { encoding: 'utf8' }).catch(() => {
    throw createUploadValidationError('Uploaded CSV file could not be read.');
  });
  const normalized = content.replace(/^\uFEFF/, '');
  const nonEmptyLines = normalized.split(/\r?\n/).filter((line) => line.trim().length > 0);

  if (content.includes('\u0000') || nonEmptyLines.length === 0) {
    throw createUploadValidationError('Uploaded CSV file content is invalid.');
  }

  if (!/[,\t;]/.test(nonEmptyLines[0]) && nonEmptyLines.length < 2) {
    throw createUploadValidationError('Uploaded CSV file content is invalid.');
  }
}

async function validateXlsxContent(filePath) {
  const handle = await fsPromises.open(filePath, 'r').catch(() => {
    throw createUploadValidationError('Uploaded XLSX file could not be read.');
  });

  try {
    const signature = Buffer.alloc(4);
    const { bytesRead } = await handle.read(signature, 0, 4, 0);

    if (
      bytesRead < 4 ||
      (!signature.equals(zipSignature) && !signature.equals(emptyZipSignature))
    ) {
      throw createUploadValidationError('Uploaded XLSX file content is invalid.');
    }
  } finally {
    await handle.close();
  }

  // Reject zip bombs and malformed archives before the reader inflates anything.
  await assertSafeXlsxArchive(filePath);

  try {
    const sheets = await readExcelFile(filePath);
    if (!Array.isArray(sheets) || sheets.length === 0) {
      throw new Error('Missing workbook sheets.');
    }
  } catch {
    throw createUploadValidationError('Uploaded XLSX file content is invalid.');
  }
}

function createUploadValidationError(message) {
  const error = new Error(message);
  error.isUploadValidationError = true;
  return error;
}

async function createNotificationSafely(payload) {
  try {
    await createNotification(payload);
  } catch (error) {
    logger.error('Unable to create upload notification', { error });
  }
}

async function createAuditLogSafely(payload) {
  try {
    await createAuditLog(payload);
  } catch (error) {
    logger.error('Unable to create upload audit log', { error });
  }
}
