/**
 * Styled workbook construction for the analytics export.
 *
 * The JavaScript writer is the primary exporter: it always produces a complete,
 * readable workbook and never depends on an external interpreter. The optional
 * Python chart exporter builds on the same report object, so both renderings
 * describe the same figures.
 *
 * Number handling is delegated to the shared precision policy, so a value reads
 * the same in the PDF, in this workbook and in the CSV.
 */
import {
  formatNumberForDisplay,
  isFiniteNumber,
  toCellValue,
  xlsxNumberFormat,
} from './numberFormatPolicy.js';

const MAX_EXPORT_ROWS = 500;

const NAVY = '#142B49';
const BLUE = '#004AC6';
const TEAL = '#006242';
const SLATE = '#515F74';
const HEADER_FILL = '#EAF0F7';
const HAIRLINE = '#DCE4EE';

const TONE_COLORS = {
  neutral: { background: '#EAF0FA', accent: BLUE },
  success: { background: '#E3F5F0', accent: TEAL },
  warning: { background: '#FFF1D9', accent: '#B45309' },
  error: { background: '#FDE8E8', accent: '#B91C1C' },
};

const DASHBOARD_COLUMNS = 12; // B..M
const FIRST_COLUMN = 1; // B

/** A text cell. */
export function textCell(value, style = {}) {
  return { type: String, value: value === null || value === undefined ? '' : String(value), ...style };
}

/**
 * A numeric cell that keeps the exact stored value and carries the number
 * format that controls how it is displayed.
 */
export function numberCell(value, style = {}) {
  if (!isFiniteNumber(value)) return textCell(toCellValue(value), style);
  return { type: Number, value, format: xlsxNumberFormat(value), ...style };
}

/** A cell holding any value, stored as text when it is not a number. */
export function valueCell(value, style = {}) {
  if (isFiniteNumber(value)) return numberCell(value, style);
  return textCell(toCellValue(value), style);
}

/** A row of merged, filled cells used as a section heading. */
function bandRow(text, { background = NAVY, color = '#FFFFFF', fontSize = 14 } = {}) {
  const row = new Array(FIRST_COLUMN + DASHBOARD_COLUMNS + 1).fill(null);
  row[FIRST_COLUMN] = textCell(text, {
    backgroundColor: background,
    textColor: color,
    fontWeight: 'bold',
    fontSize,
    alignVertical: 'center',
    indent: 1,
    wrap: true,
    columnSpan: DASHBOARD_COLUMNS,
  });
  return row;
}

/** A row of merged, wrapped explanatory text. */
function proseRow(text, { color = SLATE, fontStyle = 'italic' } = {}) {
  const row = new Array(FIRST_COLUMN + DASHBOARD_COLUMNS + 1).fill(null);
  row[FIRST_COLUMN] = textCell(text, {
    textColor: color,
    fontStyle,
    alignVertical: 'center',
    indent: 1,
    wrap: true,
    columnSpan: DASHBOARD_COLUMNS,
  });
  return row;
}

function emptyRow() {
  return new Array(FIRST_COLUMN + DASHBOARD_COLUMNS + 1).fill(null);
}

/**
 * KPI cards laid out in a grid. Each card occupies three rows: the label, the
 * value and the description, over a filled block of columns.
 */
function kpiCardRows(kpis) {
  const rows = [];
  if (!kpis.length) return rows;
  const perRow = kpis.length >= 4 ? 4 : Math.min(3, kpis.length);
  const width = Math.floor(DASHBOARD_COLUMNS / perRow);

  for (let start = 0; start < kpis.length; start += perRow) {
    const group = kpis.slice(start, start + perRow);
    for (const line of [0, 1, 2]) {
      const row = new Array(FIRST_COLUMN + DASHBOARD_COLUMNS + 1).fill(null);
      group.forEach((kpi, index) => {
        const left = FIRST_COLUMN + index * width;
        const tone = TONE_COLORS[kpi.tone] || TONE_COLORS.neutral;
        const style = {
          backgroundColor: tone.background,
          alignVertical: 'center',
          wrap: true,
          columnSpan: width,
        };
        if (line === 0) {
          row[left] = textCell(kpi.title, { ...style, fontWeight: 'bold', textColor: NAVY });
        } else if (line === 1) {
          const cell = isFiniteNumber(kpi.value)
            ? numberCell(kpi.value, { ...style, fontSize: 18, fontWeight: 'bold', textColor: tone.accent })
            : textCell(kpi.value, { ...style, fontSize: 18, fontWeight: 'bold', textColor: tone.accent });
          row[left] = cell;
        } else {
          row[left] = textCell(kpi.description, { ...style, textColor: SLATE, fontSize: 9 });
        }
      });
      rows.push(row);
    }
    rows.push(emptyRow());
  }
  return rows;
}

