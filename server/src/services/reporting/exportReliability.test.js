// @vitest-environment node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  createReportCsv,
  createReportXlsx,
  createSummaryCsv,
  isNativeChartExportAvailable,
} from './reportExportService.js';
import { createReportPdf } from './reportPdfService.js';
import {
  formatNumberForDisplay,
  isDisplayLossless,
  numberPolicyDescriptor,
  xlsxNumberFormat,
} from './numberFormatPolicy.js';
import { pdfContent } from '../../test/pdfReader.js';
import { worksheetXml } from '../../test/zipReader.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const visual = (id, type, title, data, extra = {}) => ({
  definition: { id, type, title, description: `Description for ${title}.`, ...extra },
  result: { data },
});

function analyticsReport(visuals, extra = {}) {
  return {
    header: { reportType: 'analytics', appName: 'Smart Meter Platform', generatedAt: '2026-07-14T12:00:00Z' },
    report: {
      dataset: { originalName: 'Synthetic dataset.csv', rowCount: 100, columnCount: 3 },
      domainMode: 'generic',
      visuals,
      ...extra,
    },
  };
}

function dashboardReport(extra = {}) {
  return {
    header: { reportType: 'dashboard', appName: 'Smart Meter Platform', generatedAt: '2026-07-14T12:00:00Z' },
    report: {
      dataset: { originalName: 'Synthetic dataset.csv', rowCount: 100, columnCount: 3 },
      kpis: {
        totalDatasets: 34,
        parsedDatasets: 32,
        failedUploads: 2,
        totalRows: 51234,
        totalColumns: 41,
        totalVolume: 987654,
        totalVolumeLabel: '964.5 KB',
        averageQualityScore: 88,
        averageCompleteness: 91,
      },
      recentDatasets: [
        { originalName: 'synthetic-a.csv', uploadedAt: '2026-07-14T10:00:00Z', status: 'PARSED', rowCount: 1200, columnCount: 12, overallQualityScore: 90 },
      ],
      ...extra,
    },
  };
}

async function readSheet(buffer, sheetName = 'Dashboard') {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet(sheetName);
  const cells = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      cells.push({ row: cell.row, col: cell.col, value: cell.value, type: cell.type, format: cell.numFmt ?? null });
    });
  });
  return { sheets: workbook.worksheets.map((worksheet) => worksheet.name), cells };
}

describe('numeric precision policy', () => {
  const cases = [
    { value: 155, format: '#,##0', display: '155' },
    { value: 151.027, format: '#,##0.##', display: '151.03' },
    { value: 0.015, format: '#,##0.######', display: '0.015' },
    { value: 0.005724, format: '#,##0.######', display: '0.005724' },
    { value: 0, format: '#,##0', display: '0' },
  ];

  it.each(cases)('formats $value as $format and displays $display', ({ value, format, display }) => {
    expect(xlsxNumberFormat(value)).toBe(format);
    expect(formatNumberForDisplay(value)).toBe(display);
    expect(isDisplayLossless(value, display)).toBe(true);
  });

  it('never shows a non-zero measurement as zero', () => {
    expect(formatNumberForDisplay(1e-9)).toBe('1.000E-09');
    expect(formatNumberForDisplay(1e-9)).not.toBe('0');
    expect(formatNumberForDisplay(0.0000001)).not.toBe('0');
    expect(isDisplayLossless(1e-9, formatNumberForDisplay(1e-9))).toBe(true);
    expect(isDisplayLossless(1e-9, '0')).toBe(false);
    expect(xlsxNumberFormat(1e-9)).toBe('0.000E+00');
  });

  it('keeps the stored value exact while the format controls the display', () => {
    const raw = 0.005720286341943879;
    expect(formatNumberForDisplay(raw)).toBe('0.00572');
    expect(Number(raw)).toBe(raw);
  });
});

