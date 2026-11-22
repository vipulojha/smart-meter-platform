// @vitest-environment node
/**
 * Synthetic export verification.
 *
 * Every dataset used here is synthetic. No customer workbook, customer
 * identifier, customer name or real telemetry value appears in this file, in
 * the fixtures it loads, or in the artefacts it produces.
 *
 * The suite checks that the PDF, the workbook and the CSV describe the same
 * figures, and that a workbook cell holds the underlying value rather than the
 * formatted string Excel would display.
 */
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import Papa from 'papaparse';
import ExcelJS from 'exceljs';
import { createApp } from '../../app.js';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';
import { generateReport } from './reportGenerationService.js';
import { createReportCsv, createReportXlsx, createSummaryCsv } from './reportExportService.js';
import { createReportPdf } from './reportPdfService.js';
import {
  formatNumberForDisplay,
  xlsxNumberFormat,
} from './numberFormatPolicy.js';
import { pdfContent } from '../../test/pdfReader.js';
import { worksheetXml } from '../../test/zipReader.js';
import {
  createEmptyWorkbookBuffer,
  createSyntheticEdgeCaseTelemetryBuffer,
  createSyntheticIncompleteTelemetryBuffer,
  createSyntheticSgmTelemetryBuffer,
} from '../../test/fixtureFactory.js';

const env = {
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'synthetic-verification-suite-jwt-secret-key-123456',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 500 },
    upload: { windowMs: 60_000, max: 500 },
    report: { windowMs: 60_000, max: 500 },
    recommendation: { windowMs: 60_000, max: 500 },
    analytics: { windowMs: 60_000, max: 500 },
  },
};

const PASSWORD = 'synthetic-verification-Passw0rd-2026';
const uploadedFiles = new Set();
let app;
let token;
let user;

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
  user = await User.create({
    name: 'Synthetic Verifier',
    email: 'synthetic-verifier@example.test',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ANALYST',
    status: 'ACTIVE',
  });
  const login = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
  token = login.body.token;
});

afterAll(async () => {
  for (const file of uploadedFiles) await fs.rm(file, { force: true }).catch(() => {});
  await disconnectDatabase();
});

async function upload(buffer, filename, contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
  const response = await request(app)
    .post('/api/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', buffer, { filename, contentType });
  if (response.body?.data?.storagePath) uploadedFiles.add(response.body.data.storagePath);
  return response;
}

async function analyticsReport(uploadId, extra = {}) {
  return generateReport({
    reportTypeId: 'analytics',
    uploadId,
    userId: user._id.toString(),
    role: user.role,
    viewMode: 'curated',
    ...extra,
  });
}

/** Every numeric cell in every sheet of a workbook. */
async function workbookCells(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const cells = [];
  for (const sheet of workbook.worksheets) {
    sheet.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        cells.push({ sheet: sheet.name, row: cell.row, col: cell.col, value: cell.value, type: cell.type, format: cell.numFmt ?? null });
      });
    });
  }
  return { sheets: workbook.worksheets.map((sheet) => sheet.name), cells };
}

/** Every numeric field of a CSV, parsed back to a number. */
function csvNumbers(buffer) {
  const parsed = Papa.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''), { skipEmptyLines: false });
  const numbers = [];
  for (const row of parsed.data) {
    for (const field of row) {
      if (typeof field !== 'string') continue;
      const trimmed = field.trim();
      if (trimmed === '' || !/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(trimmed)) continue;
      const value = Number(trimmed);
      if (Number.isFinite(value)) numbers.push(value);
    }
  }
  return numbers;
}

