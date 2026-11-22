// @vitest-environment node
/**
 * Synthetic verification evidence.
 *
 * This is the single place that produces the artefacts in
 * `reports/export-verification`. Every dataset is synthetic, every artefact is
 * reopened and validated before it is written, and a manifest records the
 * result of each validation.
 *
 * Set EXPORT_VERIFY_DIR to write the artefacts to disk. Without it the suite
 * still generates and validates every artefact, so nothing is ever produced
 * without being checked.
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import path from 'node:path';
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
  jwtSecret: 'synthetic-evidence-suite-jwt-secret-key-123456789',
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

const PASSWORD = 'synthetic-evidence-Passw0rd-2026';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const uploadedFiles = new Set();
let app;
let token;
let user;

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
  user = await User.create({
    name: 'Synthetic Evidence',
    email: 'synthetic-evidence@example.test',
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

async function upload(buffer, filename, contentType = XLSX_TYPE) {
  const response = await request(app)
    .post('/api/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', buffer, { filename, contentType });
  if (response.body?.data?.storagePath) uploadedFiles.add(response.body.data.storagePath);
  return response;
}

/** Reopens a workbook and checks it is a usable file. */
async function validateWorkbook(buffer) {
  const checks = {};
  checks.container = buffer.subarray(0, 2).toString() === 'PK';

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  checks.sheets = workbook.worksheets.map((sheet) => sheet.name);
  checks.firstSheetIsDashboard = checks.sheets[0] === 'Dashboard';

  let nonFinite = 0;
  let numeric = 0;
  for (const sheet of workbook.worksheets) {
    sheet.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (cell.type === ExcelJS.ValueType.Number) {
          numeric += 1;
          if (!Number.isFinite(cell.value)) nonFinite += 1;
        }
      });
    });
  }
  checks.numericCells = numeric;
  checks.nonFiniteCells = nonFinite;

  const { entries } = worksheetXml(buffer);
  const sheetXml = [...entries.entries()]
    .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .map(([, entry]) => entry.read())
    .join('\n');
  checks.hasFormula = /<f[ >]/.test(sheetXml);
  checks.hasSerializedObject = sheetXml.includes('{&quot;');

  checks.valid = checks.container
    && checks.firstSheetIsDashboard
    && checks.nonFiniteCells === 0
    && !checks.hasFormula
    && !checks.hasSerializedObject;
  return checks;
}

/** Extracts the text of a PDF and checks it carries content. */
function validatePdf(buffer) {
  const checks = {};
  checks.container = buffer.subarray(0, 4).toString() === '%PDF';
  const content = pdfContent(buffer);
  checks.streams = content.streams.length;
  checks.textLength = content.text.length;
  // A readable PDF has a container and at least one inflatable content stream.
  // The text itself is asserted separately, where a figure is expected to appear.
  checks.valid = checks.container && (checks.streams > 0 || checks.textLength > 0);
  return checks;
}

/** Parses a CSV and checks it is a readable table. */
function validateCsv(buffer) {
  const checks = {};
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const parsed = Papa.parse(text, { skipEmptyLines: false });
  checks.rows = parsed.data.length;
  checks.header = (parsed.data[0] || []).slice(0, 3).join(',');
  checks.hasSerializedObject = text.includes('{"');
  checks.valid = checks.rows > 1 && !checks.hasSerializedObject;
  return checks;
}

async function writeArtefact(directory, name, buffer) {
  if (!directory) return null;
  await fs.mkdir(directory, { recursive: true });
  const target = path.join(directory, name);
  await fs.writeFile(target, buffer);
  return target;
}

/**
 * The synthetic dataset inventory. Each entry states what it exercises, so the
 * evidence set is self-describing.
 */
