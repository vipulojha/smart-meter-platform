// @vitest-environment node
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import readXlsxFile from 'read-excel-file/node';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

const readSheetNames = async (input) => (await readXlsxFile(input)).map((s) => s.sheet);
import { createApp } from './app.js';
import { disconnectDatabase, startInMemoryDatabase } from './config/db.js';
import Dataset from './models/Dataset.js';
import User from './models/User.js';
import { hashPassword } from './services/auth/authService.js';
import { sanitizeMetadata } from './utils/logger.js';
import { createMultiSheetAnalyticsBuffer, createValidXlsxBuffer } from './test/fixtureFactory.js';
import { buildProfileFromRows } from './services/parsing/parsingUtils.js';
import { buildRecommendations, chooseTimeBucket } from './services/analytics/analyticsEngineService.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test', 'fixtures');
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
let admin;
let ownerToken;
let otherToken;
let adminToken;
const uploadedFiles = new Set();

function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}


// Test credentials are built at runtime so no literal password sits in a
// request payload; every call with the same stem stays deterministic.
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

async function login(email, targetApp = app) {
  const response = await request(targetApp)
    .post('/api/auth/login')
    .send({ email, password: testPassword('primary') });
  return response.body.token;
}

async function uploadCsv(token, filename = 'valid.csv') {
  const response = await request(app)
    .post('/api/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', path.join(fixtures, filename), { contentType: 'text/csv' });
  if (response.body.data?.id) {
    const dataset = await Dataset.findById(response.body.data.id).lean();
    uploadedFiles.add(dataset.storagePath);
  }
  return response;
}

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  owner = await createUser('owner@example.test');
  otherUser = await createUser('other@example.test');
  admin = await createUser('admin@example.test', 'ADMIN');
  ownerToken = await login(owner.email);
  otherToken = await login(otherUser.email);
  adminToken = await login(admin.email);
});

afterAll(async () => {
  for (const file of uploadedFiles) {
    await fs.rm(file, { force: true });
  }
  await disconnectDatabase();
});

