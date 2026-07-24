import fs from 'fs';
import path from 'path';
import multer from 'multer';
import crypto from 'crypto';
import Dataset from '../../models/Dataset.js';

const allowedExtensions = new Set(['.csv', '.xlsx']);
const allowedMimeTypes = new Set([
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

export function getUploadDirectory() {
  return path.resolve(process.cwd(), 'uploads');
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

export async function saveUploadedDataset({ file, uploadedBy }) {
  const currentVersion = await Dataset.countDocuments({ originalName: file.originalname });
  const dataset = await Dataset.create({
    filename: file.filename,
    originalName: file.originalname,
    uploadDate: new Date(),
    size: file.size,
    mimeType: file.mimetype,
    uploadedBy,
    status: 'UPLOADED',
    version: currentVersion + 1,
    storagePath: file.path,
  });

  return {
    id: dataset._id.toString(),
    filename: dataset.filename,
    originalName: dataset.originalName,
    uploadDate: dataset.uploadDate,
    size: dataset.size,
    mimeType: dataset.mimeType,
    uploadedBy: dataset.uploadedBy.toString(),
    status: dataset.status,
    version: dataset.version,
    storagePath: dataset.storagePath,
  };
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
