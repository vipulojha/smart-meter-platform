import { assertCanAccessDataset } from '../services/datasets/datasetAccessService.js';
import {
  listUploadedDatasets,
  removeUploadedFileSafely,
  saveUploadedDataset,
  uploadErrorMessage,
} from '../services/upload/uploadService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createUploadController() {
  return {
    async getById(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const upload = await assertCanAccessDataset(req.params.uploadId, {
          userId: req.user.id,
          role: req.user.role,
        });

        return res.status(200).json({
          data: {
            id: upload._id.toString(),
            originalName: upload.originalName,
            status: upload.status,
            uploadDate: upload.uploadDate,
            size: upload.size,
            mimeType: upload.mimeType,
            version: upload.version,
            uploadedBy: upload.uploadedBy.toString(),
          },
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },
    async list(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const result = await listUploadedDatasets({
          userId: req.user.id,
          role: req.user.role,
          page: req.query.page,
          pageSize: req.query.pageSize,
        });

        return res.status(200).json({
          data: result.items,
          pagination: result.pagination,
        });
      } catch (error) {
        return next(error);
      }
    },

    async upload(req, res, next) {
      try {
        if (!req.file) {
          return sendErrorResponse(res, createControllerError(400, 'A CSV or XLSX file is required.'));
        }

        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const dataset = await saveUploadedDataset({
          file: req.file,
          uploadedBy: req.user.id,
          uploadRequestId: getUploadRequestId(req),
        });

        return res.status(201).json({
          message: 'File uploaded successfully.',
          data: dataset,
        });
      } catch (error) {
        await removeUploadedFileSafely(req.file);
        return next(error);
      }
    },

    handleError(error, _req, res, _next) {
      error.statusCode = 400;
      error.message = uploadErrorMessage(error);
      return sendErrorResponse(res, error, 400);
    },
  };
}

function getUploadRequestId(req) {
  const value = req.get('X-Upload-Request-ID');
  if (!value) return null;
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(value)) {
    throw createControllerError(400, 'Invalid upload request identifier.');
  }
  return value;
}

function createControllerError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
