// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
import { buildExportPresentation } from './exportPresentation.js';
import { createReportPdf } from './reportPdfService.js';
import {
  createReportCsv,
  createReportXlsx,
  isNativeChartExportAvailable,
} from './reportExportService.js';
import { pdfContent } from '../../test/pdfReader.js';
import { worksheetXml } from '../../test/zipReader.js';

const visual = (id, type, title, data, extra = {}) => ({
  definition: { id, type, title, ...extra }, result: { data },
});
function report(visuals, extra = {}) {
  return { header: { reportType: 'analytics', appName: 'Smart Meter Platform', generatedAt: '2026-07-14T12:00:00Z' },
    report: { dataset: { originalName: 'Example dataset.csv', rowCount: 100, columnCount: 3 },
      domainMode: 'generic', visuals, ...extra } };
}
const sales = () => report([
  visual('count', 'kpi', 'Orders', [{ value: 26402 }], { aggregation: 'count' }),
  visual('sum', 'kpi', 'Revenue', [{ value: 151.027 }], { aggregation: 'sum' }),
  visual('small', 'kpi', 'Small measure', [{ value: 0.005724 }]),
  visual('trend', 'line', 'Revenue trend', [{ x: '2026-07-01', value: 10 }, { x: '2026-07-02', value: 20 }]),
  visual('region', 'bar', 'Revenue by region', [{ x: 'North', value: 10 }, { x: 'South', value: 20 }]),
  visual('product', 'column', 'Product performance', [{ x: 'Product A', value: 12 }, { x: 'Product B', value: 18 }]),
  visual('detail', 'table', 'Records', [{ Region: 'North', Amount: 10 }]),
], { dateRange: 'Jul 1 – Jul 2, 2026', hasTemporal: true });

/**
 * Reads a produced workbook back with a JavaScript reader, so the export
 * contract can be verified without an external interpreter.
 */
async function inspectWorkbook(buffer, sheetName = 'Dashboard') {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet(sheetName);
  const cells = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      cells.push({
        row: cell.row,
        col: cell.col,
        value: cell.value,
        type: cell.type,
        format: cell.numFmt ?? null,
        address: cell.address,
      });
    });
  });

  return {
    sheets: workbook.worksheets.map((worksheet) => worksheet.name),
    cells,
    widths: sheet.columns.map((column) => column.width),
    landscape: sheet.pageSetup?.orientation,
    gridlines: sheet.views?.[0]?.showGridLines,
    formulas: cells.filter((cell) => cell.type === ExcelJS.ValueType.Formula).map((cell) => cell.address),
  };
}

describe('Dashboard export presentation contract', () => {
  test('reuses web section labels and deterministic Curated/All selection', () => {
    const data = sales();
    data.report.visuals.push(...Array.from({ length: 12 }, (_, i) => visual(`extra-${i}`, 'bar', `Breakdown ${i}`, [{ x: 'A', value: i }], { xField: `category${i}` })));
    const all = buildExportPresentation(data.report);
    const curated = buildExportPresentation({ ...data.report, viewMode: 'curated' });
    expect(curated.sections.flatMap((s) => s.visuals).length).toBeLessThan(all.sections.flatMap((s) => s.visuals).length);
    expect(curated).toEqual(buildExportPresentation({ ...data.report, viewMode: 'curated' }));
    expect(curated.sections.map((s) => s.title)).toEqual(['Trends & Chronology', 'Categorical Breakdown', 'Detailed Records']);
    expect(JSON.stringify(curated)).not.toMatch(/fleet|SGM|RSSI|HES|battery|SOV/i);
    expect(curated.takeaway).toBeNull();
  });

  test('preserves published operational KPI values and takeaway without mixing source populations', () => {
    const takeaway = '144 of 155 observed meters (92.9%) reported telemetry on latest available date (2026-07-14).';
    const result = buildExportPresentation(report([], { domainMode: 'sgm_telemetry', operationalSummary: {
      observedMeters: 155, activeReportingMeters: 144, activeReportingPercentage: 92.9, reportingDate: '2026-07-14', lowBatteryCount: 47, lowBalanceCount: 18, eBalanceCount: 64, sovStuckCount: 2, tamperAlertMetersCount: 38,
      takeaways: { overview: takeaway }, thresholds: { LOW_BATTERY_V: 3.55 },
    }, hesSummary: { installedMeters: 500, fleet: { communicatingMeters: 400, latestDate: '2026-07-14', latestRowSource: 'HES' } } }).report);
    expect(result.kpis.map((k) => k.value)).toEqual([155, 144, 47, 18, 64, 2, 38]);
    expect(result.takeaway).toBe(takeaway);
    expect(result.kpis[2].description).toContain('3.55 V');
    expect(result.sourceNotes.some((s) => s.title === 'HES Fleet Communication')).toBe(true);
  });
});

