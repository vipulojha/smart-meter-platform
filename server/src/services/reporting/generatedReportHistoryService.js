import mongoose from 'mongoose';
import Dataset from '../../models/Dataset.js';
import GeneratedReport from '../../models/GeneratedReport.js';
import { getDatasetAccessFilter } from '../datasets/datasetAccessService.js';
import {
  readReportArtifact,
  removeReportArtifact,
  saveReportArtifact,
} from './reportArtifactStorageService.js';

/**
 * Persistence for generated reconciliation reports.
 *
 * A history entry becomes `ready` only after its artifact bytes were written
 * successfully; if the metadata write fails the artifact file is removed so
 * no orphan or misleading entry remains. History responses expose readable
 * metadata plus a download URL — never artifact filenames or filesystem paths.
 */

const HISTORY_LIMIT = 50;

export async function persistGeneratedReport({ userId, reportData, format, buffer }) {
  const report = reportData.report;
  const artifact = await saveReportArtifact(format, buffer);

  const reportType = reportData.header?.reportType === 'multi-source' ? 'multi-source' : 'reconciliation';
  const isReconciliation = reportType === 'reconciliation';

  try {
    return await GeneratedReport.create({
      userId,
      reportType,
      title: report.title,
      format,
      status: 'ready',
      sources: collectSources(report.sources),
      sections: report.selectedSections || [],
      telemetryPeriod: isReconciliation ? normalizePeriod(report.sources?.telemetry?.selectedPeriod) : undefined,
      mappingConfirmed: isReconciliation ? Boolean(report.matching?.identityConfirmed) : false,
      summary: isReconciliation
        ? {
            overallStatus: report.status,
            uniqueInstalledMeters: numberOrNull(report.matching?.uniqueInstalledMeters),
            matchedInstalledMeters: numberOrNull(report.matching?.matchedInstalledMeters),
            installedNotObserved: numberOrNull(report.matching?.installedNotObserved),
            telemetryOnlyMeters: numberOrNull(report.matching?.telemetryOnlyMeters),
            matchPercentage: numberOrNull(report.matching?.matchPercentage),
          }
        : { overallStatus: report.status },
      artifact: {
        filename: artifact.filename,
        contentType: artifact.contentType,
        size: artifact.size,
      },
      generatedAt: report.generatedAt ? new Date(report.generatedAt) : new Date(),
    });
  } catch (error) {
    await removeReportArtifact(artifact.filename).catch(() => {});
    throw error;
  }
}

export async function listGeneratedReports(userId) {
  const documents = await GeneratedReport.find({ userId })
    .sort({ createdAt: -1 })
    .limit(HISTORY_LIMIT)
    .lean();
  const visible = await keepReportsWithAccessibleSources(userId, documents);
  return visible.map(toHistoryEntry);
}

export async function getGeneratedReportForUser(userId, reportId) {
  if (!mongoose.isValidObjectId(reportId)) {
    return null;
  }
  const report = await GeneratedReport.findOne({ _id: reportId, userId }).lean();
  if (!report) return null;
  const [visible] = await keepReportsWithAccessibleSources(userId, [report]);
  return visible || null;
}

/**
 * A stored report holds data copied from its source datasets, so it stays
 * listed and downloadable only while the requester can still access every
 * source (for example, until an owner revokes a grant).
 */
async function keepReportsWithAccessibleSources(userId, reports) {
  const sourceIds = [...new Set(reports.flatMap((report) => (report.sources || [])
    .map((source) => source.datasetId?.toString())
    .filter((id) => id && mongoose.isValidObjectId(id))))];
  if (!sourceIds.length) return reports;

  const filter = await getDatasetAccessFilter({ userId });
  const accessible = new Set((await Dataset.find({ $and: [filter, { _id: { $in: sourceIds } }] }).distinct('_id'))
    .map((id) => id.toString()));
  return reports.filter((report) => (report.sources || [])
    .every((source) => !source.datasetId || accessible.has(source.datasetId.toString())));
}

export async function loadGeneratedReportArtifact(report) {
  if (!report?.artifact?.filename) {
    return null;
  }
  try {
    const buffer = await readReportArtifact(report.artifact.filename);
    return {
      buffer,
      contentType: report.artifact.contentType,
      format: report.format,
      title: report.title,
    };
  } catch {
    return null;
  }
}

export function toHistoryEntry(document) {
  const id = String(document._id);
  const isReady = document.status === 'ready' && Boolean(document.artifact?.filename);
  return {
    id,
    reportType: document.reportType,
    title: document.title,
    format: document.format,
    status: document.status,
    createdAt: toIso(document.createdAt || document.generatedAt),
    generatedAt: toIso(document.generatedAt),
    sections: document.sections || [],
    sources: (document.sources || []).map((source) => ({
      role: source.role,
      label: sourceLabel(source),
    })),
    telemetryPeriod: document.telemetryPeriod
      ? { from: document.telemetryPeriod.from ?? null, to: document.telemetryPeriod.to ?? null }
      : null,
    mappingConfirmed: Boolean(document.mappingConfirmed),
    summary: document.summary || null,
    errorSummary: document.errorSummary || null,
    downloadUrl: isReady ? `/api/reports/reconciliation/history/${id}/download` : null,
  };
}

export function buildDownloadFilename(title, format) {
  const slug = String(title || 'reconciliation-report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  const extension = format === 'xlsx' ? 'xlsx' : format === 'csv' ? 'csv' : 'pdf';
  return `${slug || 'reconciliation-report'}.${extension}`;
}

function collectSources(sources) {
  return Object.entries(sources || {})
    .filter(([, source]) => source)
    .map(([role, source]) => ({
      role,
      datasetId: source.datasetId || undefined,
      worksheet: source.worksheet || '',
      originalName: source.originalName || '',
    }));
}

function normalizePeriod(period) {
  if (!period || (!period.from && !period.to)) {
    return undefined;
  }
  return {
    ...(period.from ? { from: period.from } : {}),
    ...(period.to ? { to: period.to } : {}),
  };
}

function numberOrNull(value) {
  return typeof value === 'number' ? value : null;
}

function sourceLabel(source) {
  if (source.originalName && source.worksheet) {
    return `${source.originalName} › ${source.worksheet}`;
  }
  return source.originalName || source.role;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