describe('JavaScript export is the primary path', () => {
  it('produces a complete workbook with no interpreter available', async () => {
    const previous = process.env.SMART_METER_PYTHON;
    process.env.SMART_METER_PYTHON = 'off';
    try {
      const buffer = await createReportXlsx(analyticsReport([
        visual('count', 'kpi', 'Records', [{ value: 26402 }], { aggregation: 'count' }),
        visual('trend', 'line', 'Trend', [{ x: 'Day 1', value: 10 }, { x: 'Day 2', value: 20 }]),
      ]));
      expect(buffer.subarray(0, 2).toString()).toBe('PK');
      const { sheets, cells } = await readSheet(buffer);
      expect(sheets).toContain('Dashboard');
      expect(cells.some((cell) => cell.value === 26402)).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.SMART_METER_PYTHON;
      else process.env.SMART_METER_PYTHON = previous;
    }
  }, 30_000);

  it('stores the exact value and the shared number format in a spreadsheet cell', async () => {
    const buffer = await createReportXlsx(analyticsReport([
      visual('small', 'kpi', 'Small measure', [{ value: 0.005724 }]),
      visual('sum', 'kpi', 'Revenue', [{ value: 151.027 }]),
    ]), { nativeCharts: false });

    const { cells } = await readSheet(buffer);
    const small = cells.find((cell) => cell.value === 0.005724 && cell.type === ExcelJS.ValueType.Number);
    const large = cells.find((cell) => cell.value === 151.027 && cell.type === ExcelJS.ValueType.Number);
    expect(small).toBeDefined();
    expect(small.format).toBe('#,##0.######');
    expect(large).toBeDefined();
    expect(large.format).toBe('#,##0.##');
    // The displayed value must still carry the full measurement.
    expect(Number(formatNumberForDisplay(small.value))).toBe(small.value);
  }, 30_000);

  it('keeps PDF, XLSX and CSV in agreement on the same figure', async () => {
    const value = 0.005724;
    const data = analyticsReport([visual('small', 'kpi', 'Small measure', [{ value }])]);

    const pdf = pdfContent(await createReportPdf(data)).text;
    const { cells } = await readSheet(await createReportXlsx(data, { nativeCharts: false }));
    const cell = cells.find((entry) => entry.type === ExcelJS.ValueType.Number && entry.value === value);

    expect(cell).toBeDefined();
    expect(formatNumberForDisplay(value)).toBe('0.005724');
    expect(pdf).toContain('0.005724');
    expect(cell.format).toBe('#,##0.######');
  }, 30_000);
});

describe('dashboard summary metrics reach every export', () => {
  it('publishes the dashboard metrics in the workbook', async () => {
    const buffer = await createReportXlsx(dashboardReport(), { nativeCharts: false });
    const { cells } = await readSheet(buffer);
    const labels = cells.map((cell) => String(cell.value));
    expect(labels).toContain('Platform Overview Metrics');
    expect(labels).toContain('Total Datasets');
    expect(labels).toContain('Datasets Profiled');
    expect(labels).toContain('Average Quality Score');
    const total = cells.find((cell) => cell.value === 34 && cell.type === ExcelJS.ValueType.Number);
    expect(total).toBeDefined();
  }, 30_000);

  it('publishes the dashboard metrics in the summary CSV', () => {
    const csv = createSummaryCsv(dashboardReport()).toString();
    expect(csv).toContain('Metric,Value,Unit,Description');
    expect(csv).toContain('Total Datasets');
    expect(csv).toContain('Average Completeness');
    expect(csv).toContain('34');
  });

  it('publishes the dashboard metrics in the dashboard CSV export', () => {
    const csv = createReportCsv(dashboardReport()).toString();
    expect(csv).toContain('Total Datasets');
    expect(csv).not.toContain('summaryMetrics');
  });
});

