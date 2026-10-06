import { createNotification } from '../services/notifications/notificationService.js';
import { buildAuditContext, createAuditLog } from '../services/audit/auditLogService.js';
import { createReportCsv, createReportXlsx, createSummaryCsv, getExportFilename } from '../services/reporting/reportExportService.js';
import { generateReport } from '../services/reporting/reportGenerationService.js';
import { createReportPdf, getPdfFilename } from '../services/reporting/reportPdfService.js';
import { logger } from '../utils/logger.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';

const ROUTE_REPORT_TYPES = {
  profile: 'profile',
  quality: 'quality',
  'schema-comparison': 'schema-comparison',
  dashboard: 'dashboard',
  analytics: 'analytics',
};

export function createReportController() {
  return {
    async generate(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportTypeId = ROUTE_REPORT_TYPES[req.params.reportType];

        if (!reportTypeId) {
          return sendErrorResponse(res, createControllerError(400, 'Unsupported report type.'));
        }

        const report = await generateReport({
          reportTypeId,
          uploadId: req.params.uploadId,
          rightUploadId: req.query.rightUploadId || req.params.uploadId,
          includeVisuals: req.query.includeVisuals === 'true',
          sheetName: req.query.sheet || req.query.sheetName,
          viewMode: req.query.viewMode,
          userId: req.user.id,
          role: req.user.role,
        });

        await createReportNotificationSafely({
          userId: req.user.id,
          reportTypeId,
          uploadId: req.params.uploadId,
          status: 'success',
        });
        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'REPORT_GENERATED',
          entityType: 'REPORT',
          entityId: req.params.uploadId,
          status: 'SUCCESS',
          metadata: {
            reportType: reportTypeId,
            rightUploadId: req.query.rightUploadId || req.params.uploadId,
            sheetName: req.query.sheet || req.query.sheetName,
          },
          ...buildAuditContext(req),
        });

        return res.status(200).json({ data: report });
      } catch (error) {
        if (req.user && !error.statusCode) {
          await createReportNotificationSafely({
            userId: req.user.id,
            reportTypeId: ROUTE_REPORT_TYPES[req.params.reportType],
            uploadId: req.params.uploadId,
            status: 'error',
          });
          await createAuditLog({
            actorId: req.user.id,
            actorEmail: req.user.email,
            action: 'REPORT_GENERATION_FAILED',
            entityType: 'REPORT',
            entityId: req.params.uploadId,
            status: 'FAILURE',
            metadata: {
              reportType: ROUTE_REPORT_TYPES[req.params.reportType] || 'unknown',
              reason: error.message || 'Unable to generate report.',
            },
            ...buildAuditContext(req),
          });
        }

        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }

        return next(error);
      }
    },

    async generatePdf(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportTypeId = ROUTE_REPORT_TYPES[req.params.reportType];

        if (!reportTypeId) {
          return sendErrorResponse(res, createControllerError(400, 'Unsupported report type.'));
        }

        const report = await generateReport({
          reportTypeId,
          uploadId: req.params.uploadId,
          rightUploadId: req.query.rightUploadId || req.params.uploadId,
          includeVisuals: req.query.includeVisuals === 'true',
          sheetName: req.query.sheet || req.query.sheetName,
          viewMode: req.query.viewMode,
          userId: req.user.id,
          role: req.user.role,
        });

        const pdfBuffer = await createReportPdf(report);
        const filename = getPdfFilename(report);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(pdfBuffer);
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },

    async exportCsv(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportTypeId = ROUTE_REPORT_TYPES[req.params.reportType];

        if (!reportTypeId) {
          return sendErrorResponse(res, createControllerError(400, 'Unsupported report type.'));
        }

        const report = await generateReport({
          reportTypeId,
          uploadId: req.params.uploadId,
          rightUploadId: req.query.rightUploadId || req.params.uploadId,
          includeVisuals: req.query.includeVisuals === 'true',
          sheetName: req.query.sheet || req.query.sheetName,
          userId: req.user.id,
          role: req.user.role,
        });

        const csvBuffer = createReportCsv(report);
        const filename = getExportFilename(report, 'csv');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(csvBuffer);
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },

    async exportXlsx(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportTypeId = ROUTE_REPORT_TYPES[req.params.reportType];

        if (!reportTypeId) {
          return sendErrorResponse(res, createControllerError(400, 'Unsupported report type.'));
        }

        const report = await generateReport({
          reportTypeId,
          uploadId: req.params.uploadId,
          rightUploadId: req.query.rightUploadId || req.params.uploadId,
          includeVisuals: req.query.includeVisuals === 'true',
          sheetName: req.query.sheet || req.query.sheetName,
          viewMode: req.query.viewMode,
          userId: req.user.id,
          role: req.user.role,
        });

        const xlsxBuffer = await createReportXlsx(report);
        const filename = getExportFilename(report, 'xlsx');

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(xlsxBuffer);
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },

    async exportSummaryCsv(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportTypeId = ROUTE_REPORT_TYPES[req.params.reportType] || 'analytics';

        const report = await generateReport({
          reportTypeId,
          uploadId: req.params.uploadId,
          rightUploadId: req.query.rightUploadId || req.params.uploadId,
          includeVisuals: true,
          sheetName: req.query.sheet || req.query.sheetName,
          userId: req.user.id,
          role: req.user.role,
        });

        const csvBuffer = createSummaryCsv(report);
        const filename = getExportFilename(report, 'summary.csv');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(csvBuffer);
      } catch (error) {
        if (error.statusCode) {
          return sendErrorResponse(res, error);
        }
        return next(error);
      }
    },
  };
}

async function createReportNotificationSafely({ userId, reportTypeId, uploadId, status }) {
  if (!reportTypeId) {
    return;
  }

  try {
    await createNotification({
      userId,
      type: 'REPORT_STATUS',
      title: status === 'success' ? 'Report generated' : 'Report generation failed',
      message:
        status === 'success'
          ? `${getReportLabel(reportTypeId)} is ready to preview.`
          : `${getReportLabel(reportTypeId)} could not be generated.`,
      severity: status === 'success' ? 'success' : 'error',
      source: 'report-generation',
      sourceId: `${uploadId}:${reportTypeId}:${status}`,
      relatedUploadId: uploadId,
      metadata: {
        reportType: reportTypeId,
        status,
      },
    });
  } catch (error) {
    logger.error('Unable to create report notification', { error });
  }
}

function getReportLabel(reportTypeId) {
  if (reportTypeId === 'profile') return 'Dataset Profile Report';
  if (reportTypeId === 'quality') return 'Data Quality Report';
  if (reportTypeId === 'schema-comparison') return 'Schema Comparison Report';
  if (reportTypeId === 'dashboard') return 'Dashboard Summary Report';
  if (reportTypeId === 'analytics') return 'Analytical Insights Report';
  return 'Report';
}

function createControllerError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