describe('synthetic export verification', () => {
  describe('SGM telemetry dataset', () => {
    let uploadId;
    let report;
    let pdf;
    let xlsx;
    let csv;

    beforeAll(async () => {
      const response = await upload(await createSyntheticSgmTelemetryBuffer(), 'synthetic-sgm-telemetry.xlsx');
      expect(response.status).toBe(201);
      uploadId = response.body.data.id;
      // The metadata call profiles the dataset, exactly as the web client does.
      await request(app).get(`/api/analytics/${uploadId}/metadata`).set('Authorization', `Bearer ${token}`);
      report = await analyticsReport(uploadId);
      pdf = await createReportPdf(report);
      xlsx = await createReportXlsx(report, { nativeCharts: false });
      csv = createReportCsv(report);
    });

    it('resolves every telemetry field without guessing', () => {
      const resolution = report.report.operationalSummary.fieldResolution;
      expect(resolution.schemaAvailable).toBe(true);
      expect(resolution.unresolved).toEqual([]);
      expect(resolution.ambiguous).toEqual([]);
    });

    it('publishes the same KPI figures in the PDF, the workbook and the CSV', async () => {
      const kpis = report.report.presentation.kpis.filter((kpi) => typeof kpi.value === 'number' && Number.isFinite(kpi.value));
      expect(kpis.length).toBeGreaterThan(5);

      const pdfText = pdfContent(pdf).text;
      const workbook = await workbookCells(xlsx);
      const csvNumbersFound = csvNumbers(csv);

      for (const kpi of kpis) {
        const display = formatNumberForDisplay(kpi.value);
        expect(pdfText, `PDF should show ${kpi.title} as ${display}`).toContain(display);

        const cell = workbook.cells.find((entry) => entry.type === ExcelJS.ValueType.Number && entry.value === kpi.value);
        expect(cell, `workbook should hold the value of ${kpi.title}`).toBeDefined();
        expect(cell.format).toBe(xlsxNumberFormat(kpi.value));

        expect(csvNumbersFound, `CSV should carry the value of ${kpi.title}`).toContain(kpi.value);
      }
    });

    it('keeps the underlying workbook value exact rather than the displayed string', async () => {
      const workbook = await workbookCells(xlsx);
      const small = workbook.cells.find((entry) => entry.type === ExcelJS.ValueType.Number && entry.value === 0.005724);
      expect(small).toBeDefined();
      expect(small.format).toBe('#,##0.######');
      // The displayed value keeps five decimals; the stored value is exact.
      expect(formatNumberForDisplay(small.value)).toBe('0.005724');
      expect(small.value).not.toBe('0.005724');
    });

    it('publishes the operational detail and the exception rows', async () => {
      const workbook = await workbookCells(xlsx);
      expect(workbook.sheets).toContain('Operational Detail');
      expect(workbook.sheets).toContain('Exceptions');

      const summary = report.report.operationalSummary;
      const detailValues = workbook.cells
        .filter((entry) => entry.sheet === 'Operational Detail' && entry.type === ExcelJS.ValueType.Number)
        .map((entry) => entry.value);
      expect(detailValues).toContain(summary.observedMeters);
      expect(detailValues).toContain(summary.tamperAlertMetersCount);

      const exceptionRows = workbook.cells.filter((entry) => entry.sheet === 'Exceptions' && entry.type === ExcelJS.ValueType.String);
      const flaggedMeters = summary.exceptions.map((entry) => entry.meterId);
      for (const meterId of flaggedMeters) {
        expect(exceptionRows.some((entry) => entry.value === meterId)).toBe(true);
      }
    });

    it('agrees on the tamper scope between the KPI and the exception population', () => {
      const summary = report.report.operationalSummary;
      // Derived from the fixture: SYN-003, SYN-004 and SYN-005 each carry a
      // non-zero tamper counter on some record.
      expect(summary.tamperAlertMetersCount).toBe(3);
      expect(summary.tamperIndicatorRowCount).toBe(6);

      const flagged = summary.exceptions.filter((entry) => entry.flags.some((flag) => /Tamper Indicator/.test(flag)));
      expect(flagged.length).toBeGreaterThan(0);
      expect(flagged.length).toBeLessThanOrEqual(summary.tamperAlertMetersCount);
      for (const entry of flagged) {
        expect(['SYN-003', 'SYN-004', 'SYN-005']).toContain(entry.meterId);
      }
    });

    it('publishes the field resolution metadata in the workbook', () => {
      const { entries } = worksheetXml(xlsx);
      const noteXml = [...entries.entries()]
        .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name) || name === 'xl/sharedStrings.xml')
        .map(([, entry]) => entry.read())
        .join('\n');
      expect(noteXml).toContain('Field Resolution');
      expect(noteXml).toContain('Unresolved fields');
    });

    it('never writes a spreadsheet expression or a serialized object', () => {
      const { entries } = worksheetXml(xlsx);
      const xml = [...entries.entries()]
        .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
        .map(([, entry]) => entry.read())
        .join('\n');
      expect(xml).not.toMatch(/<f[ >]/);
      expect(xml).not.toContain('{&quot;');
      expect(csv.toString('utf8')).not.toContain('{"');
    });
  });

  describe('dashboard summary', () => {
    let uploadId;
    let report;

    beforeAll(async () => {
      const response = await upload(await createSyntheticSgmTelemetryBuffer(), 'synthetic-dashboard-summary.xlsx');
      expect(response.status).toBe(201);
      uploadId = response.body.data.id;
      await request(app).get(`/api/analytics/${uploadId}/metadata`).set('Authorization', `Bearer ${token}`);
      report = await generateReport({
        reportTypeId: 'dashboard',
        uploadId,
        userId: user._id.toString(),
        role: user.role,
      });
    });

    it('publishes the same figures in the narrative, the CSV and the workbook', async () => {
      const { kpis, narrative, population } = report.report;
      const csv = createSummaryCsv(report).toString();
      const workbook = await workbookCells(await createReportXlsx(report, { nativeCharts: false }));

      expect(narrative).toContain(String(kpis.totalDatasets));
      expect(narrative).toContain(population.scope.label);
      expect(narrative).toContain(population.window.label);
      expect(csv).toContain('Total Datasets');
      expect(csv).toContain('Population:');
      expect(csv).toContain(String(kpis.totalDatasets));

      const metricValues = workbook.cells
        .filter((entry) => entry.sheet === 'Dashboard' && entry.type === ExcelJS.ValueType.Number)
        .map((entry) => entry.value);
      expect(metricValues).toContain(kpis.totalDatasets);
      expect(metricValues).toContain(kpis.parsedDatasets);
    });
  });

  describe('unresolved and ambiguous telemetry fields', () => {
    it('reports an unresolved field instead of binding the wrong column', async () => {
      const response = await upload(await createSyntheticIncompleteTelemetryBuffer(), 'synthetic-incomplete-telemetry.xlsx');
      expect(response.status).toBe(201);
      const uploadId = response.body.data.id;
      await request(app).get(`/api/analytics/${uploadId}/metadata`).set('Authorization', `Bearer ${token}`);
      const report = await analyticsReport(uploadId);

      const resolution = report.report.operationalSummary.fieldResolution;
      const unresolved = resolution.unresolved.map((entry) => entry.field);
      expect(resolution.ambiguous).toEqual([]);
      expect(unresolved).toContain('rssi');
      expect(unresolved).toContain('temperature');
      expect(unresolved).toContain('eBalance');
      expect(new Set(unresolved).size).toBe(unresolved.length);

      const xlsx = await createReportXlsx(report, { nativeCharts: false });
      const { entries } = worksheetXml(xlsx);
      const noteXml = [...entries.entries()]
        .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name) || name === 'xl/sharedStrings.xml')
        .map(([, entry]) => entry.read())
        .join('\n');
      expect(noteXml).toContain('Unresolved fields');
      expect(noteXml).toContain('rssi');
    });

    it('reports an ambiguous column instead of guessing which one carries the counter', async () => {
      const response = await upload(await createSyntheticEdgeCaseTelemetryBuffer(), 'synthetic-ambiguous-telemetry.xlsx');
      expect(response.status).toBe(201);
      const uploadId = response.body.data.id;
      await request(app).get(`/api/analytics/${uploadId}/metadata`).set('Authorization', `Bearer ${token}`);
      const report = await analyticsReport(uploadId);

      const resolution = report.report.operationalSummary.fieldResolution;
      expect(resolution.unresolved).toEqual([]);
      expect(resolution.ambiguous).toHaveLength(1);
      expect(resolution.ambiguous[0].field).toBe('magnetTamper');
      expect(resolution.ambiguous[0].candidates.map((candidate) => candidate.key)).toEqual(['magnet_tamper', 'magnet_tamper_2']);

      // An ambiguous counter is excluded rather than counted from one of the
      // candidate columns.
      expect(report.report.operationalSummary.tamperAlertMetersCount).toBe(0);
    });

    it('keeps a large and a very small measurement intact', async () => {
      const response = await upload(await createSyntheticEdgeCaseTelemetryBuffer(), 'synthetic-edge-values.xlsx');
      expect(response.status).toBe(201);
      const uploadId = response.body.data.id;
      await request(app).get(`/api/analytics/${uploadId}/metadata`).set('Authorization', `Bearer ${token}`);
      const report = await analyticsReport(uploadId);

      const xlsx = await createReportXlsx(report, { nativeCharts: false });
      const workbook = await workbookCells(xlsx);

      const large = workbook.cells.find((entry) => entry.type === ExcelJS.ValueType.Number && entry.value === 1234567890123.45);
      expect(large).toBeDefined();
      expect(large.format).toBe('#,##0.##');
      expect(formatNumberForDisplay(large.value)).toBe('1,234,567,890,123.45');

      const verySmall = workbook.cells.find((entry) => entry.type === ExcelJS.ValueType.Number && entry.value === 0.000000001);
      expect(verySmall).toBeDefined();
      expect(verySmall.format).toBe('0.000E+00');
      // A non-zero measurement is never displayed as zero.
      expect(formatNumberForDisplay(verySmall.value)).not.toBe('0');
      expect(formatNumberForDisplay(verySmall.value)).toBe('1.000E-09');
    });
  });

  describe('dataset shapes', () => {
    it('reports an empty dataset as unprofilable instead of exporting invented figures', async () => {
      const response = await upload(await createEmptyWorkbookBuffer(), 'synthetic-empty-telemetry.xlsx');
      // The file is stored, but it carries no data rows.
      expect(response.status).toBe(201);

      const meta = await request(app)
        .get(`/api/analytics/${response.body.data.id}/metadata`)
        .set('Authorization', `Bearer ${token}`);
      expect(meta.status).toBeGreaterThanOrEqual(400);
      expect(meta.body?.error?.code).toBe('VALIDATION_ERROR');
      expect(meta.body?.error?.message).toMatch(/does not contain any tabular sheet/i);
    });

    it('exports a dashboard summary that lists an empty dataset as failed', async () => {
      const response = await upload(await createEmptyWorkbookBuffer(), 'synthetic-empty-dashboard.xlsx');
      expect(response.status).toBe(201);

      const report = await generateReport({
        reportTypeId: 'dashboard',
        uploadId: response.body.data.id,
        userId: user._id.toString(),
        role: user.role,
      });

      const entry = report.report.recentDatasets.find((row) => row.originalName === 'synthetic-empty-dashboard.xlsx');
      expect(entry).toBeDefined();
      // The file was stored but never produced a profile, so it is reported as
      // unavailable rather than failed or counted as zero.
      expect(entry.status).toBe('UNAVAILABLE');
      expect(entry.statusReason).toMatch(/no stored profile/i);
      // A dataset that could not be profiled contributes no measurement.
      expect(entry.rowCount).toBeNull();
      const window = report.report.population.window;
      // Every dataset in the window is either profiled or accounted for as not
      // profiled; nothing is silently dropped.
      expect(window.processed + window.notProfiled).toBe(window.size);
      expect(window.notProfiled).toBeGreaterThanOrEqual(1);
      expect(report.report.warnings.length).toBeGreaterThanOrEqual(1);

      // The export carries the same conclusion.
      const csv = createSummaryCsv(report).toString();
      expect(csv).toContain('Datasets Not Profiled');
      const workbook = await workbookCells(await createReportXlsx(report, { nativeCharts: false }));
      expect(workbook.cells.some((cell) => cell.value === 'UNAVAILABLE')).toBe(true);
    });

    it('exports a one-column dataset without domain wording', async () => {
      const response = await upload(Buffer.from('day\n2026-01-01\n2026-01-02\n', 'utf8'), 'synthetic-one-column.csv', 'text/csv');
      expect(response.status).toBe(201);
      const uploadId = response.body.data.id;
      await request(app).get(`/api/analytics/${uploadId}/metadata`).set('Authorization', `Bearer ${token}`);
      const report = await analyticsReport(uploadId);

      const pdf = await createReportPdf(report);
      const xlsx = await createReportXlsx(report, { nativeCharts: false });
      const csv = createReportCsv(report);

      expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
      expect(xlsx.subarray(0, 2).toString()).toBe('PK');
      expect(csv.toString('utf8')).toContain('Section,Visualization,Visualization Type');
      expect(JSON.stringify(report.report.presentation)).not.toMatch(/HES|SOV|RSSI|Observed Meters|Low Battery|Installed Fleet/);
    });
  });
});
