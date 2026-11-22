import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import Papa from 'papaparse';
import writeExcelFile from 'write-excel-file/node';
import { buildExportPresentation } from './exportPresentation.js';
import {
  buildStyledAnalyticsWorkbook,
  operationalDetailRows,
  sanitizeSheetName,
  valueCell,
} from './xlsxPresentation.js';
import {
  formatNumberForDisplay,
  numberPolicyDescriptor,
} from './numberFormatPolicy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXPORTER_PY = path.join(__dirname, 'openpyxl_exporter.py');

const MAX_EXPORT_ROWS = 500;

/**
 * The optional Python chart exporter is a bounded enhancement. The JavaScript
 * workbook is always built first and is always returned when the enhancement
 * cannot be produced, so an export never depends on an external interpreter.
 */
const PYTHON_EXPORT_TIMEOUT_MS = 20000;
const PYTHON_PROBE_TIMEOUT_MS = 10000;
// The probe looks for the module without importing it, so the check costs a
// fraction of a second.
const PYTHON_PROBE_SCRIPT = 'import importlib.util as u; raise SystemExit(0 if u.find_spec("openpyxl") else 1)';
let cachedPythonCommand;
let cachedPythonOverride;

/**
 * Resolves the interpreter used for native Excel charts, or false when none is
 * usable. The probe runs once per configured override and its result is cached.
 *
 * `SMART_METER_PYTHON=off` disables the enhancement entirely, which is how the
 * test suite proves the export does not need Python.
 */
function resolvePythonCommand() {
  const override = process.env.SMART_METER_PYTHON ?? '';
  if (cachedPythonOverride === override && cachedPythonCommand !== undefined) return cachedPythonCommand;
  cachedPythonOverride = override;

  if (override === 'off') {
    cachedPythonCommand = false;
    return cachedPythonCommand;
  }

  const candidates = override ? [override] : ['python', 'python3', 'py'];
  for (const command of candidates) {
    try {
      execFileSync(command, ['-c', PYTHON_PROBE_SCRIPT], { stdio: 'pipe', timeout: PYTHON_PROBE_TIMEOUT_MS });
      cachedPythonCommand = command;
      return cachedPythonCommand;
    } catch {
      // Try the next candidate.
    }
  }
  cachedPythonCommand = false;
  return cachedPythonCommand;
}

/**
 * True when the optional native chart enhancement can be produced on this
 * machine. The export never depends on it.
 */
export function isNativeChartExportAvailable() {
  return Boolean(resolvePythonCommand());
}

/**
 * Builds the charted workbook with the optional Python exporter.
 *
 * @returns {Buffer|null} The charted workbook, or null when the enhancement is
 * unavailable or fails. A failure never prevents the JavaScript export.
 */
function createNativeChartWorkbook(reportData, presentation) {
  const command = resolvePythonCommand();
  if (!command) return null;

  const tempId = `xlsx-${crypto.randomUUID()}`;
  const inPath = path.join(os.tmpdir(), `${tempId}.json`);
  const outPath = path.join(os.tmpdir(), `${tempId}.xlsx`);
  try {
    const report = reportData.report;
    fs.writeFileSync(
      inPath,
      JSON.stringify({
        ...reportData,
        numberPolicy: numberPolicyDescriptor(),
        // The operational metric list is shared, so both workbooks describe the
        // same figures in the same words.
        operationalDetail: operationalDetailRows(report.operationalSummary),
        report: { ...report, presentation: presentation || report.presentation || buildExportPresentation(report) },
      }),
      'utf-8',
    );

    execFileSync(command, [EXPORTER_PY, inPath, outPath], {
      stdio: 'pipe',
      timeout: PYTHON_EXPORT_TIMEOUT_MS,
    });
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1000) {
      return fs.readFileSync(outPath);
    }
    return null;
  } catch {
    // Any failure falls back to the JavaScript workbook.
    return null;
  } finally {
    for (const file of [inPath, outPath]) {
      try { fs.unlinkSync(file); } catch { /* best-effort temporary-file cleanup */ }
    }
  }
}

// Excel opens BOM-less UTF-8 CSVs using the system ANSI code page, which mangles
// the en dashes and currency symbols these reports contain. Prefix a UTF-8 BOM
// so spreadsheet apps read the file as UTF-8.
function toCsvBuffer(csv) {
  return Buffer.from(`\uFEFF${csv}`, 'utf8');
}

// Spreadsheet apps execute a cell that starts with = + - @ (or a tab/CR before
// one) as a formula. Dataset values and column names are user-controlled, so
// such text cells are prefixed with an apostrophe, which Excel shows as plain
// text. Real numbers, including numeric strings such as "-12.5", are untouched.
const FORMULA_START = /^[=+\-@\t\r]/;
const NUMERIC_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function neutralizeFormula(value) {
  return typeof value === 'string' && FORMULA_START.test(value) && !NUMERIC_TEXT.test(value)
    ? `'${value}`
    : value;
}

function neutralizeRow(row) {
  if (Array.isArray(row)) return row.map(neutralizeFormula);
  if (row && typeof row === 'object') {
    return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, neutralizeFormula(value)]));
  }
  return neutralizeFormula(row);
}

/** Papa.unparse for every export, with formula injection neutralised. */
function unparseCsv(input) {
  if (Array.isArray(input)) return Papa.unparse(input.map(neutralizeRow));
  return Papa.unparse({
    ...input,
    fields: input.fields?.map(neutralizeFormula),
    data: input.data?.map(neutralizeRow),
  });
}