/** The readable form of one visual data point, used in previews and sheets. */
export function readablePoint(row, { withLegend = true } = {}) {
  if (!row || typeof row !== 'object') return { label: '', value: '' };
  const label = row.x ?? row.label ?? '';
  const legend = withLegend && row.legend ? `${label} (${row.legend})` : label;
  const value = row.value ?? row.y ?? '';
  return { label: legend, value };
}

/** The rows of a visual rendered as a readable two column table. */
function visualTableRows(definition, result, { limit = 5 } = {}) {
  const data = Array.isArray(result?.data) ? result.data : [];
  const rows = [];
  // The first dashboard column is a narrow spacer, so preview tables start in
  // the second column and line up with the section bands above them.
  rows.push([null, ...headerRow(['Category', 'Value'])]);

  if (!data.length) {
    rows.push([null, textCell('No data returned'), textCell('')]);
    return rows;
  }

  if (definition.type === 'table') {
    const columns = [...new Set(data.flatMap((entry) => Object.keys(entry ?? {})))];
    rows.push([null, ...headerRow(columns.slice(0, 6))]);
    for (const entry of data.slice(0, limit)) {
      rows.push([null, ...columns.slice(0, 6).map((column) => valueCell(entry?.[column]))]);
    }
    return rows;
  }

  if (definition.type === 'scatter') {
    rows.push([null, ...headerRow(['X', 'Y'])]);
    for (const point of data.slice(0, limit)) {
      rows.push([null, valueCell(point?.x), valueCell(point?.y)]);
    }
    return rows;
  }

  if (definition.type === 'histogram') {
    rows.push([null, ...headerRow(['Bin', 'Value'])]);
    for (const bin of data.slice(0, limit)) {
      rows.push([null, valueCell(bin?.label ?? `${bin?.x} - ${bin?.end}`), valueCell(bin?.value)]);
    }
    return rows;
  }

  for (const row of data.slice(0, limit)) {
    const point = readablePoint(row);
    rows.push([null, valueCell(point.label), valueCell(point.value)]);
  }
  return rows;
}

function headerRow(labels) {
  return labels.map((label) => textCell(label, {
    backgroundColor: HEADER_FILL,
    fontWeight: 'bold',
    textColor: NAVY,
    bottomBorderColor: HAIRLINE,
    bottomBorderStyle: 'hair',
  }));
}

/**
 * The operational summary metrics, with their unit and definition.
 *
 * One list, shared with the optional Python chart exporter, so both workbooks
 * describe the same figures in the same words.
 */
export function operationalDetailRows(op) {
  if (!op) return [];
  const thresholds = op.thresholds || {};
  const metrics = [
    ['Observed Meters', op.observedMeters ?? 0, 'meters', 'Distinct meters that sent at least one telemetry record in the observed period. Not the installed fleet.'],
    ['Active Reporting Observed Meters', op.activeReportingMeters ?? 0, 'meters', `Observed meters reporting on latest available date (${op.reportingDate || 'N/A'})`],
    ['Observed Reporting Rate', `${op.activeReportingPercentage ?? 0}%`, '%', 'Share of the observed population reporting on the latest available date'],
  ];
  if (thresholds.LOW_BATTERY_V != null) {
    metrics.push([`Low Battery (< ${thresholds.LOW_BATTERY_V}V)`, op.lowBatteryCount ?? 0, 'meters', `Latest battery voltage below ${thresholds.LOW_BATTERY_V} V`]);
  }
  if (thresholds.LOW_ACCOUNT_BALANCE_INR != null) {
    metrics.push([`Low Account Balance (< Rs ${thresholds.LOW_ACCOUNT_BALANCE_INR})`, op.lowBalanceCount ?? 0, 'meters', `Latest account balance below Rs ${thresholds.LOW_ACCOUNT_BALANCE_INR}`]);
  }
  if (thresholds.E_BALANCE_ACTIVE_INR != null) {
    metrics.push([`Active E-Balance (< Rs ${thresholds.E_BALANCE_ACTIVE_INR})`, op.eBalanceCount ?? 0, 'meters', `Latest E-Balance below Rs ${thresholds.E_BALANCE_ACTIVE_INR}`]);
  }
  metrics.push(
    ['SOV Stuck Meters', op.sovStuckCount ?? 0, 'meters', 'Latest valve status is SOV Stuck'],
    ['SOV Status Unrecognized', op.sovUnknownCount ?? 0, 'meters', 'Latest SOV status outside the verified set of states'],
    ['Unmeasured Signal Meters', op.unmeasuredSignalCount ?? 0, 'meters', 'Latest RSSI raw reading is the zero placeholder (no measurement recorded)'],
    ['Tamper-Affected Meters', op.tamperAlertMetersCount ?? 0, 'meters', 'Distinct meters with a non-zero tamper counter on at least one record in the observed period'],
    ['Tamper Indicator Rows', op.tamperIndicatorRowCount ?? 0, 'rows', 'Records carrying a non-zero tamper indicator. Counter semantics unresolved; not a verified event count.'],
  );
  return metrics;
}

