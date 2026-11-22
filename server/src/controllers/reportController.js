import { createNotification } from '../services/notifications/notificationService.js';
import { buildAuditContext, createAuditLog } from '../services/audit/auditLogService.js';
import { createReportCsv, createReportXlsx, createSummaryCsv, getExportFilename } from '../services/reporting/reportExportService.js';
import { generateReport } from '../services/reporting/reportGenerationService.js';
import { createReportPdf, getPdfFilename } from '../services/reporting/reportPdfService.js';
import { validateMeterReconciliation } from '../services/reporting/meterReconciliationValidationService.js';
import { generateMultiSourceReport } from '../services/reporting/multiSourceReportService.js';
import {
  generateReconciliationReport,
  toReconciliationJsonResponse,
} from '../services/reporting/reconciliationReportGenerationService.js';
import {
  buildDownloadFilename,
  getGeneratedReportForUser,
  listGeneratedReports,
  loadGeneratedReportArtifact,
  persistGeneratedReport,
} from '../services/reporting/generatedReportHistoryService.js';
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

    async validateReconciliation(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const result = await validateMeterReconciliation({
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

    async generateMultiSourceReport(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateMultiSourceReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'REPORT_GENERATED',
          entityType: 'REPORT',
          entityId: 'multi-source',
          status: 'SUCCESS',
          metadata: {
            reportType: 'multi-source',
            title: reportData.report.title,
            sections: reportData.report.selectedSections,
            status: reportData.report.status,
          },
          ...buildAuditContext(req),
        });

        return res.status(200).json({ data: reportData });
      } catch (error) {
        const handled = sendMultiSourceError(res, error);
        if (handled) return handled;
        return next(error);
      }
    },

    async exportMultiSourcePdf(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateMultiSourceReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        const pdfBuffer = await createReportPdf(reportData);
        await persistGeneratedReport({ userId: req.user.id, reportData, format: 'pdf', buffer: pdfBuffer });
        const filename = getPdfFilename(reportData);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(pdfBuffer);
      } catch (error) {
        const handled = sendMultiSourceError(res, error);
        if (handled) return handled;
        return next(error);
      }
    },

    async exportMultiSourceCsv(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateMultiSourceReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        const csvBuffer = createReportCsv(reportData);
        await persistGeneratedReport({ userId: req.user.id, reportData, format: 'csv', buffer: csvBuffer });
        const filename = getExportFilename(reportData, 'csv');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(csvBuffer);
      } catch (error) {
        const handled = sendMultiSourceError(res, error);
        if (handled) return handled;
        return next(error);
      }
    },

    async exportMultiSourceXlsx(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateMultiSourceReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        const xlsxBuffer = await createReportXlsx(reportData);
        await persistGeneratedReport({ userId: req.user.id, reportData, format: 'xlsx', buffer: xlsxBuffer });
        const filename = getExportFilename(reportData, 'xlsx');

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(xlsxBuffer);
      } catch (error) {
        const handled = sendMultiSourceError(res, error);
        if (handled) return handled;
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

        // Native Excel charts are an optional enhancement. They are requested
        // explicitly, so the default export never depends on an external
        // interpreter and always returns the same workbook.
        const xlsxBuffer = await createReportXlsx(report, {
          nativeCharts: req.query.nativeCharts === 'true',
        });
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

    async generateReconciliationReport(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateReconciliationReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        const entityId = reportData.report.sources?.installation?.datasetId || 'reconciliation';
        await createReportNotificationSafely({
          userId: req.user.id,
          reportTypeId: 'reconciliation',
          uploadId: entityId,
          status: 'success',
        });
        await createAuditLog({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: 'REPORT_GENERATED',
          entityType: 'REPORT',
          entityId,
          status: 'SUCCESS',
          metadata: {
            reportType: 'reconciliation',
            title: reportData.report.title,
            sections: reportData.report.selectedSections,
            status: reportData.report.status,
          },
          ...buildAuditContext(req),
        });

        return res.status(200).json({ data: toReconciliationJsonResponse(reportData) });
      } catch (error) {
        const handled = sendReconciliationError(res, error);
        if (handled) return handled;
        return next(error);
      }
    },

    async exportReconciliationPdf(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateReconciliationReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        const pdfBuffer = await createReportPdf(reportData);
        await persistGeneratedReport({ userId: req.user.id, reportData, format: 'pdf', buffer: pdfBuffer });
        const filename = getPdfFilename(reportData);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(pdfBuffer);
      } catch (error) {
        const handled = sendReconciliationError(res, error);
        if (handled) return handled;
        return next(error);
      }
    },

    async exportReconciliationCsv(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateReconciliationReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        const csvBuffer = createReportCsv(reportData);
        await persistGeneratedReport({ userId: req.user.id, reportData, format: 'csv', buffer: csvBuffer });
        const filename = getExportFilename(reportData, 'csv');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(csvBuffer);
      } catch (error) {
        const handled = sendReconciliationError(res, error);
        if (handled) return handled;
        return next(error);
      }
    },

    async exportReconciliationXlsx(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reportData = await generateReconciliationReport({
          body: req.body,
          userId: req.user.id,
          role: req.user.role,
        });

        const xlsxBuffer = await createReportXlsx(reportData);
        await persistGeneratedReport({ userId: req.user.id, reportData, format: 'xlsx', buffer: xlsxBuffer });
        const filename = getExportFilename(reportData, 'xlsx');

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(xlsxBuffer);
      } catch (error) {
        const handled = sendReconciliationError(res, error);
        if (handled) return handled;
        return next(error);
      }
    },

    async listReconciliationHistory(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const reports = await listGeneratedReports(req.user.id);
        return res.status(200).json({ data: { reports } });
      } catch (error) {
        return next(error);
      }
    },

    async downloadReconciliationHistory(req, res, next) {
      try {
        if (!req.user) {
          return sendErrorResponse(res, createControllerError(401, 'Unauthorized.'));
        }

        const report = await getGeneratedReportForUser(req.user.id, req.params.reportId);
        if (!report || report.status !== 'ready') {
          return sendErrorResponse(res, createControllerError(404, 'Generated report not found.'));
        }

        const artifact = await loadGeneratedReportArtifact(report);
        if (!artifact) {
          return sendErrorResponse(
            res,
            createControllerError(410, 'The stored file for this report is no longer available.'),
          );
        }

        const filename = buildDownloadFilename(report.title, report.format);
        res.setHeader('Content-Type', artifact.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.end(artifact.buffer);
      } catch (error) {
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
  if (reportTypeId === 'schema-comparison') return 'Column Comparison Report';
  if (reportTypeId === 'dashboard') return 'Dashboard Summary Report';
  if (reportTypeId === 'analytics') return 'Analytical Insights Report';
  if (reportTypeId === 'reconciliation') return 'Smart Meter Communication Reconciliation';
  if (reportTypeId === 'multi-source') return 'Multi-Source Analytical Report';
  return 'Report';
}

function createControllerError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function sendReconciliationError(res, error) {
  if (error.statusCode && error.validation) {
    res.status(error.statusCode).json({
      success: false,
      error: { code: error.code || 'RECONCILIATION_REPORT_NOT_GENERATABLE', message: error.message },
      data: { validation: error.validation },
    });
    return res;
  }
  if (error.statusCode) {
    sendErrorResponse(res, error);
    return res;
  }
  return null;
}

function sendMultiSourceError(res, error) {
  if (error.statusCode && error.validation) {
    res.status(error.statusCode).json({
      success: false,
      error: { code: error.code || 'MULTI_SOURCE_REPORT_NOT_GENERATABLE', message: error.message },
      data: { validation: error.validation },
    });
    return res;
  }
  if (error.statusCode) {
    sendErrorResponse(res, error);
    return res;
  }
  return null;
}