describe('authentication and authorization', () => {
  test('registers only a normal user, hashes the password, and preserves ownership and admin protection', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: ' New User ', email: ' NEW@example.test ', password: testPassword('primary'),
      role: 'admin', status: 'DISABLED', isAdmin: true, passwordHash: 'injected', resetPasswordToken: 'injected',
    });
    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({ name: 'New User', email: 'new@example.test', role: 'ANALYST', status: 'ACTIVE' });
    expect(Object.keys(response.body.user).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role', 'status', 'updatedAt']);
    expect(response.body).not.toHaveProperty('token');
    const saved = await User.findById(response.body.user.id).select('+passwordHash +resetPasswordToken');
    expect(saved.passwordHash).toMatch(/^\$2[ab]\$/);
    expect(saved.passwordHash).not.toBe(testPassword('primary'));
    expect(saved.resetPasswordToken).toBeUndefined();
    const token = await login('new@example.test');
    expect(token).toBeTruthy();
    const upload = await uploadCsv(token);
    expect(upload.status).toBe(201);
    const dataset = await Dataset.findById(upload.body.data.id);
    expect(dataset.uploadedBy.toString()).toBe(saved.id);
    expect((await request(app).get(`/api/upload/${dataset.id}`).set('Authorization', `Bearer ${otherToken}`)).status).toBe(404);
    for (const method of ['get', 'post']) {
      expect((await request(app)[method]('/api/users').set('Authorization', `Bearer ${token}`).send({ role: 'ADMIN' })).status).toBe(403);
    }
    expect((await request(app).patch(`/api/users/${saved.id}`).set('Authorization', `Bearer ${token}`).send({ role: 'ADMIN' })).status).toBe(403);
  });

  test('registration validates required fields, email, password, and normalized duplicates', async () => {
    const payload = { name: 'New User', email: 'new@example.test', password: testPassword('primary') };
    for (const invalid of [{ name: '' }, { email: 'invalid' }, { password: 'short' }, { password: 'x'.repeat(73) }, { password: {} }, { name: null }]) {
      expect((await request(app).post('/api/auth/register').send({ ...payload, ...invalid })).status).toBe(400);
    }
    expect((await request(app).post('/api/auth/register').send({ ...payload, email: ' OWNER@EXAMPLE.TEST ' })).status).toBe(409);
  });

  test('registration handles duplicate races safely and limits attempts even with changing emails', async () => {
    await User.syncIndexes();
    const payload = { name: 'New User', email: 'race@example.test', password: testPassword('primary') };
    const responses = await Promise.all([1, 2].map(() => request(app).post('/api/auth/register').send(payload)));
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const limitedApp = createApp({ ...env, rateLimits: { ...env.rateLimits, auth: { windowMs: 60_000, max: 1 } } });
    await request(limitedApp).post('/api/auth/register').send({});
    const limited = await request(limitedApp).post('/api/auth/register').send(payload);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeTruthy();
  });

  test('returns a safe request identifier for correlation', async () => {
    const generated = await request(app).get('/health');
    expect(generated.status).toBe(200);
    expect(generated.body).toEqual({
      status: 'ok',
      services: { database: 'available' },
    });
    expect(generated.headers['x-request-id']).toMatch(/^[A-Za-z0-9._:-]+$/);
    expect(generated.headers['x-content-type-options']).toBe('nosniff');

    const supplied = await request(app).get('/health').set('X-Request-ID', 'regression-request-17.9');
    expect(supplied.headers['x-request-id']).toBe('regression-request-17.9');
  });

  test('reports unhealthy without exposing database details when MongoDB is unavailable', async () => {
    const readyState = vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(0);
    const response = await request(app).get('/health');
    readyState.mockRestore();

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'unhealthy',
      services: { database: 'unavailable' },
    });
    expect(JSON.stringify(response.body)).not.toMatch(/mongodb:|credential|localhost/i);
  });

  test('redacts secrets and filesystem paths from diagnostics', () => {
    const sanitized = sanitizeMetadata({
      authorization: 'Bearer example-token',
      storagePath: 'C:\\private\\uploads\\dataset.csv',
      error: new Error('Failed at C:\\private\\uploads\\dataset.csv'),
    });
    expect(sanitized.authorization).toBe('[REDACTED]');
    expect(sanitized.storagePath).toBe('[REDACTED]');
    expect(sanitized.error.message).not.toContain('C:\\private');
  });

  test('does not send Strict-Transport-Security in non-production environments', async () => {
    // Regression: HSTS must never be set on plain HTTP (e.g. localhost dev).
    // Helmet 8.x sets the header unconditionally when enabled, so the
    // production gate in createSecurityHeadersMiddleware is the only guard.
    const response = await request(app).get('/health');
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  test('sends Strict-Transport-Security only when isProduction is true', async () => {
    // The middleware gates on env.isProduction (produced by validateEnv()),
    // not on env.nodeEnv. Manually-constructed test envs must set both.
    const productionApp = createApp({ ...env, nodeEnv: 'production', isProduction: true });
    const response = await request(productionApp).get('/health');
    const header = response.headers['strict-transport-security'];
    expect(header).toBeTruthy();
    expect(header).toMatch(/max-age=15552000/);
    expect(header).toMatch(/includeSubDomains/);
  });

  test('does not send HSTS on plain HTTP when isProduction is false', async () => {
    // Regression: HSTS must never leak into development/local HTTP traffic.
    // Helmet 8.x sets the header unconditionally when enabled; the
    // isProduction gate in securityHeaders.js is the sole safeguard.
    const devApp = createApp(env); // nodeEnv='test', isProduction not set
    const response = await request(devApp).get('/health');
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  test('logs in with valid credentials and rejects invalid credentials', async () => {
    const success = await request(app).post('/api/auth/login').send({
      email: owner.email,
      password: testPassword('primary'),
    });
    expect(success.status).toBe(200);
    expect(success.body.token).toBeTruthy();
    expect(success.body.user).not.toHaveProperty('passwordHash');

    const failure = await request(app).post('/api/auth/login').send({
      email: owner.email,
      password: testPassword('wrong'),
    });
    expect(failure.status).toBe(401);
  });

  test('protects endpoints and enforces administrator roles', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect(
      (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`)).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/users').set('Authorization', `Bearer ${ownerToken}`)).status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/users').set('Authorization', `Bearer ${adminToken}`)).status,
    ).toBe(200);
  });

  test('rejects invalid and expired tokens with safe normalized errors', async () => {
    const invalid = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-token');
    expect(invalid.status).toBe(401);
    expect(invalid.body).toMatchObject({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Unauthorized.' },
    });

    const expiredToken = jwt.sign({ sub: owner._id.toString() }, env.jwtSecret, { expiresIn: -1 });
    const expired = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('UNAUTHORIZED');
  });
});

describe('user management administration', () => {
  test('administrator can list, create, edit, disable, and reset user access', async () => {
    const list = await request(app).get('/api/users').set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data[0]).not.toHaveProperty('passwordHash');

    const created = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Managed User',
        email: 'managed@example.test',
        password: testPassword('initial'),
        role: 'VIEWER',
        status: 'ACTIVE',
      });
    expect(created.status).toBe(201);
    expect(created.body.data).not.toHaveProperty('passwordHash');

    const userId = created.body.data.id;
    const updated = await request(app)
      .patch(`/api/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Managed Analyst', role: 'ANALYST', status: 'DISABLED' });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({
      name: 'Managed Analyst',
      role: 'ANALYST',
      status: 'DISABLED',
    });

    const disabledLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'managed@example.test', password: testPassword('initial') });
    expect(disabledLogin.status).toBe(401);

    const reset = await request(app)
      .patch(`/api/users/${userId}/password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: testPassword('replacement') });
    expect(reset.status).toBe(200);
    expect(reset.body.data).not.toHaveProperty('passwordHash');

    await request(app)
      .patch(`/api/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE' })
      .expect(200);
    expect(
      (await request(app)
        .post('/api/auth/login')
        .send({ email: 'managed@example.test', password: testPassword('replacement') })).status,
    ).toBe(200);
  });

  test('blocks non-admin escalation, invalid roles, and self-lockout', async () => {
    expect(
      (await request(app)
        .patch(`/api/users/${owner._id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: 'ADMIN' })).status,
    ).toBe(403);

    expect(
      (await request(app)
        .patch(`/api/users/${owner._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'SUPERADMIN' })).status,
    ).toBe(400);

    const selfDisable = await request(app)
      .patch(`/api/users/${admin._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'DISABLED' });
    expect(selfDisable.status).toBe(400);
    expect(selfDisable.body.message).toMatch(/cannot disable their own account/i);
  });
});

describe('uploads, parsing, ownership, schema, and profiling', () => {
  test('keeps numeric context type-safe and counts missing trailing cells', () => {
    const parsed = buildProfileFromRows({
      headerRow: ['mixed', 'required'],
      dataRows: [['text', 'present'], ['12']],
      previewLimit: 25,
    });
    expect(parsed.profile.columns[0].profile).toMatchObject({ mean: null, median: null, stddev: null, percentiles: null, outlierCount: null });
    expect(parsed.profile.columns[1].profile.nullCount).toBe(1);
    expect(parsed.profile.dataset.missingValues).toBe(1);
  });

  test('does not fabricate freshness from hyphenated identifiers', () => {
    const parsed = buildProfileFromRows({
      headerRow: ['meter_id'],
      dataRows: [['SYN-001'], ['SYN-002']],
      previewLimit: 25,
    });
    expect(parsed.profile.columns[0].inferredType).toBe('string');
    expect(parsed.profile.dataset.freshnessFields).toEqual([]);
  });
  test('accepts and parses valid CSV with deterministic quality metrics', async () => {
    const upload = await uploadCsv(ownerToken);
    expect(upload.status).toBe(201);
    const preview = await request(app)
      .get(`/api/datasets/${upload.body.data.id}/preview`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ parserType: 'CSV', rowCount: 3, columnCount: 3 });
    expect(preview.body.data.sampling).toEqual({ sampled: false, sampleSize: 3, totalRows: 3, strategy: 'first_rows' });
    expect(preview.body.data.previewRows[0]).toMatchObject({ meter_id: 'SYN-001', reading: '12.5' });

    const profile = await request(app)
      .get(`/api/datasets/${upload.body.data.id}/profile`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.data.profile.dataset).toMatchObject({
      duplicateRows: 1,
      missingValues: 2,
      completenessPercentage: 78,
    });
    expect(profile.body.data.profile.columns[0]).toMatchObject({
      inferredType: expect.any(String),
      nullable: false,
    });

    const history = await request(app).get('/api/upload').query({ page: 1, pageSize: 1 }).set('Authorization', `Bearer ${ownerToken}`);
    expect(history.status).toBe(200);
    expect(history.body.pagination).toEqual({ page: 1, pageSize: 1, total: 1, totalPages: 1 });
    expect(history.body.data[0]).toMatchObject({
      id: upload.body.data.id,
      fileType: 'CSV',
      parseStatus: 'PARSED',
      rowCount: 3,
      columnCount: 3,
      qualityScore: expect.any(Number),
      capabilities: { open: true, preview: true, schema: true, profile: true, analytics: true, reports: true },
    });
  });

  test('chooses bounded time buckets from the observed date range', () => {
    expect(chooseTimeBucket({ minValue: '2026-01-01', maxValue: '2026-01-01T00:20:00Z' }, 30)).toBe('minute');
    expect(chooseTimeBucket({ minValue: '2026-01-01', maxValue: '2026-03-01' }, 30)).toBe('week');
    expect(chooseTimeBucket({ minValue: '2020-01-01', maxValue: '2026-01-01' }, 30)).toBe('month');
  });

  test('gives every recommended visual a generic plain-English description', () => {
    const visuals = buildRecommendations({
      sheetName: 'Readings',
      fields: [
        { key: 'observed_at', label: 'Observed At', classification: 'datetime', cardinality: 20 },
        { key: 'value', label: 'Value', classification: 'numeric', cardinality: 20 },
        { key: 'group', label: 'Group', classification: 'categorical', cardinality: 3 },
      ],
    });
    expect(visuals.length).toBeGreaterThanOrEqual(5);
    expect(visuals.every((visual) => typeof visual.description === 'string' && visual.description.length > 20)).toBe(true);
  });

  test('recommends a date trend without using the same numeric field as its category', () => {
    const visuals = buildRecommendations({
      sheetName: 'Readings',
      fields: [
        { key: 'date', label: 'Date', classification: 'datetime', cardinality: 4 },
        { key: 'consumption', label: 'Consumption', classification: 'numeric', cardinality: 3 },
      ],
    });

    expect(visuals).toContainEqual(expect.objectContaining({
      type: 'line',
      xField: 'date',
      yField: 'consumption',
      title: 'Consumption over time',
    }));
    expect(visuals.filter((visual) => visual.xField && visual.yField).every((visual) => visual.xField !== visual.yField)).toBe(true);
    expect(visuals.some((visual) => /consumption by consumption/i.test(visual.title))).toBe(false);
  });

  test('does not force charts for ordinal-only numeric fields or assign generic units', () => {
    const visuals = buildRecommendations({
      sheetName: 'Yearly records',
      fields: [
        { key: 'year', label: 'Year', classification: 'numeric', cardinality: 4 },
        { key: 'record_id', label: 'Record ID', classification: 'numeric', cardinality: 4 },
      ],
    });

    expect(visuals.some((visual) => visual.type === 'line' || visual.type === 'column' || visual.type === 'histogram')).toBe(false);
    expect(visuals.every((visual) => !visual.unit)).toBe(true);
  });

  test('uses distinct category and measure fields for a generic breakdown without business assumptions', () => {
    const visuals = buildRecommendations({
      sheetName: 'Customers',
      fields: [
        { key: 'region', label: 'Region', classification: 'categorical', cardinality: 4 },
        { key: 'sales', label: 'Sales', classification: 'numeric', cardinality: 20 },
      ],
    });
    const categoryCharts = visuals.filter((visual) => ['bar', 'column'].includes(visual.type));

    expect(categoryCharts.some((visual) => visual.xField === 'region' && visual.yField === 'sales')).toBe(true);
    expect(categoryCharts.every((visual) => visual.xField !== visual.yField)).toBe(true);
    expect(new Set(categoryCharts.map((visual) => `${visual.xField}|${visual.yField}|${visual.aggregation}`)).size).toBe(categoryCharts.length);
    expect(visuals.some((visual) => /revenue|currency|\$|\bUSD\b/i.test(visual.title))).toBe(false);
  });

  test('persists bounded analytical profile context and compares an owner-scoped prior version', async () => {
    const csv = Buffer.from('observed_at,value,group\n2026-07-01,10,A\n2026-07-02,20,A\n2026-07-03,30,B\n2026-07-04,100,B\n');
    const submit = () => request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', csv, { filename: 'analytical.csv', contentType: 'text/csv' });
    const first = await submit();
    uploadedFiles.add((await Dataset.findById(first.body.data.id).lean()).storagePath);
    await request(app).get(`/api/datasets/${first.body.data.id}/profile`).set('Authorization', `Bearer ${ownerToken}`).expect(200);
    const second = await submit();
    uploadedFiles.add((await Dataset.findById(second.body.data.id).lean()).storagePath);
    const response = await request(app)
      .get(`/api/datasets/${second.body.data.id}/profile`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    const value = response.body.data.profile.columns.find((column) => column.key === 'value');
    expect(value).toMatchObject({ typeConfidence: 100 });
    expect(value.profile).toMatchObject({
      percentiles: { p10: 13, p25: 17.5, p50: 25, p75: 47.5, p90: 79 },
      outlierCount: expect.any(Number),
      outlierMethod: 'IQR_1_5',
    });
    expect(response.body.data.profile.dataset.freshnessFields[0]).toMatchObject({ fieldKey: 'observed_at' });
    expect(response.body.data.previousUploadComparison.metrics.rowCount).toMatchObject({ previous: 4, current: 4, absolute: 0 });
  });

  test('keeps same-name uploads independent with owner-scoped versions', async () => {
    const first = await uploadCsv(ownerToken);
    const second = await uploadCsv(ownerToken);
    const other = await uploadCsv(otherToken);
    expect(first.body.data.version).toBe(1);
    expect(second.body.data.version).toBe(2);
    expect(other.body.data.version).toBe(1);
    expect(second.body.data.id).not.toBe(first.body.data.id);
  });

  test('deduplicates retried upload requests without changing normal versioning', async () => {
    const requestId = 'upload-retry-regression-0001';
    const first = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Upload-Request-ID', requestId)
      .attach('file', path.join(fixtures, 'valid.csv'), { contentType: 'text/csv' });
    const retried = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Upload-Request-ID', requestId)
      .attach('file', path.join(fixtures, 'valid.csv'), { contentType: 'text/csv' });

    expect(first.status).toBe(201);
    expect(retried.status).toBe(201);
    expect(retried.body.data.id).toBe(first.body.data.id);
    expect(await Dataset.countDocuments({ uploadedBy: owner._id })).toBe(1);
    const dataset = await Dataset.findById(first.body.data.id).lean();
    uploadedFiles.add(dataset.storagePath);
  });

  test('deduplicates concurrent upload attempts with the same request id', async () => {
    await Dataset.syncIndexes();
    const requestId = 'upload-concurrent-regression-0001';
    const submit = () => request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Upload-Request-ID', requestId)
      .attach('file', path.join(fixtures, 'valid.csv'), { contentType: 'text/csv' });

    const [first, second] = await Promise.all([submit(), submit()]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(await Dataset.countDocuments({ uploadedBy: owner._id })).toBe(1);
    const dataset = await Dataset.findById(first.body.data.id).lean();
    uploadedFiles.add(dataset.storagePath);
  });

  test('accepts a one-column CSV as a valid dataset', async () => {
    const upload = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', path.join(fixtures, 'one-column.csv'), { contentType: 'text/csv' });
    expect(upload.status).toBe(201);

    const preview = await request(app)
      .get(`/api/datasets/${upload.body.data.id}/preview`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ rowCount: 3, columnCount: 1 });
    expect(preview.body.data.columns[0]).toMatchObject({ key: 'day', inferredType: 'date' });

    const recommendations = await request(app)
      .get(`/api/analytics/${upload.body.data.id}/recommendations`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(recommendations.status).toBe(200);
    expect(recommendations.body.data.map((visual) => visual.type)).toEqual(['kpi', 'table']);
  });

  test('rejects a header-only one-column CSV at upload', async () => {
    const upload = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('day\n', 'utf8'), { filename: 'header-only.csv', contentType: 'text/csv' });
    expect(upload.status).toBe(400);
  });

  test('accepts and parses valid XLSX', async () => {
    const xlsx = await createValidXlsxBuffer();
    const upload = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', xlsx, {
        filename: 'readings.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(upload.status).toBe(201);
    const dataset = await Dataset.findById(upload.body.data.id).lean();
    uploadedFiles.add(dataset.storagePath);

    const schema = await request(app)
      .get(`/api/datasets/${upload.body.data.id}/schema`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(schema.status).toBe(200);
    expect(schema.body.data).toMatchObject({ parserType: 'XLSX', sheetName: 'Readings', columnCount: 3 });
  });

  test('rejects malformed and invalid uploads using content validation', async () => {
    const fakeXlsx = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('not a workbook'), {
        filename: 'fake.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(fakeXlsx.status).toBe(400);
    expect(fakeXlsx.body.message).toMatch(/content is invalid/i);

    const invalidType = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('hello'), { filename: 'notes.txt', contentType: 'text/plain' });
    expect(invalidType.status).toBe(400);
  });

  test('allows only the owner; another user and an administrator both get 404', async () => {
    const upload = await uploadCsv(ownerToken);
    const url = `/api/datasets/${upload.body.data.id}/schema`;
    expect((await request(app).get(url).set('Authorization', `Bearer ${ownerToken}`)).status).toBe(200);
    expect((await request(app).get(url).set('Authorization', `Bearer ${otherToken}`)).status).toBe(404);
    expect((await request(app).get(url).set('Authorization', `Bearer ${adminToken}`)).status).toBe(404);
  });

  test('retrieves and compares inferred schemas', async () => {
    const left = await uploadCsv(ownerToken);
    const right = await uploadCsv(ownerToken);
    const comparison = await request(app)
      .get('/api/datasets/compare')
      .query({ leftUploadId: left.body.data.id, rightUploadId: right.body.data.id })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(comparison.status).toBe(200);
    expect(comparison.body.data.summary).toEqual({
      addedColumns: 0,
      removedColumns: 0,
      datatypeChanges: 0,
      reorderedColumns: 0,
      renamedColumns: 0,
      confidenceChanges: 0,
    });
  });
});

describe('generic analytics engine', () => {
  test('publishes verified telemetry field units without assigning units to generic fields', async () => {
    const telemetryCsv = Buffer.from(
      'Meter ID,Date Rx,Gas Consumption (m3),Battery Voltage (V),NB-IoT RSSI,Meter Internal Temperature (°C),Total Consumption\nM1,2026-07-01,1.2,3.8,88,24,120\nM2,2026-07-02,1.4,3.7,91,25,121\n',
    );
    const telemetryUpload = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', telemetryCsv, { filename: 'telemetry-units.csv', contentType: 'text/csv' });
    expect(telemetryUpload.status).toBe(201);
    uploadedFiles.add((await Dataset.findById(telemetryUpload.body.data.id).lean()).storagePath);

    const telemetryMetadata = await request(app)
      .get(`/api/analytics/${telemetryUpload.body.data.id}/metadata`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const telemetryFields = telemetryMetadata.body.data.sheets[0].fields;
    expect(telemetryFields.find((field) => field.key === 'gas_consumption_m3')).toMatchObject({ displayLabel: 'Gas Consumption', unit: 'm³' });
    expect(telemetryFields.find((field) => field.key === 'battery_voltage_v')).toMatchObject({ displayLabel: 'Battery Voltage', unit: 'V' });
    expect(telemetryFields.find((field) => field.key === 'nb_iot_rssi')).toMatchObject({ displayLabel: 'NB-IoT RSSI (raw)' });
    expect(telemetryFields.find((field) => field.key === 'total_consumption')).toMatchObject({ displayLabel: 'Total Consumption (raw)' });
    expect(telemetryFields.find((field) => /temperature/i.test(field.label))).toMatchObject({ unit: '°C' });

    const genericUpload = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('Date,Consumption,Amount\n2026-07-01,12,50\n2026-07-02,14,55\n'), {
        filename: 'generic-measures.csv', contentType: 'text/csv',
      });
    expect(genericUpload.status).toBe(201);
    uploadedFiles.add((await Dataset.findById(genericUpload.body.data.id).lean()).storagePath);
    const genericMetadata = await request(app)
      .get(`/api/analytics/${genericUpload.body.data.id}/metadata`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(genericMetadata.body.data.sheets[0].fields.every((field) => !field.unit && !field.displayLabel)).toBe(true);
  });

  test('discovers sheets, recommends visuals, aggregates data, and persists definitions', async () => {
    const xlsx = await createMultiSheetAnalyticsBuffer();
    const upload = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', xlsx, {
        filename: 'mixed-analytics.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(upload.status).toBe(201);
    const dataset = await Dataset.findById(upload.body.data.id).lean();
    uploadedFiles.add(dataset.storagePath);
    const base = `/api/analytics/${upload.body.data.id}`;

    expect((await request(app).get(`${base}/metadata`)).status).toBe(401);
    expect((await request(app).get(`${base}/metadata`).set('Authorization', `Bearer ${otherToken}`)).status).toBe(404);

    const metadata = await request(app).get(`${base}/metadata`).set('Authorization', `Bearer ${ownerToken}`);
    expect(metadata.status).toBe(200);
    expect(metadata.body.data.sheets.map((sheet) => sheet.sheetName)).toEqual(['Energy', 'Assets']);
    expect(metadata.body.data.sheets[0].fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'timestamp', classification: 'datetime' }),
      expect.objectContaining({ key: 'measurement', classification: 'numeric' }),
      expect.objectContaining({ key: 'meter_id', classification: 'identifier' }),
      expect.objectContaining({ key: 'push_key_usage', classification: 'numeric' }),
    ]));

    const emptyWorkspace = await request(app)
      .get(`${base}/workspace`)
      .query({ sheet: 'Energy' })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(emptyWorkspace.status).toBe(200);
    expect(emptyWorkspace.body.data).toMatchObject({ sheetName: 'Energy', visuals: [], saved: true });
    expect((await request(app).get(`${base}/workspace`).query({ sheet: 'Energy' }).set('Authorization', `Bearer ${otherToken}`)).status).toBe(404);

    await request(app).get(`${base}/workspace`).query({ sheet: 'Assets' }).set('Authorization', `Bearer ${ownerToken}`);
    const preferred = await request(app).get(`${base}/workspace`).set('Authorization', `Bearer ${ownerToken}`);
    expect(preferred.body.data.sheetName).toBe('Assets');

    const recommendations = await request(app)
      .get(`${base}/recommendations`)
      .query({ sheet: 'Energy' })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(recommendations.status).toBe(200);
    expect(recommendations.body.data.map((visual) => visual.type)).toEqual(expect.arrayContaining(['kpi', 'line', 'histogram']));

    const regenerated = await request(app)
      .get(`${base}/recommendations`)
      .query({ sheet: 'Energy' })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(regenerated.status).toBe(200);
    expect(regenerated.body.data.map((visual) => visual.id)).toEqual(recommendations.body.data.map((visual) => visual.id));
    expect(new Set(recommendations.body.data.map((visual) => visual.id)).size).toBe(recommendations.body.data.length);
    for (const visual of recommendations.body.data) {
      expect(visual.id).toMatch(/^gen-[0-9a-f]{16}$/);
    }

    const aggregate = await request(app)
      .post(`${base}/query`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ type: 'column', sheet: 'Energy', xField: 'site', yField: 'measurement', aggregation: 'average', sort: 'metricDesc', topN: 5 });
    expect(aggregate.status).toBe(200);
    expect(aggregate.body.data.data).toEqual([
      expect.objectContaining({ x: 'South', value: 30 }),
      expect.objectContaining({ x: 'North', value: 15 }),
    ]);

    const dateEqualsDay = await request(app)
      .post(`${base}/query`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        type: 'kpi',
        sheet: 'Energy',
        yField: 'measurement',
        aggregation: 'sum',
        filters: [{ field: 'timestamp', operator: 'equals', value: '2026-07-07' }],
      });
    expect(dateEqualsDay.status).toBe(200);
    expect(dateEqualsDay.body.data.data[0]).toMatchObject({ value: 50 });

    const dateEqualsOtherDay = await request(app)
      .post(`${base}/query`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        type: 'kpi',
        sheet: 'Energy',
        yField: 'measurement',
        aggregation: 'sum',
        filters: [{ field: 'timestamp', operator: 'equals', value: '2026-07-06' }],
      });
    expect(dateEqualsOtherDay.status).toBe(200);
    expect(dateEqualsOtherDay.body.data.data[0]).toMatchObject({ value: 10 });

    const workspace = await request(app)
      .put(`${base}/workspace`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sheet: 'Energy', visuals: recommendations.body.data.slice(0, 2) });
    expect(workspace.status).toBe(200);
    expect(workspace.body.data.visuals).toHaveLength(2);
    expect(workspace.body.data.analysisUpdatedAt).toBeTruthy();
    const reopened = await request(app).get(`${base}/workspace`).query({ sheet: 'Energy' }).set('Authorization', `Bearer ${ownerToken}`);
    expect(reopened.body.data.visuals).toHaveLength(2);

    const history = await request(app).get('/api/upload').set('Authorization', `Bearer ${ownerToken}`);
    expect(history.body.data.find((entry) => entry.id === upload.body.data.id)).toMatchObject({
      lastSheet: 'Energy',
      savedWorkspaceCount: 1,
      lastAnalyzedAt: expect.any(String),
    });

    const reportBase = `/api/reports/${upload.body.data.id}/analytics`;
    const report = await request(app).get(reportBase).set('Authorization', `Bearer ${ownerToken}`);
    expect(report.status).toBe(200);
    expect(report.body.data.report.visuals).toHaveLength(2);
    expect(report.body.data.report.visuals[0].result.data.length).toBeGreaterThan(0);
    expect((await request(app).get(`${reportBase}/pdf`).set('Authorization', `Bearer ${ownerToken}`)).status).toBe(200);
    expect((await request(app).get(`${reportBase}/csv`).set('Authorization', `Bearer ${ownerToken}`)).status).toBe(200);
    const analyticsXlsx = await request(app).get(`${reportBase}/xlsx`).set('Authorization', `Bearer ${ownerToken}`).buffer(true).parse(binaryParser);
    expect(analyticsXlsx.status).toBe(200);
    expect(analyticsXlsx.body.subarray(0, 2).toString()).toBe('PK');

    const dashboard = await request(app)
      .get(`/api/reports/${upload.body.data.id}/dashboard`)
      .query({ includeVisuals: true })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.report).toMatchObject({
      visualsIncluded: true,
      sheetName: 'Energy',
      workspaceModifiedAt: expect.any(String),
      narrative: expect.stringContaining('current saved visuals'),
      methodology: expect.arrayContaining([expect.stringContaining('saved Energy workspace')]),
    });
    expect(dashboard.body.data.report.visuals).toHaveLength(2);
    expect(dashboard.body.data.report.visuals[0].definition).toMatchObject(
      workspace.body.data.visuals[0],
    );

    const dashboardWithoutVisuals = await request(app)
      .get(`/api/reports/${upload.body.data.id}/dashboard`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(dashboardWithoutVisuals.body.data.report.visuals).toEqual([]);
    expect(dashboardWithoutVisuals.body.data.report.visualsIncluded).toBe(false);
  });
});

describe('reporting and rate limiting', () => {
  test('exports every saved visual beyond eight and preserves detail-table rows in CSV', async () => {
    const upload = await uploadCsv(ownerToken);
    const id = upload.body.data.id;
    const metadata = await request(app).get(`/api/analytics/${id}/metadata`).set('Authorization', `Bearer ${ownerToken}`);
    const sheet = metadata.body.data.defaultSheet;
    const visuals = Array.from({ length: 10 }, (_, index) => ({
      id: `qa-${index}`, title: `QA visual ${index + 1}`, type: 'table', sheet, aggregation: 'count', topN: 10,
    }));
    expect((await request(app).put(`/api/analytics/${id}/workspace`).set('Authorization', `Bearer ${ownerToken}`).send({ sheet, visuals })).status).toBe(200);
    const base = `/api/reports/${id}/analytics`;
    const report = await request(app).get(base).set('Authorization', `Bearer ${ownerToken}`);
    expect(report.body.data.report.visuals).toHaveLength(10);

    // CSV Export verification
    const csv = await request(app).get(`${base}/csv`).set('Authorization', `Bearer ${ownerToken}`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Section,Visualization,Visualization Type,Dimension,Metric,Aggregation,Category,Value');
    expect(csv.text).toContain('QA visual 10');
    expect(csv.text).toContain('meter_id');
    expect(csv.text).not.toContain('Returned Row');
    expect(csv.text).not.toContain('{"x":');

    // XLSX Export verification
    const xlsx = await request(app).get(`${base}/xlsx`).set('Authorization', `Bearer ${ownerToken}`).buffer(true).parse(binaryParser);
    expect(xlsx.status).toBe(200);
    const sheetNames = await readSheetNames(xlsx.body);
    expect(sheetNames[0]).toBe('Dashboard');
    expect(sheetNames.some((name) => name.includes('Data'))).toBe(true);

    // PDF Export verification
    const pdf = await request(app).get(`${base}/pdf`).set('Authorization', `Bearer ${ownerToken}`).buffer(true).parse(binaryParser);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');
    expect(pdf.body.length).toBeGreaterThan(1000);
  });

  test('authorizes report access and generates PDF, CSV, and XLSX exports', async () => {
    const upload = await uploadCsv(ownerToken);
    const base = `/api/reports/${upload.body.data.id}/profile`;
    expect((await request(app).get(base)).status).toBe(401);
    expect((await request(app).get(base).set('Authorization', `Bearer ${otherToken}`)).status).toBe(404);

    const report = await request(app).get(base).set('Authorization', `Bearer ${ownerToken}`);
    expect(report.body.data.report.columns[0].inferredType).toBeTruthy();
    expect(report.status).toBe(200);
    expect(report.body.data.report.summary.totalRows).toBe(3);
    expect(report.body.data.report.narrative).toContain('3 rows');
    expect(report.body.data.report.methodology).toEqual(expect.arrayContaining([
      expect.stringContaining('persisted profile'),
      expect.stringContaining('interquartile-range rule'),
    ]));
    expect(report.body.data.report.qualityExplanation).toContain('mean of completeness and validity');

    const pdf = await request(app).get(`${base}/pdf`).set('Authorization', `Bearer ${ownerToken}`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');

    const csv = await request(app).get(`${base}/csv`).set('Authorization', `Bearer ${ownerToken}`);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Smart Meter Platform');
    expect(csv.text).toContain('Methodology');
    expect(csv.text).toContain('Summary');

    const xlsx = await request(app)
      .get(`${base}/xlsx`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(xlsx.status).toBe(200);
    expect(xlsx.body.subarray(0, 2).toString()).toBe('PK');
  });

  test('returns 429 after configured login limit', async () => {
    const limitedApp = createApp({
      ...env,
      rateLimits: { ...env.rateLimits, auth: { windowMs: 60_000, max: 2 } },
    });
    const payload = { email: 'limited@example.test', password: testPassword('wrong') };
    expect((await request(limitedApp).post('/api/auth/login').send(payload)).status).toBe(401);
    expect((await request(limitedApp).post('/api/auth/login').send(payload)).status).toBe(401);
    const limited = await request(limitedApp).post('/api/auth/login').send(payload);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });
});
