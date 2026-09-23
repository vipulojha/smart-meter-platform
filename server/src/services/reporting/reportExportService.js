import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import Papa from 'papaparse';
import writeExcelFile from 'write-excel-file/node';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXPORTER_PY = path.join(__dirname, 'openpyxl_exporter.py');

const MAX_EXPORT_ROWS = 500;

export function createReportCsv(reportData) {
  if (reportData.header?.reportType === 'analytics') {
    return buildAnalyticsCsv(reportData.report);
  }
  const sheets = buildWorkbook(reportData);
  const csv = Papa.unparse(sheets[0]?.data || []);
  return Buffer.from(csv, 'utf8');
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

  if (op) {
    rows.push(['Installed Fleet', op.installedMeters, 'meters', 'Total distinct physical meters installed in fleet']);
    rows.push(['Active Reporting Fleet', op.activeReportingMeters, 'meters', `Meters reporting telemetry on latest date (${op.reportingDate})`]);
    rows.push(['Active Reporting Rate', `${op.activeReportingPercentage}%`, '%', 'Proportion of fleet reporting on latest telemetry date']);
    rows.push(['Low Battery (< 3.55V)', op.lowBatteryCount, 'meters', 'Meters with latest battery voltage below 3.55 V threshold']);
    rows.push(['Low Account Balance (< ₹100)', op.lowBalanceCount, 'meters', 'Meters with latest account balance below ₹100']);
    rows.push(['Active E-Balance (< ₹250)', op.eBalanceCount, 'meters', 'Meters running on E-Balance (< ₹250)']);
    rows.push(['SOV Stuck Meters', op.sovStuckCount, 'meters', 'Meters with latest valve status = SOV Stuck']);
    rows.push(['Tamper Alert Meters', op.tamperAlertMetersCount, 'meters', 'Distinct meters with security or tamper flags']);
  }

  const kpis = (report.visuals || []).filter(({ definition }) => definition.type === 'kpi');
  kpis.forEach(({ definition, result }) => {
    const val = result.data?.[0]?.value ?? '—';
    const field = definition.yField || definition.xField || '';
    const unit = field.includes('m3') ? 'm3'
      : field.includes('volt') ? 'V'
      : field.includes('rssi') ? 'dBm'
      : field.includes('temp') ? '°C'
      : definition.aggregation === 'count' ? 'count'
      : definition.aggregation || 'metric';
    rows.push([definition.title, val, unit, definition.description || `Key Performance Indicator for ${field || 'records'}`]);
  });

  const csv = Papa.unparse({
    fields: ['Metric', 'Value', 'Unit', 'Description'],
    data: rows,
  });
  return Buffer.from(csv, 'utf8');
}