export function createReportCsv(reportData) {
  if (reportData.header?.reportType === 'analytics') {
    return buildAnalyticsCsv(reportData.report);
  }
  if (reportData.header?.reportType === 'reconciliation') {
    return buildReconciliationCsv(reportData.report);
  }
  if (reportData.header?.reportType === 'multi-source') {
    return buildMultiSourceCsv(reportData.report);
  }
  const sheets = buildWorkbook(reportData);
  const csv = unparseCsv(sheetValues(sheets[0]));
  return toCsvBuffer(csv);
}

/**
 * The plain values of a sheet, without the cell styling, so a CSV export holds
 * readable values rather than spreadsheet cell objects.
 */
function sheetValues(sheet) {
  return (sheet?.data || []).map((row) => row.map((cell) => (
    cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell
  )));
}

export function createSummaryCsv(reportData) {
  const report = reportData.report || {};
  const dataset = report.dataset || {};
  const op = report.operationalSummary;
  const rows = [];

  rows.push(['Total Records', dataset.rowCount ?? 0, 'count', 'Total records in the dataset']);
  rows.push(['Total Columns', dataset.columnCount ?? 0, 'count', 'Total columns in the dataset']);
  if (report.qualityScore != null) {
    rows.push(['Quality Score', report.qualityScore, '%', 'Overall dataset quality score']);
  }
  if (report.dateRange) {
    rows.push(['Date Range', report.dateRange, 'period', 'Observed temporal range']);
  }

  // The dashboard summary carries its own metric set, which the exports must
  // publish rather than leave out.
  if (report.kpis) {
    rows.push(...dashboardMetricRows(report.kpis, report.population));
  }

  if (op) {
    const t = op.thresholds || {};
    rows.push(['Observed Meters', op.observedMeters, 'meters', 'Distinct meters that sent at least one telemetry record in the observed period. Not the installed fleet.']);
    rows.push(['Active Reporting Observed Meters', op.activeReportingMeters, 'meters', `Observed meters reporting telemetry on latest available date (${op.reportingDate})`]);
    rows.push(['Observed Reporting Rate', `${op.activeReportingPercentage}%`, '%', 'Share of the observed population reporting on the latest available telemetry date']);
    if (t.LOW_BATTERY_V != null) {
      rows.push([`Low Battery (< ${t.LOW_BATTERY_V}V)`, op.lowBatteryCount, 'meters', `Meters whose latest battery voltage is below ${t.LOW_BATTERY_V} V`]);
    }
    if (t.LOW_ACCOUNT_BALANCE_INR != null) {
      rows.push([`Low Account Balance (< Rs ${t.LOW_ACCOUNT_BALANCE_INR})`, op.lowBalanceCount, 'meters', `Meters whose latest account balance is below Rs ${t.LOW_ACCOUNT_BALANCE_INR}`]);
    }
    if (t.E_BALANCE_ACTIVE_INR != null) {
      rows.push([`Active E-Balance (< Rs ${t.E_BALANCE_ACTIVE_INR})`, op.eBalanceCount, 'meters', `Meters whose latest E-Balance is below Rs ${t.E_BALANCE_ACTIVE_INR}`]);
    }
    rows.push(['SOV Stuck Meters', op.sovStuckCount, 'meters', 'Meters whose latest valve status is SOV Stuck']);
    rows.push(['SOV Status Unrecognized', op.sovUnknownCount ?? 0, 'meters', 'Meters whose latest SOV status is outside the verified set of states']);
    rows.push(['Unmeasured Signal Meters', op.unmeasuredSignalCount, 'meters', 'Meters whose latest RSSI raw reading is the zero placeholder, meaning no measurement was recorded']);
    rows.push(['Tamper-Affected Meters', op.tamperAlertMetersCount, 'meters', 'Distinct meters with a non-zero tamper counter on at least one record in the observed period']);
    rows.push(['Tamper Indicator Rows', op.tamperIndicatorRowCount, 'rows', 'Telemetry records carrying a non-zero tamper indicator. Tamper columns are cumulative counters, so this is not a verified event count.']);
  }

  const kpis = (report.visuals || []).filter(({ definition }) => definition.type === 'kpi');
  kpis.forEach(({ definition, result }) => {
    const val = result.data?.[0]?.value ?? '—';
    const field = definition.yField || definition.xField || '';
    // The RSSI column is an unsigned raw reading with no verified dBm unit.
    const unit = field.includes('m3') ? 'm3'
      : field.includes('volt') ? 'V'
      : field.includes('rssi') ? 'raw'
      : field.includes('temp') ? 'degC'
      : definition.aggregation === 'count' ? 'count'
      : definition.aggregation || 'metric';
    rows.push([definition.title, val, unit, definition.description || `Key Performance Indicator for ${field || 'records'}`]);
  });

  const csv = unparseCsv({
    fields: ['Metric', 'Value', 'Unit', 'Description'],
    data: rows,
  });
  return toCsvBuffer(csv);
}

/**
 * Creates the XLSX export.
 *
 * The JavaScript writer is the primary implementation and always produces a
 * complete, styled workbook. Native Excel charts are an optional enhancement
 * that requires an external interpreter; they are requested explicitly with
 * `nativeCharts: true`, and if the interpreter is missing or fails, the
 * JavaScript workbook is returned instead.
 *
 * @param {object} reportData The report envelope.
 * @param {{nativeCharts?: boolean}} [options] Set `nativeCharts: true` to try
 *   the optional charted variant.
 */