/** The operational detail sheet: every operational metric with its definition. */
function buildOperationalDetailSheet(op) {
  const rows = [headerRow(['Metric', 'Value', 'Unit', 'Detail'])];
  for (const [title, value, unit, detail] of operationalDetailRows(op)) {
    rows.push([textCell(title), valueCell(value), textCell(unit), textCell(detail, { wrap: true })]);
  }
  return {
    sheet: 'Operational Detail',
    showGridLines: false,
    columns: [{ width: 39 }, { width: 23 }, { width: 18 }, { width: 100 }],
    data: rows,
  };
}

/**
 * Builds the styled analytics workbook.
 *
 * @param {object} reportData The report envelope produced by the report service.
 * @param {object} presentation The presentation block (KPIs, sections, notes).
 */
export function buildStyledAnalyticsWorkbook(reportData, presentation) {
  const report = reportData.report || {};
  const dataset = report.dataset || {};
  const op = report.operationalSummary;

  const dashboard = [];
  dashboard.push(emptyRow());
  dashboard.push(bandRow('Smart Meter Analytics Platform  /  Analytical Dashboard', { fontSize: 14 }));
  dashboard.push(proseRow(
    `Dataset: ${dataset.originalName || 'N/A'}   •   Sheet: ${report.sheetName || 'N/A'}   •   Rows: ${dataset.rowCount ?? 0}   •   Columns: ${dataset.columnCount ?? 0}`,
    { fontStyle: undefined },
  ));
  dashboard.push(proseRow(
    `Period: ${report.dateRange || 'N/A'}   •   Quality score: ${report.qualityScore == null ? 'N/A' : `${report.qualityScore}%`}`,
    { fontStyle: undefined },
  ));
  dashboard.push(emptyRow());
  dashboard.push(bandRow('Report Information', { background: HEADER_FILL, color: NAVY, fontSize: 12 }));

  for (const row of kpiCardRows(presentation.kpis || [])) {
    dashboard.push(row);
  }

  if (presentation.statusNote) {
    dashboard.push(proseRow(presentation.statusNote, { color: '#B45309', fontStyle: undefined }));
  }
  if (presentation.takeaway) {
    dashboard.push(bandRow(op ? 'Key Operational Takeaway' : 'Key Takeaway', {
      background: '#E3F5F0',
      color: NAVY,
      fontSize: 12,
    }));
    dashboard.push(proseRow(presentation.takeaway, { color: NAVY, fontStyle: undefined }));
    dashboard.push(emptyRow());
    dashboard.push(emptyRow());
  }

  // Visual sections. Each section shows a readable preview; the full data lives
  // on the matching supporting sheet.
  for (const section of presentation.sections || []) {
    dashboard.push(bandRow(section.title || section.key));
    if (section.description) dashboard.push(proseRow(section.description, { fontStyle: undefined }));
    for (const item of section.visuals || []) {
      const definition = item.definition || {};
      dashboard.push(bandRow(`Visual: ${definition.title || 'Visual'}`, {
        background: HEADER_FILL,
        color: NAVY,
        fontSize: 11,
      }));
      if (definition.description) dashboard.push(proseRow(definition.description, { fontStyle: undefined }));
      dashboard.push(...visualTableRows(definition, item.result));
      dashboard.push(emptyRow());
    }
  }

  const sheets = [
    {
      sheet: 'Dashboard',
      orientation: 'landscape',
      showGridLines: false,
      zoomScale: 100,
      columns: dashboardColumns(),
      data: dashboard,
    },
  ];

  for (const section of presentation.sections || []) {
    const sheet = buildSupportingSheet(section, dataset, report);
    if (sheet) sheets.push(sheet);
  }

  if (op?.exceptions?.length) sheets.push(buildExceptionsSheet(op));
  if (op) sheets.push(buildOperationalDetailSheet(op));
  const notes = buildNotesSheet(presentation, report, op);
  if (notes) sheets.push(notes);

  return sheets;
}