export async function createReportXlsx(reportData) {
  if (reportData.header?.reportType === 'analytics') {
    try {
      const tempId = `xlsx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const inPath = path.join(os.tmpdir(), `${tempId}.json`);
      const outPath = path.join(os.tmpdir(), `${tempId}.xlsx`);

      fs.writeFileSync(inPath, JSON.stringify(reportData), 'utf-8');

      const pyCommands = ['py', 'python', 'python3'];
      let executed = false;

      for (const cmd of pyCommands) {
        try {
          execFileSync(cmd, [EXPORTER_PY, inPath, outPath], { stdio: 'pipe', timeout: 30000 });
          if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1000) {
            executed = true;
            break;
          }
        } catch {
          // try next command
        }
      }

      if (executed && fs.existsSync(outPath)) {
        const buffer = fs.readFileSync(outPath);
        try { fs.unlinkSync(inPath); } catch { /* ignore */ }
        try { fs.unlinkSync(outPath); } catch { /* ignore */ }
        return buffer;
      }
      try { fs.unlinkSync(inPath); } catch { /* ignore */ }
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch { /* ignore */ }
    } catch {
      // Graceful fallback to write-excel-file below
    }
  }

  const sheets = buildWorkbook(reportData);
  return writeExcelFile(sheets).toBuffer();
}

export function getExportFilename(reportData, format = 'csv') {
  const app = sanitizeFilePart(reportData.header?.appName || 'smart-meter');
  const type = sanitizeFilePart(reportData.header?.reportType || 'report');
  const name = sanitizeFilePart(
    reportData.report?.dataset?.originalName ||
    reportData.report?.leftUpload?.originalName ||
    'dashboard'
  );
  return `${app}-${type}-${name}.${format}`;
}

export function resolveVisualSection(visual) {
  if (visual.type === 'kpi') return 'overview';
  const raw = visual.section;
  if (raw && typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s === 'overview' || s === 'kpis' || s === 'kpi') return 'overview';
    if (s === 'consumption' || s === 'metrics & trends' || s === 'metrics' || s === 'trends' || s === 'usage') return 'consumption';
    if (s === 'health' || s === 'telemetry' || s === 'meter health & telemetry' || s === 'health & telemetry') return 'health';
    if (s === 'events' || s === 'status' || s === 'events & status' || s === 'events, status & alarms') return 'events';
    if (s === 'operations' || s === 'financial' || s === 'operations & financial' || s === 'operational breakdown') return 'operations';
    if (s === 'data quality' || s === 'data_quality' || s === 'quality' || s === 'records') return 'data_quality';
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

export function getSupportingSheetName(sectionKey) {
  switch (sectionKey) {
    case 'overview': return 'Overview Data';
    case 'consumption': return 'Consumption Data';
    case 'health': return 'Health Data';
    case 'events': return 'Events Data';
    case 'operations': return 'Operations Data';
    case 'data_quality': return 'Data Quality';
    default: return 'Supporting Data';
  }
}

function buildAnalyticsCsv(report) {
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

  const csv = Papa.unparse({ fields: headers, data: rows });
  return Buffer.from(csv, 'utf8');
}

function buildWorkbook(reportData) {
  const workbook = [];
  const { header, report } = reportData;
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
    case 'analytics':
      buildAnalyticsWorkbook(workbook, report, metadataRows);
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

function buildDashboardWorkbook(workbook, report, metadataRows) {
  const rows = [...metadataRows];

  if (report.summaryMetrics) {
    rows.push(['Platform Overview Metrics']);
    rows.push(['Total Uploads', report.summaryMetrics.totalUploads || 0]);
    rows.push(['Total Rows', report.summaryMetrics.totalRows || 0]);
    rows.push(['Total Volume (Bytes)', report.summaryMetrics.totalVolume || 0]);
    rows.push(['Average Quality Score', `${report.summaryMetrics.averageQualityScore || 0}%`]);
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

function buildAnalyticsWorkbook(workbook, report, _metadataRows) {
  // 1. Sheet 1: Dashboard
  const dashboardRows = [
    ['Smart Meter Analytics Platform — Analytical Dashboard'],
    [],
    ['Report Information'],
    ['Dataset', report.dataset.originalName],
    ['Sheet', report.sheetName],
    ['Rows', report.dataset.rowCount],
    ['Columns', report.dataset.columnCount],
    ['Date Range', report.dateRange || 'N/A'],
    ['Quality Score', report.qualityScore == null ? 'N/A' : `${report.qualityScore}%`],
    [],
  ];

  const op = report.operationalSummary;
  if (op) {
    dashboardRows.push(['Smart Meter Operational Fleet Summary']);
    dashboardRows.push(['Metric', 'Value', 'Unit', 'Detail']);
    dashboardRows.push(['Installed Fleet', op.installedMeters, 'meters', 'Total distinct physical meters installed in fleet']);
    dashboardRows.push(['Active Reporting Fleet', op.activeReportingMeters, 'meters', `Meters reporting telemetry on latest date (${op.reportingDate})`]);
    dashboardRows.push(['Active Reporting Rate', `${op.activeReportingPercentage}%`, '%', 'Proportion of fleet reporting on latest telemetry date']);
    dashboardRows.push(['Low Battery (< 3.55V)', op.lowBatteryCount, 'meters', 'Meters with latest battery voltage below 3.55 V']);
    dashboardRows.push(['Low Account Balance (< ₹100)', op.lowBalanceCount, 'meters', 'Meters with latest account balance below ₹100']);
    dashboardRows.push(['Active E-Balance (< ₹250)', op.eBalanceCount, 'meters', 'Meters running on emergency credit (< ₹250)']);
    dashboardRows.push(['SOV Stuck Meters', op.sovStuckCount, 'meters', 'Meters with valve status = SOV Stuck']);
    dashboardRows.push(['Tamper Alert Meters', op.tamperAlertMetersCount, 'meters', 'Distinct meters with security or tamper flags']);
    dashboardRows.push([]);
  }

  // KPI Block
  const kpiVisuals = (report.visuals || []).filter(({ definition }) => definition.type === 'kpi');
  if (kpiVisuals.length) {
    dashboardRows.push(['Key Performance Indicators']);
    dashboardRows.push(['Metric', 'Value', 'Aggregation', 'Field']);
    kpiVisuals.forEach(({ definition, result }) => {
      const val = result.data?.[0]?.value ?? 'N/A';
      dashboardRows.push([definition.title, val, definition.aggregation || 'N/A', definition.yField || definition.xField || 'N/A']);
    });
    dashboardRows.push([]);
  }

  // Group non-KPI visuals by section
  const sectionOrder = ['overview', 'consumption', 'health', 'events', 'operations', 'data_quality'];
  const grouped = {};
  sectionOrder.forEach((key) => {
    grouped[key] = [];
  });

  (report.visuals || []).forEach((item) => {
    const sec = resolveVisualSection(item.definition);
    if (!grouped[sec]) grouped[sec] = [];
    grouped[sec].push(item);
  });

  sectionOrder.forEach((secKey) => {
    const items = grouped[secKey] || [];
    if (!items.length) return;
    const secName = getSectionDisplayName(secKey);
    const supportingSheet = getSupportingSheetName(secKey);

    dashboardRows.push([`=== ${secName.toUpperCase()} ===`]);
    dashboardRows.push([`Supporting Data Sheet: '${supportingSheet}'`]);
    dashboardRows.push([]);

    items.forEach(({ definition, result }) => {
      dashboardRows.push(['Visualization', definition.title]);
      dashboardRows.push(['Type', definition.type]);
      dashboardRows.push(['Description', definition.description || 'Automated analytical visualization.']);
      dashboardRows.push(['Dimension', definition.xField || 'N/A']);
      dashboardRows.push(['Metric', definition.yField || 'N/A']);
      dashboardRows.push(['Aggregation', definition.aggregation || 'N/A']);

      const data = result.data || [];
      if (data.length > 0 && definition.type !== 'kpi') {
        dashboardRows.push(['Top / Sample Values']);
        dashboardRows.push(['Category', 'Value']);
        data.slice(0, 5).forEach((row) => {
          const category = row.legend ? `${row.x ?? row.label ?? ''} (${row.legend})` : (row.x ?? row.label ?? '');
          const value = row.value ?? row.y ?? '';
          dashboardRows.push([category, value]);
        });
      }
      dashboardRows.push([]);
    });
  });

  addSheet(workbook, 'Dashboard', dashboardRows);

  // 2. Supporting Data Sheets per section
  sectionOrder.forEach((secKey) => {
    const items = (grouped[secKey] || []).filter(({ definition }) => definition.type !== 'kpi');
    if (!items.length) return;

    const sheetTitle = getSupportingSheetName(secKey);
    const sheetRows = [
      [`${getSectionDisplayName(secKey)} — Analytical Data`],
      ['Dataset', report.dataset.originalName],
      ['Sheet', report.sheetName],
      [],
    ];

    items.forEach(({ definition, result }) => {
      sheetRows.push([`Visual: ${definition.title}`]);
      sheetRows.push([`Type: ${definition.type}`, `Aggregation: ${definition.aggregation || 'N/A'}`, `Field: ${definition.yField || definition.xField || 'N/A'}`]);
      sheetRows.push(['Category / Dimension', 'Value']);

      const data = result.data || [];
      if (!data.length) {
        sheetRows.push(['No data returned', '']);
      } else if (definition.type === 'histogram') {
        data.slice(0, MAX_EXPORT_ROWS).forEach((bin) => {
          sheetRows.push([bin.label || `${bin.x} - ${bin.end}`, bin.value]);
        });
      } else if (definition.type === 'scatter') {
        data.slice(0, MAX_EXPORT_ROWS).forEach((pt) => {
          sheetRows.push([pt.x, pt.y]);
        });
      } else if (definition.type === 'table') {
        data.slice(0, MAX_EXPORT_ROWS).forEach((item, idx) => {
          Object.entries(item).forEach(([k, v]) => {
            sheetRows.push([`Row ${idx + 1}: ${k}`, v]);
          });
        });
      } else {
        data.slice(0, MAX_EXPORT_ROWS).forEach((row) => {
          const cat = row.legend ? `${row.x ?? row.label ?? ''} (${row.legend})` : (row.x ?? row.label ?? '');
          sheetRows.push([cat, row.value ?? row.y ?? '']);
        });
      }
      sheetRows.push([]);
      sheetRows.push([]);
    });

    addSheet(workbook, sheetTitle, sheetRows);
  });

  if (op?.exceptions?.length) {
    const exRows = [
      ['Smart Meter Operational Exceptions & Attention Required'],
      ['Reporting Date', op.reportingDate],
      ['Total Affected Meters', op.exceptions.length],
      [],
      ['Meter ID', 'Latest Date/Time', 'SOV Status', 'Battery Voltage (V)', 'RSSI (dBm)', 'Temp (°C)', 'Account Balance (₹)', 'E-Balance (₹)', 'Gas (m³)', 'Flagged Issues'],
    ];
    op.exceptions.forEach((row) => {
      exRows.push([
        row.meterId,
        row.latestDateTime,
        row.sovStatus,
        row.batteryVoltage,
        row.rssi,
        row.temperature,
        row.accountBalance,
        row.eBalance,
        row.gasConsumption,
        (row.flags || []).join('; '),
      ]);
    });
    addSheet(workbook, 'Exceptions', exRows);
  }
}

function visualExportRows(visuals) {
  if (!visuals.length) return [];
  return [[], ['Current Visual Summaries'], ['Title', 'Configuration', 'Returned Values'], ...visuals.slice(0, 8).map(({ definition, result }) => [
    definition.title,
    describeVisual(definition),
    (result.data || []).slice(0, 10).map((row) => JSON.stringify(row)).join(' | '),
  ])];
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
    data: rows.map((row) => row.map((value) => normalizeCellValue(value))),
  });
}

function normalizeCellValue(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  return String(value);
}

function sanitizeSheetName(name) {
  return String(name || 'Sheet')
    .replace(/[\\/?*:[\]]/g, '-')
    .slice(0, 31) || 'Sheet';
}

function sanitizeFilePart(value) {
  return String(value || 'report')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'report';
}