export async function createReportXlsx(reportData, options = {}) {
  if (!reportData?.report) {
    throw new Error('An export requires a report body.');
  }
  const useNativeCharts = options.nativeCharts === true;
  const report = reportData.report || {};
  const presentation = report.presentation || buildExportPresentation(report);

  // The JavaScript workbook is built first, so it exists before any optional
  // enhancement is attempted.
  const workbook = buildWorkbook({ ...reportData, report: { ...report, presentation } });

  if (useNativeCharts && reportData.header?.reportType === 'analytics') {
    const charted = createNativeChartWorkbook({ ...reportData, report: { ...report, presentation } }, presentation);
    if (charted) return charted;
  }

  return writeExcelFile(workbook).toBuffer();
}

export function getExportFilename(reportData, format = 'csv') {
  const app = sanitizeFilePart(reportData.header?.appName || 'smart-meter');
  const type = sanitizeFilePart(reportData.header?.reportType || 'report');
  const name = sanitizeFilePart(
    reportData.report?.dataset?.originalName ||
    reportData.report?.leftUpload?.originalName ||
    (reportData.header?.reportType === 'reconciliation' ? reportData.report?.title : undefined) ||
    (reportData.header?.reportType === 'multi-source' ? reportData.report?.title : undefined) ||
    'dashboard'
  );
  return `${app}-${type}-${name}.${format}`;
}

export function resolveVisualSection(visual) {
  if (visual.type === 'kpi') return 'overview';
  const raw = visual.section;
  if (raw && typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    // The first entry of each group is the canonical section label published by
    // the domain metric layer. The rest are historical aliases.
    if (s === 'overview & key metrics' || s === 'overview' || s === 'kpis' || s === 'kpi') return 'overview';
    if (s === 'consumption & usage analysis' || s === 'consumption' || s === 'metrics & trends' || s === 'metrics' || s === 'trends' || s === 'usage') return 'consumption';
    if (s === 'health & telemetry' || s === 'health' || s === 'telemetry' || s === 'meter health & telemetry') return 'health';
    if (s === 'events & status' || s === 'events' || s === 'status' || s === 'events, status & alarms') return 'events';
    if (s === 'operations & financial' || s === 'operations' || s === 'financial' || s === 'operational breakdown') return 'operations';
    if (s === 'data quality & records' || s === 'data quality' || s === 'data_quality' || s === 'quality' || s === 'records') return 'data_quality';
  }

  const text = `${visual.title || ''} ${visual.xField || ''} ${visual.yField || ''}`.toLowerCase();
  if (/volt|batt|rssi|signal|temp|health|loss/i.test(text)) return 'health';
  if (/status|event|tamper|valve|alarm|error|code|state/i.test(text)) return 'events';
  if (/tariff|balance|account|rate|cost|charge|billing|amount|price|due/i.test(text)) return 'operations';
  if (/consum|volume|flow|usage|m3|cubic|kwh|demand/i.test(text)) return 'consumption';
  return 'data_quality';
}

export function getSectionDisplayName(sectionKey) {
  switch (sectionKey) {
    case 'overview': return 'Overview & Key Metrics';
    case 'consumption': return 'Consumption & Usage Analysis';
    case 'health': return 'Health & Telemetry';
    case 'events': return 'Events & Status';
    case 'operations': return 'Operations & Financial';
    case 'data_quality': return 'Data Quality & Records';
    default: return 'Overview';
  }
}

export function buildAnalyticsCsv(report) {
  const headers = [
    'Section',
    'Visualization',
    'Visualization Type',
    'Dimension',
    'Metric',
    'Aggregation',
    'Category',
    'Value',
    'Description',
  ];

  const rows = [];

  (report.visuals || []).forEach(({ definition, result }) => {
    const sectionName = getSectionDisplayName(resolveVisualSection(definition));
    const title = definition.title;
    const type = definition.type;
    const dimension = definition.xField || '';
    const metric = definition.yField || '';
    const aggregation = definition.aggregation || '';
    const description = definition.description || 'Automated analytical visualization.';

    const data = result.data || [];
    if (!data.length) {
      rows.push([sectionName, title, type, dimension, metric, aggregation, 'No data', '', description]);
      return;
    }

    if (type === 'kpi') {
      const val = data[0]?.value ?? '';
      rows.push([sectionName, title, type, dimension, metric, aggregation, 'Summary', val, description]);
      return;
    }

    if (type === 'table') {
      data.slice(0, MAX_EXPORT_ROWS).forEach((item, idx) => {
        Object.entries(item).forEach(([col, val]) => {
          rows.push([sectionName, title, type, col, metric, aggregation, `Row ${idx + 1}: ${col}`, val ?? '', description]);
        });
      });
      return;
    }

    if (type === 'scatter') {
      data.slice(0, MAX_EXPORT_ROWS).forEach((pt) => {
        rows.push([sectionName, title, type, dimension, metric, aggregation, pt.x, pt.y, description]);
      });
      return;
    }

    if (type === 'histogram') {
      data.slice(0, MAX_EXPORT_ROWS).forEach((bin) => {
        rows.push([sectionName, title, type, dimension, metric, 'distribution', bin.label || `${bin.x} - ${bin.end}`, bin.value, description]);
      });
      return;
    }

    data.slice(0, MAX_EXPORT_ROWS).forEach((row) => {
      const category = row.legend ? `${row.x ?? row.label ?? ''} (${row.legend})` : (row.x ?? row.label ?? '');
      const value = row.value ?? row.y ?? '';
      rows.push([sectionName, title, type, dimension, metric, aggregation, category, value, description]);
    });
  });

  const csv = unparseCsv({ fields: headers, data: rows });
  return toCsvBuffer(csv);
}

