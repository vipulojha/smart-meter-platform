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
import { previewAppend } from './appendPreviewService.js';

const ENDPOINT = '/api/datasets/operations/append/preview';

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
const tmpDir = path.join(os.tmpdir(), 'append-preview-tests');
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
const source = (datasetId, worksheet) => ({ datasetId, worksheet });
const mapping = (sourceIndex, sourceColumn, outputColumn) => ({ sourceIndex, sourceColumn, outputColumn });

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
  owner = await createUser('append-owner@example.test');
  await createUser('append-other@example.test');
  ownerToken = await login(owner.email);
  otherToken = await login('append-other@example.test');
});

afterAll(async () => {
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
  await disconnectDatabase();
});

describe('generic append preview', () => {
  test('stacks two compatible sources with identical columns', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'jan.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('product'), numberField('amount')], rows: [{ product: 'A', amount: 10 }, { product: 'B', amount: 20 }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'feb.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('product'), numberField('amount')], rows: [{ product: 'C', amount: 30 }] }],
    });

    const response = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [
        mapping(0, 'product', 'Product'),
        mapping(1, 'product', 'Product'),
        mapping(0, 'amount', 'Amount'),
        mapping(1, 'amount', 'Amount'),
      ],
    });

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const preview = response.body.data;
    expect(preview.status).toBe('ready');
    expect(preview.outputSchema.columns.map((column) => column.name)).toEqual(['Product', 'Amount']);
    expect(preview.outputSchema.columns.find((column) => column.name === 'Amount').outputType).toBe('integer');
    expect(preview.statistics.totalInputRecords).toBe(3);
    expect(preview.statistics.retainedRecordsBySource).toEqual([2, 1]);
    expect(preview.statistics.proposedOutputRecords).toBe(3);
    expect(preview.samples.rows.map((row) => row.Product)).toEqual(['A', 'B', 'C']);
    expect(preview.validationFingerprint).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  test('keeps disjoint and partially overlapping columns with genuine missing values', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'a.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('product'), numberField('amount'), textField('region')], rows: [{ product: 'A', amount: 10, region: 'N' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'b.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('product'), numberField('amount'), textField('channel')], rows: [{ product: 'B', amount: 20, channel: 'web' }] }],
    });

    const response = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [
        mapping(0, 'product', 'Product'),
        mapping(1, 'product', 'Product'),
        mapping(0, 'amount', 'Amount'),
        mapping(1, 'amount', 'Amount'),
        mapping(0, 'region', 'Region'),
        mapping(1, 'channel', 'Sales Channel'),
      ],
    });

    expect(response.status).toBe(200);
    const preview = response.body.data;
    expect(preview.outputSchema.columns.map((column) => column.name)).toEqual(['Product', 'Amount', 'Region', 'Sales Channel']);
    expect(preview.samples.rows[0]).toEqual({ Product: 'A', Amount: 10, Region: 'N', 'Sales Channel': null });
    expect(preview.samples.rows[1]).toEqual({ Product: 'B', Amount: 20, Region: null, 'Sales Channel': 'web' });
  });

  test('stacks three sources and multiple sheets from one workbook', async () => {
    const workbook = await seedDataset({
      ownerId: owner._id,
      originalName: 'workbook.csv',
      sheets: [
        { sheetName: 'Q1', fields: [textField('id')], rows: [{ id: 'q1a' }, { id: 'q1b' }] },
        { sheetName: 'Q2', fields: [textField('id')], rows: [{ id: 'q2a' }] },
      ],
    });
    const extra = await seedDataset({
      ownerId: owner._id,
      originalName: 'q3.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'q3a' }] }],
    });

    const response = await post(ownerToken, {
      sources: [source(workbook, 'Q1'), source(workbook, 'Q2'), source(extra, 'CSV')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID'), mapping(2, 'id', 'ID')],
    });

    expect(response.status).toBe(200);
    expect(response.body.data.statistics.proposedOutputRecords).toBe(4);
    expect(response.body.data.samples.rows.map((row) => row.ID)).toEqual(['q1a', 'q1b', 'q2a', 'q3a']);
  });

  test('suggests exact-name mappings and supports explicit renaming', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 's1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('sku'), numberField('qty')], rows: [{ sku: 'X', qty: 1 }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 's2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('sku'), numberField('qty')], rows: [{ sku: 'Y', qty: 2 }] }],
    });

    const response = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'sku', 'Item'), mapping(1, 'sku', 'Item'), mapping(0, 'qty', 'Count'), mapping(1, 'qty', 'Count')],
    });

    expect(response.status).toBe(200);
    const preview = response.body.data;
    expect(preview.outputSchema.columns.map((column) => column.name)).toEqual(['Item', 'Count']);
    expect(preview.suggestedMappings.map((suggestion) => suggestion.outputColumn).sort()).toEqual(['qty', 'sku']);
  });

  test('requires confirmation for same-name columns with different inferred types', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 't1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('code')], rows: [{ code: 'A' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 't2.csv',
      sheets: [{ sheetName: 'CSV', fields: [numberField('code')], rows: [{ code: 1 }] }],
    });
    const payload = {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'code', 'Code'), mapping(1, 'code', 'Code')],
    };

    const unconfirmed = await post(ownerToken, payload);
    expect(unconfirmed.body.data.status).toBe('blocked');
    expect(unconfirmed.body.data.blockers.some((blocker) => blocker.code === 'append_uncertain_mapping_unconfirmed')).toBe(true);

    const confirmed = await post(ownerToken, { ...payload, confirmUncertainMappings: true });
    expect(confirmed.body.data.status).toBe('blocked');
    expect(confirmed.body.data.blockers.some((blocker) => blocker.code === 'append_type_conflict_unresolved')).toBe(true);

    const converted = await post(ownerToken, { ...payload, confirmUncertainMappings: true, typeConversions: { numbersToText: true } });
    expect(converted.body.data.status).toBe('needs_attention');
    const column = converted.body.data.outputSchema.columns.find((entry) => entry.name === 'Code');
    expect(column.outputType).toBe('text');
    expect(column.conversion).toBe('numbers_to_text');
    expect(converted.body.data.samples.rows.map((row) => row.Code)).toEqual(['A', '1']);
  });

  test('rejects empty, duplicate, invalid, and ambiguous mappings', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'm1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('a'), textField('b')], rows: [{ a: 'x', b: 'y' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'm2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('a')], rows: [{ a: 'z' }] }],
    });
    const base = [mapping(0, 'a', 'A'), mapping(1, 'a', 'A')];

    const emptyName = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'a', '   '), mapping(1, 'a', 'A')],
    });
    expect(emptyName.status).toBe(400);

    const unknownColumn = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'a', 'A'), mapping(1, 'nope', 'A')],
    });
    expect(unknownColumn.status).toBe(400);

    const duplicateSourceColumn = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'a', 'A'), mapping(0, 'a', 'B'), mapping(1, 'a', 'A')],
    });
    expect(duplicateSourceColumn.body.data.status).toBe('blocked');
    expect(duplicateSourceColumn.body.data.blockers.some((blocker) => blocker.code === 'append_ambiguous_source_mapping')).toBe(true);

    const outputCollision = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'a', 'Same'), mapping(0, 'b', 'Same'), mapping(1, 'a', 'Same')],
    });
    expect(outputCollision.body.data.status).toBe('blocked');
    expect(outputCollision.body.data.blockers.some((blocker) => blocker.code === 'append_output_collision')).toBe(true);

    const ok = await post(ownerToken, { sources: [source(first, 'CSV'), source(second, 'CSV')], columnMappings: base });
    expect(ok.body.data.status).toBe('ready');
  });

  test('preserves duplicates and missing values, excludes blank rows with counts', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'd1.csv',
      sheets: [{
        sheetName: 'CSV',
        fields: [textField('id'), textField('note')],
        rows: [{ id: 'K1', note: 'x' }, { id: 'K1', note: 'x' }, { id: 'K2' }, {}, { id: null, note: null }],
      }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'd2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K3' }] }],
    });

    const response = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID'), mapping(0, 'note', 'Note')],
    });

    expect(response.status).toBe(200);
    const preview = response.body.data;
    expect(preview.sources[0].inputRecords).toBe(5);
    expect(preview.sources[0].blankRecordsExcluded).toBe(2);
    expect(preview.sources[0].retainedRecords).toBe(3);
    expect(preview.statistics.proposedOutputRecords).toBe(4);
    expect(preview.samples.rows.filter((row) => row.ID === 'K1')).toHaveLength(2);
    expect(preview.samples.rows.find((row) => row.ID === 'K2')).toEqual({ ID: 'K2', Note: null });
  });

  test('adds optional provenance last and rejects collisions', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'p1.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'A' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'p2.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'B' }] }],
    });

    const withProvenance = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID')],
      provenance: { include: true },
    });
    expect(withProvenance.body.data.outputSchema.provenance).toEqual({ columnName: 'Source', position: 'last', generated: true });
    expect(Object.keys(withProvenance.body.data.samples.rows[0])).toEqual(['ID', 'Source']);
    expect(withProvenance.body.data.samples.rows[0].Source).toBe('p1.csv › CSV');

    const collision = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'id', 'Source'), mapping(1, 'id', 'Source')],
      provenance: { include: true },
    });
    expect(collision.body.data.status).toBe('blocked');
    expect(collision.body.data.blockers.some((blocker) => blocker.code === 'append_provenance_collision')).toBe(true);
  });

  test('blocks unrepresentable values and enforces the row limit explicitly', async () => {
    const bad = await seedDataset({
      ownerId: owner._id,
      originalName: 'bad.csv',
      sheets: [{ sheetName: 'CSV', fields: [numberField('n')], rows: [{ n: 1 }, { n: Number.NaN }] }],
    });
    const good = await seedDataset({
      ownerId: owner._id,
      originalName: 'good.csv',
      sheets: [{ sheetName: 'CSV', fields: [numberField('n')], rows: [{ n: 2 }] }],
    });

    const unrepresentable = await post(ownerToken, {
      sources: [source(bad, 'CSV'), source(good, 'CSV')],
      columnMappings: [mapping(0, 'n', 'N'), mapping(1, 'n', 'N')],
    });
    expect(unrepresentable.body.data.status).toBe('blocked');
    expect(unrepresentable.body.data.statistics.proposedOutputRecords).toBeNull();
    expect(unrepresentable.body.data.blockers.some((blocker) => blocker.code === 'append_unrepresentable_values')).toBe(true);

    await expect(previewAppend({
      body: {
        sources: [source(good, 'CSV'), source(good, 'CSV')],
        columnMappings: [mapping(0, 'n', 'N'), mapping(1, 'n', 'N')],
      },
      userId: owner._id.toString(),
      role: 'ANALYST',
      maxSourceRows: 0,
    })).rejects.toMatchObject({ statusCode: 422 });
  });

  test('rejects unauthorized access and invalid worksheets', async () => {
    const datasetId = await seedDataset({
      ownerId: owner._id,
      originalName: 'guarded.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'K1' }] }],
    });

    const forbidden = await post(otherToken, {
      sources: [source(datasetId, 'CSV'), source(datasetId, 'CSV')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID')],
    });
    expect(forbidden.status).toBe(404);

    const unknownSheet = await post(ownerToken, {
      sources: [source(datasetId, 'CSV'), source(datasetId, 'Missing')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID')],
    });
    expect(unknownSheet.status).toBe(400);

    const anonymous = await request(app).post(ENDPOINT).send({
      sources: [source(datasetId, 'CSV'), source(datasetId, 'CSV')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID')],
    });
    expect(anonymous.status).toBe(401);
  });

  test('is deterministic and never writes source data or metadata', async () => {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'det-a.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'A' }, { id: 'B' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'det-b.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'C' }] }],
    });
    const payload = {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID')],
      provenance: { include: true, columnName: 'Origin' },
    };

    const chunksBefore = await AnalyticsChunk.countDocuments();
    const datasetsBefore = await Dataset.countDocuments();

    const firstRun = await post(ownerToken, payload);
    const secondRun = await post(ownerToken, payload);

    expect(firstRun.body.data.validationFingerprint).toBe(secondRun.body.data.validationFingerprint);
    expect(secondRun.body.data.samples).toEqual(firstRun.body.data.samples);
    expect(await AnalyticsChunk.countDocuments()).toBe(chunksBefore);
    expect(await Dataset.countDocuments()).toBe(datasetsBefore);
  });

  test('bounds samples while reporting full-data statistics', async () => {
    const ids = Array.from({ length: 30 }, (_, index) => `R${index + 1}`);
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'big-a.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: ids.slice(0, 20).map((id) => ({ id })) }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'big-b.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: ids.slice(20).map((id) => ({ id })) }],
    });

    const response = await post(ownerToken, {
      sources: [source(first, 'CSV'), source(second, 'CSV')],
      columnMappings: [mapping(0, 'id', 'ID'), mapping(1, 'id', 'ID')],
    });

    const preview = response.body.data;
    expect(preview.statistics.totalInputRecords).toBe(30);
    expect(preview.statistics.proposedOutputRecords).toBe(30);
    expect(preview.samples.rows.length).toBe(20);
    expect(preview.samples.complete).toBe(false);
  });
});
