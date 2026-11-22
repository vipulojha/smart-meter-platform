// @vitest-environment node
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../../app.js';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import AnalyticsSheet from '../../models/AnalyticsSheet.js';
import Dataset from '../../models/Dataset.js';
import GeneratedReport from '../../models/GeneratedReport.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';

const EXPORT_ENDPOINT = '/api/reports/reconciliation/report';
const HISTORY_ENDPOINT = '/api/reports/reconciliation/history';

const env = {
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'test-secret-that-is-long-enough-for-regression-tests',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 100 },
    upload: { windowMs: 60_000, max: 100 },
    report: { windowMs: 60_000, max: 100 },
    recommendation: { windowMs: 60_000, max: 100 },
    analytics: { windowMs: 60_000, max: 100 },
  },
};

let app;
let owner;
let otherUser;
let ownerToken;
let otherToken;
const tmpDir = path.join(os.tmpdir(), 'recon-persistence-tests');
const artifactDir = path.join(tmpDir, 'artifacts');
const seededStoragePaths = new Set();

const testPassword = (stem) => `${stem}-Passw0rd-2026`;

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
  const response = await request(app).post('/api/auth/login').send({ email, password: testPassword('primary') });
  return response.body.token;
}

async function seedDataset({ ownerId, originalName = 'workbook.csv', sheets }) {
  const uploadId = new mongoose.Types.ObjectId();
  const storagePath = path.join(tmpDir, `${uploadId}.csv`);
  await fs.mkdir(tmpDir, { recursive: true });
  await fs.writeFile(storagePath, 'placeholder', 'utf8');
  seededStoragePaths.add(storagePath);

  const totalRows = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);

  await Dataset.create({
    _id: uploadId,
    filename: originalName,
    originalName,
    storagePath,
    size: 9,
    mimeType: 'text/csv',
    uploadedBy: ownerId,
  });

  await ParsedDataset.create({
    uploadId,
    parserType: 'CSV',
    status: 'PARSED',
    parserVersion: '1.1.1',
    rowCount: totalRows,
    columnCount: sheets[0]?.fields?.length ?? 0,
    columns: [],
    previewRows: [],
    sheetName: sheets[0]?.sheetName ?? 'Sheet1',
    sheetNames: sheets.map((sheet) => sheet.sheetName),
    excludedSheets: [],
    validation: { isValid: true, issues: [] },
    profile: { dataset: { totalRows, totalColumns: sheets[0]?.fields?.length ?? 0, fileSize: 9 } },
    parsedAt: new Date(),
    lastAttemptAt: new Date(),
  });

  for (const [sheetIndex, sheet] of sheets.entries()) {
    await AnalyticsSheet.create({
      uploadId,
      sheetName: sheet.sheetName,
      sheetIndex,
      rowCount: sheet.rows.length,
      columnCount: sheet.fields.length,
      parserVersion: '2.0.0',
      fields: sheet.fields.map((key, position) => ({
        key,
        label: key,
        inferredType: 'text',
        classification: 'text',
        position,
      })),
    });
    await AnalyticsChunk.create({ uploadId, sheetName: sheet.sheetName, chunkIndex: 0, rows: sheet.rows });
  }

  return { id: uploadId.toString(), originalName };
}

const installationSheet = (rows) => ({
  sheetName: 'Installation',
  fields: ['meter_id', 'installed_on'],
  rows,
});

const telemetrySheet = (rows) => ({
  sheetName: 'Telemetry',
  fields: ['meter_id', 'timestamp'],
  rows,
});