function buildWorkbook(reportData) {
  const { header, report } = reportData;

  // The analytics export has its own styled workbook: KPI cards, section
  // bands, prose and supporting data sheets.
  if (header.reportType === 'analytics') {
    return buildStyledAnalyticsWorkbook(reportData, report.presentation);
  }

  const workbook = [];
  const metadataRows = buildMetadataRows(
    header,
    report.dataset || report.leftUpload,
    report.narrative,
    report.methodology,
  );

  switch (header.reportType) {
    case 'profile':
      buildProfileWorkbook(workbook, report, metadataRows);
      break;
    case 'quality':
      buildQualityWorkbook(workbook, report, metadataRows);
      break;
    case 'schema-comparison':
      buildSchemaComparisonWorkbook(workbook, report, metadataRows);
      break;
    case 'dashboard':
      buildDashboardWorkbook(workbook, report, metadataRows);
      break;
    case 'reconciliation':
      buildReconciliationWorkbook(workbook, report, metadataRows);
      break;
    case 'multi-source':
      buildMultiSourceWorkbook(workbook, report, metadataRows);
      break;
    default:
      addSheet(workbook, 'Report', metadataRows);
      break;
  }

  return workbook;
}

function buildMetadataRows(header, dataset, narrative, methodology) {
  const rows = [
    [header.appName || 'Smart Meter Platform'],
    [header.reportTitle || 'Analytical Report'],
    ['Generated At', header.generatedAt || new Date().toISOString()],
    [],
  ];

  if (dataset) {
    rows.push(['Dataset Information']);
    rows.push(['Dataset', dataset.originalName || '']);
    rows.push(['Upload ID', dataset.uploadId || '']);
    rows.push(['Uploaded At', dataset.uploadedAt || '']);
    rows.push(['Total Rows', dataset.rowCount ?? '']);
    rows.push(['Total Columns', dataset.columnCount ?? '']);
    rows.push([]);
  }

  if (narrative) {
    rows.push(['Summary']);
    rows.push([narrative]);
    rows.push([]);
  }

  if (methodology?.length) {
    rows.push(['Methodology']);
    methodology.forEach((step) => rows.push(['-', step]));
    rows.push([]);
  }

  return rows;
}

function buildProfileWorkbook(workbook, report, metadataRows) {
  const rows = [...metadataRows];

  if (report.summary) {
    rows.push(['Dataset Summary Metrics']);
    rows.push(['Metric', 'Value']);
    rows.push(['Total Rows', report.summary.totalRows]);
    rows.push(['Total Columns', report.summary.totalColumns]);
    rows.push(['File Size', report.summary.fileSizeLabel || report.summary.fileSize]);
    rows.push(['Duplicate Rows', report.summary.duplicateRows]);
    rows.push(['Missing Values', report.summary.missingValues]);
    rows.push(['Completeness', `${report.summary.completenessPercentage}%`]);
    rows.push(['Validity', `${report.summary.validityPercentage}%`]);
    rows.push(['Overall Quality Score', `${report.summary.overallQualityScore}%`]);
    rows.push([]);
  }

  if (report.columns?.length) {
    rows.push(['Column Dictionary & Statistics']);
    rows.push(['Position', 'Column Name', 'Inferred Type', 'Nullable', 'Null Count', 'Null %', 'Unique Count', 'Completeness %', 'Outlier Count', 'Mean', 'Median', 'Stddev']);
    report.columns.forEach((col) => {
      rows.push([
        col.position,
        col.label || col.key,
        col.inferredType,
        col.nullable ? 'Yes' : 'No',
        col.nullCount,
        `${col.nullPercentage}%`,
        col.uniqueCount,
        `${col.completenessScore}%`,
        col.outlierCount ?? 'N/A',
        col.mean ?? 'N/A',
        col.median ?? 'N/A',
        col.stddev ?? 'N/A',
      ]);
    });
  }

  addSheet(workbook, 'Profile', rows);
}

function buildQualityWorkbook(workbook, report, metadataRows) {
  const rows = [...metadataRows];

  if (report.quality) {
    rows.push(['Quality Summary']);
    rows.push(['Metric', 'Value']);
    rows.push(['Overall Quality Score', `${report.quality.overallQualityScore}%`]);
    rows.push(['Completeness', `${report.quality.completenessPercentage}%`]);
    rows.push(['Validity', `${report.quality.validityPercentage}%`]);
    rows.push(['Missing Values', report.quality.missingValues]);
    rows.push(['Duplicate Rows', report.quality.duplicateRows]);
    rows.push([]);
  }

  if (report.missingByColumn?.length) {
    rows.push(['Missing Values by Column']);
    rows.push(['Column Name', 'Missing Count', 'Missing %']);
    report.missingByColumn.forEach((item) => {
      rows.push([item.columnName, item.nullCount, `${item.nullPercentage}%`]);
    });
    rows.push([]);
  }

  if (report.duplicatesByColumn?.length) {
    rows.push(['Duplicate Values by Column']);
    rows.push(['Column Name', 'Duplicate Count', 'Unique Count']);
    report.duplicatesByColumn.forEach((item) => {
      rows.push([item.columnName, item.duplicateCount, item.uniqueCount]);
    });
    rows.push([]);
  }

  if (report.issues?.length) {
    rows.push(['Validation Issues']);
    rows.push(['Severity', 'Field', 'Message']);
    report.issues.forEach((iss) => {
      rows.push([iss.severity || 'WARNING', iss.field || 'General', iss.message]);
    });
  }

  addSheet(workbook, 'Data Quality', rows);
}