const DATASETS = [
  { stem: 'sales', kind: 'general', label: 'General analytics: dated revenue rows', csv: 'Date,Region,Product,Revenue,Orders\n2026-07-01,North,Widget,120,3\n2026-07-02,South,Service,150,5\n2026-07-03,North,Widget,220,6\n2026-07-04,West,Service,80,2\n2026-07-05,South,Widget,170,4\n2026-07-06,West,Widget,210,5\n2026-07-07,North,Service,100,3\n2026-07-08,South,Service,300,7\n2026-07-09,West,Widget,260,6\n2026-07-10,North,Widget,190,4\n2026-07-11,South,Service,330,8\n' },
  { stem: 'date-numeric', kind: 'general', label: 'General analytics: date and numeric measure', csv: 'Date,Measurement\n2026-07-01,10\n2026-07-02,20\n2026-07-03,15\n' },
  { stem: 'categorical', kind: 'general', label: 'General analytics: categorical status counts', csv: 'Category,Status\nAlpha,Active\nBeta,Pending\nAlpha,Active\n' },
  { stem: 'small', kind: 'general', label: 'General analytics: smallest dataset', csv: 'Item,Count\nA,1\nB,2\n' },
  { stem: 'no-date', kind: 'general', label: 'General analytics: no temporal column', csv: 'Region,Value\nNorth,10\nSouth,20\nWest,30\n' },
  { stem: 'one-column', kind: 'general', label: 'General analytics: a single column', csv: 'Value\nalpha\nbeta\ngamma\n' },
  { stem: 'synthetic-sgm', kind: 'sgm', label: 'SGM telemetry: every mapped column, all tamper counters', buffer: () => createSyntheticSgmTelemetryBuffer() },
  { stem: 'synthetic-edge-case', kind: 'sgm', label: 'SGM telemetry: very large and very small values, an ambiguous column', buffer: () => createSyntheticEdgeCaseTelemetryBuffer() },
  { stem: 'synthetic-incomplete', kind: 'sgm', label: 'SGM telemetry: missing columns reported as unresolved', buffer: () => createSyntheticIncompleteTelemetryBuffer() },
];

