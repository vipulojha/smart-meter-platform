import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';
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
const DASHBOARD_SCOPE_LABEL = 'all datasets available to the signed-in user';
const DASHBOARD_WINDOW_LABEL = `the ${DASHBOARD_RECENT_LIMIT} most recent datasets`;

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
  const accessFilter = await getDatasetAccessFilter(access);

  // Access is established before anything is read, so a missing or forbidden
  // dataset is reported as such rather than as an empty summary.
  const selectedUpload = await assertCanAccessDataset(uploadId, access);

  // Scope facts are counted by the database, so the summary never loads a
  // dataset document it does not need and its cost does not grow with the
  // number of datasets the signed-in user owns.
  const [totalDatasets, failedUploads, totalVolume] = await Promise.all([
    Dataset.countDocuments(accessFilter),
    Dataset.countDocuments({ ...accessFilter, status: 'FAILED' }),
    sumDatasetVolume(accessFilter),
  ]);

  // The summary window is bounded and served by the upload date index.
  const windowDatasets = await Dataset.find(accessFilter)
    .sort({ uploadDate: -1, createdAt: -1 })
    .limit(DASHBOARD_RECENT_LIMIT)
    .lean();

  // The stored profiles for the window and for the selected dataset are read
  // in one query. A dataset is never re-parsed to produce this summary.
  const profileIds = [...new Set([
    ...windowDatasets.map((dataset) => dataset._id.toString()),
    selectedUpload._id.toString(),
  ])];
  const parsedRows = profileIds.length
    ? await ParsedDataset.find({ uploadId: { $in: profileIds } }).lean()
    : [];
  const parsedByUploadId = new Map(parsedRows.map((row) => [String(row.uploadId), row]));

  const window = windowDatasets.map((dataset) => describeWindowDataset(dataset, parsedByUploadId.get(String(dataset._id))));
  const processed = window.filter((entry) => entry.included);
  const notProfiled = window.filter((entry) => !entry.included);

  const totalRows = processed.reduce((sum, entry) => sum + (entry.rowCount ?? 0), 0);
  const totalColumns = processed.reduce((sum, entry) => sum + (entry.columnCount ?? 0), 0);
  const averageQualityScore = processed.length
    ? Math.round(processed.reduce((sum, entry) => sum + (entry.overallQualityScore ?? 0), 0) / processed.length)
    : null;
  const averageCompleteness = processed.length
    ? Math.round(processed.reduce((sum, entry) => sum + (entry.completenessPercentage ?? 0), 0) / processed.length)
    : null;

  const scope = {
    label: DASHBOARD_SCOPE_LABEL,
    totalDatasets,
    storedDatasets: totalDatasets - failedUploads,
    failedUploads,
    totalVolume,
    totalVolumeLabel: formatBytes(totalVolume),
  };
  const windowSummary = {
    label: DASHBOARD_WINDOW_LABEL,
    size: window.length,
    processed: processed.length,
    notProfiled: notProfiled.length,
    failed: window.filter((entry) => entry.status === 'FAILED').length,
    unavailable: window.filter((entry) => entry.status === 'UNAVAILABLE').length,
    totalRows,
    totalColumns,
    averageQualityScore,
    averageCompleteness,
  };

  const selectedParsed = parsedByUploadId.get(String(selectedUpload._id));
  const selected = {
    upload: selectedUpload,
    parsed: selectedParsed?.status === 'PARSED' ? selectedParsed : null,
    warning: selectedParsed?.status === 'PARSED'
      ? null
      : 'The selected dataset has no stored profile yet, so its own figures are not available.',
  };
  const workspace = includeVisuals ? await getWorkspace(uploadId, undefined, access) : null;
  const visuals = workspace ? await Promise.all(workspace.visuals.slice(0, 8).map(async (definition) => ({
    definition,
    result: await queryAnalytics(uploadId, definition, access),
  }))) : [];

  const recentDatasets = window.map((entry) => ({
    uploadId: entry.uploadId,
    originalName: entry.originalName,
    uploadedAt: entry.uploadedAt,
    status: entry.status,
    statusReason: entry.statusReason,
    included: entry.included,
    rowCount: entry.rowCount,
    columnCount: entry.columnCount,
    overallQualityScore: entry.overallQualityScore,
  }));
  const selectedQuality = selected.parsed?.profile?.dataset?.overallQualityScore ?? null;
  const metrics = { scope, window: windowSummary };
  const warnings = [
    ...notProfiled.map((entry) => ({
      code: 'DATASET_NOT_INCLUDED',
      message: `${entry.originalName} could not be included in the summary figures: ${entry.statusReason}. It is excluded from the totals rather than counted as zero.`,
    })),
    ...(selected.warning ? [{ code: 'SELECTED_DATASET_NOT_PROFILED', message: selected.warning }] : []),
  ];

  return {
    header,
    report: {
      dataset: selected.parsed ? buildSelectedDatasetMeta(selected.upload, selected.parsed) : buildUnprofiledDatasetMeta(selected.upload),
      narrative: buildDashboardNarrative(metrics, selected, selectedQuality, visuals.length),
      methodology: buildDashboardMethodology(metrics, visuals.length, workspace?.sheetName),
      qualityExplanation: qualityExplanation(),
      sheetName: workspace?.sheetName ?? null,
      workspaceModifiedAt: workspace?.analysisUpdatedAt || workspace?.updatedAt || null,
      visualsIncluded: visuals.length > 0,
      visuals,
      kpis: {
        totalDatasets: scope.totalDatasets,
        storedDatasets: scope.storedDatasets,
        parsedDatasets: windowSummary.processed,
        failedUploads: scope.failedUploads,
        totalRows,
        totalColumns,
        totalVolume: scope.totalVolume,
        totalVolumeLabel: scope.totalVolumeLabel,
        averageQualityScore,
        averageCompleteness,
        datasetsNotProfiled: windowSummary.notProfiled,
        windowSize: windowSummary.size,
      },
      population: {
        scope: metrics.scope,
        window: metrics.window,
        metrics: {
          totalDatasets: 'scope',
          parsedDatasets: 'window',
          failedUploads: 'scope',
          totalRows: 'window',
          totalColumns: 'window',
          totalVolume: 'scope',
          averageQualityScore: 'window',
          averageCompleteness: 'window',
        },
      },
      warnings,
      recentDatasets,
    },
  };
}

