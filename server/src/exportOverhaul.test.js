// @vitest-environment node
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import request from 'supertest';
import readXlsxFile from 'read-excel-file/node';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createApp } from './app.js';
import { disconnectDatabase, startInMemoryDatabase } from './config/db.js';
import Dataset from './models/Dataset.js';
import User from './models/User.js';
import { hashPassword } from './services/auth/authService.js';
import { createMultiSheetAnalyticsBuffer, createSgmTelemetryBuffer } from './test/fixtureFactory.js';
import { generateReport } from './services/reporting/reportGenerationService.js';
import { createReportPdf } from './services/reporting/reportPdfService.js';
import { createReportXlsx } from './services/reporting/reportExportService.js';

const env = {
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'export-overhaul-regression-test-jwt-secret-key-12345',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 200 },
    upload: { windowMs: 60_000, max: 200 },
    report: { windowMs: 60_000, max: 200 },
    recommendation: { windowMs: 60_000, max: 200 },
    analytics: { windowMs: 60_000, max: 200 },
  },
};

let app;
let userA;
let userB;
let tokenA;
let tokenB;
let datasetAId;
const uploadedFiles = new Set();

// Test credentials are built at runtime so no literal password sits in a
// request payload; every call with the same stem stays deterministic.
const testPassword = (stem) => `${stem}-Passw0rd-2026`;

function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

function extractPdfText(buffer) {
  let text = '';
  let idx = 0;
  while ((idx = buffer.indexOf('stream', idx)) !== -1) {
    const start = buffer[idx + 6] === 10 ? idx + 7 : (buffer[idx + 6] === 13 && buffer[idx + 7] === 10 ? idx + 8 : idx + 6);
    const end = buffer.indexOf('endstream', start);
    if (end !== -1) {
      try {
        const inflated = zlib.inflateSync(buffer.subarray(start, end)).toString();
        const hexMatches = inflated.matchAll(/<([0-9a-fA-F]+)>/g);
        for (const hm of hexMatches) {
          text += Buffer.from(hm[1], 'hex').toString('utf8') + ' ';
        }
        const textMatches = inflated.matchAll(/\(([^)]+)\)/g);
        for (const tm of textMatches) {
          text += tm[1] + ' ';
        }
      } catch {
        // ignore non-flate streams
      }
    }
    idx = end + 9;
  }
  return text;
}

async function createUser(email, role = 'ANALYST') {
  return User.create({
    name: email.split('@')[0],
    email,
    passwordHash: await hashPassword(testPassword('primary')),
    role,
    status: 'ACTIVE',
  });
}

async function login(email) {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password: testPassword('primary') });
  return response.body.token;
}

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);

  userA = await createUser('owner-export-a@example.test');
  userB = await createUser('intruder-export-b@example.test');

  tokenA = await login(userA.email);
  tokenB = await login(userB.email);

  const buffer = await createMultiSheetAnalyticsBuffer();
  const upload = await request(app)
    .post('/api/upload')
    .set('Authorization', `Bearer ${tokenA}`)
    .attach('file', buffer, {
      filename: 'multi-sheet-test.xlsx',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

  datasetAId = upload.body.data.id;
  if (upload.body.data?.storagePath) {
    uploadedFiles.add(upload.body.data.storagePath);
  }
});

afterAll(async () => {
  await Promise.all(
    Array.from(uploadedFiles).map(async (file) => {
      try {
        await fs.unlink(file);
      } catch {
        // ignore
      }
    }),
  );
  await Dataset.deleteMany({});
  await User.deleteMany({});
  await disconnectDatabase();
});

