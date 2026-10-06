import Dataset from '../../models/Dataset.js';
import { assertCanAccessDataset, getDatasetAccessFilter } from '../datasets/datasetAccessService.js';
import { getDatasetProfile } from '../datasets/datasetProfileService.js';
import { compareDatasetSchemas } from '../datasets/datasetComparisonService.js';
import { getReportType } from './reportTypes.js';
import { getAnalyticsMetadata, queryAnalytics, recommendVisuals } from '../analytics/analyticsEngineService.js';
import { getWorkspace } from '../analytics/analyticsWorkspaceService.js';
import { buildExportPresentation } from './exportPresentation.js';

const MAX_SCHEMA_CHANGE_ROWS = 50;
const MAX_QUALITY_ISSUES = 20;
const MAX_COLUMN_ROWS = 100;
const DASHBOARD_RECENT_LIMIT = 10;

export async function generateReport({ reportTypeId, uploadId, rightUploadId, includeVisuals = false, sheetName, viewMode, userId, role }) {
  const reportType = getReportType(reportTypeId);
  const header = buildReportHeader(reportType);

  switch (reportType.id) {
    case 'profile':
      await assertCanAccessDataset(uploadId, { userId, role });
      return buildProfileReport(header, await getDatasetProfile(uploadId, { userId, role }));
    case 'quality':
      await assertCanAccessDataset(uploadId, { userId, role });
      return buildQualityReport(header, await getDatasetProfile(uploadId, { userId, role }));
    case 'schema-comparison':
      if (!rightUploadId) {
        throw createHttpError(400, 'A second dataset (rightUploadId) is required for the schema comparison report.');
      }
      await Promise.all([
        assertCanAccessDataset(uploadId, { userId, role }),
        assertCanAccessDataset(rightUploadId, { userId, role }),
      ]);
      return buildSchemaComparisonReport(header, await compareDatasetSchemas(uploadId, rightUploadId, { userId, role }));
    case 'dashboard':
      return buildDashboardSummaryReport(header, uploadId, includeVisuals, { userId, role });
    case 'analytics':
      return buildAnalyticsReport(header, uploadId, { userId, role }, sheetName, viewMode);
    default:
      throw createHttpError(400, `Unsupported report type "${reportType.id}".`);
  }
}

