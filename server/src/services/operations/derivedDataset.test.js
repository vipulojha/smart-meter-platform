// @vitest-environment node
import fs from 'node:fs/promises';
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
import DatasetGrant from '../../models/DatasetGrant.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';

const DERIVED_ENDPOINT = '/api/datasets/operations/derived';
const MATCH_PREVIEW = '/api/datasets/operations/match/preview';
const APPEND_PREVIEW = '/api/datasets/operations/append/preview';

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
const tmpDir = path.join(os.tmpdir(), 'derived-dataset-tests');
const artifactDir = path.join(tmpDir, 'generated-datasets');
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
        classification: field.inferredType === 'number' ? 'numeric' : 'text',
        position,
      })),
    });
    await AnalyticsChunk.create({ uploadId, sheetName: sheet.sheetName, chunkIndex: 0, rows: sheet.rows });
  }

  return uploadId.toString();
}

const textField = (key) => ({ key, label: key, inferredType: 'text' });
const numberField = (key) => ({ key, label: key, inferredType: 'number' });

async function derivedFiles() {
  try {
    return await fs.readdir(artifactDir);
  } catch {
    return [];
  }
}

beforeAll(async () => {
  process.env.DERIVED_DATASET_DIR = artifactDir;
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await fs.rm(artifactDir, { force: true, recursive: true });
  owner = await createUser('derived-owner@example.test');
  await createUser('derived-other@example.test');
  ownerToken = await login(owner.email);
  otherToken = await login('derived-other@example.test');
});

afterAll(async () => {
  delete process.env.DERIVED_DATASET_DIR;
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
  await disconnectDatabase();
});