function buildSchemaComparisonWorkbook(workbook, report, metadataRows) {
  const rows = [...metadataRows];

  if (report.summary) {
    rows.push(['Comparison Summary']);
    rows.push(['Metric', 'Count']);
    rows.push(['Added Columns', report.summary.addedColumns]);
    rows.push(['Removed Columns', report.summary.removedColumns]);
    rows.push(['Datatype Changes', report.summary.datatypeChanges]);
    rows.push(['Reordered Columns', report.summary.reorderedColumns]);
    rows.push(['Confidence Changes', report.summary.confidenceChanges || 0]);
    rows.push([]);
  }

  if (report.addedColumns?.length) {
    rows.push(['Added Columns']);
    rows.push(['Column Name', 'Type']);
    report.addedColumns.forEach((c) => rows.push([c.label || c.key, c.inferredType]));
    rows.push([]);
  }

  if (report.removedColumns?.length) {
    rows.push(['Removed Columns']);
    rows.push(['Column Name', 'Type']);
    report.removedColumns.forEach((c) => rows.push([c.label || c.key, c.inferredType]));
    rows.push([]);
  }

  if (report.datatypeChanges?.length) {
    rows.push(['Datatype Changes']);
    rows.push(['Column Name', 'Left Type', 'Right Type']);
    report.datatypeChanges.forEach((c) => rows.push([c.label || c.key, c.leftType, c.rightType]));
    rows.push([]);
  }

  addSheet(workbook, 'Schema Comparison', rows);
}

/**
 * The dashboard summary metrics, shared by the XLSX and CSV exports so both
 * report the same figures with the same wording.
 */
/**
 * The dashboard metric list. Every row states the population it describes, so
 * a figure from the whole scope is never read as a figure from the summary
 * window. A figure that is unavailable is shown as a dash, never as zero.
 */
function dashboardMetricRows(kpis, population) {
  const scopeLabel = population?.scope?.label || 'all datasets available to the signed-in user';
  const windowLabel = population?.window?.label || 'the most recent datasets';
  const profiled = population?.window?.processed ?? kpis.parsedDatasets ?? 0;
  const shown = (value) => (value === null || value === undefined ? '—' : value);

  return [
    ['Total Datasets', shown(kpis.totalDatasets), 'datasets', `Population: ${scopeLabel}.`],
    ['Stored Successfully', shown(kpis.storedDatasets), 'datasets', `Population: ${scopeLabel}. Datasets stored without an upload failure.`],
    ['Failed Uploads', shown(kpis.failedUploads), 'uploads', `Population: ${scopeLabel}. Datasets whose upload failed.`],
    ['Total Volume', shown(kpis.totalVolume), 'bytes', `Population: ${scopeLabel}. ${kpis.totalVolumeLabel || 'Total uploaded size.'}`],
    ['Datasets Profiled', shown(kpis.parsedDatasets), 'datasets', `Population: ${windowLabel}. Datasets that could be profiled.`],
    ['Datasets Not Profiled', shown(kpis.datasetsNotProfiled), 'datasets', `Population: ${windowLabel}. Datasets that could not be included; they are excluded from the totals rather than counted as zero.`],
    ['Total Rows', shown(kpis.totalRows), 'rows', `Population: ${windowLabel}. Rows summed over the ${profiled} profiled dataset(s).`],
    ['Total Columns', shown(kpis.totalColumns), 'columns', `Population: ${windowLabel}. Columns summed over the ${profiled} profiled dataset(s).`],
    ['Average Quality Score', shown(kpis.averageQualityScore), '%', `Population: ${windowLabel}. Mean quality of the profiled datasets. Unavailable when no dataset could be profiled.`],
    ['Average Completeness', shown(kpis.averageCompleteness), '%', `Population: ${windowLabel}. Mean completeness of the profiled datasets. Unavailable when no dataset could be profiled.`],
  ];
}

function buildDashboardWorkbook(workbook, report, metadataRows) {
  const rows = [...metadataRows];

  if (report.kpis) {
    rows.push(['Platform Overview Metrics']);
    rows.push(['Metric', 'Value', 'Unit', 'Detail']);
    rows.push(...dashboardMetricRows(report.kpis, report.population));
    rows.push([]);
  }

  if (report.recentDatasets?.length) {
    rows.push(['Recent Datasets']);
    rows.push(['Dataset Name', 'Uploaded At', 'Status', 'Rows', 'Columns', 'Quality Score']);
    report.recentDatasets.forEach((ds) => {
      rows.push([ds.originalName, ds.uploadedAt, ds.status, ds.rowCount, ds.columnCount, `${ds.overallQualityScore}%`]);
    });
    rows.push([]);
  }

  if (report.visuals?.length) {
    rows.push(...visualExportRows(report.visuals));
  }

  addSheet(workbook, 'Dashboard', rows);
}

