// @vitest-environment node
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import readXlsxFile from 'read-excel-file/node';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../../app.js';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import AnalyticsSheet from '../../models/AnalyticsSheet.js';
import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';

const SOURCES_ENDPOINT = '/api/datasets/operations/sources';
const REPORT_ENDPOINT = '/api/reports/multi-source/report';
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
let ownerToken;
let otherToken;
const tmpDir = path.join(os.tmpdir(), 'multi-source-report-tests');
const seededStoragePaths = new Set();
const testPassword = 'Primary-Passw0rd-2026';

async function createUser(email) {
  return User.create({
    name: email.split('@')[0],
    email,
    passwordHash: await hashPassword(testPassword),
    role: 'ANALYST',
    status: 'ACTIVE',
  });
}

async function login(email) {
  const response = await request(app).post('/api/auth/login').send({ email, password: testPassword });
  return response.body.token;
}

async function seedDataset({ ownerId, originalName, sheets }) {
  const uploadId = new mongoose.Types.ObjectId();
  const storagePath = path.join(tmpDir, `${uploadId}.csv`);
  await fs.mkdir(tmpDir, { recursive: true });
  await fs.writeFile(storagePath, 'placeholder', 'utf8');
  seededStoragePaths.add(storagePath);

  await Dataset.create({
    _id: uploadId,
    filename: originalName,
    originalName,
    storagePath,
    size: 11,
    mimeType: 'text/csv',
    uploadedBy: ownerId,
  });

  await ParsedDataset.create({
    uploadId,
    parserType: 'CSV',
    status: 'PARSED',
    parserVersion: '1.1.1',
    rowCount: sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0),
    columnCount: sheets[0]?.fields?.length ?? 0,
    columns: [],
    previewRows: [],
    sheetName: sheets[0]?.sheetName ?? 'Sheet1',
    sheetNames: sheets.map((sheet) => sheet.sheetName),
    excludedSheets: [],
    validation: { isValid: true, issues: [] },
    profile: { dataset: { totalRows: 0, totalColumns: 0, fileSize: 11 } },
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
      fields: sheet.fields.map((field, position) => ({
        key: field.key,
        label: field.label,
        inferredType: field.inferredType,
        classification: 'text',
        position,
      })),
    });
    await AnalyticsChunk.create({ uploadId, sheetName: sheet.sheetName, chunkIndex: 0, rows: sheet.rows });
  }

  return uploadId.toString();
}

const source = (datasetId, worksheet, overrides = {}) => ({
  datasetId,
  worksheet,
  ...overrides,
});

const binaryParser = (res, callback) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  process.env.REPORT_ARTIFACT_DIR = path.join(tmpDir, 'artifacts');
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  owner = await createUser('multi-owner@example.test');
  await createUser('multi-other@example.test');
  ownerToken = await login(owner.email);
  otherToken = await login('multi-other@example.test');
});

afterAll(async () => {
  delete process.env.REPORT_ARTIFACT_DIR;
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
  await disconnectDatabase();
});

