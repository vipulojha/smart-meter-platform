// @vitest-environment node
import { Buffer } from 'node:buffer';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from './app.js';
import { disconnectDatabase, startInMemoryDatabase } from './config/db.js';
import Dataset from './models/Dataset.js';
import User from './models/User.js';
import { hashPassword } from './services/auth/authService.js';

const GENERATION_MAX = 2;
const HISTORY_MAX = 4;
const env = {
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'report-rate-limit-test-secret-key-long-enough',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 100 },
    upload: { windowMs: 60_000, max: 100 },
    report: { windowMs: 60_000, max: GENERATION_MAX },
    reportHistory: { windowMs: 60_000, max: HISTORY_MAX },
    recommendation: { windowMs: 60_000, max: 100 },
    analytics: { windowMs: 60_000, max: 100 },
  },
};
const password = `${'primary'}-Passw0rd-2026`;
let app;
let token;
let datasetId;
let storagePath;

beforeAll(async () => {
  await startInMemoryDatabase();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  // A fresh app per test gives each test fresh limiter counters.
  app = createApp(env);
  await User.create({ name: 'R', email: 'r@example.test', passwordHash: await hashPassword(password), role: 'ANALYST' });
  token = (await request(app).post('/api/auth/login').send({ email: 'r@example.test', password })).body.token;
  const upload = await request(app)
    .post('/api/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', Buffer.from('meter_id,reading\nM-1,1\nM-2,2\n'), { filename: 'r.csv', contentType: 'text/csv' });
  datasetId = upload.body.data.id;
  storagePath = (await Dataset.findById(datasetId).lean()).storagePath;
});

afterAll(async () => {
  if (storagePath) await fs.rm(storagePath, { force: true });
  await disconnectDatabase();
});

const history = () => request(app).get('/api/reports/reconciliation/history').set('Authorization', `Bearer ${token}`);
const generate = () => request(app).get(`/api/reports/${datasetId}/profile`).set('Authorization', `Bearer ${token}`);

test('browsing history does not consume the report generation allowance', async () => {
  for (let i = 0; i < HISTORY_MAX; i += 1) {
    expect((await history()).status).toBe(200);
  }
  for (let i = 0; i < GENERATION_MAX; i += 1) {
    expect((await generate()).status).toBe(200);
  }
});

test('generation stays rate limited and exhausting it leaves history usable', async () => {
  for (let i = 0; i < GENERATION_MAX; i += 1) {
    expect((await generate()).status).toBe(200);
  }
  const limited = await generate();
  expect(limited.status).toBe(429);
  expect(limited.body.error.code).toBe('RATE_LIMITED');
  expect((await history()).status).toBe(200);
});

test('history has its own independent limit', async () => {
  for (let i = 0; i < HISTORY_MAX; i += 1) {
    expect((await history()).status).toBe(200);
  }
  const limited = await history();
  expect(limited.status).toBe(429);
  expect(limited.body.message).toBe('Too many report history requests. Please try again later.');
});

test('history still requires authentication', async () => {
  expect((await request(app).get('/api/reports/reconciliation/history')).status).toBe(401);
});