function visualExportRows(visuals) {
  if (!visuals.length) return [];
  return [[], ['Current Visual Summaries'], ['Title', 'Configuration', 'Returned Values'], ...visuals.slice(0, 8).map(({ definition, result }) => [
    definition.title,
    describeVisual(definition),
    (result.data || []).slice(0, 10).map((row) => readableValue(row)).join(' | '),
  ])];
}

/**
 * A readable rendering of a value. Numbers use the shared precision policy and
 * nested objects are expanded into labelled pairs, so an exported cell never
 * contains a serialized JSON object.
 */
function readableValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return formatNumberForDisplay(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    return Object.entries(value).map(([key, entry]) => `${key}=${readableValue(entry)}`).join(', ');
  }
  return String(value);
}

function describeVisual(definition) {
  return [definition.type, `sheet=${definition.sheetName || 'current'}`, `x=${definition.xField || 'N/A'}`, `y=${definition.yField || 'N/A'}`, `aggregation=${definition.aggregation || 'N/A'}`, `filters=${formatFilters(definition.filters)}`, `sort=${definition.sortBy || 'N/A'}`, `topN/bins=${definition.topN ?? definition.binCount ?? 'N/A'}`].join('; ');
}

function formatFilters(filters) {
  if (!filters?.length) return 'None';
  return filters.map((filter) => `${filter.field} ${filter.operator} ${filter.value ?? ''}`.trim()).join('; ');
}

function addSheet(workbook, name, rows) {
  workbook.push({
    sheet: sanitizeSheetName(name),
    data: rows.map((row) => row.map((value) => valueCell(value))),
  });
}

function sanitizeFilePart(value) {
  return String(value || 'report')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'report';
}

// ---------------------------------------------------------------------------
// RECONCILIATION REPORT
// ---------------------------------------------------------------------------

const RECONCILIATION_SECTION_LABELS = {
  execSummary: 'Executive summary',
  reconciliation: 'Installed vs. telemetry reconciliation',
  hesSummary: 'HES communication summary',
  unobservedMeters: 'Meters not observed in the selected period',
  exceptionDetails: 'Meter-level exception details',
  registrationAppendix: 'Registration records appendix',
};

function buildReconciliationWorkbook(workbook, report, metadataRows) {
  const selected = new Set(report.selectedSections || []);

  const execRows = [...metadataRows];
  execRows.push(['Report Status', report.status]);
  execRows.push([
    'Observation Period',
    report.sources?.telemetry?.selectedPeriod
      ? `${report.sources.telemetry.selectedPeriod.from || '…'} → ${report.sources.telemetry.selectedPeriod.to || '…'}`
      : 'All dates',
  ]);
  execRows.push([]);
  execRows.push(...reconciliationMetricRows(report));
  execRows.push([]);
  execRows.push(['Selected Sources']);
  execRows.push(['Role', 'Dataset', 'Worksheet', 'Fields']);
  for (const [role, source] of Object.entries(report.sources || {})) {
    if (!source) continue;
    execRows.push([role, source.originalName, source.worksheet, describeSourceFields(source.selectedFields)]);
  }
  execRows.push([]);
  execRows.push(['Warnings']);
  execRows.push(['Code', 'Message']);
  if (report.warnings?.length) {
    report.warnings.forEach((warning) => execRows.push([warning.code, warning.message]));
  } else {
    execRows.push(['—', 'No warnings were reported.']);
  }
  execRows.push([]);
  execRows.push([report.completenessNote || '']);
  addSheet(workbook, 'Executive Summary', execRows);

  if (selected.has('reconciliation')) {
    const rows = [
      [RECONCILIATION_SECTION_LABELS.reconciliation],
      [],
      ...reconciliationMetricRows(report),
      [],
      ['Mapping confirmed by user', report.mappingConfirmation?.confirmed ? 'yes' : 'no'],
      ['Mapping explanation', report.mappingConfirmation?.explanation || ''],
    ];
    addSheet(workbook, 'Reconciliation', rows);
  }

  if (selected.has('hesSummary')) {
    const hes = report.sources?.hes?.summary || null;
    const rows = [[RECONCILIATION_SECTION_LABELS.hesSummary], []];
    if (!hes) {
      rows.push(['HES source unavailable.']);
    } else {
      rows.push(['Metric', 'Value']);
      rows.push(['Level', hes.level === 'meter_level' ? 'Meter level (per-meter status)' : 'Fleet aggregate (daily totals)']);
      rows.push(['Latest reporting date', hes.latestDate ?? '—']);
      rows.push(['Installed (HES)', hes.counts?.installed ?? '—']);
      rows.push(['Communicating', hes.counts?.communicating ?? '—']);
      rows.push(['Non-communicating', hes.counts?.nonCommunicating ?? '—']);
      rows.push([]);
      rows.push([
        'Note',
        hes.level === 'meter_level'
          ? 'Per-meter HES status comes from meter-level rows; fleet aggregate counts are not applicable.'
          : 'Fleet aggregates describe the whole site on the latest date; they are never assigned to individual meters.',
      ]);
    }
    addSheet(workbook, 'HES Communication', rows);
  }

  if (selected.has('unobservedMeters')) {
    const rows = [
      [`${RECONCILIATION_SECTION_LABELS.unobservedMeters} (${report.detailCounts?.unobservedMeters ?? 0} total)`],
      [report.completenessNote || ''],
      [],
      ['Meter ID'],
      ...report.unobservedMeterIds.map((meterId) => [meterId]),
    ];
    addSheet(workbook, 'Unobserved Meters', rows);
  }

  if (selected.has('exceptionDetails')) {
    const rows = [
      [`${RECONCILIATION_SECTION_LABELS.exceptionDetails} (${report.detailCounts?.exceptions ?? 0} total)`],
      [],
      ['Meter ID', 'Classification', 'Installation date', 'Installation records', 'Conflicting installation record', 'Telemetry first seen', 'Telemetry last seen'],
      ...report.exceptions.map((row) => [
        row.meterId,
        row.classification === 'installed_not_observed' ? 'Installed, not observed' : 'Telemetry only',
        row.installedOn ?? '',
        row.installationRecordCount ?? '',
        row.conflictingInstallationRecord ? 'yes' : 'no',
        row.telemetryFirstSeen ?? '',
        row.telemetryLastSeen ?? '',
      ]),
    ];
    addSheet(workbook, 'Exception Details', rows);
  }

  if (selected.has('registrationAppendix')) {
    const registration = report.sources?.registration?.summary || null;
    const rows = [[RECONCILIATION_SECTION_LABELS.registrationAppendix], []];
    if (!registration) {
      rows.push(['Registration source unavailable.']);
    } else {
      rows.push(['Metric', 'Value']);
      rows.push(['Distinct meter numbers', registration.distinctMeterNumbers ?? '—']);
      rows.push(['Valid ID records', registration.validIdRecords ?? '—']);
      rows.push([]);
      rows.push(['Note', 'Registration is supplementary and unlinked; it does not change installed-fleet, HES or telemetry totals.']);
    }
    addSheet(workbook, 'Registration Appendix', rows);
  }
}