/**
 * The population each summary figure describes. The scope is every dataset the
 * signed-in user can see; the window is the most recent datasets, and only the
 * ones that could be profiled contribute to the row, column and quality figures.
 */
function buildDashboardNarrative({ scope, window }, selected, selectedQuality, visualCount) {
  const parts = [
    `The dashboard covers ${scope.totalDatasets.toLocaleString()} ${scope.label}, of which ${scope.storedDatasets.toLocaleString()} were stored successfully and ${scope.failedUploads.toLocaleString()} failed to upload.`,
    `The summary figures describe ${window.label}: ${window.processed.toLocaleString()} of ${window.size.toLocaleString()} could be profiled${window.notProfiled ? ` and ${window.notProfiled.toLocaleString()} could not be included` : ''}.`,
  ];

  if (window.processed) {
    parts.push(`Across the ${window.processed.toLocaleString()} profiled datasets there are ${window.totalRows.toLocaleString()} rows and ${window.totalColumns.toLocaleString()} columns, with an average quality score of ${window.averageQualityScore}% and an average completeness of ${window.averageCompleteness}%.`);
  } else {
    parts.push('No dataset in that window could be profiled, so no row, column, or quality figure is available.');
  }

  if (selected.parsed) {
    parts.push(`${selected.parsed.originalName ?? selected.upload.originalName} has a quality score of ${selectedQuality ?? 'N/A'}%.`);
  }

  parts.push(visualCount
    ? `${visualCount} current saved visual${visualCount === 1 ? '' : 's'} are included.`
    : 'No current visuals are included.');

  return parts.join(' ');
}

function buildDashboardMethodology({ scope, window }, visualCount, sheetName) {
  return [
    `Dataset counts and upload volume describe ${scope.label}.`,
    `Row, column, and quality figures describe ${window.label}, and only the datasets that could be profiled contribute to them.`,
    'A dataset that failed to upload or could not be parsed is reported as failed and is excluded from the totals and averages rather than counted as zero.',
    'Figures are read from stored dataset profiles. No dataset is re-parsed to produce this summary.',
    ...(visualCount ? [`Visual summaries use the saved ${sheetName} workspace and its existing aggregation, filters, sorting, and result limits.`] : []),
  ];
}

/**
 * Describes one dataset in the summary window.
 *
 * A dataset that could not be profiled keeps a null measurement: it is never
 * reported as zero rows and never silently dropped from the summary.
 */
function describeWindowDataset(dataset, parsed) {
  const base = {
    uploadId: dataset._id.toString(),
    originalName: dataset.originalName,
    uploadedAt: dataset.uploadDate,
    status: 'UNAVAILABLE',
    statusReason: null,
    included: false,
    rowCount: null,
    columnCount: null,
    overallQualityScore: null,
    completenessPercentage: null,
  };

  if (dataset.status === 'FAILED') {
    return { ...base, status: 'FAILED', statusReason: 'the upload failed and the dataset was never stored' };
  }
  if (!parsed) {
    return { ...base, statusReason: 'no stored profile is available for this dataset yet' };
  }
  if (parsed.status !== 'PARSED') {
    return { ...base, status: 'FAILED', statusReason: parsed.errorMessage || 'the dataset could not be parsed' };
  }

  const profile = parsed.profile?.dataset || {};
  return {
    ...base,
    status: 'PARSED',
    included: true,
    rowCount: profile.totalRows ?? parsed.rowCount ?? 0,
    columnCount: profile.totalColumns ?? parsed.columnCount ?? 0,
    overallQualityScore: profile.overallQualityScore ?? null,
    completenessPercentage: profile.completenessPercentage ?? null,
  };
}

/**
 * The selected dataset described from its stored profile. The summary reads
 * stored metadata; it never re-parses a file to describe a dataset.
 */
function buildSelectedDatasetMeta(upload, parsed) {
  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    uploadedAt: upload.uploadDate,
    parserType: parsed.parserType ?? null,
    parserVersion: parsed.parserVersion ?? null,
    status: parsed.status,
    rowCount: parsed.profile?.dataset?.totalRows ?? parsed.rowCount ?? 0,
    columnCount: parsed.profile?.dataset?.totalColumns ?? parsed.columnCount ?? 0,
    fileSize: parsed.profile?.dataset?.fileSize ?? upload.size ?? 0,
    parsedAt: parsed.parsedAt || null,
  };
}

function buildUnprofiledDatasetMeta(upload) {
  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    uploadedAt: upload.uploadDate,
    parserType: null,
    parserVersion: null,
    status: upload.status,
    rowCount: null,
    columnCount: null,
    fileSize: upload.size ?? 0,
    parsedAt: null,
  };
}

/** The total stored size of the datasets in scope, summed by the database. */
async function sumDatasetVolume(filter) {
  const [result] = await Dataset.aggregate([
    { $match: filter },
    { $group: { _id: null, total: { $sum: '$size' } } },
  ]);
  return result?.total ?? 0;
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