function dashboardColumns() {
  const columns = [{ width: 3 }];
  for (let index = 0; index < DASHBOARD_COLUMNS; index += 1) columns.push({ width: 12 });
  columns.push({ width: 3 });
  return columns;
}

function buildSupportingSheet(section, dataset, report) {
  const visuals = section.visuals || [];
  if (!visuals.length) return null;

  const rows = [
    [textCell(section.title || section.key, { fontWeight: 'bold', fontSize: 14, textColor: NAVY })],
    [textCell(`Dataset: ${dataset.originalName || 'N/A'}`, { textColor: SLATE })],
    [textCell(`Sheet: ${report.sheetName || 'N/A'}`, { textColor: SLATE })],
    [],
  ];

  for (const item of visuals) {
    const definition = item.definition || {};
    rows.push([textCell(`Visual: ${definition.title || 'Visual'}`, { fontWeight: 'bold', textColor: NAVY })]);
    rows.push([
      textCell(`Type: ${definition.type || 'N/A'}`, { textColor: SLATE }),
      textCell(`Aggregation: ${definition.aggregation || 'N/A'}`, { textColor: SLATE }),
      textCell(`Field: ${definition.yField || definition.xField || 'N/A'}`, { textColor: SLATE }),
    ]);
    if (definition.description) rows.push([textCell(definition.description, { textColor: SLATE })]);

    const data = Array.isArray(item.result?.data) ? item.result.data : [];
    if (!data.length) {
      rows.push([textCell('No data returned', { textColor: SLATE })]);
    } else if (definition.type === 'table') {
      const columns = [...new Set(data.flatMap((entry) => Object.keys(entry ?? {})))];
      rows.push(headerRow(columns.slice(0, 12)));
      for (const entry of data.slice(0, MAX_EXPORT_ROWS)) {
        rows.push(columns.slice(0, 12).map((column) => valueCell(entry?.[column])));
      }
    } else if (definition.type === 'scatter') {
      rows.push(headerRow(['X', 'Y']));
      for (const point of data.slice(0, MAX_EXPORT_ROWS)) {
        rows.push([valueCell(point?.x), valueCell(point?.y)]);
      }
    } else if (definition.type === 'histogram') {
      rows.push(headerRow(['Bin', 'Value']));
      for (const bin of data.slice(0, MAX_EXPORT_ROWS)) {
        rows.push([valueCell(bin?.label ?? `${bin?.x} - ${bin?.end}`), valueCell(bin?.value)]);
      }
    } else {
      rows.push(headerRow(['Category', 'Value']));
      for (const row of data.slice(0, MAX_EXPORT_ROWS)) {
        const point = readablePoint(row);
        rows.push([valueCell(point.label), valueCell(point.value)]);
      }
    }
    rows.push([]);
    rows.push([]);
  }

  return {
    sheet: sanitizeSheetName(`${section.title || section.key} Data`),
    showGridLines: false,
    columns: [{ width: 34 }, ...Array.from({ length: 15 }, () => ({ width: 22 }))],
    data: rows,
  };
}