async function seedStandardScenario({ ownerId }) {
  const installation = await seedDataset({
    ownerId,
    originalName: 'installation.csv',
    sheets: [
      installationSheet([
        { meter_id: 'MTR001', installed_on: '2026-01-10' },
        { meter_id: 'MTR002', installed_on: '2026-01-11' },
        { meter_id: 'MTR003', installed_on: '2026-01-12' },
      ]),
    ],
  });
  const telemetry = await seedDataset({
    ownerId,
    originalName: 'telemetry.csv',
    sheets: [
      telemetrySheet([
        { meter_id: 'MTR001', timestamp: '2026-07-14T08:00:00Z' },
        { meter_id: 'MTR002', timestamp: '2026-07-14T10:00:00Z' },
        { meter_id: 'MTR004', timestamp: '2026-07-14T11:00:00Z' },
      ]),
    ],
  });
  return { installation, telemetry };
}

function basePayload(installation, telemetry, extra = {}) {
  return {
    installation: {
      datasetId: installation.id,
      worksheet: 'Installation',
      fields: { meterId: 'meter_id', installedOn: 'installed_on' },
    },
    telemetry: {
      datasetId: telemetry.id,
      worksheet: 'Telemetry',
      fields: { meterId: 'meter_id', timestamp: 'timestamp' },
      period: { from: '2026-07-14', to: '2026-07-14' },
    },
    confirmSameMeterIdentity: true,
    sections: ['execSummary', 'reconciliation', 'unobservedMeters', 'exceptionDetails'],
    ...extra,
  };
}