describe('multi-source report preparation and generation', () => {
  test('validates two separate uploads and keeps their summaries separate', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'cities.csv',
      sheets: [{
        sheetName: 'CSV',
        fields: [{ key: 'city', label: 'city', inferredType: 'text' }, { key: 'observed_on', label: 'observed_on', inferredType: 'date' }],
        rows: [{ city: 'A', observed_on: '2026-01-01' }, { city: 'B', observed_on: '2026-01-02' }],
      }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'towns.csv',
      sheets: [{
        sheetName: 'CSV',
        fields: [{ key: 'town', label: 'town', inferredType: 'text' }, { key: 'observed_on', label: 'observed_on', inferredType: 'date' }],
        rows: [{ town: 'C', observed_on: '2026-02-01' }],
      }],
    });
    const payload = {
      sources: [source(first, 'CSV', { fields: { date: 'observed_on' } }), source(second, 'CSV', { fields: { date: 'observed_on' } })],
    };

    const prepared = await request(app).post(SOURCES_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send(payload);
    expect(prepared.status, JSON.stringify(prepared.body)).toBe(200);
    expect(prepared.body.data.sourceCount).toBe(2);
    expect(prepared.body.data.sources.map((entry) => entry.worksheet)).toEqual(['CSV', 'CSV']);
    expect(prepared.body.data.sources[0].reportedRecords).toBe(2);
    expect(prepared.body.data.sources[1].reportedRecords).toBe(1);

    const generated = await request(app).post(REPORT_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send(payload);
    expect(generated.status, JSON.stringify(generated.body)).toBe(200);
    const { header, report } = generated.body.data;
    expect(header.reportType).toBe('multi-source');
    expect(report.selectedSections).toEqual(['overview', 'source-1', 'source-2']);
    expect(Object.keys(report.sources).sort()).toEqual(['source-1', 'source-2']);
    expect(report.relationshipCheck?.automaticJoinApplied).toBe(false);
    expect(report.relationshipCheck?.automaticAppendApplied).toBe(false);
    expect(report.completenessNote).toMatch(/Relationship check/);
    expect(report.totalRows).toBeUndefined();
    expect(report.combinedRecords).toBeUndefined();
    expect(report.sources['source-1'].originalName).toBe('cities.csv');
    expect(report.sources['source-2'].originalName).toBe('towns.csv');
  });

  test('accepts two sheets from the same workbook as independent sources', async () => {
    const datasetId = await seedDataset({
      ownerId: owner._id,
      originalName: 'workbook.csv',
      sheets: [
        {
          sheetName: 'North',
          fields: [{ key: 'id', label: 'id', inferredType: 'text' }],
          rows: [{ id: 'N1' }],
        },
        {
          sheetName: 'South',
          fields: [{ key: 'id', label: 'id', inferredType: 'text' }],
          rows: [{ id: 'S1' }, { id: 'S2' }],
        },
      ],
    });

    const response = await request(app)
      .post(REPORT_ENDPOINT)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sources: [source(datasetId, 'North'), source(datasetId, 'South')] });

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.data.report.sources['source-1'].reportedRecords).toBe(1);
    expect(response.body.data.report.sources['source-2'].reportedRecords).toBe(2);
  });

  test('rejects duplicate, unknown, unauthorized, and comparison selections', async () => {
    const datasetId = await seedDataset({
      ownerId: owner._id,
      originalName: 'owned.csv',
      sheets: [{ sheetName: 'CSV', fields: [{ key: 'id', label: 'id', inferredType: 'text' }], rows: [{ id: '1' }] }],
    });

    const duplicate = await request(app)
      .post(SOURCES_ENDPOINT)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sources: [source(datasetId, 'CSV'), source(datasetId, 'CSV')] });
    expect(duplicate.status).toBe(400);

    const unknownSheet = await request(app)
      .post(SOURCES_ENDPOINT)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sources: [source(datasetId, 'CSV'), source(datasetId, 'Missing')] });
    expect(unknownSheet.status).toBe(400);

    const unauthorized = await request(app)
      .post(SOURCES_ENDPOINT)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ sources: [source(datasetId, 'CSV'), source(datasetId, 'CSV')] });
    expect([400, 403]).toContain(unauthorized.status);

    const comparison = await request(app)
      .post(REPORT_ENDPOINT)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sources: [source(datasetId, 'CSV'), source(datasetId, 'CSV')], sections: ['overview', 'source-1', 'source-2', 'comparison'] });
    expect([400, 422]).toContain(comparison.status);
  });
});

describe('multi-source report exports and history', () => {
  async function seedExportScenario() {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'export-a.csv',
      sheets: [{ sheetName: 'CSV', fields: [{ key: 'id', label: 'id', inferredType: 'text' }], rows: [{ id: 'A1' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'export-b.csv',
      sheets: [{ sheetName: 'CSV', fields: [{ key: 'id', label: 'id', inferredType: 'text' }], rows: [{ id: 'B1' }] }],
    });
    return { sources: [source(first, 'CSV'), source(second, 'CSV')] };
  }

  test('PDF, CSV, and XLSX exports persist owner-scoped history entries', async () => {
    const payload = await seedExportScenario();

    const pdf = await request(app).post(`${REPORT_ENDPOINT}/pdf`).set('Authorization', `Bearer ${ownerToken}`).send(payload).buffer(true).parse(binaryParser);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');

    const csv = await request(app).post(`${REPORT_ENDPOINT}/csv`).set('Authorization', `Bearer ${ownerToken}`).send(payload);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain('Section,Item,Value,Detail');
    expect(csv.text).toContain('export-a.csv');
    expect(csv.text).toContain('export-b.csv');

    const xlsx = await request(app).post(`${REPORT_ENDPOINT}/xlsx`).set('Authorization', `Bearer ${ownerToken}`).send(payload).buffer(true).parse(binaryParser);
    expect(xlsx.status).toBe(200);
    expect(xlsx.body.slice(0, 2).toString()).toBe('PK');
    const sheets = await readXlsxFile(xlsx.body);
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(expect.arrayContaining(['Overview', 'Source 1', 'Source 2']));

    const history = await request(app).get(HISTORY_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`);
    expect(history.status).toBe(200);
    expect(history.body.data.reports).toHaveLength(3);
    expect(history.body.data.reports.every((entry) => entry.reportType === 'multi-source')).toBe(true);
    const entry = history.body.data.reports.find((candidate) => candidate.format === 'pdf');
    const download = await request(app).get(entry.downloadUrl).set('Authorization', `Bearer ${ownerToken}`).buffer(true).parse(binaryParser);
    expect(download.status).toBe(200);
    expect(download.body.slice(0, 4).toString()).toBe('%PDF');

    const forbidden = await request(app).get(entry.downloadUrl).set('Authorization', `Bearer ${otherToken}`);
    expect(forbidden.status).toBe(404);
  });
});