function reconciliationMetricRows(report) {
  const matching = report.matching || {};
  return [
    ['Metric', 'Value', 'Detail'],
    ['Unique installed meters', matching.uniqueInstalledMeters ?? '—', ''],
    ['Unique telemetry-observed meters', matching.uniqueTelemetryMeters ?? '—', ''],
    ['Matched installed meters', matching.matchedInstalledMeters ?? '—', ''],
    ['Installed, not observed', matching.installedNotObserved ?? '—', ''],
    ['Telemetry-only meters', matching.telemetryOnlyMeters ?? '—', ''],
    [
      'Match rate',
      matching.matchPercentage == null ? '—' : `${matching.matchPercentage}%`,
      `denominator: ${matching.matchPercentageDenominator || 'unique_installed_meters'}`,
    ],
    ['Match quality', matching.matchQuality ?? '—', ''],
    ['Mapping status', matching.status ?? '—', matching.trusted === false ? 'counts not fully trusted' : ''],
    ['Identity confirmed by user', matching.identityConfirmed ? 'yes' : 'no', ''],
  ];
}

function describeSourceFields(fields) {
  if (!fields || typeof fields !== 'object') return '';
  return Object.entries(fields)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ');
}

function buildReconciliationCsv(report) {
  const rows = [];
  const labelOf = (sectionId) => RECONCILIATION_SECTION_LABELS[sectionId] || sectionId;
  const push = (section, item, value, detail = '') => rows.push([section, item, value ?? '', detail]);

  push('Report', 'Title', report.title);
  push('Report', 'Status', report.status);
  push('Report', 'Generated At', report.generatedAt);
  push('Report', 'Observation Period',
    report.sources?.telemetry?.selectedPeriod
      ? `${report.sources.telemetry.selectedPeriod.from || '…'} → ${report.sources.telemetry.selectedPeriod.to || '…'}`
      : 'All dates');
  push('Report', 'Note', 'Flat export: one row per item. Section structure is preserved in the Section column; PDF and XLSX keep the full layout.');

  const selected = report.selectedSections || [];

  if (selected.includes('execSummary') || selected.includes('reconciliation')) {
    const matching = report.matching || {};
    const section = labelOf('reconciliation');
    push(labelOf('execSummary'), 'Overall status', report.status);
    push(section, 'Unique installed meters', matching.uniqueInstalledMeters);
    push(section, 'Unique telemetry-observed meters', matching.uniqueTelemetryMeters);
    push(section, 'Matched installed meters', matching.matchedInstalledMeters);
    push(section, 'Installed, not observed', matching.installedNotObserved);
    push(section, 'Telemetry-only meters', matching.telemetryOnlyMeters);
    push(section, 'Match rate', matching.matchPercentage == null ? '—' : `${matching.matchPercentage}%`,
      `denominator: ${matching.matchPercentageDenominator || 'unique_installed_meters'}`);
    push(section, 'Match quality', matching.matchQuality);
    push(section, 'Identity confirmed by user', matching.identityConfirmed ? 'yes' : 'no');
  }

  if (selected.includes('hesSummary')) {
    const hes = report.sources?.hes?.summary || null;
    const section = labelOf('hesSummary');
    if (!hes) {
      push(section, 'HES source', 'unavailable');
    } else {
      push(section, 'Level', hes.level);
      push(section, 'Latest reporting date', hes.latestDate ?? '—');
      push(section, 'Installed (HES)', hes.counts?.installed ?? '—');
      push(section, 'Communicating', hes.counts?.communicating ?? '—');
      push(section, 'Non-communicating', hes.counts?.nonCommunicating ?? '—');
      push(section, 'Note',
        hes.level === 'meter_level'
          ? 'Per-meter HES status; fleet aggregate counts are not applicable.'
          : 'Fleet aggregates are never assigned to individual meters.');
    }
  }

  if (selected.includes('unobservedMeters')) {
    const section = labelOf('unobservedMeters');
    for (const meterId of report.unobservedMeterIds) {
      push(section, meterId, 'not_observed', 'Installed meter with no telemetry observation in the selected period');
    }
  }

  if (selected.includes('exceptionDetails')) {
    const section = labelOf('exceptionDetails');
    for (const row of report.exceptions) {
      push(section, row.meterId, row.classification,
        [
          row.installedOn ? `installed_on=${row.installedOn}` : null,
          row.installationRecordCount != null ? `installation_rows=${row.installationRecordCount}` : null,
          row.conflictingInstallationRecord ? 'conflicting_installation=yes' : null,
          row.telemetryFirstSeen ? `first_seen=${row.telemetryFirstSeen}` : null,
          row.telemetryLastSeen ? `last_seen=${row.telemetryLastSeen}` : null,
        ].filter(Boolean).join('; '));
    }
  }

  if (selected.includes('registrationAppendix')) {
    const registration = report.sources?.registration?.summary || null;
    const section = labelOf('registrationAppendix');
    if (!registration) {
      push(section, 'Registration source', 'unavailable');
    } else {
      push(section, 'Distinct meter numbers', registration.distinctMeterNumbers);
      push(section, 'Valid ID records', registration.validIdRecords);
      push(section, 'Note', 'Supplementary and unlinked; does not change installed, HES or telemetry totals.');
    }
  }

  (report.warnings || []).forEach((warning) => {
    push('Warnings', warning.code, warning.message, warning.section || '');
  });

  const csv = unparseCsv({ fields: ['Section', 'Item', 'Value', 'Detail'], data: rows });
  return toCsvBuffer(csv);
}