async function buildAnalyticsReport(header, uploadId, access, requestedSheet, viewMode) {
  const [metadata, profile] = await Promise.all([
    getAnalyticsMetadata(uploadId, access),
    getDatasetProfile(uploadId, access),
  ]);
  const targetSheetName = requestedSheet && metadata.sheets?.some((s) => s.sheetName === requestedSheet)
    ? requestedSheet
    : metadata.defaultSheet || metadata.sheets?.[0]?.sheetName || '';
  const currentSheet = metadata.sheets?.find((s) => s.sheetName === targetSheetName) || metadata.sheets?.[0] || {};

  const workspace = await getWorkspace(uploadId, targetSheetName, access);
  let visualDefs = workspace?.visuals || [];
  if (!visualDefs.length) {
    visualDefs = await recommendVisuals(uploadId, targetSheetName, access);
  }

  const visuals = await Promise.all(visualDefs.map(async (definition) => {
    try {
      return { definition, result: await queryAnalytics(uploadId, { ...definition, sheet: targetSheetName }, access) };
    } catch (error) {
      // Dataset authorization was verified above. Never hide an access failure.
      if (error.statusCode === 401 || error.statusCode === 403 || error.statusCode === 404) throw error;
      return { definition, result: { data: [], error: 'Visual unavailable' } };
    }
  }));

  let dateRange = null;
  const temporalField = currentSheet.fields?.find((f) => f.classification === 'datetime');
  if (temporalField?.minValue && temporalField?.maxValue) {
    dateRange = `${new Date(temporalField.minValue).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} – ${new Date(temporalField.maxValue).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  } else if (metadata.profile?.dataset?.temporalRange) {
    dateRange = metadata.profile.dataset.temporalRange;
  }

  const qualityScore = metadata.profile?.qualityScore ?? profile.profile?.dataset?.overallQualityScore ?? null;

  const reportData = {
    header,
    report: {
      dataset: {
        ...buildDatasetMeta(profile),
        rowCount: currentSheet.rowCount ?? metadata.profile?.rowCount ?? 0,
        columnCount: currentSheet.columnCount ?? metadata.profile?.columnCount ?? 0,
      },
      sheetName: targetSheetName,
      dateRange,
      qualityScore,
      profile: metadata.profile,
      domainMode: metadata.domainMode || 'generic',
      domainProfile: metadata.domainProfile,
      hasTemporal: Boolean(temporalField),
      hesSummary: metadata.hesSummary,
      commandSummary: metadata.commandSummary,
      registrationSummary: metadata.registrationSummary,
      viewMode: viewMode === 'curated' ? 'curated' : 'all',
      operationalSummary: metadata.operationalSummary || null,
      visuals,
    },
  };
  reportData.report.presentation = buildExportPresentation(reportData.report);
  return reportData;
}

function buildReportHeader(reportType) {
  return {
    appName: 'Smart Meter Platform',
    reportType: reportType.id,
    reportTitle: reportType.label,
    generatedAt: new Date().toISOString(),
  };
}

function buildDatasetMeta(profile) {
  return {
    uploadId: profile.uploadId,
    originalName: profile.originalName,
    uploadedAt: profile.uploadedAt,
    parserType: profile.parserType,
    parserVersion: profile.parserVersion,
    status: profile.status,
    rowCount: profile.profile?.dataset?.totalRows ?? 0,
    columnCount: profile.profile?.dataset?.totalColumns ?? profile.columnCount ?? 0,
    fileSize: profile.profile?.dataset?.fileSize ?? 0,
    parsedAt: profile.parsedAt,
  };
}

function buildColumnSummary(entry) {
  return {
    position: entry.position ?? null,
    key: entry.key,
    label: entry.label,
    inferredType: entry.inferredType,
    nullable: entry.nullable ?? false,
    nullCount: entry.profile?.nullCount ?? 0,
    nullPercentage: entry.profile?.nullPercentage ?? 0,
    uniqueCount: entry.profile?.uniqueCount ?? 0,
    duplicateCount: entry.profile?.duplicateCount ?? 0,
    completenessScore: entry.profile?.completenessScore ?? 100,
    typeConfidence: entry.typeConfidence ?? null,
    percentiles: entry.profile?.percentiles ?? null,
    outlierCount: entry.profile?.outlierCount ?? null,
    mean: entry.profile?.mean ?? null,
    median: entry.profile?.median ?? null,
    stddev: entry.profile?.stddev ?? null,
  };
}

function buildProfileReport(header, profile) {
  const columns = (profile.profile?.columns || [])
    .slice(0, MAX_COLUMN_ROWS)
    .map((entry) => buildColumnSummary(entry));

  const summary = {
    totalRows: profile.profile?.dataset?.totalRows ?? 0,
    totalColumns: profile.profile?.dataset?.totalColumns ?? 0,
    fileSize: profile.profile?.dataset?.fileSize ?? 0,
    fileSizeLabel: formatBytes(profile.profile?.dataset?.fileSize ?? 0),
    parsingDurationMs: profile.profile?.dataset?.parsingDurationMs ?? 0,
    duplicateRows: profile.profile?.dataset?.duplicateRows ?? 0,
    emptyRows: profile.profile?.dataset?.emptyRows ?? 0,
    missingValues: profile.profile?.dataset?.missingValues ?? 0,
    inconsistentTypes: profile.profile?.dataset?.inconsistentTypes ?? 0,
    completenessPercentage: profile.profile?.dataset?.completenessPercentage ?? 100,
    validityPercentage: profile.profile?.dataset?.validityPercentage ?? 100,
    overallQualityScore: profile.profile?.dataset?.overallQualityScore ?? 100,
  };
  const numeric = columns.filter((column) => column.inferredType === 'number').map((column) => column.label);
  const dates = columns.filter((column) => column.inferredType === 'date').map((column) => column.label);

  return {
    header,
    report: {
      dataset: buildDatasetMeta(profile),
      narrative: `${profile.originalName} contains ${summary.totalRows.toLocaleString()} rows across ${summary.totalColumns.toLocaleString()} columns. ${describeFields(numeric, 'numeric')} ${describeFields(dates, 'date/time')} Completeness is ${summary.completenessPercentage}% and the overall quality score is ${summary.overallQualityScore}%.`,
      methodology: profileMethodology(profile),
      qualityExplanation: qualityExplanation(),
      summary,
      columns,
      columnCount: profile.profile?.columns?.length ?? 0,
      validation: profile.validation ?? { isValid: true, issues: [] },
      freshnessFields: profile.profile?.dataset?.freshnessFields || [],
      previousUploadComparison: profile.previousUploadComparison,
    },
  };
}

function buildQualityReport(header, profile) {
  const dataset = profile.profile?.dataset ?? {};
  const columnEntries = profile.profile?.columns || [];

  const missingByColumn = columnEntries
    .filter((entry) => (entry.profile?.nullCount ?? 0) > 0)
    .sort((left, right) => (right.profile?.nullCount ?? 0) - (left.profile?.nullCount ?? 0))
    .slice(0, MAX_COLUMN_ROWS)
    .map((entry) => ({
      columnName: entry.label,
      nullCount: entry.profile?.nullCount ?? 0,
      nullPercentage: entry.profile?.nullPercentage ?? 0,
    }));

  const duplicatesByColumn = columnEntries
    .filter((entry) => (entry.profile?.duplicateCount ?? 0) > 0)
    .sort((left, right) => (right.profile?.duplicateCount ?? 0) - (left.profile?.duplicateCount ?? 0))
    .slice(0, MAX_COLUMN_ROWS)
    .map((entry) => ({
      columnName: entry.label,
      duplicateCount: entry.profile?.duplicateCount ?? 0,
      uniqueCount: entry.profile?.uniqueCount ?? 0,
    }));

  const completenessByColumn = columnEntries
    .slice()
    .sort((left, right) => (left.profile?.completenessScore ?? 100) - (right.profile?.completenessScore ?? 100))
    .slice(0, MAX_COLUMN_ROWS)
    .map((entry) => ({
      columnName: entry.label,
      completenessScore: entry.profile?.completenessScore ?? 100,
      nullCount: entry.profile?.nullCount ?? 0,
    }));

  const issues = (profile.validation?.issues || []).slice(0, MAX_QUALITY_ISSUES);
  const totalOutliers = columnEntries.reduce((sum, entry) => sum + (entry.profile?.outlierCount ?? 0), 0);
  const highestMissing = missingByColumn[0];

  return {
    header,
    report: {
      dataset: buildDatasetMeta(profile),
      narrative: `Overall quality is ${dataset.overallQualityScore ?? 100}%, with ${dataset.completenessPercentage ?? 100}% completeness and ${dataset.validityPercentage ?? 100}% validity. The dataset contains ${(dataset.missingValues ?? 0).toLocaleString()} missing values and ${(dataset.duplicateRows ?? 0).toLocaleString()} duplicate rows.${highestMissing ? ` ${highestMissing.columnName} has the highest missing-value count (${highestMissing.nullCount.toLocaleString()}).` : ' No column-level missing values were detected.'} ${totalOutliers.toLocaleString()} values were flagged by the existing outlier rule.`,
      methodology: profileMethodology(profile),
      qualityExplanation: qualityExplanation(),
      quality: {
        overallQualityScore: dataset.overallQualityScore ?? 100,
        completenessPercentage: dataset.completenessPercentage ?? 100,
        validityPercentage: dataset.validityPercentage ?? 100,
        missingValues: dataset.missingValues ?? 0,
        duplicateRows: dataset.duplicateRows ?? 0,
        emptyRows: dataset.emptyRows ?? 0,
        inconsistentTypes: dataset.inconsistentTypes ?? 0,
      },
      missingByColumn,
      duplicatesByColumn,
      completenessByColumn,
      issues,
      issueCount: profile.validation?.issues?.length ?? 0,
      statisticalColumns: columnEntries.slice(0, MAX_COLUMN_ROWS).map(buildColumnSummary),
      freshnessFields: dataset.freshnessFields || [],
      previousUploadComparison: profile.previousUploadComparison,
    },
  };
}

function buildSchemaComparisonReport(header, comparison) {
  const summary = comparison.summary;
  return {
    header,
    report: {
      leftUpload: comparison.leftUpload,
      rightUpload: comparison.rightUpload,
      narrative: `${comparison.leftUpload.originalName} was compared with ${comparison.rightUpload.originalName}. The comparison found ${summary.addedColumns} added, ${summary.removedColumns} removed, ${summary.datatypeChanges} datatype-changed, and ${summary.reorderedColumns} reordered columns. ${summary.confidenceChanges || 0} type-confidence changes were detected.`,
      methodology: ['Columns were matched by the existing schema-comparison rules.', 'Reported changes are bounded to the first 50 items per category; summary totals describe the full comparison.'],
      summary,
      addedColumns: comparison.addedColumns.slice(0, MAX_SCHEMA_CHANGE_ROWS),
      removedColumns: comparison.removedColumns.slice(0, MAX_SCHEMA_CHANGE_ROWS),
      datatypeChanges: comparison.datatypeChanges.slice(0, MAX_SCHEMA_CHANGE_ROWS),
      reorderedColumns: comparison.reorderedColumns.slice(0, MAX_SCHEMA_CHANGE_ROWS),
      confidenceChanges: comparison.confidenceChanges.slice(0, MAX_SCHEMA_CHANGE_ROWS),
    },
  };
}

async function buildDashboardSummaryReport(header, uploadId, includeVisuals, access) {
  const selectedProfile = await getDatasetProfile(uploadId, access);
  const uploads = await Dataset.find(getDatasetAccessFilter(access))
    .sort({ uploadDate: -1, createdAt: -1 })
    .lean();
  const recentUploads = uploads.slice(0, DASHBOARD_RECENT_LIMIT);

  const profiles = (
    await Promise.all(
      recentUploads.map(async (upload) => {
        try {
          return await getDatasetProfile(upload._id.toString(), access);
        } catch {
          return null;
        }
      }),
    )
  ).filter(Boolean);

  const totalRows = profiles.reduce((sum, profile) => sum + (profile.profile?.dataset?.totalRows ?? 0), 0);
  const totalColumns = profiles.reduce((sum, profile) => sum + (profile.profile?.dataset?.totalColumns ?? 0), 0);
  const totalVolume = uploads.reduce((sum, upload) => sum + (upload.size || 0), 0);
  const failedUploads = uploads.filter((upload) => upload.status === 'FAILED').length;

  const parsedProfiles = profiles.filter((profile) => profile.status === 'PARSED');
  const averageQualityScore = parsedProfiles.length
    ? Math.round(parsedProfiles.reduce((sum, profile) => sum + (profile.profile?.dataset?.overallQualityScore ?? 0), 0) / parsedProfiles.length)
    : 0;
  const averageCompleteness = parsedProfiles.length
    ? Math.round(parsedProfiles.reduce((sum, profile) => sum + (profile.profile?.dataset?.completenessPercentage ?? 0), 0) / parsedProfiles.length)
    : 0;

  const recentDatasets = profiles.map((profile) => ({
    uploadId: profile.uploadId,
    originalName: profile.originalName,
    uploadedAt: profile.uploadedAt,
    status: profile.status,
    rowCount: profile.profile?.dataset?.totalRows ?? 0,
    columnCount: profile.profile?.dataset?.totalColumns ?? 0,
    overallQualityScore: profile.profile?.dataset?.overallQualityScore ?? 0,
  }));
  const workspace = includeVisuals ? await getWorkspace(uploadId, undefined, access) : null;
  const visuals = workspace ? await Promise.all(workspace.visuals.slice(0, 8).map(async (definition) => ({
    definition,
    result: await queryAnalytics(uploadId, definition, access),
  }))) : [];
  const selectedQuality = selectedProfile.profile?.dataset?.overallQualityScore ?? null;

  return {
    header,
    report: {
      dataset: buildDatasetMeta(selectedProfile),
      narrative: `The dashboard covers ${uploads.length.toLocaleString()} datasets, including ${parsedProfiles.length.toLocaleString()} parsed datasets and ${failedUploads.toLocaleString()} failed uploads. Average quality is ${averageQualityScore}% and average completeness is ${averageCompleteness}%. ${selectedProfile.originalName} has a quality score of ${selectedQuality ?? 'N/A'}%. ${visuals.length ? `${visuals.length} current saved visual${visuals.length === 1 ? '' : 's'} are included.` : 'No current visuals are included.'}`,
      methodology: ['Dashboard totals use datasets available to the signed-in user.', 'Average quality and completeness use the most recent 10 parsed dataset profiles.', ...(visuals.length ? [`Visual summaries use the saved ${workspace.sheetName} workspace and its existing aggregation, filters, sorting, and result limits.`] : [])],
      qualityExplanation: qualityExplanation(),
      sheetName: workspace?.sheetName ?? null,
      workspaceModifiedAt: workspace?.analysisUpdatedAt || workspace?.updatedAt || null,
      visualsIncluded: visuals.length > 0,
      visuals,
      kpis: {
        totalDatasets: uploads.length,
        parsedDatasets: parsedProfiles.length,
        failedUploads,
        totalRows,
        totalColumns,
        totalVolume,
        totalVolumeLabel: formatBytes(totalVolume),
        averageQualityScore,
        averageCompleteness,
      },
      recentDatasets,
    },
  };
}

function describeFields(fields, type) {
  if (!fields.length) return `No ${type} fields were inferred.`;
  const names = fields.slice(0, 3).join(', ');
  return `${fields.length} ${type} field${fields.length === 1 ? '' : 's'} ${fields.length === 1 ? 'was' : 'were'} inferred${names ? `, including ${names}` : ''}.`;
}

function qualityExplanation() {
  return 'Overall quality is the mean of completeness and validity. Completeness measures nonblank cells; validity measures cells that are both nonblank and type-consistent. Duplicates and outliers are reported separately and do not change this score.';
}

function profileMethodology(profile) {
  const sheet = profile.profile?.dataset?.sheetName;
  return [
    `Metrics use the persisted profile${sheet ? ` for sheet ${sheet}` : ''}; the source file is not reparsed for this report.`,
    'Missing values are blank cells; duplicate rows are exact repeated rows; outliers use the existing interquartile-range rule.',
    qualityExplanation(),
  ];
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }
  return `${bytes} B`;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