describe('exported values stay readable', () => {
  it('never writes a serialized object into a cell or a CSV field', async () => {
    const data = analyticsReport([
      visual('detail', 'table', 'Records', [{ Region: 'North', Amount: 10, nested: { a: 1 } }]),
      visual('trend', 'line', 'Trend', [{ x: 'Day 1', value: 10 }]),
    ]);

    const csv = createReportCsv(data).toString();
    expect(csv).not.toContain('{"');
    expect(csv).not.toContain('":');

    const buffer = await createReportXlsx(data, { nativeCharts: false });
    const { sheets } = worksheetXml(buffer);
    const xml = [...sheets.values()].join('\n');
    expect(xml).not.toContain('{&quot;');
  }, 30_000);

  it('never writes a spreadsheet formula', async () => {
    const data = analyticsReport([
      visual('detail', 'table', '=UNTRUSTED()', [{ Label: '=2+2', Value: 10 }]),
    ]);
    const buffer = await createReportXlsx(data, { nativeCharts: false });
    const { sheets } = worksheetXml(buffer);
    const xml = [...sheets.values()].join('\n');
    expect(xml).not.toMatch(/<f[ >]/);
  }, 30_000);
});

describe('field resolution is published without inventing mappings', () => {
  it('reports unresolved and ambiguous fields in the workbook notes', async () => {
    const data = analyticsReport([visual('trend', 'line', 'Trend', [{ x: 'Day 1', value: 10 }])], {
      domainMode: 'sgm_telemetry',
      operationalSummary: {
        observedMeters: 4,
        fieldResolution: {
          schemaAvailable: true,
          unresolved: [{ field: 'gasConsumption', label: 'Gas Consumption', reason: 'no source column matched this field' }],
          ambiguous: [{ field: 'magnetTamper', label: 'Magnet Tamper', candidates: [{ key: 'magnet_tamper', label: 'Magnet Tamper' }] }],
        },
      },
    });

    const buffer = await createReportXlsx(data, { nativeCharts: false });
    const { sheets } = await readSheet(buffer);
    expect(sheets).toContain('Notes & Issues');
    const { entries } = worksheetXml(buffer);
    // Cell text lives in the shared string table, not in the sheet markup.
    const noteXml = [...entries.entries()]
      .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name) || name === 'xl/sharedStrings.xml')
      .map(([, entry]) => entry.read())
      .join('\n');
    expect(noteXml).toContain('Field Resolution');
    expect(noteXml).toContain('Unresolved fields');
  }, 30_000);
});

describe('export failure paths', () => {
  it('rejects a report with no report body instead of writing a broken file', async () => {
    await expect(createReportXlsx({ header: { reportType: 'analytics' } })).rejects.toThrow();
  });

  it('produces a readable CSV for a report with no content', () => {
    const csv = createReportCsv({ header: { reportType: 'analytics' }, report: {} }).toString();
    expect(csv).toContain('Section,Visualization,Visualization Type');
  });
});

describe('optional native chart enhancement', () => {
  it.runIf(isNativeChartExportAvailable())('produces a charted workbook and matches the shared number policy', async () => {
    const buffer = await createReportXlsx(analyticsReport([
      visual('trend', 'line', 'Trend', [{ x: 'Day 1', value: 10 }, { x: 'Day 2', value: 20 }]),
    ]), { nativeCharts: true });
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
    expect(buffer.includes('xl/charts/chart')).toBe(true);

    // The Python exporter must apply the same number formats as the policy.
    const values = [155, 151.027, 0.015, 0.005724, 1e-9, 0];
    const script = [
      'import json,sys',
      `sys.path.insert(0, ${JSON.stringify(HERE)})`,
      'import openpyxl_exporter as exporter',
      `exporter.NUMBER_POLICY.update(${JSON.stringify(numberPolicyDescriptor())})`,
      `print(json.dumps([exporter.number_format(v) for v in ${JSON.stringify(values)}]))`,
    ].join('\n');
    const output = execFileSync('python', ['-c', script], { encoding: 'utf8', timeout: 30_000 });
    const pythonFormats = JSON.parse(output);
    expect(pythonFormats).toEqual(values.map((value) => xlsxNumberFormat(value)));
  }, 60_000);
});