function selectedMultiSources(report) {
  const selected = new Set(report.selectedSections || []);
  return Object.entries(report.sources || {})
    .filter(([key]) => selected.has(key))
    .map(([, source]) => source);
}

function multiSourceDateLabel(source) {
  if (source.appliedDateRange) {
    return `${source.appliedDateRange.from || '…'} → ${source.appliedDateRange.to || '…'}`;
  }
  if (source.dateRange) {
    return `${source.dateRange.from} → ${source.dateRange.to}`;
  }
  return 'All dates';
}

function buildMultiSourceWorkbook(workbook, report, metadataRows) {
  const sources = selectedMultiSources(report);
  const overview = [...metadataRows];
  overview.push(['Report Status', report.status]);
  overview.push(['Sources included', String(sources.length)]);
  overview.push([]);
  overview.push(['Source', 'Dataset', 'Worksheet', 'Reported records', 'Date range']);
  sources.forEach((source, index) => {
    overview.push([
      `Source ${index + 1}`,
      source.originalName,
      source.worksheet,
      source.reportedRecords ?? '',
      multiSourceDateLabel(source),
    ]);
  });
  overview.push([]);
  overview.push([report.completenessNote || '']);
  addSheet(workbook, 'Overview', overview);

  const usedSheetNames = new Set(['Overview']);
  sources.forEach((source, index) => {
    const rows = [
      [`Source ${index + 1}: ${source.originalName} › ${source.worksheet}`],
      [],
      ['Metric', 'Value'],
      ['Dataset', source.originalName],
      ['Worksheet', source.worksheet],
      ['Reported records', source.reportedRecords ?? ''],
      ['Scanned records', source.scannedRecords ?? ''],
      ['Blank records excluded from details', source.blankRecords ?? ''],
      ['Unresolvable dates', source.invalidDateRecords ?? ''],
      ['Date range', multiSourceDateLabel(source)],
      [],
      ['Column', 'Inferred type'],
      ...source.columns.map((column) => [column.label || column.key, column.inferredType || '']),
    ];
    let sheetName = `Source ${index + 1}`;
    let suffix = 1;
    while (usedSheetNames.has(sheetName)) {
      suffix += 1;
      sheetName = `Source ${index + 1}-${suffix}`;
    }
    usedSheetNames.add(sheetName);
    addSheet(workbook, sheetName, rows);
  });
}

function buildMultiSourceCsv(report) {
  const rows = [];
  const push = (section, item, value, detail = '') => rows.push([section, item, value ?? '', detail]);
  const sources = selectedMultiSources(report);

  push('Report', 'Title', report.title);
  push('Report', 'Status', report.status);
  push('Report', 'Generated At', report.generatedAt);
  push('Report', 'Sources included', sources.length);
  push('Report', 'Note', 'Flat export: one row per item. Sources remain separate; no combined population is calculated.');

  sources.forEach((source, index) => {
    const section = `Source ${index + 1}: ${source.originalName} › ${source.worksheet}`;
    push(section, 'Dataset', source.originalName);
    push(section, 'Worksheet', source.worksheet);
    push(section, 'Reported records', source.reportedRecords);
    push(section, 'Scanned records', source.scannedRecords);
    push(section, 'Blank records', source.blankRecords);
    push(section, 'Unresolvable dates', source.invalidDateRecords);
    push(section, 'Date range', multiSourceDateLabel(source));
    source.columns.forEach((column) => {
      push(section, `Column: ${column.label || column.key}`, column.inferredType || '');
    });
  });

  (report.warnings || []).forEach((warning) => {
    push('Warnings', warning.code, warning.message, warning.section || '');
  });

  const csv = unparseCsv({ fields: ['Section', 'Item', 'Value', 'Detail'], data: rows });
  return toCsvBuffer(csv);
}
