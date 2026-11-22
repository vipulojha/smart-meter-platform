import { previewAppend } from '../services/operations/appendPreviewService.js';
import { createDerivedDataset } from '../services/operations/derivedDatasetService.js';
import { previewMatch } from '../services/operations/matchPreviewService.js';
import { validateMultiSources } from '../services/reporting/multiSourceReportService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createDatasetOperationController() {
  return {
    async prepareSources(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const result = await validateMultiSources({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        return res.status(200).json({ data: result });
      } catch (error) {
        if (error.statusCode && error.validation) {
          return res.status(error.statusCode).json({
            success: false,
            error: { code: error.code || 'MULTI_SOURCE_REPORT_NOT_GENERATABLE', message: error.message },
            data: { validation: error.validation },
          });
        }
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },

    async previewMatch(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const result = await previewMatch({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        return res.status(200).json({ data: result });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },

    async previewAppend(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const result = await previewAppend({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        return res.status(200).json({ data: result });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },

    async createDerived(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const result = await createDerivedDataset({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        return res.status(201).json({ data: result });
      } catch (error) {
        if (error.statusCode && error.validation) {
          return res.status(error.statusCode).json({
            success: false,
            error: { code: error.code || 'DERIVED_DATASET_NOT_CREATABLE', message: error.message },
            data: { validation: error.validation },
          });
        }
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },
  };
}

function createControllerError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