describe('Real PDF and workbook structure', () => {
  test('PDF preserves colors, values, takeaway and neutral sections with no blank pages', async () => {
    const data = sales();
    data.report.takeaway = 'Verified example takeaway, supplied by the dashboard.';
    const pdf = await createReportPdf(data);
    const content = pdfContent(pdf);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(content.text).toContain('AnalyticalDashboard');
    expect(content.text).toContain('26,402');
    expect(content.text).toContain('0.005724');
    expect(content.text).toContain('Verifiedexampletakeaway');
    expect(content.text).toContain('CategoricalBreakdown');
    expect(content.text).not.toMatch(/ObservedMeters|HESFleet|dBm|InstalledFleet/);
    expect(content.streams.join('\n')).toMatch(/0\.\d+ 0\.\d+ 0\.\d+ (?:rg|RG|scn|SCN)/);
    const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || [];
    const contentPages = content.streams.filter((s) => /\bBT\b/.test(s));
    expect(contentPages).toHaveLength(pages.length);
    expect(contentPages.every((s) => (s.match(/\bBT\b/g) || []).length > 3)).toBe(true);
  });

  test('workbook has horizontal numeric cards, takeaways and print settings without Python', async () => {
    const data = sales();
    data.report.takeaway = 'Verified example takeaway, supplied by the dashboard.';
    const wb = await inspectWorkbook(await createReportXlsx(data, { nativeCharts: false }));

    const kpiCells = wb.cells.filter((c) => c.type === ExcelJS.ValueType.Number && [26402, 151.027, 0.005724].includes(c.value));
    expect(new Set(kpiCells.map((c) => c.col)).size).toBe(3);
    expect(new Set(kpiCells.map((c) => c.row)).size).toBe(1);
    expect(kpiCells.every((c) => c.type === ExcelJS.ValueType.Number)).toBe(true);
    expect(wb.cells.some((c) => String(c.value).includes('Verified example takeaway'))).toBe(true);
    expect(wb.landscape).toBe('landscape');
    // Gridlines are turned off in the sheet view. The reader above does not
    // report that attribute, so the produced XML is checked directly.
    const { sheets } = worksheetXml(await createReportXlsx(data, { nativeCharts: false }));
    expect([...sheets.values()].some((xml) => xml.includes('showGridLines="false"'))).toBe(true);
    expect(wb.widths.every((w) => w > 0 && w < 40)).toBe(true);
    expect(wb.formulas).toEqual([]);
  }, 30_000);

  test('skips malformed visuals honestly and never writes a spreadsheet expression', async () => {
    const data = report([
      visual('trend', 'line', 'Grouped trend', [{ x: 'Day 1', value: 10, legend: 'A' }, { x: 'Day 1', value: 20, legend: 'B' }, { x: 'Day 2', value: 30, legend: 'A' }]),
      visual('scatter', 'scatter', 'Relationship', [{ x: 1, y: 2 }, { x: 3, y: 4 }]),
      visual('bad', 'bar', 'Broken visual', [null]),
      visual('empty', 'bar', 'Empty visual', []),
      visual('detail', 'table', '=UNTRUSTED()', [{ Label: '=2+2', Value: 10 }]),
    ]);
    const wb = await inspectWorkbook(await createReportXlsx(data, { nativeCharts: false }));
    expect(wb.formulas).toEqual([]);
    expect(wb.cells.some((c) => String(c.value).includes('Broken visual'))).toBe(true);
    expect(pdfContent(await createReportPdf(data)).text).toContain('Exportissues');
    expect(createReportCsv(sales()).toString()).toContain('Section,Visualization,Visualization Type');
  }, 30_000);

  const cases = [
    ['sales-like', sales],
    ['date/numeric', () => report([visual('trend', 'line', 'Measure trend', [{ x: '2026-01-01', value: 2 }, { x: '2026-01-02', value: 5 }])], { hasTemporal: true })],
    ['categorical', () => report([visual('cats', 'column', 'Category counts', [{ x: 'Active', value: 2 }, { x: 'Pending', value: 3 }])])],
    ['small', () => report([visual('count', 'kpi', 'Records', [{ value: 2 }]), visual('table', 'table', 'Records', [{ Label: 'A' }, { Label: 'B' }])], { dataset: { originalName: 'small.csv', rowCount: 2, columnCount: 1 } })],
    ['no date', () => report([visual('distribution', 'histogram', 'Measure distribution', [{ label: '0–10', value: 3 }, { label: '10–20', value: 6 }])])],
    ['one-column', () => report([visual('count', 'kpi', 'Records', [{ value: 3 }]), visual('table', 'table', 'Values', [{ Value: 'alpha' }, { Value: 'beta' }, { Value: 'gamma' }])], { dataset: { originalName: 'one-column.csv', rowCount: 3, columnCount: 1 } })],
  ];
  test.each(cases)('%s produces valid generic exports without domain leakage', async (_, factory) => {
    const data = factory();
    const pdf = pdfContent(await createReportPdf(data));
    const wb = await inspectWorkbook(await createReportXlsx(data, { nativeCharts: false }));
    expect(wb.sheets[0]).toBe('Dashboard');
    expect(pdf.text).not.toMatch(/HES|SOV|RSSI|ObservedMeters|LowBattery|InstalledFleet/);
    expect(JSON.stringify(wb.cells)).not.toMatch(/HES|SOV|RSSI|Observed Meters|Low Battery|Installed Fleet/);
    expect(buildExportPresentation(data.report).sections.every((s) => s.visuals.length > 0)).toBe(true);
  }, 30_000);
});

describe('Optional native chart enhancement', () => {
  test('is unavailable without an interpreter and never blocks the export', async () => {
    const previous = process.env.SMART_METER_PYTHON;
    process.env.SMART_METER_PYTHON = 'off';
    try {
      expect(isNativeChartExportAvailable()).toBe(false);
      // Even when the enhancement is requested, the export still succeeds.
      const buffer = await createReportXlsx(sales(), { nativeCharts: true });
      const wb = await inspectWorkbook(buffer);
      expect(wb.sheets).toContain('Dashboard');
      expect(wb.cells.some((c) => c.value === 26402)).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.SMART_METER_PYTHON;
      else process.env.SMART_METER_PYTHON = previous;
    }
  }, 30_000);

  test.runIf(isNativeChartExportAvailable())('adds native charts when the enhancement is requested', async () => {
    const buffer = await createReportXlsx(sales(), { nativeCharts: true });
    // A zip container, so the workbook is a real file and not an error page.
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
    // Zip entry names are stored uncompressed, so the chart parts are visible.
    expect(buffer.includes('xl/charts/chart')).toBe(true);
  }, 60_000);
});
