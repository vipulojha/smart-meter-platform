// @vitest-environment node
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from './app.js';
import { disconnectDatabase, startInMemoryDatabase } from './config/db.js';
import Dataset from './models/Dataset.js';
import User from './models/User.js';
import { hashPassword, requestPasswordReset } from './services/auth/authService.js';
import { createMultiSheetAnalyticsBuffer } from './test/fixtureFactory.js';
const env = {
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'isolation-audit-secret-key-that-is-long-enough-for-tests',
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
let adminUser;
let tokenA;
let tokenB;
let adminToken;
let datasetAId;
let datasetBId;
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

async function login(email) {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password: testPassword('primary') });
  return response.body.token;
}

async function uploadSampleWorkbook(token, filename = 'energy-data.xlsx') {
  const buffer = await createMultiSheetAnalyticsBuffer();
  const response = await request(app)
    .post('/api/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', buffer, {
      filename,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  if (response.body.data?.id) {
    const dataset = await Dataset.findById(response.body.data.id).lean();
    if (dataset?.storagePath) {
      uploadedFiles.add(dataset.storagePath);
    }
  }
  return response;
}

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();

  userA = await createUser('usera@example.test', 'ANALYST');
  userB = await createUser('userb@example.test', 'ANALYST');
  adminUser = await createUser('admin@example.test', 'ADMIN');

  tokenA = await login(userA.email);
  tokenB = await login(userB.email);
  adminToken = await login(adminUser.email);

  const uploadA = await uploadSampleWorkbook(tokenA, 'usera-dataset.xlsx');
  expect(uploadA.status).toBe(201);
  datasetAId = uploadA.body.data.id;

  const uploadB = await uploadSampleWorkbook(tokenB, 'userb-dataset.xlsx');
  expect(uploadB.status).toBe(201);
  datasetBId = uploadB.body.data.id;

  // Pre-seed workspace for both users
  await request(app)
    .put(`/api/analytics/${datasetAId}/workspace`)
    .set('Authorization', `Bearer ${tokenA}`)
    .send({
      sheet: 'Energy',
      visuals: [
        {
          id: 'vis-a-1',
          title: 'User A Energy Visual',
          type: 'column',
          xField: 'site',
          yField: 'measurement',
          aggregation: 'sum',
        },
      ],
    })
    .expect(200);

  await request(app)
    .put(`/api/analytics/${datasetBId}/workspace`)
    .set('Authorization', `Bearer ${tokenB}`)
    .send({
      sheet: 'Energy',
      visuals: [
        {
          id: 'vis-b-1',
          title: 'User B Energy Visual',
          type: 'column',
          xField: 'site',
          yField: 'measurement',
          aggregation: 'average',
        },
      ],
    })
    .expect(200);
});

afterAll(async () => {
  for (const file of uploadedFiles) {
    await fs.rm(file, { force: true });
  }
  await disconnectDatabase();
});

