import { assertCanAccessDataset } from '../services/datasets/datasetAccessService.js';
import { getDatasetPreview } from '../services/datasets/datasetPreviewService.js';
import { getDatasetSchema } from '../services/datasets/datasetSchemaService.js';
import { getDatasetProfile, getColumnProfiles } from '../services/datasets/datasetProfileService.js';
import { getDatasetLineage } from '../services/datasets/datasetLineageService.js';
import { compareDatasetSchemas } from '../services/datasets/datasetComparisonService.js';
import { createDatasetGrant, listDatasetGrants, revokeDatasetGrant } from '../services/datasets/datasetGrantService.js';
import { buildAuditContext } from '../services/audit/auditLogService.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

export function createDatasetController() {
  function getAccess(req) {
    return {
      userId: req.user.id,
      role: req.user.role,
    };
  }

  function requireUser(req, res) {
    if (!req.user) {
      sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
      return false;
    }

    return true;
  }

  return {
    async preview(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;

        const { uploadId } = req.params;
        const preview = await getDatasetPreview(uploadId, getAccess(req));

        return res.status(200).json({
          data: preview,
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async schema(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;

        const { uploadId } = req.params;
        const schema = await getDatasetSchema(uploadId, getAccess(req));

        return res.status(200).json({
          data: schema,
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async profile(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;

        const { uploadId } = req.params;
        const profile = await getDatasetProfile(uploadId, getAccess(req));

        return res.status(200).json({
          data: profile,
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async columns(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;

        const { uploadId } = req.params;
        const columns = await getColumnProfiles(uploadId, getAccess(req));

        return res.status(200).json({
          data: columns,
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async lineage(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;

        const { uploadId } = req.params;
        const lineage = await getDatasetLineage(uploadId, getAccess(req));

        return res.status(200).json({
          data: { lineage },
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async details(req, res, next) {      try {
        if (!requireUser(req, res)) return undefined;

        const { uploadId } = req.params;
        const upload = await assertCanAccessDataset(uploadId, getAccess(req));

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
            access: upload.uploadedBy.toString() === req.user.id ? 'owner' : 'shared',
          },
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async compare(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;

        const { leftUploadId, rightUploadId } = req.query;
        const comparison = await compareDatasetSchemas(leftUploadId, rightUploadId, getAccess(req));

        return res.status(200).json({
          data: comparison,
        });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },
    async listGrants(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;
        const grants = await listDatasetGrants(req.params.uploadId, getAccess(req));
        return res.status(200).json({ data: grants });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },
    async createGrant(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;
        const grant = await createDatasetGrant(
          req.params.uploadId,
          getAccess(req),
          { recipientEmail: req.body?.recipientEmail, expiresAt: req.body?.expiresAt },
          { actorEmail: req.user.email, ...buildAuditContext(req) },
        );
        return res.status(201).json({ data: grant });
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },
    async revokeGrant(req, res, next) {
      try {
        if (!requireUser(req, res)) return undefined;
        const result = await revokeDatasetGrant(
          req.params.uploadId,
          req.params.grantId,
          getAccess(req),
          { actorEmail: req.user.email, ...buildAuditContext(req) },
        );
        return res.status(200).json({ data: result });
      } catch (error) {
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