function post(token, body, suffix = '') {
  return request(app)
    .post(`${EXPORT_ENDPOINT}${suffix}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

function getHistory(token) {
  return request(app).get(HISTORY_ENDPOINT).set('Authorization', `Bearer ${token}`);
}

function getDownload(token, reportId) {
  return request(app).get(`${HISTORY_ENDPOINT}/${reportId}/download`).set('Authorization', `Bearer ${token}`);
}

function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

async function listArtifactFiles() {
  await fs.mkdir(artifactDir, { recursive: true });
  return fs.readdir(artifactDir);
}

beforeAll(async () => {
  process.env.REPORT_ARTIFACT_DIR = artifactDir;
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  for (const name of await listArtifactFiles()) {
    await fs.rm(path.join(artifactDir, name), { force: true, recursive: true });
  }
  owner = await createUser('owner@example.test');
  otherUser = await createUser('other@example.test');
  ownerToken = await login(owner.email);
  otherToken = await login(otherUser.email);
});

afterAll(async () => {
  delete process.env.REPORT_ARTIFACT_DIR;
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
  await disconnectDatabase();
});

describe('GeneratedReport model', () => {
  test('requires the identifying fields', async () => {
    await expect(GeneratedReport.create({})).rejects.toThrow();
    await expect(
      GeneratedReport.create({
        userId: owner._id,
        title: 'x'.repeat(200),
        format: 'pdf',
        generatedAt: new Date(),
      }),
    ).rejects.toThrow();
  });

  test('accepts a minimal valid entry and enforces the format enum', async () => {
    const created = await GeneratedReport.create({
      userId: owner._id,
      title: 'Valid title',
      format: 'csv',
      generatedAt: new Date(),
    });
    expect(created.status).toBe('ready');
    expect(created.reportType).toBe('reconciliation');

    await expect(
      GeneratedReport.create({
        userId: owner._id,
        title: 'Bad format',
        format: 'docx',
        generatedAt: new Date(),
      }),
    ).rejects.toThrow();
  });
});

describe('report history persistence', () => {
  test('PDF generation creates a ready history entry with a private server-generated artifact', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const exportResponse = await post(ownerToken, basePayload(installation, telemetry), '/pdf')
      .buffer(true)
      .parse(binaryParser);
    expect(exportResponse.status).toBe(200);
    expect(exportResponse.body.slice(0, 4).toString()).toBe('%PDF');

    // 200 (not the parametric-route 400) also proves the history route is
    // registered before /:uploadId/:reportType.
    const history = await getHistory(ownerToken);
    expect(history.status).toBe(200);
    expect(history.body.data.reports).toHaveLength(1);

    const entry = history.body.data.reports[0];
    expect(entry.title).toBe('Smart Meter Communication Reconciliation');
    expect(entry.reportType).toBe('reconciliation');
    expect(entry.format).toBe('pdf');
    expect(entry.status).toBe('ready');
    expect(entry.generatedAt).toBeTruthy();
    expect(entry.sections).toEqual(['execSummary', 'reconciliation', 'unobservedMeters', 'exceptionDetails']);
    expect(entry.sources.map((source) => source.label)).toEqual([
      'installation.csv › Installation',
      'telemetry.csv › Telemetry',
    ]);
    expect(entry.telemetryPeriod).toEqual({ from: '2026-07-14', to: '2026-07-14' });
    expect(entry.mappingConfirmed).toBe(true);
    expect(entry.summary.matchedInstalledMeters).toBe(2);
    expect(entry.downloadUrl).toMatch(/\/api\/reports\/reconciliation\/history\/[a-f0-9]+\/download$/);

    const raw = JSON.stringify(history.body);
    expect(raw).not.toContain(artifactDir);
    expect(raw).not.toContain('generated-reports');
    expect(raw).not.toContain('"filename"');
    expect(raw).not.toContain('.pdf');

    const stored = await GeneratedReport.findOne({}).lean();
    expect(stored.artifact.filename).toMatch(/^report-\d+-[0-9a-f-]{36}\.pdf$/);

    const files = await listArtifactFiles();
    expect(files).toEqual([stored.artifact.filename]);
  });

  test('records each export format as its own accurate history entry', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    const payload = basePayload(installation, telemetry);

    await post(ownerToken, payload, '/pdf').buffer(true).parse(binaryParser);
    await post(ownerToken, payload, '/csv');
    await post(ownerToken, payload, '/xlsx').buffer(true).parse(binaryParser);

    const history = await getHistory(ownerToken);
    expect(history.body.data.reports).toHaveLength(3);
    expect(history.body.data.reports.map((entry) => entry.format)).toEqual(['xlsx', 'csv', 'pdf']);
    expect(history.body.data.reports.every((entry) => entry.status === 'ready')).toBe(true);

    const files = await listArtifactFiles();
    expect(files).toHaveLength(3);
    expect(files.filter((name) => name.endsWith('.pdf'))).toHaveLength(1);
    expect(files.filter((name) => name.endsWith('.csv'))).toHaveLength(1);
    expect(files.filter((name) => name.endsWith('.xlsx'))).toHaveLength(1);
  });

  test('a failed generation creates no history entry and no artifact file', async () => {
    const { telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const failure = await post(ownerToken, basePayload({ id: new mongoose.Types.ObjectId().toString() }, telemetry), '/pdf');
    expect([400, 403, 404, 422]).toContain(failure.status);

    const history = await getHistory(ownerToken);
    expect(history.body.data.reports).toEqual([]);
    expect(await GeneratedReport.countDocuments()).toBe(0);
    expect(await listArtifactFiles()).toEqual([]);
  });

  test('history is scoped to the owner and cross-user access is denied', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    await post(ownerToken, basePayload(installation, telemetry), '/pdf').buffer(true).parse(binaryParser);

    const ownerHistory = await getHistory(ownerToken);
    const reportId = ownerHistory.body.data.reports[0].id;

    const otherHistory = await getHistory(otherToken);
    expect(otherHistory.status).toBe(200);
    expect(otherHistory.body.data.reports).toEqual([]);

    const crossUserDownload = await getDownload(otherToken, reportId);
    expect(crossUserDownload.status).toBe(404);
    expect(crossUserDownload.body.error.message).toContain('not found');
  });

  test('downloads serve the stored snapshot even after the source data changes', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    const payload = basePayload(installation, telemetry);

    const original = await post(ownerToken, payload, '/pdf').buffer(true).parse(binaryParser);
    expect(original.status).toBe(200);

    const reportId = (await getHistory(ownerToken)).body.data.reports[0].id;
    const stored = await GeneratedReport.findOne({ _id: reportId }).lean();
    const artifactPath = path.join(artifactDir, stored.artifact.filename);
    const statBefore = await fs.stat(artifactPath);

    await AnalyticsChunk.updateMany(
      { uploadId: new mongoose.Types.ObjectId(installation.id) },
      { $set: { rows: [{ meter_id: 'CHANGED', installed_on: '2020-01-01' }] } },
    );

    const reDownload = await getDownload(ownerToken, reportId).buffer(true).parse(binaryParser);
    expect(reDownload.status).toBe(200);
    expect(reDownload.body.slice(0, 4).toString()).toBe('%PDF');
    expect(reDownload.body.equals(original.body)).toBe(true);

    const statAfter = await fs.stat(artifactPath);
    expect(statAfter.size).toBe(statBefore.size);
    expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs);
  });

  test('CSV history downloads keep the BOM and XLSX downloads keep the zip signature', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    const payload = basePayload(installation, telemetry);

    await post(ownerToken, payload, '/csv');
    await post(ownerToken, payload, '/xlsx').buffer(true).parse(binaryParser);

    const reports = (await getHistory(ownerToken)).body.data.reports;
    const csvEntry = reports.find((entry) => entry.format === 'csv');
    const xlsxEntry = reports.find((entry) => entry.format === 'xlsx');

    const csvDownload = await getDownload(ownerToken, csvEntry.id);
    expect(csvDownload.status).toBe(200);
    expect(csvDownload.headers['content-type']).toContain('text/csv');
    expect(csvDownload.text.charCodeAt(0)).toBe(0xfeff);

    const xlsxDownload = await getDownload(ownerToken, xlsxEntry.id).buffer(true).parse(binaryParser);
    expect(xlsxDownload.status).toBe(200);
    expect(xlsxDownload.body.slice(0, 2).toString()).toBe('PK');
  });

  test('returns 404 for unknown ids and 410 when the stored file disappeared', async () => {
    const unknownId = new mongoose.Types.ObjectId().toString();
    const missing = await getDownload(ownerToken, unknownId);
    expect(missing.status).toBe(404);

    const invalidId = await getDownload(ownerToken, 'not-an-object-id');
    expect(invalidId.status).toBe(404);

    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    await post(ownerToken, basePayload(installation, telemetry), '/pdf').buffer(true).parse(binaryParser);
    const reportId = (await getHistory(ownerToken)).body.data.reports[0].id;
    const stored = await GeneratedReport.findOne({ _id: reportId }).lean();
    await fs.rm(path.join(artifactDir, stored.artifact.filename), { force: true });

    const gone = await getDownload(ownerToken, reportId);
    expect(gone.status).toBe(410);
    expect(gone.body.error.message).toContain('no longer available');
  });

  test('sanitizes download filenames and never derives paths from user titles', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const exportResponse = await post(
      ownerToken,
      basePayload(installation, telemetry, { title: '../../Evil Title v2!!' }),
      '/pdf',
    ).buffer(true).parse(binaryParser);
    expect(exportResponse.status).toBe(200);

    const reportId = (await getHistory(ownerToken)).body.data.reports[0].id;
    const download = await getDownload(ownerToken, reportId).buffer(true).parse(binaryParser);

    expect(download.status).toBe(200);
    const disposition = download.headers['content-disposition'];
    expect(disposition).toContain('filename="evil-title-v2.pdf"');
    expect(disposition).not.toContain('/');
    expect(disposition).not.toContain('\\');
    expect(disposition).not.toContain('..');

    const stored = await GeneratedReport.findOne({ _id: reportId }).lean();
    expect(stored.artifact.filename).toMatch(/^report-\d+-[0-9a-f-]{36}\.pdf$/);
    expect(stored.title).toBe('../../Evil Title v2!!');
  });

  test('requires authentication for history and download routes', async () => {
    expect((await request(app).get(HISTORY_ENDPOINT)).status).toBe(401);
    expect((await request(app).get(`${HISTORY_ENDPOINT}/${new mongoose.Types.ObjectId()}/download`)).status).toBe(401);
  });
});
