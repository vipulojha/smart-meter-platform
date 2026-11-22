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
import ParsedDataset from '../../models/ParsedDataset.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';
import { previewMatch } from './matchPreviewService.js';

const ENDPOINT = '/api/datasets/operations/match/preview';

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
const tmpDir = path.join(os.tmpdir(), 'match-preview-tests');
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
const matchBody = (left, right, overrides = {}) => ({ left, right, ...overrides });
const side = (datasetId, worksheet, matchColumn, overrides = {}) => ({
  datasetId,
  worksheet,
  matchColumn,
  ...overrides,
});

const post = (token, payload) => request(app)
  .post(ENDPOINT)
  .set('Authorization', `Bearer ${token}`)
  .send(payload);

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  owner = await createUser('match-owner@example.test');
  await createUser('match-other@example.test');
  ownerToken = await login(owner.email);
  otherToken = await login('match-other@example.test');
});

afterAll(async () => {
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
  await disconnectDatabase();
});

describe('generic match preview', () => {
  test('matches one-to-one keys exactly across two uploads', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'left.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('code')], rows: [{ code: 'A' }, { code: 'B' }, { code: 'C' }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'right.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('code')], rows: [{ code: 'B' }, { code: 'C' }, { code: 'D' }] }],
    });

    const response = await post(ownerToken, matchBody(side(left, 'CSV', 'code'), side(right, 'CSV', 'code')));

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const preview = response.body.data;
    expect(preview.status).toBe('ready');
    expect(preview.left.totalRecords).toBe(3);
    expect(preview.left.usableRecords).toBe(3);
    expect(preview.left.distinctUsableKeys).toBe(3);
    expect(preview.matching.matchedDistinctKeys).toBe(2);
    expect(preview.matching.leftOnlyDistinctKeys).toBe(1);
    expect(preview.matching.rightOnlyDistinctKeys).toBe(1);
    expect(preview.matching.leftMatchedRecords).toBe(2);
    expect(preview.matching.rightMatchedRecords).toBe(2);
    expect(preview.matching.cardinality).toBe('one_to_one');
    expect(preview.matching.leftUsableRecordMatchRate).toBeCloseTo(66.67, 1);
    expect(preview.matching.distinctKeyOverlapRate).toBe(0.5);
    expect(preview.samples.matchedKeys.map((sample) => sample.key).sort()).toEqual(['B', 'C']);
    expect(preview.validationFingerprint).toMatch(/^sha256:[a-f0-9]{64}$/);

    const repeat = await post(ownerToken, matchBody(side(left, 'CSV', 'code'), side(right, 'CSV', 'code')));
    expect(repeat.body.data.validationFingerprint).toBe(preview.validationFingerprint);
  });

  test('detects one-to-many and many-to-one relationships as needing attention', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'one.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K2' }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'many.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K1' }, { id: 'K2' }] }],
    });

    const oneToMany = await post(ownerToken, matchBody(side(left, 'CSV', 'id'), side(right, 'CSV', 'id')));
    expect(oneToMany.status).toBe(200);
    expect(oneToMany.body.data.status).toBe('needs_attention');
    expect(oneToMany.body.data.matching.cardinality).toBe('one_to_many');
    expect(oneToMany.body.data.matching.rightDuplicateDistinctKeys).toBe(1);
    expect(oneToMany.body.data.matching.rightDuplicateExtraRecords).toBe(1);

    const manyToOne = await post(ownerToken, matchBody(side(right, 'CSV', 'id'), side(left, 'CSV', 'id')));
    expect(manyToOne.body.data.status).toBe('needs_attention');
    expect(manyToOne.body.data.matching.cardinality).toBe('many_to_one');
  });

  test('blocks overlapping duplicate keys on both sides', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'dup-left.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K1' }, { id: 'K2' }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'dup-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K1' }, { id: 'K3' }] }],
    });

    const response = await post(ownerToken, matchBody(side(left, 'CSV', 'id'), side(right, 'CSV', 'id')));

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('blocked');
    expect(response.body.data.matching.cardinality).toBe('many_to_many');
    expect(response.body.data.matching.overlappingDuplicateKeys).toBe(1);
    expect(response.body.data.blockers.some((blocker) => blocker.code === 'match_overlapping_duplicate_keys')).toBe(true);
  });

  test('warns about duplicates that do not overlap without changing the classification', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'dup-outer-left.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K9' }, { id: 'K9' }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'dup-outer-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }] }],
    });

    const response = await post(ownerToken, matchBody(side(left, 'CSV', 'id'), side(right, 'CSV', 'id')));

    expect(response.body.data.status).toBe('needs_attention');
    expect(response.body.data.matching.cardinality).toBe('one_to_one');
    expect(response.body.data.matching.leftDuplicateDistinctKeys).toBe(1);
    expect(response.body.data.warnings.some((warning) => warning.code === 'match_duplicate_keys_outside_overlap')).toBe(true);
  });

  test('excludes missing and whitespace-only identifiers while reporting them', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'sparse-left.csv',
      sheets: [{
        sheetName: 'CSV',
        fields: [textField('id')],
        rows: [{ id: 'K1' }, { id: '' }, { id: '   ' }, {}],
      }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'sparse-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }] }],
    });

    const response = await post(ownerToken, matchBody(side(left, 'CSV', 'id'), side(right, 'CSV', 'id')));

    expect(response.body.data.left.totalRecords).toBe(4);
    expect(response.body.data.left.missingKeyRecords).toBe(3);
    expect(response.body.data.left.usableRecords).toBe(1);
    expect(response.body.data.matching.matchedDistinctKeys).toBe(1);
    expect(response.body.data.warnings.some((warning) => warning.code === 'match_unusable_keys_excluded')).toBe(true);
  });

  test('preserves leading zeros and stays case-sensitive by default', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'zeros-left.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('sku')], rows: [{ sku: '00123' }, { sku: 'ABC' }, { sku: '  XYZ  ' }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'zeros-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('sku')], rows: [{ sku: '123' }, { sku: 'abc' }, { sku: 'XYZ' }] }],
    });

    const strict = await post(ownerToken, matchBody(side(left, 'CSV', 'sku'), side(right, 'CSV', 'sku')));
    expect(strict.body.data.matching.matchedDistinctKeys).toBe(1);
    expect(strict.body.data.matching.leftMatchedRecords).toBe(1);

    const relaxed = await post(
      ownerToken,
      matchBody(side(left, 'CSV', 'sku'), side(right, 'CSV', 'sku'), { normalization: { trim: true, caseSensitive: false } }),
    );
    expect(relaxed.body.data.matching.matchedDistinctKeys).toBe(2);
  });

  test('matches finite numbers but reports string-to-number incompatibility', async () => {
    const numericLeft = await seedDataset({
      ownerId: owner._id,
      originalName: 'num-left.csv',
      sheets: [{ sheetName: 'CSV', fields: [numberField('id')], rows: [{ id: 42 }, { id: 7 }] }],
    });
    const numericRight = await seedDataset({
      ownerId: owner._id,
      originalName: 'num-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [numberField('id')], rows: [{ id: 42.0 }, { id: 9 }] }],
    });
    const stringSide = await seedDataset({
      ownerId: owner._id,
      originalName: 'str.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: '42' }] }],
    });

    const numeric = await post(ownerToken, matchBody(side(numericLeft, 'CSV', 'id'), side(numericRight, 'CSV', 'id')));
    expect(numeric.body.data.status).toBe('needs_attention');
    expect(numeric.body.data.matching.matchedDistinctKeys).toBe(1);
    expect(numeric.body.data.warnings.some((warning) => warning.code === 'numeric_identifier_precision_risk')).toBe(true);

    const incompatible = await post(ownerToken, matchBody(side(stringSide, 'CSV', 'id'), side(numericLeft, 'CSV', 'id')));
    expect(incompatible.body.data.status).toBe('blocked');
    expect(incompatible.body.data.matching.matchedDistinctKeys).toBe(0);
    expect(incompatible.body.data.blockers.some((blocker) => blocker.code === 'match_incompatible_key_types')).toBe(true);
  });

  test('treats non-finite numbers as invalid keys', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'finite-left.csv',
      sheets: [{ sheetName: 'CSV', fields: [numberField('id')], rows: [{ id: 1 }, { id: Number.NaN }, { id: Number.POSITIVE_INFINITY }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'finite-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [numberField('id')], rows: [{ id: 1 }] }],
    });

    const response = await post(ownerToken, matchBody(side(left, 'CSV', 'id'), side(right, 'CSV', 'id')));

    expect(response.body.data.left.invalidKeyRecords).toBe(2);
    expect(response.body.data.left.usableRecords).toBe(1);
    expect(response.body.data.matching.matchedDistinctKeys).toBe(1);
  });

  test('blocks empty datasets and columns without usable keys', async () => {
    const empty = await seedDataset({
      ownerId: owner._id,
      originalName: 'empty.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [] }],
    });
    const full = await seedDataset({
      ownerId: owner._id,
      originalName: 'full.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }] }],
    });

    const response = await post(ownerToken, matchBody(side(empty, 'CSV', 'id'), side(full, 'CSV', 'id')));

    expect(response.body.data.status).toBe('blocked');
    expect(response.body.data.blockers.some((blocker) => blocker.code === 'match_source_empty')).toBe(true);
    expect(response.body.data.blockers.some((blocker) => blocker.code === 'match_no_usable_keys')).toBe(true);
  });

  test('rejects unknown sheets, missing columns, and unauthorized access', async () => {
    const datasetId = await seedDataset({
      ownerId: owner._id,
      originalName: 'guarded.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }] }],
    });

    const unknownSheet = await post(ownerToken, matchBody(side(datasetId, 'CSV', 'id'), side(datasetId, 'Missing', 'id')));
    expect(unknownSheet.status).toBe(400);

    const missingColumn = await post(ownerToken, matchBody(side(datasetId, 'CSV', 'id'), side(datasetId, 'CSV', 'nope')));
    expect(missingColumn.status).toBe(400);

    const forbidden = await post(otherToken, matchBody(side(datasetId, 'CSV', 'id'), side(datasetId, 'CSV', 'id')));
    expect(forbidden.status).toBe(404);

    const anonymous = await request(app).post(ENDPOINT).send(matchBody(side(datasetId, 'CSV', 'id'), side(datasetId, 'CSV', 'id')));
    expect(anonymous.status).toBe(401);
  });

  test('fails explicitly when a source exceeds the supported row limit', async () => {
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'limit-left.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }, { id: 'K2' }, { id: 'K3' }] }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'limit-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }] }],
    });

    await expect(previewMatch({
      body: matchBody(side(left, 'CSV', 'id'), side(right, 'CSV', 'id')),
      userId: owner._id.toString(),
      role: 'ANALYST',
      maxSourceRows: 2,
    })).rejects.toMatchObject({ statusCode: 422 });
  });

  test('bounds samples while reporting full-data statistics', async () => {
    const keys = Array.from({ length: 30 }, (_, index) => `K${String(index + 1).padStart(2, '0')}`);
    const left = await seedDataset({
      ownerId: owner._id,
      originalName: 'bounded-left.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: keys.map((id) => ({ id })) }],
    });
    const right = await seedDataset({
      ownerId: owner._id,
      originalName: 'bounded-right.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: keys.map((id) => ({ id })) }],
    });

    const response = await post(ownerToken, matchBody(side(left, 'CSV', 'id'), side(right, 'CSV', 'id')));
    const preview = response.body.data;

    expect(preview.matching.matchedDistinctKeys).toBe(30);
    expect(preview.matching.leftMatchedRecords).toBe(30);
    expect(preview.samples.matchedKeys.length).toBe(20);
    expect(preview.samples.leftOnlyKeys).toEqual([]);
  });

  test('compares two sheets from the same workbook without mutating sources', async () => {
    const datasetId = await seedDataset({
      ownerId: owner._id,
      originalName: 'workbook.csv',
      sheets: [
        { sheetName: 'North', fields: [textField('id')], rows: [{ id: 'N1' }, { id: 'SHARED' }] },
        { sheetName: 'South', fields: [textField('id')], rows: [{ id: 'S1' }, { id: 'SHARED' }] },
      ],
    });

    const chunksBefore = await AnalyticsChunk.countDocuments();
    const datasetsBefore = await Dataset.countDocuments();
    const sampleBefore = JSON.stringify(await AnalyticsChunk.findOne({ sheetName: 'North' }).lean());

    const response = await post(ownerToken, matchBody(side(datasetId, 'North', 'id'), side(datasetId, 'South', 'id')));

    expect(response.body.data.matching.matchedDistinctKeys).toBe(1);
    expect(response.body.data.matching.leftOnlyDistinctKeys).toBe(1);
    expect(response.body.data.matching.rightOnlyDistinctKeys).toBe(1);
    expect(await AnalyticsChunk.countDocuments()).toBe(chunksBefore);
    expect(await Dataset.countDocuments()).toBe(datasetsBefore);
    expect(JSON.stringify(await AnalyticsChunk.findOne({ sheetName: 'North' }).lean())).toBe(sampleBefore);
  });
});
