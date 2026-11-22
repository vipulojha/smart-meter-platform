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
import { previewAppend } from '../operations/appendPreviewService.js';
import { createDerivedDataset } from '../operations/derivedDatasetService.js';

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
const tmpDir = path.join(os.tmpdir(), 'dataset-lineage-tests');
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
    rowCount: 0,
    columnCount: 0,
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

const textField = (key) => ({ key, label: key, inferredType: 'text' });

beforeAll(async () => {
  process.env.DERIVED_DATASET_DIR = artifactDir;
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await fs.rm(artifactDir, { force: true, recursive: true });
  owner = await createUser('lineage-owner@example.test');
  await createUser('lineage-other@example.test');
  ownerToken = await login(owner.email);
  otherToken = await login('lineage-other@example.test');
});

afterAll(async () => {
  delete process.env.DERIVED_DATASET_DIR;
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
  await disconnectDatabase();
});

describe('dataset lineage endpoint', () => {
  async function seedDerived() {
    const first = await seedDataset({
      ownerId: owner._id,
      originalName: 'lineage-a.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('note')], rows: [{ id: 'A', note: 'x' }] }],
    });
    const second = await seedDataset({
      ownerId: owner._id,
      originalName: 'lineage-b.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id'), textField('note')], rows: [{ id: 'B', note: 'y' }] }],
    });
    const config = {
      sources: [{ datasetId: first, worksheet: 'CSV' }, { datasetId: second, worksheet: 'CSV' }],
      columnMappings: [
        { sourceIndex: 0, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 1, sourceColumn: 'id', outputColumn: 'ID' },
        { sourceIndex: 0, sourceColumn: 'note', outputColumn: 'Note' },
        { sourceIndex: 1, sourceColumn: 'note', outputColumn: 'Note' },
      ],
    };
    const preview = await previewAppend({
      body: config,
      userId: owner._id.toString(),
      role: 'ANALYST',
    });
    const created = await createDerivedDataset({
      body: { operation: 'append', displayName: 'lineage case', previewFingerprint: preview.validationFingerprint, append: config },
      userId: owner._id.toString(),
      role: 'ANALYST',
    });
    return { first, second, derivedId: created.datasetId };
  }

  test('returns the stored snapshot without filesystem paths for the owner', async () => {
    const { derivedId } = await seedDerived();

    const response = await request(app).get(`/api/datasets/${derivedId}/lineage`).set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    const lineage = response.body.data.lineage;
    expect(lineage.operation).toBe('append');
    expect(lineage.sources.map((source) => source.originalName).sort()).toEqual(['lineage-a.csv', 'lineage-b.csv']);
    expect(lineage.sources.every((source) => source.available)).toBe(true);
    expect(lineage.counts.outputRecords).toBe(2);
    expect(lineage.validationFingerprint).toMatch(/^sha256:/);
    expect(JSON.stringify(response.body)).not.toContain('generated-datasets');
  });

  test('returns null lineage for ordinary uploads instead of fabricated metadata', async () => {
    const ordinary = await seedDataset({
      ownerId: owner._id,
      originalName: 'ordinary.csv',
      sheets: [{ sheetName: 'CSV', fields: [textField('id')], rows: [{ id: 'A' }] }],
    });

    const response = await request(app).get(`/api/datasets/${ordinary}/lineage`).set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.lineage).toBeNull();
  });

  test('marks removed sources as unavailable while the derived dataset stays usable', async () => {
    const { first, derivedId } = await seedDerived();
    await Dataset.deleteOne({ _id: first });

    const response = await request(app).get(`/api/datasets/${derivedId}/lineage`).set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    const removed = response.body.data.lineage.sources.find((source) => source.originalName === 'lineage-a.csv');
    expect(removed.available).toBe(false);

    const reopened = await request(app).get(`/api/datasets/${derivedId}/preview`).set('Authorization', `Bearer ${ownerToken}`);
    expect(reopened.status).toBe(200);
  });

  test('denies other users and rejects invalid ids', async () => {
    const { derivedId } = await seedDerived();

    const forbidden = await request(app).get(`/api/datasets/${derivedId}/lineage`).set('Authorization', `Bearer ${otherToken}`);
    expect([403, 404]).toContain(forbidden.status);

    const invalid = await request(app).get('/api/datasets/not-an-id/lineage').set('Authorization', `Bearer ${ownerToken}`);
    expect(invalid.status).toBe(400);

    const anonymous = await request(app).get(`/api/datasets/${derivedId}/lineage`);
    expect(anonymous.status).toBe(401);
  });
});