describe('Cross-User Data Isolation and Server-Side Ownership Enforcement', () => {
  describe('User A Authorized Operations', () => {
    test('User A can list only their own datasets', async () => {
      const res = await request(app)
        .get('/api/upload')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(datasetAId);
      expect(res.body.data[0].originalName).toBe('usera-dataset.xlsx');
    });

    test('User A can access their own dataset preview, schema, and profile', async () => {
      const details = await request(app)
        .get(`/api/datasets/${datasetAId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(details.status).toBe(200);

      const preview = await request(app)
        .get(`/api/datasets/${datasetAId}/preview`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(preview.status).toBe(200);

      const schema = await request(app)
        .get(`/api/datasets/${datasetAId}/schema`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(schema.status).toBe(200);

      const profile = await request(app)
        .get(`/api/datasets/${datasetAId}/profile`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(profile.status).toBe(200);

      const columns = await request(app)
        .get(`/api/datasets/${datasetAId}/columns`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(columns.status).toBe(200);
    });

    test('User A can access their own analytics and workspace', async () => {
      const meta = await request(app)
        .get(`/api/analytics/${datasetAId}/metadata`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(meta.status).toBe(200);

      const recs = await request(app)
        .get(`/api/analytics/${datasetAId}/recommendations`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(recs.status).toBe(200);

      const query = await request(app)
        .post(`/api/analytics/${datasetAId}/query`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          type: 'column',
          sheet: 'Energy',
          xField: 'site',
          yField: 'measurement',
          aggregation: 'sum',
        });
      expect(query.status).toBe(200);

      const ws = await request(app)
        .get(`/api/analytics/${datasetAId}/workspace`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(ws.status).toBe(200);
      expect(ws.body.data.visuals[0].title).toBe('User A Energy Visual');
    });

    test('generic dataset metadata carries the section vocabulary but no smart-meter operational rules', async () => {
      const meta = await request(app)
        .get(`/api/analytics/${datasetAId}/metadata`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(meta.status).toBe(200);
      expect(meta.body.data.domainMode).toBe('generic');

      // Dashboard section structure is generic and always published.
      expect(meta.body.data.sections).toBeTruthy();
      expect(Object.values(meta.body.data.sections)).toContain('Overview & Key Metrics');

      // Smart-meter operational rules must not leak into a generic dataset.
      expect(meta.body.data.operationalThresholds).toBeUndefined();
      expect(meta.body.data.domainMetrics).toBeUndefined();
      expect(meta.body.data.operationalSummary).toBeFalsy();
    });

    test('User A can generate and export their own reports', async () => {
      const profileReport = await request(app)
        .get(`/api/reports/${datasetAId}/profile`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(profileReport.status).toBe(200);

      const qualityReport = await request(app)
        .get(`/api/reports/${datasetAId}/quality`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(qualityReport.status).toBe(200);

      const dashboardReport = await request(app)
        .get(`/api/reports/${datasetAId}/dashboard`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(dashboardReport.status).toBe(200);

      const analyticsReport = await request(app)
        .get(`/api/reports/${datasetAId}/analytics`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(analyticsReport.status).toBe(200);

      const pdf = await request(app)
        .get(`/api/reports/${datasetAId}/profile/pdf`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(pdf.status).toBe(200);

      const csv = await request(app)
        .get(`/api/reports/${datasetAId}/profile/csv`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(csv.status).toBe(200);

      const xlsx = await request(app)
        .get(`/api/reports/${datasetAId}/profile/xlsx`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser);
      expect(xlsx.status).toBe(200);
    });
  });

  describe('User B Authorized Operations', () => {
    test('User B can list only their own datasets', async () => {
      const res = await request(app)
        .get('/api/upload')
        .set('Authorization', `Bearer ${tokenB}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(datasetBId);
      expect(res.body.data[0].originalName).toBe('userb-dataset.xlsx');
    });

    test('User B can access their own dataset and reports', async () => {
      expect((await request(app).get(`/api/datasets/${datasetBId}`).set('Authorization', `Bearer ${tokenB}`)).status).toBe(200);
      expect((await request(app).get(`/api/datasets/${datasetBId}/preview`).set('Authorization', `Bearer ${tokenB}`)).status).toBe(200);
      expect((await request(app).get(`/api/analytics/${datasetBId}/workspace`).set('Authorization', `Bearer ${tokenB}`)).body.data.visuals[0].title).toBe('User B Energy Visual');
    });
  });

  describe('Cross-User Attack Vectors (User A attacking User B dataset)', () => {
    test('User A cannot access User B dataset details via /api/datasets/:id or /api/upload/:id', async () => {
      const resDatasets = await request(app)
        .get(`/api/datasets/${datasetBId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(resDatasets.status).toBe(403);
      expect(resDatasets.body.error.message).toBe('You do not have access to this dataset.');
      expect(JSON.stringify(resDatasets.body)).not.toContain('userb-dataset.xlsx');

      const resUpload = await request(app)
        .get(`/api/upload/${datasetBId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(resUpload.status).toBe(403);
      expect(resUpload.body.error.message).toBe('You do not have access to this dataset.');
      expect(JSON.stringify(resUpload.body)).not.toContain('userb-dataset.xlsx');
    });

    test('User A cannot access User B preview, schema, profile, or columns', async () => {
      const preview = await request(app)
        .get(`/api/datasets/${datasetBId}/preview`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(preview.status).toBe(403);
      expect(preview.body.error.message).toBe('You do not have access to this dataset.');

      const schema = await request(app)
        .get(`/api/datasets/${datasetBId}/schema`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(schema.status).toBe(403);
      expect(schema.body.error.message).toBe('You do not have access to this dataset.');

      const profile = await request(app)
        .get(`/api/datasets/${datasetBId}/profile`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(profile.status).toBe(403);
      expect(profile.body.error.message).toBe('You do not have access to this dataset.');

      const columns = await request(app)
        .get(`/api/datasets/${datasetBId}/columns`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(columns.status).toBe(403);
      expect(columns.body.error.message).toBe('You do not have access to this dataset.');
    });

    test('User A cannot compare schema using User B dataset ID (left or right)', async () => {
      const foreignRight = await request(app)
        .get('/api/datasets/compare')
        .query({ leftUploadId: datasetAId, rightUploadId: datasetBId })
        .set('Authorization', `Bearer ${tokenA}`);
      expect(foreignRight.status).toBe(403);

      const foreignLeft = await request(app)
        .get('/api/datasets/compare')
        .query({ leftUploadId: datasetBId, rightUploadId: datasetAId })
        .set('Authorization', `Bearer ${tokenA}`);
      expect(foreignLeft.status).toBe(403);
    });

    test('User A cannot query or read analytics metadata from User B dataset', async () => {
      const meta = await request(app)
        .get(`/api/analytics/${datasetBId}/metadata`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(meta.status).toBe(403);

      const recs = await request(app)
        .get(`/api/analytics/${datasetBId}/recommendations`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(recs.status).toBe(403);

      const query = await request(app)
        .post(`/api/analytics/${datasetBId}/query`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          type: 'column',
          sheet: 'Energy',
          xField: 'site',
          yField: 'measurement',
          aggregation: 'average',
        });
      expect(query.status).toBe(403);
    });

    test('User A cannot view or overwrite User B workspace definitions', async () => {
      const getWs = await request(app)
        .get(`/api/analytics/${datasetBId}/workspace`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(getWs.status).toBe(403);

      const saveWs = await request(app)
        .put(`/api/analytics/${datasetBId}/workspace`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          sheet: 'Energy',
          visuals: [{ id: 'hacked-vis', title: 'Tampered Visual' }],
        });
      expect(saveWs.status).toBe(403);

      // Verify User B workspace was not modified
      const checkWs = await request(app)
        .get(`/api/analytics/${datasetBId}/workspace`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(checkWs.status).toBe(200);
      expect(checkWs.body.data.visuals[0].title).toBe('User B Energy Visual');
    });

    test('User A cannot access recommendations for User B dataset', async () => {
      const recs = await request(app)
        .get(`/api/recommendations/datasets/${datasetBId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(recs.status).toBe(403);
    });

    test('User A cannot generate or export reports for User B dataset', async () => {
      const reports = ['profile', 'quality', 'dashboard', 'analytics'];
      for (const rep of reports) {
        const res = await request(app)
          .get(`/api/reports/${datasetBId}/${rep}`)
          .set('Authorization', `Bearer ${tokenA}`);
        expect(res.status).toBe(403);

        const pdf = await request(app)
          .get(`/api/reports/${datasetBId}/${rep}/pdf`)
          .set('Authorization', `Bearer ${tokenA}`);
        expect(pdf.status).toBe(403);

        const csv = await request(app)
          .get(`/api/reports/${datasetBId}/${rep}/csv`)
          .set('Authorization', `Bearer ${tokenA}`);
        expect(csv.status).toBe(403);

        const xlsx = await request(app)
          .get(`/api/reports/${datasetBId}/${rep}/xlsx`)
          .set('Authorization', `Bearer ${tokenA}`);
        expect(xlsx.status).toBe(403);
      }
    });

    test('User A cannot run meter drilldown against User B dataset, and never receives a payload', async () => {
      const forbidden = await request(app)
        .get(`/api/analytics/${datasetBId}/meter-drilldown`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(forbidden.status).toBe(403);
      expect(forbidden.body.data).toBeUndefined();
      expect(forbidden.body.error?.message ?? forbidden.body.message).toBeTruthy();

      // Ownership is enforced before any domain or filter handling, so an
      // attacker cannot use the drilldown response shape to fingerprint data.
      const forgedSheet = await request(app)
        .get(`/api/analytics/${datasetBId}/meter-drilldown?sheet=Energy&page=1&pageSize=200&onlyExceptions=true`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(forgedSheet.status).toBe(403);
      expect(JSON.stringify(forgedSheet.body)).not.toContain('measurement');
    });
  });

  describe('Payload and Parameter Tampering Resistance', () => {
    test('Server ignores client-submitted uploadedBy and forces authenticated principal', async () => {
      const buffer = await createMultiSheetAnalyticsBuffer();
      const res = await request(app)
        .post('/api/upload')
        .set('Authorization', `Bearer ${tokenA}`)
        .field('uploadedBy', userB._id.toString())
        .field('userId', userB._id.toString())
        .attach('file', buffer, {
          filename: 'spoof-test.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(res.status).toBe(201);
      const datasetId = res.body.data.id;

      const created = await Dataset.findById(datasetId).lean();
      uploadedFiles.add(created.storagePath);
      expect(created.uploadedBy.toString()).toBe(userA._id.toString());
      expect(created.uploadedBy.toString()).not.toBe(userB._id.toString());
    });

    test('Server ignores client-submitted userId in workspace save', async () => {
      const res = await request(app)
        .put(`/api/analytics/${datasetAId}/workspace`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          sheet: 'Energy',
          userId: userB._id.toString(),
          visuals: [
            {
              id: 'vis-spoofed',
              title: 'Spoofed User ID',
              type: 'column',
              xField: 'site',
              yField: 'measurement',
              aggregation: 'sum',
            },
          ],
        });

      expect(res.status).toBe(200);

      // User B should NOT see this workspace
      const userBWs = await request(app)
        .get(`/api/analytics/${datasetAId}/workspace`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(userBWs.status).toBe(403);
    });
  });

  describe('Password Recovery Security and Resistance to Account Enumeration', () => {
    test('A, B, C: Forgot password returns identical safe response for existent and non-existent accounts without leaking secrets', async () => {
      const existing = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: userA.email });

      expect(existing.status).toBe(200);
      expect(existing.body).toEqual({
        success: true,
        message: 'If an account exists for this address, password reset instructions have been generated.',
      });
      expect(existing.body.resetToken).toBeUndefined();
      expect(existing.body.user).toBeUndefined();
      expect(existing.body.id).toBeUndefined();

      const nonExistent = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'nonexistent-account@example.test' });

      expect(nonExistent.status).toBe(200);
      expect(nonExistent.body).toEqual(existing.body);

      // Supports username as identifier as well
      const withUsername = await request(app)
        .post('/api/auth/forgot-password')
        .send({ username: userA.email });
      expect(withUsername.status).toBe(200);
      expect(withUsername.body).toEqual(existing.body);
    });

    test('D: Secure single-use token generation with SHA-256 storage and 1-hour expiration', async () => {
      const result = await requestPasswordReset(userA.email);
      expect(result._rawToken).toBeTruthy();

      const userInDb = await User.findOne({ email: userA.email })
        .select('+resetPasswordToken +resetPasswordExpires');
      expect(userInDb.resetPasswordToken).toBeTruthy();
      expect(userInDb.resetPasswordToken).not.toBe(result._rawToken);
      expect(userInDb.resetPasswordExpires.getTime()).toBeGreaterThan(Date.now() + 50 * 60 * 1000);
      expect(userInDb.resetPasswordExpires.getTime()).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000);
    });

    test('E: Expired token is rejected', async () => {
      const result = await requestPasswordReset(userA.email);
      const rawToken = result._rawToken;

      // Manually set expiration to the past
      await User.updateOne(
        { email: userA.email },
        { resetPasswordExpires: new Date(Date.now() - 1000) },
      );

      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: testPassword('reset-new') });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/invalid or expired/i);
    });

    test('F: Invalid token is rejected', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: 'completely-invalid-token-12345', password: testPassword('reset-new') });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/invalid or expired/i);
    });

    test('G, H, I, J: Successful reset, token invalidation, old password rejection, new password acceptance', async () => {
      const result = await requestPasswordReset(userA.email);
      const rawToken = result._rawToken;

      // H: Successful reset
      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: testPassword('reset-brand-new') });
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.success).toBe(true);

      // G: Reused token rejected after successful reset
      const reuseRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: testPassword('reset-retry') });
      expect(reuseRes.status).toBe(400);
      expect(reuseRes.body.message).toMatch(/invalid or expired/i);

      // I: Old password no longer works
      const oldLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: userA.email, password: testPassword('primary') });
      expect(oldLogin.status).toBe(401);

      // J: New password works
      const newLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: userA.email, password: testPassword('reset-brand-new') });
      expect(newLogin.status).toBe(200);
      expect(newLogin.body.token).toBeTruthy();
    });

    test('K: Rate limiting remains active on forgot-password endpoint', async () => {
      const rateLimitedApp = createApp({
        ...env,
        rateLimits: { ...env.rateLimits, auth: { windowMs: 60_000, max: 2 } },
      });

      const payload = { email: userA.email };
      expect((await request(rateLimitedApp).post('/api/auth/forgot-password').send(payload)).status).toBe(200);
      expect((await request(rateLimitedApp).post('/api/auth/forgot-password').send(payload)).status).toBe(200);

      const rateLimited = await request(rateLimitedApp)
        .post('/api/auth/forgot-password')
        .send(payload);

      expect(rateLimited.status).toBe(429);
      expect(rateLimited.body.error.code).toBe('RATE_LIMITED');
    });

    test('Password hashes and secrets are never returned by any endpoint', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: userA.email, password: testPassword('primary') });
      expect(loginRes.body.user).not.toHaveProperty('passwordHash');
      expect(loginRes.body.user).not.toHaveProperty('resetPasswordToken');
      expect(loginRes.body.user).not.toHaveProperty('resetPasswordExpires');

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(meRes.body.user).not.toHaveProperty('passwordHash');
      expect(meRes.body.user).not.toHaveProperty('resetPasswordToken');

      const adminUsers = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminUsers.body.data[0]).not.toHaveProperty('passwordHash');
      expect(adminUsers.body.data[0]).not.toHaveProperty('resetPasswordToken');
    });
  });
});