function buildExceptionsSheet(op) {
  const rows = [
    [textCell('Smart Meter Operational Exceptions & Attention Required', { fontWeight: 'bold', fontSize: 13, textColor: NAVY })],
    [textCell('Reporting Date'), textCell(op.reportingDate)],
    [textCell('Observed Meters'), numberCell(op.observedMeters)],
    [textCell('Meters Requiring Review'), numberCell(op.exceptionCount ?? op.exceptions.length)],
    [],
    headerRow([
      'Meter ID', 'Latest Date/Time', 'SOV Status', 'Battery Voltage (V)', 'RSSI (raw)',
      'Temp (degC)', 'Account Balance (Rs)', 'E-Balance (Rs)', 'Gas (m3)', 'Flagged Issues',
    ]),
  ];

  for (const row of op.exceptions) {
    rows.push([
      textCell(row.meterId),
      textCell(row.latestDateTime),
      textCell(row.sovStatus),
      numberCell(row.batteryVoltage),
      numberCell(row.rssi),
      numberCell(row.temperature),
      numberCell(row.accountBalance),
      numberCell(row.eBalance),
      numberCell(row.gasConsumption),
      textCell((row.flags || []).join('; ')),
    ]);
  }

  return {
    sheet: 'Exceptions',
    showGridLines: false,
    columns: [
      { width: 14 }, { width: 20 }, { width: 12 }, { width: 16 }, { width: 12 },
      { width: 12 }, { width: 18 }, { width: 16 }, { width: 12 }, { width: 60 },
    ],
    data: rows,
  };
}

/**
 * Source notes, reported issues and the field resolution published by the
 * canonical telemetry resolver. Unresolved and ambiguous mappings are shown as
 * they are; no mapping is invented here.
 */
function buildNotesSheet(presentation, report, op) {
  const notes = presentation.sourceNotes || [];
  const issues = presentation.issues || [];
  const resolution = op?.fieldResolution || report?.fieldResolution || null;

  if (!notes.length && !issues.length && !resolution) return null;

  const rows = [[textCell('Notes, Sources & Interpretation', { fontWeight: 'bold', fontSize: 13, textColor: NAVY })], []];

  for (const note of notes) {
    rows.push([textCell(note.title, { fontWeight: 'bold', textColor: NAVY })]);
    rows.push([textCell(note.text, { textColor: SLATE, wrap: true })]);
    rows.push([]);
  }

  if (issues.length) {
    rows.push([textCell('Reported Issues', { fontWeight: 'bold', textColor: NAVY })]);
    for (const issue of issues) {
      rows.push([textCell(issue.title, { fontWeight: 'bold' }), textCell(issue.message, { wrap: true })]);
    }
    rows.push([]);
  }

  if (resolution) {
    rows.push([textCell('Field Resolution', { fontWeight: 'bold', textColor: NAVY })]);
    rows.push([
      textCell('Source schema available'),
      textCell(resolution.schemaAvailable ? 'yes' : 'no'),
    ]);
    const unresolved = resolution.unresolved || [];
    const ambiguous = resolution.ambiguous || [];
    rows.push([textCell('Unresolved fields'), textCell(unresolved.length ? unresolved.map((entry) => entry.field).join(', ') : 'none')]);
    for (const entry of unresolved) {
      rows.push([textCell(`  ${entry.field}`, { textColor: SLATE }), textCell(entry.reason || '', { textColor: SLATE })]);
    }
    rows.push([textCell('Ambiguous fields'), textCell(ambiguous.length ? ambiguous.map((entry) => entry.field).join(', ') : 'none')]);
    for (const entry of ambiguous) {
      const candidates = (entry.candidates || []).map((candidate) => candidate.label || candidate.key).join(', ');
      rows.push([textCell(`  ${entry.field}`, { textColor: SLATE }), textCell(candidates, { textColor: SLATE })]);
    }
    if (!resolution.schemaAvailable) {
      rows.push([textCell('  Note', { textColor: SLATE }), textCell('No source schema was available, so the documented canonical column names were used.', { textColor: SLATE })]);
    }
    rows.push([]);
  }

  return {
    sheet: 'Notes & Issues',
    showGridLines: false,
    columns: [{ width: 40 }, { width: 90 }],
    data: rows,
  };
}

export function sanitizeSheetName(name) {
  const base = String(name || 'Sheet')
    .replace(/[\\/?*:[\]]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31)
    .replace(/[\\/?*:[\]]/g, '-');
  return base || 'Sheet';
}

/**
 * A readable one line description of a figure, used where a table cannot be
 * embedded. The value keeps its display precision.
 */
export function describeFigure(value) {
  if (!isFiniteNumber(value)) return String(value ?? '');
  return formatNumberForDisplay(value);
}