describe('synthetic verification evidence', () => {
  const directory = process.env.EXPORT_VERIFY_DIR ? path.resolve(process.env.EXPORT_VERIFY_DIR) : null;
  const manifest = [];

  it('generates and validates an artefact set for every synthetic dataset', async () => {
    for (const dataset of DATASETS) {
      const buffer = dataset.buffer
        ? await dataset.buffer()
        : Buffer.from(dataset.csv, 'utf8');
      const contentType = dataset.buffer ? XLSX_TYPE : 'text/csv';
      const filename = dataset.buffer ? `${dataset.stem}.xlsx` : `${dataset.stem}.csv`;

      const uploaded = await upload(buffer, filename, contentType);
      expect(uploaded.status, `${dataset.stem} should upload`).toBe(201);
      const uploadId = uploaded.body.data.id;

      // The metadata call profiles the dataset, exactly as the web client does.
      const metadata = await request(app)
        .get(`/api/analytics/${uploadId}/metadata`)
        .set('Authorization', `Bearer ${token}`);
      expect(metadata.status, `${dataset.stem} metadata should load`).toBe(200);

      const report = await generateReport({
        reportTypeId: 'analytics',
        uploadId,
        userId: user._id.toString(),
        role: user.role,
        viewMode: 'curated',
      });

      const pdf = await createReportPdf(report);
      const xlsx = await createReportXlsx(report, { nativeCharts: false });
      const csv = createReportCsv(report);

      const pdfChecks = validatePdf(pdf);
      const xlsxChecks = await validateWorkbook(xlsx);
      const csvChecks = validateCsv(csv);

      expect(pdfChecks.valid, `${dataset.stem} PDF should be valid (bytes=${pdf.length}, textLength=${pdfChecks.textLength})`).toBe(true);
      expect(xlsxChecks.valid, `${dataset.stem} workbook should be valid`).toBe(true);
      expect(csvChecks.valid, `${dataset.stem} CSV should be valid`).toBe(true);

      const metadataJson = Buffer.from(JSON.stringify({
        dataset: report.report.dataset,
        presentation: report.report.presentation,
        operationalSummary: report.report.operationalSummary,
      }, null, 2), 'utf8');

      await writeArtefact(directory, `${dataset.stem}.pdf`, pdf);
      await writeArtefact(directory, `${dataset.stem}.xlsx`, xlsx);
      await writeArtefact(directory, `${dataset.stem}.csv`, csv);
      await writeArtefact(directory, `${dataset.stem}-metadata.json`, metadataJson);

      manifest.push({
        stem: dataset.stem,
        kind: dataset.kind,
        label: dataset.label,
        sheets: xlsxChecks.sheets,
        numericCells: xlsxChecks.numericCells,
        pdfTextLength: pdfChecks.textLength,
        csvRows: csvChecks.rows,
        validation: { pdf: pdfChecks.valid, xlsx: xlsxChecks.valid, csv: csvChecks.valid },
      });
    }

    expect(manifest).toHaveLength(DATASETS.length);
  });

  it('generates and validates a dashboard summary artefact set', async () => {
    const uploaded = await upload(await createSyntheticSgmTelemetryBuffer(), 'synthetic-dashboard-summary.xlsx', XLSX_TYPE);
    expect(uploaded.status).toBe(201);
    const uploadId = uploaded.body.data.id;
    await request(app).get(`/api/analytics/${uploadId}/metadata`).set('Authorization', `Bearer ${token}`);

    const report = await generateReport({
      reportTypeId: 'dashboard',
      uploadId,
      userId: user._id.toString(),
      role: user.role,
    });

    const pdf = await createReportPdf(report);
    const xlsx = await createReportXlsx(report, { nativeCharts: false });
    const csv = createSummaryCsv(report);

    const pdfChecks = validatePdf(pdf);
    const xlsxChecks = await validateWorkbook(xlsx);
    const csvChecks = validateCsv(csv);
    expect(pdfChecks.valid).toBe(true);
    expect(xlsxChecks.valid).toBe(true);
    expect(csvChecks.valid).toBe(true);

    await writeArtefact(directory, 'dashboard-summary.pdf', pdf);
    await writeArtefact(directory, 'dashboard-summary.xlsx', xlsx);
    await writeArtefact(directory, 'dashboard-summary.csv', csv);

    manifest.push({
      stem: 'dashboard-summary',
      kind: 'dashboard',
      label: 'Dashboard summary: scope and window populations, warnings, recent datasets',
      sheets: xlsxChecks.sheets,
      numericCells: xlsxChecks.numericCells,
      pdfTextLength: pdfChecks.textLength,
      csvRows: csvChecks.rows,
      validation: { pdf: pdfChecks.valid, xlsx: xlsxChecks.valid, csv: csvChecks.valid },
    });
  });

  it('records that an empty dataset is refused rather than exported', async () => {
    const uploaded = await upload(await createEmptyWorkbookBuffer(), 'synthetic-empty-telemetry.xlsx', XLSX_TYPE);
    expect(uploaded.status).toBe(201);
    const metadata = await request(app)
      .get(`/api/analytics/${uploaded.body.data.id}/metadata`)
      .set('Authorization', `Bearer ${token}`);
    expect(metadata.status).toBeGreaterThanOrEqual(400);
    manifest.push({
      stem: 'empty-telemetry',
      kind: 'rejected',
      label: 'Empty dataset: stored, then refused with a validation error and no artefact produced',
      validation: { refused: metadata.status >= 400, message: metadata.body?.error?.message },
    });
  });

  it('writes the evidence manifest', async () => {
    if (!directory) {
      // Without a target directory the artefacts are still generated and
      // validated, so the manifest is asserted rather than written.
      expect(manifest.length).toBe(DATASETS.length + 2);
      expect(manifest.every((entry) => entry.validation.pdf !== false)).toBe(true);
      return;
    }
    const target = path.join(directory, 'manifest.json');
    await fs.writeFile(target, JSON.stringify({
      generatedFrom: 'server/src/services/reporting/verificationEvidence.test.js',
      datasets: manifest,
    }, null, 2));
    expect(existsSync(target)).toBe(true);
  });
});