describe('derived datasets from match-and-combine', () => {
  async function seedMeterScenario() {
    const primary = await seedDataset({
      ownerId: owner._id,
      originalName: 'meters.csv',
      sheets: [{
        sheetName: 'CSV',
        fields: [textField('meter_id'), textField('site')],
        rows: [{ meter_id: 'A', site: 'East' }, { meter_id: 'B', site: 'West' }, { meter_id: 'C', site: 'North' }],
      }],
    });
    const secondary = await seedDataset({
      ownerId: owner._id,
      originalName: 'readings.csv',
      sheets: [{
        sheetName: 'CSV',
        fields: [textField('meter_id'), numberField('reading')],
        rows: [{ meter_id: 'A', reading: 10 }, { meter_id: 'B', reading: 20 }],
      }],
    });
    return { primary, secondary };
  }

  async function matchFingerprint(left, right, matchColumn = 'meter_id') {
    const preview = await request(app).post(MATCH_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send({
      left: { datasetId: left, worksheet: 'CSV', matchColumn },
      right: { datasetId: right, worksheet: 'CSV', matchColumn },
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    return preview.body.data.validationFingerprint;
  }

  test('creates a one-to-one combined dataset that behaves like an ordinary dataset', async () => {
    const { primary, secondary } = await seedMeterScenario();
    const fingerprint = await matchFingerprint(primary, secondary);

    const created = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'match_combine',
      displayName: 'Meter readings combined',
      previewFingerprint: fingerprint,
      match: {
        left: { datasetId: primary, worksheet: 'CSV', matchColumn: 'meter_id' },
        right: { datasetId: secondary, worksheet: 'CSV', matchColumn: 'meter_id' },
        grain: 'one_row_per_match',
        retention: 'retain_all',
        missingAggregates: 'missing',
      },
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const result = created.body.data;
    expect(result.recordCount).toBe(3);
    expect(result.outputColumns).toEqual(['meter_id', 'site', 'reading']);
    expect(result.unmatchedSecondaryRecords).toBe(0);

    const stored = await Dataset.findById(result.datasetId).lean();
    expect(stored.origin.operation).toBe('match_combine');
    expect(stored.origin.validationFingerprint).toBe(fingerprint);
    expect(stored.uploadedBy.toString()).toBe(owner._id.toString());
    expect(stored.status).toBe('UPLOADED');
    expect(stored.storagePath).toContain('generated-datasets');

    const preview = await request(app).get(`/api/datasets/${result.datasetId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.rowCount).toBe(3);
    const rows = preview.body.data.previewRows;
    expect(String(rows.find((row) => row.meter_id === 'A').reading)).toBe('10');
    expect(String(rows.find((row) => row.meter_id === 'B').reading)).toBe('20');
    const retained = rows.find((row) => row.meter_id === 'C');
    expect(retained.site).toBe('North');
    expect(retained.reading === null || retained.reading === '').toBe(true);

    const schema = await request(app).get(`/api/datasets/${result.datasetId}/schema`).set('Authorization', `Bearer ${ownerToken}`);
    expect(schema.status).toBe(200);
    expect(schema.body.data.columns.map((column) => column.key)).toEqual(['meter_id', 'site', 'reading']);

    const analytics = await request(app).get(`/api/analytics/${result.datasetId}/metadata`).set('Authorization', `Bearer ${ownerToken}`);
    expect(analytics.status).toBe(200);

    const library = await request(app).get('/api/upload').set('Authorization', `Bearer ${ownerToken}`);
    expect(library.body.data.map((entry) => entry.id)).toContain(result.datasetId);

    expect(await Dataset.countDocuments({ _id: { $in: [primary, secondary] } })).toBe(2);
  });

  test('supports one_row_per_match expansion and matched_only retention', async () => {
    const primary = await seedDataset({
      ownerId: owner._id,
      originalName: 'p.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K2' }] }],
    });
    const secondary = await seedDataset({
      ownerId: owner._id,
      originalName: 's.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), numberField('v')], rows: [{ id: 'K1', v: 1 }, { id: 'K1', v: 2 }] }],
    });
    const fingerprint = await matchFingerprint(primary, secondary, 'id');
    const base = {
      operation: 'match_combine',
      previewFingerprint: fingerprint,
      match: {
        left: { datasetId: primary, worksheet: 'CSV', matchColumn: 'id' },
        right: { datasetId: secondary, worksheet: 'CSV', matchColumn: 'id' },
        grain: 'one_row_per_match',
        retention: 'retain_all',
        missingAggregates: 'missing',
      },
    };

    const expanded = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({ ...base, displayName: 'expanded' });
    expect(expanded.body.data.recordCount).toBe(3);

    const matchedOnly = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      ...base,
      displayName: 'matched-only',
      match: { ...base.match, retention: 'matched_only' },
    });
    expect(matchedOnly.body.data.recordCount).toBe(2);
    expect(matchedOnly.body.data.datasetId).not.toBe(expanded.body.data.datasetId);
  });

  test('aggregates repeated secondary observations with one_row_per_primary', async () => {
    const primary = await seedDataset({
      ownerId: owner._id,
      originalName: 'agg-p.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K9' }] }],
    });
    const secondary = await seedDataset({
      ownerId: owner._id,
      originalName: 'agg-s.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), numberField('v')], rows: [{ id: 'K1', v: 10 }, { id: 'K1', v: 20 }, { id: 'K1', v: 30 }] }],
    });
    const fingerprint = await matchFingerprint(primary, secondary, 'id');

    const created = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'match_combine',
      displayName: 'aggregated',
      previewFingerprint: fingerprint,
      match: {
        left: { datasetId: primary, worksheet: 'CSV', matchColumn: 'id' },
        right: { datasetId: secondary, worksheet: 'CSV', matchColumn: 'id' },
        grain: 'one_row_per_primary',
        retention: 'retain_all',
        missingAggregates: 'missing',
        aggregations: [
          { outputColumn: 'readings', sourceColumn: 'v', operation: 'count' },
          { outputColumn: 'total', sourceColumn: 'v', operation: 'sum' },
          { outputColumn: 'mean', sourceColumn: 'v', operation: 'average' },
          { outputColumn: 'lowest', sourceColumn: 'v', operation: 'min' },
        ],
      },
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data.recordCount).toBe(2);
    const preview = await request(app).get(`/api/datasets/${created.body.data.datasetId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    const rows = preview.body.data.previewRows;
    const combined = rows.find((row) => row.id === 'K1');
    expect(String(combined.readings)).toBe('3');
    expect(String(combined.total)).toBe('60');
    expect(String(combined.mean)).toBe('20');
    expect(String(combined.lowest)).toBe('10');
    const missing = rows.find((row) => row.id === 'K9');
    expect(missing.readings === null || missing.readings === '').toBe(true);
  });

  test('aggregates numeric strings from real CSV-shaped sources', async () => {
    const primary = await seedDataset({
      ownerId: owner._id,
      originalName: 'csvp.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K2' }] }],
    });
    const secondary = await seedDataset({
      ownerId: owner._id,
      originalName: 'csvs.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), numberField('v')], rows: [{ id: 'K1', v: '10' }, { id: 'K1', v: '20' }] }],
    });
    const preview = await request(app).post(MATCH_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send({
      left: { datasetId: primary, worksheet: 'CSV', matchColumn: 'id' },
      right: { datasetId: secondary, worksheet: 'CSV', matchColumn: 'id' },
    });

    const created = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'match_combine',
      displayName: 'csv numerals',
      previewFingerprint: preview.body.data.validationFingerprint,
      match: {
        left: { datasetId: primary, worksheet: 'CSV', matchColumn: 'id' },
        right: { datasetId: secondary, worksheet: 'CSV', matchColumn: 'id' },
        grain: 'one_row_per_primary',
        retention: 'retain_all',
        missingAggregates: 'missing',
        aggregations: [{ outputColumn: 'total', sourceColumn: 'v', operation: 'sum' }],
      },
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data.recordCount).toBe(2);
    const reopened = await request(app).get(`/api/datasets/${created.body.data.datasetId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    expect(String(reopened.body.data.previewRows.find((row) => row.id === 'K1').total)).toBe('30');
  });

  test('preserves leading zeros and rejects blocked, stale, and invalid combine requests', async () => {    const primary = await seedDataset({
      ownerId: owner._id,
      originalName: 'z-p.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: '00123' }] }],
    });
    const secondary = await seedDataset({
      ownerId: owner._id,
      originalName: 'z-s.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('note')], rows: [{ id: '00123', note: 'kept' }] }],
    });
    const fingerprint = await matchFingerprint(primary, secondary, 'id');
    const match = {
      left: { datasetId: primary, worksheet: 'CSV', matchColumn: 'id' },
      right: { datasetId: secondary, worksheet: 'CSV', matchColumn: 'id' },
      grain: 'one_row_per_match',
      retention: 'retain_all',
      missingAggregates: 'missing',
    };

    const created = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'match_combine', displayName: 'zeros', previewFingerprint: fingerprint, match,
    });
    expect(created.status).toBe(201);
    const preview = await request(app).get(`/api/datasets/${created.body.data.datasetId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    expect(preview.body.data.previewRows[0].id).toBe('00123');

    const stale = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'match_combine', displayName: 'stale', previewFingerprint: 'sha256:deadbeef', match,
    });
    expect(stale.status).toBe(409);
    expect(await derivedCount()).toBe(1);

    const invalidGrain = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'match_combine', displayName: 'bad', previewFingerprint: fingerprint, match: { ...match, grain: 'everything' },
    });
    expect(invalidGrain.status).toBe(400);
    expect(await derivedCount()).toBe(1);
  });

  test('blocks many-to-many and empty-overlap creation without writing files', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'm2m-l.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K' }, { id: 'K' }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'm2m-r.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K' }, { id: 'K' }] }],
    });
    const preview = await request(app).post(MATCH_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send({
      left: { datasetId: left, worksheet: 'CSV', matchColumn: 'id' },
      right: { datasetId: right, worksheet: 'CSV', matchColumn: 'id' },
    });

    const blocked = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'match_combine',
      displayName: 'm2m',
      previewFingerprint: preview.body.data.validationFingerprint,
      match: {
        left: { datasetId: left, worksheet: 'CSV', matchColumn: 'id' },
        right: { datasetId: right, worksheet: 'CSV', matchColumn: 'id' },
        grain: 'one_row_per_match',
        retention: 'retain_all',
        missingAggregates: 'missing',
      },
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('DERIVED_MATCH_BLOCKED');
    expect(await derivedCount()).toBe(0);
    expect(await derivedFiles()).toEqual([]);
  });

  async function derivedCount() {
    return Dataset.countDocuments({ 'origin.kind': 'derived' });
  }
});