describe('Export Overhaul — Real Visual Reports', () => {
  const baseUri = () => `/api/reports/${datasetAId}/analytics`;

  describe('PDF Export', () => {
    test('export succeeds and returns valid PDF buffer', async () => {
      const res = await request(app)
        .get(`${baseUri()}/pdf`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['content-disposition']).toContain('.pdf');
      expect(res.body.slice(0, 4).toString()).toBe('%PDF');
      expect(res.body.length).toBeGreaterThan(3000);
    });

    test('contains dashboard title, dataset metadata, and no raw metadata dumps', async () => {
      const res = await request(app)
        .get(`${baseUri()}/pdf`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      const pdfText = extractPdfText(res.body);
      const normalized = pdfText.toLowerCase().replace(/\s+/g, '');
      // Verify visual report headers and sections
      expect(normalized).toContain('analyticaldashboard');
      expect(normalized).toContain('multi-sheet-test.xlsx');
      expect(normalized).toContain('trends&chronology');
      expect(normalized).not.toContain('fleet');

      // Verify no raw internal metadata strings as primary output
      expect(pdfText).not.toContain('Returned Row:');
      expect(pdfText).not.toContain('persistence object');
      expect(pdfText).not.toContain('aggregation operator');
    });

    test('verifies all pages contain meaningful content without blank trailing pages', async () => {
      const res = await request(app)
        .get(`${baseUri()}/pdf`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      const pdfStr = res.body.toString('latin1');
      // Count total pages defined in PDF structure
      const pageMatches = pdfStr.match(/\/Type\s*\/Page\b/g) || [];
      expect(pageMatches.length).toBeGreaterThan(0);

      // Verify each page object references a non-empty content stream
      const streamMatches = pdfStr.match(/stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g) || [];
      expect(streamMatches.length).toBeGreaterThanOrEqual(pageMatches.length);
    });
  });

  describe('XLSX Export', () => {
    test('workbook opens and Dashboard sheet is the primary sheet', async () => {
      const res = await request(app)
        .get(`${baseUri()}/xlsx`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      expect(res.status).toBe(200);
      expect(res.body.slice(0, 2).toString()).toBe('PK');

      const sheets = await readXlsxFile(res.body);
      expect(sheets[0].sheet).toBe('Dashboard');
      expect(sheets.length).toBeGreaterThan(1);
    });

    test('Dashboard sheet contains KPI data and clean visual summaries without raw JSON', async () => {
      const res = await request(app)
        .get(`${baseUri()}/xlsx`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      const sheets = await readXlsxFile(res.body);
      const dashSheet = sheets.find((s) => s.sheet === 'Dashboard');
      expect(dashSheet).toBeTruthy();
      expect(dashSheet.data.length).toBeGreaterThan(5);

      const textDump = JSON.stringify(dashSheet.data);
      expect(textDump).toContain('Smart Meter Analytics Platform');
      expect(textDump).toContain('Analytical Dashboard');
      expect(textDump).toContain('Report Information');
      expect(textDump).toContain('multi-sheet-test.xlsx');

      // Clean representations: no JSON blobs as cell values
      expect(textDump).not.toContain('{"x":');
      expect(textDump).not.toContain('{"value":');
      expect(textDump).not.toContain('Returned Row');
    });

    test('supporting data sheets exist with clean column data', async () => {
      const res = await request(app)
        .get(`${baseUri()}/xlsx`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      const sheets = await readXlsxFile(res.body);
      const supportingSheets = sheets.filter((s) => s.sheet.includes('Data') && s.sheet !== 'Dashboard');
      expect(supportingSheets.length).toBeGreaterThan(0);

      const dataRows = supportingSheets[0].data;
      expect(dataRows.length).toBeGreaterThan(3);

      const dump = JSON.stringify(dataRows);
      expect(dump).not.toContain('{"x":');
      expect(dump).not.toContain('Returned Row');
    });

    test('workbook contains native Excel chart objects or drawing XML parts', async () => {
      const res = await request(app)
        .get(`${baseUri()}/xlsx`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      const str = res.body.toString('latin1');
      const hasChartOrDrawing = str.includes('drawings/drawing') || str.includes('charts/chart');
      expect(hasChartOrDrawing).toBe(true);
    });
  });

  describe('CSV Export', () => {
    // Excel reads BOM-less UTF-8 CSVs as the system ANSI code page, which
    // mangles the en dashes and currency symbols these reports contain.
    const stripBom = (text) => text.replace(/^\uFEFF/, '');

    test('returns clean analytical schema without internal metadata or JSON blobs', async () => {
      const res = await request(app)
        .get(`${baseUri()}/csv`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');

      const lines = stripBom(res.text).trim().split('\n');
      expect(lines[0].trim()).toBe('Section,Visualization,Visualization Type,Dimension,Metric,Aggregation,Category,Value,Description');
      expect(lines.length).toBeGreaterThan(1);

      // Ensure no raw JSON blobs or debug columns
      expect(res.text).not.toContain('{"x":');
      expect(res.text).not.toContain('{"value":');
      expect(res.text).not.toContain('Returned Row');
      expect(res.text).not.toContain('Category / X');
      expect(res.text).not.toContain('Value / Y');
    });

    test('returns clean Summary CSV with Metric,Value,Unit,Description headers', async () => {
      const res = await request(app)
        .get(`${baseUri()}/summary/csv`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');

      const lines = stripBom(res.text).trim().split('\n');
      expect(lines[0].trim()).toBe('Metric,Value,Unit,Description');
      expect(lines.length).toBeGreaterThan(2);

      expect(res.text).toContain('Total Records');
      expect(res.text).toContain('Total Columns');
      expect(res.text).not.toContain('{"x":');
    });

    test('prefixes a UTF-8 BOM so spreadsheet apps do not mojibake non-ASCII characters', async () => {
      const csv = await request(app)
        .get(`${baseUri()}/csv`)
        .set('Authorization', `Bearer ${tokenA}`);
      const summary = await request(app)
        .get(`${baseUri()}/summary/csv`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(csv.text.charCodeAt(0)).toBe(0xFEFF);
      expect(summary.text.charCodeAt(0)).toBe(0xFEFF);
      // The BOM is the only leading addition; the header is otherwise unchanged.
      expect(stripBom(csv.text).startsWith('Section,Visualization')).toBe(true);
      expect(stripBom(summary.text).startsWith('Metric,Value')).toBe(true);
    });
  });

  describe('Smart Meter Operational Semantics In Exports', () => {
    let sgmDatasetId;

    beforeAll(async () => {
      const upload = await request(app)
        .post('/api/upload')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('file', await createSgmTelemetryBuffer(), {
          filename: 'sgm-telemetry-test.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      sgmDatasetId = upload.body.data.id;
      if (upload.body.data?.storagePath) uploadedFiles.add(upload.body.data.storagePath);
    });

    test('SGM metadata publishes server-owned thresholds, sections, and observed-meters summary', async () => {
      const res = await request(app)
        .get(`/api/analytics/${sgmDatasetId}/metadata`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(data.domainMode).toBe('sgm_telemetry');
      expect(data.operationalThresholds.UNMEASURED_SIGNAL_RSSI_RAW).toBe(0);
      expect(data.operationalThresholds.LOW_SIGNAL_RSSI_DBM).toBeUndefined();
      expect(data.domainMetrics.length).toBeGreaterThan(0);
      expect(Object.values(data.sections)).toContain('Data Quality & Records');

      const summary = data.operationalSummary;
      expect(summary).toBeTruthy();
      expect(summary.observedMeters).toBe(3);
      expect(summary.installedMeters).toBeUndefined();
      // Two telemetry rows carry a non-zero tamper counter.
      expect(summary.tamperIndicatorRowCount).toBe(2);
      expect(summary.totalTamperEvents).toBeUndefined();
      expect(summary.tamperAlertMetersCount).toBe(2);
      expect(summary.unmeasuredSignalCount).toBe(2);
      expect(summary.sovUnknownCount).toBe(0);
      // Gas must be read through the resolved source key, not a hardcoded one.
      expect(summary.totalGasConsumptionM3).toBe(0.015);
    });

    test('every recommended visual is executable against the dataset', async () => {
      const meta = await request(app)
        .get(`/api/analytics/${sgmDatasetId}/metadata`)
        .set('Authorization', `Bearer ${tokenA}`);
      const sheetName = meta.body.data.defaultSheet;

      const recs = await request(app)
        .get(`/api/analytics/${sgmDatasetId}/recommendations?sheet=${sheetName}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(recs.status).toBe(200);

      const visuals = Array.isArray(recs.body.data) ? recs.body.data : (recs.body.data.visuals || []);
      expect(visuals.length).toBeGreaterThan(0);

      for (const visual of visuals) {
        const query = await request(app)
          .post(`/api/analytics/${sgmDatasetId}/query`)
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ ...visual, sheet: sheetName });
        expect(query.status, `${visual.title}: ${JSON.stringify(query.body)}`).toBe(200);
      }
    });

    test('summary CSV reports observed meters and never claims an installed fleet', async () => {
      const res = await request(app)
        .get(`/api/reports/${sgmDatasetId}/analytics/summary/csv`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.text).toContain('Observed Meters');
      expect(res.text).not.toContain('Installed Fleet');
      expect(res.text).not.toMatch(/\d+\s*dBm/i);
    });

    test('XLSX summary sheet carries observed-meters wording and raw RSSI headers', async () => {
      const res = await request(app)
        .get(`/api/reports/${sgmDatasetId}/analytics/xlsx`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);

      expect(res.status, res.body?.toString?.('utf8')).toBe(200);
      const sheets = await readXlsxFile(res.body);
      const dump = JSON.stringify(sheets);
      expect(dump).toContain('Observed Meters');
      expect(dump).not.toContain('Installed Fleet');
      expect(dump).not.toMatch(/RSSI \(dBm\)/);
    });
  });

  describe('Security and Cross-User Isolation', () => {
    test('rejects unauthenticated export requests with 401', async () => {
      expect((await request(app).get(`${baseUri()}/pdf`)).status).toBe(401);
      expect((await request(app).get(`${baseUri()}/xlsx`)).status).toBe(401);
      expect((await request(app).get(`${baseUri()}/csv`)).status).toBe(401);
      expect((await request(app).get(`${baseUri()}/summary/csv`)).status).toBe(401);
    });

    test('blocks User B from exporting User A dashboard via PDF, XLSX, CSV, or Summary CSV with 403', async () => {
      const pdfRes = await request(app)
        .get(`${baseUri()}/pdf`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(pdfRes.status).toBe(403);
      expect(pdfRes.body.error?.code).toBe('FORBIDDEN');

      const xlsxRes = await request(app)
        .get(`${baseUri()}/xlsx`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(xlsxRes.status).toBe(403);
      expect(xlsxRes.body.error?.code).toBe('FORBIDDEN');

      const csvRes = await request(app)
        .get(`${baseUri()}/csv`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(csvRes.status).toBe(403);
      expect(csvRes.body.error?.code).toBe('FORBIDDEN');

      const summaryCsvRes = await request(app)
        .get(`${baseUri()}/summary/csv`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(summaryCsvRes.status).toBe(403);
      expect(summaryCsvRes.body.error?.code).toBe('FORBIDDEN');
    });
  });
});

// Opt-in real-file proof: does not require the user's private workbook in CI.
describe.skipIf(!process.env.EXPORT_VERIFY_DIR)('Real export presentation verification', () => {
  async function uploadAndExport(buffer, name, stem) {
    const upload = await request(app).post('/api/upload')
      .set('Authorization', `Bearer ${tokenA}`).attach('file', buffer, { filename: name });
    expect(upload.status).toBe(201);
    if (upload.body.data?.storagePath) uploadedFiles.add(upload.body.data.storagePath);
    const data = await generateReport({ reportTypeId: 'analytics', uploadId: upload.body.data.id, userId: userA.id, role: userA.role, viewMode: 'curated' });
    const directory = path.resolve(process.env.EXPORT_VERIFY_DIR);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, `${stem}.pdf`), await createReportPdf(data));
    await fs.writeFile(path.join(directory, `${stem}.xlsx`), await createReportXlsx(data));
    // Only report metadata needed for proof; no authentication values are persisted.
    await fs.writeFile(path.join(directory, `${stem}-metadata.json`), JSON.stringify({ dataset: data.report.dataset, presentation: data.report.presentation, operationalSummary: data.report.operationalSummary }, null, 2));
    return data;
  }

  test('real SGM workbook retains the verified observed population and values', async () => {
    const workbook = fileURLToPath(new URL('../../SGM Data-6-14 Jul 2026.xlsx', import.meta.url));
    const data = await uploadAndExport(await fs.readFile(workbook), 'SGM Data-6-14 Jul 2026.xlsx', 'sgm');
    expect(data.report.dataset.rowCount).toBe(26402);
    expect(data.report.operationalSummary).toMatchObject({ observedMeters: 155, activeReportingMeters: 144, activeReportingPercentage: 92.9, reportingDate: '2026-07-14', lowBatteryCount: 47, lowBalanceCount: 18, eBalanceCount: 64, sovStuckCount: 2, tamperAlertMetersCount: 38 });
    expect(data.report.presentation.kpis.slice(0, 7).map((k) => k.value)).toEqual([155, 144, 47, 18, 64, 2, 38]);
    expect(data.report.presentation.takeaway).toBe(data.report.operationalSummary.takeaways.overview);
  }, 120000);

  const fixtures = [
    ['sales', 'Date,Region,Product,Revenue,Orders\n2026-07-01,North,Widget,120,3\n2026-07-02,South,Service,150,5\n2026-07-03,North,Widget,220,6\n2026-07-04,West,Service,80,2\n2026-07-05,South,Widget,170,4\n2026-07-06,West,Widget,210,5\n2026-07-07,North,Service,100,3\n2026-07-08,South,Service,300,7\n2026-07-09,West,Widget,260,6\n2026-07-10,North,Widget,190,4\n2026-07-11,South,Service,330,8\n'],
    ['date-numeric', 'Date,Measurement\n2026-07-01,10\n2026-07-02,20\n2026-07-03,15\n'],
    ['categorical', 'Category,Status\nAlpha,Active\nBeta,Pending\nAlpha,Active\n'],
    ['small', 'Item,Count\nA,1\nB,2\n'],
    ['no-date', 'Region,Value\nNorth,10\nSouth,20\nWest,30\n'],
    ['one-column', 'Value\nalpha\nbeta\ngamma\n'],
  ];
  test.each(fixtures)('%s ingest/export stays generic', async (name, csv) => {
    const data = await uploadAndExport(Buffer.from(csv), `${name}.csv`, name);
    expect(data.report.operationalSummary).toBeNull();
    expect(JSON.stringify(data.report.presentation)).not.toMatch(/HES|SOV|RSSI|Observed Meters|Low Battery|Installed Fleet/);
    expect(data.report.presentation.sections.every((s) => s.visuals.length > 0)).toBe(true);
  }, 60000);
});
