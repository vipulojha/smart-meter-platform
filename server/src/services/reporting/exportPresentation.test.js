// @vitest-environment node
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, describe, expect, test } from 'vitest';
import { buildExportPresentation } from './exportPresentation.js';
import { createReportPdf } from './reportPdfService.js';
import { createReportCsv, createReportXlsx } from './reportExportService.js';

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

function pdfContent(buffer) {
  const streams = [];
  for (const match of buffer.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try { streams.push(zlib.inflateSync(Buffer.from(match[1], 'latin1')).toString()); } catch { /* font streams */ }
  }
  return { streams, text: streams.flatMap((stream) => [...stream.matchAll(/<([0-9a-f]+)>/gi)].map((m) => Buffer.from(m[1], 'hex').toString())).join('').replace(/\s+/g, '') };
}

let tempDir;
afterAll(async () => { if (tempDir) await fs.rm(tempDir, { recursive: true, force: true }); });

async function inspectWorkbook(buffer) {
  tempDir ||= await fs.mkdtemp(path.join(os.tmpdir(), 'export-presentation-test-'));
  const filename = path.join(tempDir, `${Date.now()}-${Math.random()}.xlsx`);
  await fs.writeFile(filename, buffer);
  const script = `import json,sys,openpyxl
from zipfile import ZipFile
from xml.etree import ElementTree as ET
with ZipFile(sys.argv[1]) as z:
    lines=[ln for name in z.namelist() if name.startswith('xl/charts/chart') and name.endswith('.xml') for ln in ET.fromstring(z.read(name)).findall('.//{http://schemas.openxmlformats.org/drawingml/2006/main}ln')]
    assert all(sum(c.tag.split('}')[-1] in ('noFill','solidFill','gradFill','pattFill') for c in ln)<=1 for ln in lines), 'Conflicting exclusive drawing fills'
w=openpyxl.load_workbook(sys.argv[1]); s=w['Dashboard']
print(json.dumps({'sheets':w.sheetnames,'cells':[{'row':c.row,'col':c.column,'value':c.value,'type':c.data_type,'format':c.number_format} for row in s for c in row if c.value is not None],'anchors':[(c.anchor._from.col,c.anchor._from.row) for c in s._charts],'series':[len(c.series) for c in s._charts],'widths':[v.width for k,v in s.column_dimensions.items()],'landscape':s.page_setup.orientation,'printArea':str(s.print_area),'gridlines':s.sheet_view.showGridLines,'formulas':[c.coordinate for sh in w for row in sh for c in row if c.data_type=='f']}))`;
  let output;
  for (const cmd of ['py', 'python', 'python3']) {
    try { output = execFileSync(cmd, ['-c', script, filename], { encoding: 'utf8', timeout: 15000 }); break; } catch { /* next interpreter */ }
  }
  if (!output) throw new Error('Python/openpyxl workbook inspection unavailable');
  return JSON.parse(output);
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

describe('Real PDF and native XLSX structure', () => {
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

  test('native workbook has horizontal numeric cards, chart grid, takeaways and print settings', async () => {
    const data = sales();
    data.report.takeaway = 'Verified example takeaway, supplied by the dashboard.';
    const wb = await inspectWorkbook(await createReportXlsx(data));
    const kpiCells = wb.cells.filter((c) => [26402, 151.027, 0.005724].includes(c.value));
    expect(new Set(kpiCells.map((c) => c.col)).size).toBe(3);
    expect(new Set(kpiCells.map((c) => c.row)).size).toBe(1);
    expect(kpiCells.every((c) => c.type === 'n')).toBe(true);
    expect(wb.cells.some((c) => String(c.value).includes('Verified example takeaway'))).toBe(true);
    expect(wb.anchors.length).toBeGreaterThanOrEqual(3);
    expect(new Set(wb.anchors.map(([col]) => col)).size).toBeGreaterThan(1);
    expect(wb.landscape).toBe('landscape');
    expect(wb.printArea).toContain('M');
    expect(wb.gridlines).toBe(false);
    expect(wb.widths.every((w) => w > 0 && w < 40)).toBe(true);
    expect(wb.formulas).toEqual([]);
  });

  test('keeps grouped trends as separate Excel series and skips malformed charts honestly', async () => {
    const data = report([
      visual('trend', 'line', 'Grouped trend', [{ x: 'Day 1', value: 10, legend: 'A' }, { x: 'Day 1', value: 20, legend: 'B' }, { x: 'Day 2', value: 30, legend: 'A' }]),
      visual('scatter', 'scatter', 'Relationship', [{ x: 1, y: 2 }, { x: 3, y: 4 }]),
      visual('bad', 'bar', 'Broken visual', [null]),
      visual('empty', 'bar', 'Empty visual', []),
      visual('detail', 'table', '=UNTRUSTED()', [{ Label: '=2+2', Value: 10 }]),
    ]);
    const wb = await inspectWorkbook(await createReportXlsx(data));
    expect(wb.series).toContain(2);
    expect(wb.formulas).toEqual([]);
    expect(wb.cells.some((c) => String(c.value).includes('Broken visual'))).toBe(true);
    expect(pdfContent(await createReportPdf(data)).text).toContain('Exportissues');
    expect(createReportCsv(sales()).toString()).toContain('Section,Visualization,Visualization Type');
  });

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
    const wb = await inspectWorkbook(await createReportXlsx(data));
    expect(wb.sheets[0]).toBe('Dashboard');
    expect(pdf.text).not.toMatch(/HES|SOV|RSSI|ObservedMeters|LowBattery|InstalledFleet/);
    expect(JSON.stringify(wb.cells)).not.toMatch(/HES|SOV|RSSI|Observed Meters|Low Battery|Installed Fleet/);
    expect(buildExportPresentation(data.report).sections.every((s) => s.visuals.length > 0)).toBe(true);
  }, 30000);
});