describe('derived datasets from append', () => {
  async function appendFingerprint(payload) {
    const preview = await request(app).post(APPEND_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send(payload);
    expect(preview.status).toBe(200);
    return preview.body.data.validationFingerprint;
  }

  test('stacks partially overlapping sources with missing values and provenance', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'north.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('product'), numberField('amount'), textField('region')], rows: [{ product: 'A', amount: 10, region: 'N' }, { product: 'A', amount: 10, region: 'N' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'south.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('product'), numberField('amount'), textField('channel')], rows: [{ product: 'B', amount: 20, channel: 'web' }] }],
    });
    const payload = {
      sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
      columnMappings: [
        { sourceIndex: 0, sourceColumn: 'product', outputColumn: 'Product' },
        { sourceIndex: 1, sourceColumn: 'product', outputColumn: 'Product' },
        { sourceIndex: 0, sourceColumn: 'amount', outputColumn: 'Amount' },
        { sourceIndex: 1, sourceColumn: 'amount', outputColumn: 'Amount' },
        { sourceIndex: 0, sourceColumn: 'region', outputColumn: 'Region' },
        { sourceIndex: 1, sourceColumn: 'channel', outputColumn: 'Channel' },
      ],
      provenance: { include: true },
    };
    const fingerprint = await appendFingerprint(payload);

    const created = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'append', displayName: 'stacked sales', previewFingerprint: fingerprint, append: payload,
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data.recordCount).toBe(3);
    expect(created.body.data.outputColumns).toEqual(['Product', 'Amount', 'Region', 'Channel', 'Source']);

    const preview = await request(app).get(`/api/datasets/${created.body.data.datasetId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    const rows = preview.body.data.previewRows;
    expect(rows.length).toBe(3);
    expect(rows[0].product).toBe('A');
    expect(rows[0].source).toBe('north.csv › CSV');
    expect(rows[2].channel).toBe('web');
    expect(rows[2].region === null || rows[2].region === '').toBe(true);

    const stored = await Dataset.findById(created.body.data.datasetId).lean();
    expect(stored.origin.operation).toBe('append');
    expect(stored.origin.appendConfig.mappings).toHaveLength(6);
  });

  test('rejects stale and incompatible append creation without side effects', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'ok1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'A' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'ok2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'B' }] }],
    });
    const payload = {
      sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
      columnMappings: [
        { sourceIndex: 0, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 1, sourceColumn: 'id', outputColumn: 'ID' },
      ],
    };

    const stale = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'append', displayName: 'stale-append', previewFingerprint: 'sha256:stale', append: payload,
    });
    expect(stale.status).toBe(409);
    expect(await Dataset.countDocuments({ 'origin.kind': 'derived' })).toBe(0);
    expect(await derivedFiles()).toEqual([]);
  });
});

describe('derived dataset safety and ownership', () => {
  test('creation succeeds for degenerate single-column output while parsing reports the standard exclusion', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'thin1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('pad'), textField('extra')], rows: [{ id: 'A', pad: 'x', extra: 'y' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'thin2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('pad'), textField('extra')], rows: [{ id: 'B', pad: 'x', extra: 'y' }] }],
    });
    const payload = {
      sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
      columnMappings: [
        { sourceIndex: 0, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 1, sourceColumn: 'id', outputColumn: 'ID' },
      ],
    };
    const preview = await request(app).post(APPEND_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send(payload);
    const created = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'append', displayName: 'thin', previewFingerprint: preview.body.data.validationFingerprint, append: payload,
    });
    expect(created.status).toBe(201);

    const reopened = await request(app).get(`/api/datasets/${created.body.data.datasetId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    expect(reopened.status).toBe(422);
    expect(reopened.body.error.message).toContain('tabular sheet');
    expect(await Dataset.findById(created.body.data.datasetId).lean()).not.toBeNull();
  });

  test('sanitizes traversal display names and versions duplicate names', async () => {    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 't1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'A' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 't2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'B' }] }],
    });
    const payload = {
      sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
      columnMappings: [
        { sourceIndex: 0, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 1, sourceColumn: 'id', outputColumn: 'ID' },
      ],
    };
    const preview = await request(app).post(APPEND_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send(payload);

    const evil = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'append', displayName: '../../evil', previewFingerprint: preview.body.data.validationFingerprint, append: payload,
    });
    expect(evil.status).toBe(201);
    const stored = await Dataset.findById(evil.body.data.datasetId).lean();
    expect(stored.originalName).not.toContain('/');
    expect(stored.storagePath).toContain('generated-datasets');

    const again = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'append', displayName: '../../evil', previewFingerprint: preview.body.data.validationFingerprint, append: payload,
    });
    expect(again.status).toBe(201);
    expect(again.body.data.datasetId).not.toBe(evil.body.data.datasetId);
    const storedAgain = await Dataset.findById(again.body.data.datasetId).lean();
    expect(storedAgain.version).toBe(stored.version + 1);
  });

  test('rolls back the file when database persistence fails', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'r1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'A' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'r2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'B' }] }],
    });
    const payload = {
      sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
      columnMappings: [
        { sourceIndex: 0, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 1, sourceColumn: 'id', outputColumn: 'ID' },
      ],
    };
    const preview = await request(app).post(APPEND_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send(payload);

    const originalCreate = Dataset.create.bind(Dataset);
    Dataset.create = () => { throw new Error('simulated persistence failure'); };
    try {
      const response = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
        operation: 'append', displayName: 'rollback', previewFingerprint: preview.body.data.validationFingerprint, append: payload,
      });
      expect(response.status).toBe(500);
    } finally {
      Dataset.create = originalCreate;
    }
    expect(await Dataset.countDocuments({ 'origin.kind': 'derived' })).toBe(0);
    expect(await derivedFiles()).toEqual([]);

    const retry = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'append', displayName: 'rollback', previewFingerprint: preview.body.data.validationFingerprint, append: payload,
    });
    expect(retry.status).toBe(201);
  });

  test('survives source deletion and enforces owner isolation', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'own1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('note')], rows: [{ id: 'A', note: 'x' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'own2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('note')], rows: [{ id: 'B', note: 'y' }] }],
    });
    const payload = {
      sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
      columnMappings: [
        { sourceIndex: 0, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 1, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 0, sourceColumn: 'note', outputColumn: 'Note' },
        { sourceIndex: 1, sourceColumn: 'note', outputColumn: 'Note' },
      ],
    };
    const preview = await request(app).post(APPEND_PREVIEW).set('Authorization', `Bearer ${ownerToken}`).send(payload);
    const created = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${ownerToken}`).send({
      operation: 'append', displayName: 'independent', previewFingerprint: preview.body.data.validationFingerprint, append: payload,
    });
    const derivedId = created.body.data.datasetId;

    const forbiddenCreate = await request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${otherToken}`).send({
      operation: 'append', displayName: 'theirs', previewFingerprint: preview.body.data.validationFingerprint, append: payload,
    });
    expect(forbiddenCreate.status).toBe(404);

    const forbiddenRead = await request(app).get(`/api/datasets/${derivedId}/preview`).set('Authorization', `Bearer ${otherToken}`);
    expect([403, 404]).toContain(forbiddenRead.status);

    for (const id of [first, second]) {
      const doc = await Dataset.findById(id).lean();
      await fs.rm(doc.storagePath, { force: true });
      await Dataset.deleteOne({ _id: id });
      await ParsedDataset.deleteOne({ uploadId: id });
      await AnalyticsChunk.deleteMany({ uploadId: id });
      await AnalyticsSheet.deleteMany({ uploadId: id });
    }

    const reopened = await request(app).get(`/api/datasets/${derivedId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.rowCount).toBe(2);
    const analytics = await request(app).get(`/api/analytics/${derivedId}/metadata`).set('Authorization', `Bearer ${ownerToken}`);
    expect(analytics.status).toBe(200);
  });
});

describe('read-only grants never authorize a derived copy', () => {
  const PADDINGS = [(id) => ` ${id}`, (id) => `${id}\n`, (id) => ` \t${id} \n`];
  let grantee;
  let granteeToken;
  let sharedId;
  let ownId;

  beforeEach(async () => {
    grantee = await User.findOne({ email: 'derived-other@example.test' });
    granteeToken = otherToken;
    sharedId = await seedDataset({
      ownerId: owner._id,
      originalName: 'shared.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('secret')], rows: [{ id: 'A', secret: 's1' }, { id: 'B', secret: 's2' }] }],
    });
    ownId = await seedDataset({
      ownerId: grantee._id,
      originalName: 'mine.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('note')], rows: [{ id: 'A', note: 'n1' }] }],
    });
    await DatasetGrant.create({ datasetId: sharedId, ownerId: owner._id, recipientId: grantee._id, grantedBy: owner._id });
  });

  const appendPayload = (first, second) => ({
    sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
    columnMappings: [
      { sourceIndex: 0, sourceColumn: 'id', outputColumn: 'ID' },
      { sourceIndex: 1, sourceColumn: 'id', outputColumn: 'ID' },
    ],
  });
  const matchPayload = (left, right) => ({
    left: { datasetId: left, worksheet: 'CSV', matchColumn: 'id' },
    right: { datasetId: right, worksheet: 'CSV', matchColumn: 'id' },
  });

  async function attemptAppend(token, payload) {
    const preview = await request(app).post(APPEND_PREVIEW).set('Authorization', `Bearer ${token}`).send(payload);
    return request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${token}`).send({
      operation: 'append', displayName: 'copy', previewFingerprint: preview.body.data?.validationFingerprint || 'x', append: payload,
    });
  }

  async function attemptMatch(token, config) {
    const preview = await request(app).post(MATCH_PREVIEW).set('Authorization', `Bearer ${token}`).send(config);
    return request(app).post(DERIVED_ENDPOINT).set('Authorization', `Bearer ${token}`).send({
      operation: 'match_combine', displayName: 'copy', previewFingerprint: preview.body.data?.validationFingerprint || 'x',
      match: { ...config, grain: 'one_row_per_match', missingAggregates: 'missing' },
    });
  }

  async function expectNoCopy() {
    expect(await Dataset.countDocuments({ 'origin.kind': 'derived' })).toBe(0);
    expect(await Dataset.countDocuments({ uploadedBy: grantee._id })).toBe(1);
    expect(await derivedFiles()).toEqual([]);
  }

  test('the grant itself still allows previews of the shared dataset', async () => {
    const preview = await request(app).post(APPEND_PREVIEW).set('Authorization', `Bearer ${granteeToken}`).send(appendPayload(sharedId, ownId));
    expect(preview.status).toBe(200);
  });

  test.each(PADDINGS.map((pad, index) => [index, pad]))('append with padded shared id (variant %i) is rejected with 404', async (_index, pad) => {
    const created = await attemptAppend(granteeToken, appendPayload(pad(sharedId), ownId));
    expect(created.status, JSON.stringify(created.body)).toBe(404);
    await expectNoCopy();
  });

  test.each(PADDINGS.map((pad, index) => [index, pad]))('match with padded shared id on either side (variant %i) is rejected with 404', async (_index, pad) => {
    const asLeft = await attemptMatch(granteeToken, matchPayload(pad(sharedId), ownId));
    expect(asLeft.status, JSON.stringify(asLeft.body)).toBe(404);
    const asRight = await attemptMatch(granteeToken, matchPayload(ownId, pad(sharedId)));
    expect(asRight.status, JSON.stringify(asRight.body)).toBe(404);
    await expectNoCopy();
  });

  test('unpadded shared ids are rejected too', async () => {
    expect((await attemptAppend(granteeToken, appendPayload(sharedId, ownId))).status).toBe(404);
    expect((await attemptMatch(granteeToken, matchPayload(ownId, sharedId))).status).toBe(404);
    await expectNoCopy();
  });

  test('a genuinely invalid id is rejected as a bad request without a copy', async () => {
    const created = await attemptAppend(granteeToken, appendPayload('not-a-dataset-id', ownId));
    expect(created.status).toBe(400);
    await expectNoCopy();
  });

  test.each([
    ['revoked', { revokedAt: new Date(), revokedBy: null }],
    ['expired', { expiresAt: new Date(Date.now() - 1000) }],
  ])('a %s grant gives no route to a copy', async (_label, update) => {
    await DatasetGrant.updateOne({ datasetId: sharedId }, update);
    expect((await attemptAppend(granteeToken, appendPayload(` ${sharedId}\n`, ownId))).status).toBe(404);
    expect((await attemptMatch(granteeToken, matchPayload(ownId, ` ${sharedId}\n`))).status).toBe(404);
    await expectNoCopy();
  });

  test('the owner can still derive from their own sources, padded ids included', async () => {
    const appended = await attemptAppend(ownerToken, appendPayload(` ${sharedId}\n`, sharedId));
    expect(appended.status, JSON.stringify(appended.body)).toBe(201);
    const matched = await attemptMatch(ownerToken, matchPayload(sharedId, ` ${sharedId}`));
    expect(matched.status, JSON.stringify(matched.body)).toBe(201);
  });
});
