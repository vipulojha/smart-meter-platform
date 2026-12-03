// @vitest-environment node
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from './app.js';
import { disconnectDatabase, startInMemoryDatabase } from './config/db.js';
import { PERMISSIONS, hasPermission } from './config/permissions.js';
import AuditLog from './models/AuditLog.js';
import Dataset from './models/Dataset.js';
import DatasetGrant from './models/DatasetGrant.js';
import GeneratedReport from './models/GeneratedReport.js';
import User from './models/User.js';
import { hashPassword } from './services/auth/authService.js';
import { updateUser } from './services/users/userManagementService.js';
import { createSgmTelemetryBuffer } from './test/fixtureFactory.js';

const env = {
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'access-grant-test-secret-key-that-is-long-enough',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 500 },
    upload: { windowMs: 60_000, max: 500 },
    report: { windowMs: 60_000, max: 500 },
    reportHistory: { windowMs: 60_000, max: 500 },
    grant: { windowMs: 60_000, max: 500 },
    recommendation: { windowMs: 60_000, max: 500 },
    analytics: { windowMs: 60_000, max: 500 },
  },
};

const testPassword = (stem) => `${stem}-Passw0rd-2026`;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let app;
const tokens = {};
const users = {};
let ownerDatasetId;
const uploadedFiles = new Set();

async function createUser(key, role) {
  users[key] = await User.create({
    name: key,
    email: `${key}@example.test`,
    passwordHash: await hashPassword(testPassword('primary')),
    role,
    status: 'ACTIVE',
  });
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: `${key}@example.test`, password: testPassword('primary') });
  tokens[key] = response.body.token;
}

const as = (key) => ({ Authorization: `Bearer ${tokens[key]}` });

async function uploadTelemetry(key) {
  const response = await request(app)
    .post('/api/upload')
    .set(as(key))
    .attach('file', await createSgmTelemetryBuffer(), { filename: `${key}-telemetry.xlsx`, contentType: XLSX });
  if (response.body.data?.id) {
    const dataset = await Dataset.findById(response.body.data.id).lean();
    if (dataset?.storagePath) uploadedFiles.add(dataset.storagePath);
  }
  return response;
}

function grant(recipientKey, extra = {}) {
  return request(app)
    .post(`/api/datasets/${ownerDatasetId}/grants`)
    .set(as('owner'))
    .send({ recipientEmail: `${recipientKey}@example.test`, ...extra });
}

/** Every dataset-bearing read a grant is meant to unlock. */
function protectedReads(datasetId) {
  return [
    `/api/datasets/${datasetId}`,
    `/api/upload/${datasetId}`,
    `/api/datasets/${datasetId}/preview`,
    `/api/datasets/${datasetId}/schema`,
    `/api/datasets/${datasetId}/profile`,
    `/api/datasets/${datasetId}/lineage`,
    `/api/analytics/${datasetId}/metadata`,
    `/api/analytics/${datasetId}/meter-drilldown`,
    `/api/reports/${datasetId}/profile`,
    `/api/reports/${datasetId}/profile/csv`,
  ];
}

async function statuses(key, urls) {
  const results = [];
  for (const url of urls) {
    results.push((await request(app).get(url).set(as(key))).status);
  }
  return results;
}

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await createUser('owner', 'ANALYST');
  await createUser('admin', 'ADMIN');
  await createUser('manager', 'MANAGER');
  await createUser('analyst', 'ANALYST');
  await createUser('viewer', 'VIEWER');
  const upload = await uploadTelemetry('owner');
  expect(upload.status).toBe(201);
  ownerDatasetId = upload.body.data.id;
});

afterAll(async () => {
  for (const file of uploadedFiles) {
    await fs.rm(file, { force: true });
  }
  await disconnectDatabase();
});

describe('strict dataset ownership', () => {
  test.each(['admin', 'manager', 'analyst', 'viewer'])('%s cannot reach another user dataset by default', async (key) => {
    const results = await statuses(key, protectedReads(ownerDatasetId));
    expect(results.every((status) => status === 404)).toBe(true);

    const list = await request(app).get('/api/upload').set(as(key));
    expect(list.body.data.map((item) => item.id)).not.toContain(ownerDatasetId);
  });

  test('a non-owner gets the same response for a private dataset and a nonexistent one', async () => {
    const missing = new mongoose.Types.ObjectId().toString();
    const privateRes = await request(app).get(`/api/datasets/${ownerDatasetId}/preview`).set(as('admin'));
    const missingRes = await request(app).get(`/api/datasets/${missing}/preview`).set(as('admin'));
    expect(privateRes.status).toBe(missingRes.status);
    expect(privateRes.body).toEqual(missingRes.body);
  });
});

describe('owner-issued read grants', () => {
  test.each(['admin', 'manager', 'analyst', 'viewer'])('a grant lets %s read the dataset until it is revoked', async (key) => {
    const created = await grant(key);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ scope: 'READ', recipient: { email: `${key}@example.test` } });

    const granted = await statuses(key, protectedReads(ownerDatasetId));
    expect(granted.every((status) => status === 200)).toBe(true);
    const list = await request(app).get('/api/upload').set(as(key));
    expect(list.body.data.find((item) => item.id === ownerDatasetId)).toMatchObject({ access: 'shared' });

    const revoked = await request(app)
      .delete(`/api/datasets/${ownerDatasetId}/grants/${created.body.data.id}`)
      .set(as('owner'));
    expect(revoked.status).toBe(200);

    const after = await statuses(key, protectedReads(ownerDatasetId));
    expect(after.every((status) => status === 404)).toBe(true);
  });

  test('an expired grant gives no access', async () => {
    const created = await grant('admin');
    await DatasetGrant.updateOne({ _id: created.body.data.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await request(app).get(`/api/datasets/${ownerDatasetId}/preview`).set(as('admin'))).status).toBe(404);
  });

  test('a recipient cannot re-share, list, revoke, or copy the dataset into a derived dataset', async () => {
    const created = await grant('admin');
    const base = `/api/datasets/${ownerDatasetId}/grants`;

    expect((await request(app).get(base).set(as('admin'))).status).toBe(404);
    expect((await request(app).post(base).set(as('admin')).send({ recipientEmail: 'analyst@example.test' })).status).toBe(404);
    expect((await request(app).delete(`${base}/${created.body.data.id}`).set(as('admin'))).status).toBe(404);

    const derived = await request(app)
      .post('/api/datasets/operations/derived')
      .set(as('admin'))
      .send({
        operation: 'append',
        displayName: 'Copy',
        previewFingerprint: 'x',
        append: { sources: [{ datasetId: ownerDatasetId, worksheet: 'Telemetry' }] },
      });
    expect(derived.status).toBe(404);

    // Whitespace-padded ids must not skip the owner check (the operation trims them).
    const padded = await request(app)
      .post('/api/datasets/operations/derived')
      .set(as('admin'))
      .send({
        operation: 'append',
        displayName: 'Copy',
        previewFingerprint: 'x',
        append: { sources: [{ datasetId: ` ${ownerDatasetId}\n`, worksheet: 'Telemetry' }] },
      });
    expect(padded.status).toBe(404);
    expect(await Dataset.countDocuments({ uploadedBy: users.admin._id })).toBe(0);
  });

  test('nobody can grant themselves access to a dataset they do not own', async () => {
    const res = await request(app)
      .post(`/api/datasets/${ownerDatasetId}/grants`)
      .set(as('admin'))
      .send({ recipientEmail: 'admin@example.test' });
    expect(res.status).toBe(404);
    expect(await DatasetGrant.countDocuments()).toBe(0);
  });

  test('owner cannot grant to self, duplicate a grant, or grant to an unknown or disabled account', async () => {
    expect((await grant('owner')).status).toBe(400);
    expect((await grant('admin')).status).toBe(201);
    expect((await grant('admin')).status).toBe(409);
    expect((await grant('nobody')).status).toBe(400);
    await User.updateOne({ _id: users.viewer._id }, { status: 'DISABLED' });
    expect((await grant('viewer')).status).toBe(400);
    expect((await grant('manager', { expiresAt: '2000-01-01' })).status).toBe(400);
  });

  test('grant and revoke are audited without dataset contents', async () => {
    const created = await grant('admin');
    await request(app).delete(`/api/datasets/${ownerDatasetId}/grants/${created.body.data.id}`).set(as('owner'));

    const logs = await AuditLog.find({ action: /^DATASET_ACCESS_/ }).sort({ createdAt: 1 }).lean();
    expect(logs.map((log) => log.action)).toEqual(['DATASET_ACCESS_GRANTED', 'DATASET_ACCESS_REVOKED']);
    expect(logs.every((log) => log.entityId === ownerDatasetId && log.actorId.equals(users.owner._id))).toBe(true);
    expect(JSON.stringify(logs)).not.toMatch(/SYN-10|Telemetry/);
  });

  test('unauthenticated grant requests are rejected', async () => {
    expect((await request(app).get(`/api/datasets/${ownerDatasetId}/grants`)).status).toBe(401);
    expect((await request(app).post(`/api/datasets/${ownerDatasetId}/grants`).send({ recipientEmail: 'admin@example.test' })).status).toBe(401);
  });

  test('stored reports built from a shared dataset disappear from history after revocation', async () => {
    const created = await grant('admin');
    const report = await GeneratedReport.create({
      userId: users.admin._id,
      reportType: 'reconciliation',
      title: 'Shared source report',
      format: 'pdf',
      status: 'ready',
      generatedAt: new Date(),
      sources: [{ role: 'telemetry', datasetId: ownerDatasetId, worksheet: 'Telemetry' }],
    });

    const before = await request(app).get('/api/reports/reconciliation/history').set(as('admin'));
    expect(before.body.data.reports.map((entry) => entry.id)).toContain(report._id.toString());

    await request(app).delete(`/api/datasets/${ownerDatasetId}/grants/${created.body.data.id}`).set(as('owner'));

    const after = await request(app).get('/api/reports/reconciliation/history').set(as('admin'));
    expect(after.body.data.reports.map((entry) => entry.id)).not.toContain(report._id.toString());
    const download = await request(app)
      .get(`/api/reports/reconciliation/history/${report._id}/download`)
      .set(as('admin'));
    expect(download.status).toBe(404);
  });
});

describe('role-permission matrix', () => {
  test('the matrix grants exactly the documented capabilities', () => {
    const P = PERMISSIONS;
    const matrix = {
      ADMIN: [P.USERS_MANAGE, P.AUDIT_READ, P.DATASETS_CREATE, P.REPORTS_GENERATE],
      MANAGER: [P.DATASETS_CREATE, P.REPORTS_GENERATE],
      ANALYST: [P.DATASETS_CREATE, P.REPORTS_GENERATE],
      VIEWER: [P.REPORTS_GENERATE],
    };
    for (const [role, allowed] of Object.entries(matrix)) {
      for (const permission of Object.values(P)) {
        expect(hasPermission(role, permission), `${role} ${permission}`).toBe(allowed.includes(permission));
      }
    }
    expect(hasPermission('UNKNOWN', P.REPORTS_GENERATE)).toBe(false);
  });

  test('/me reports the caller role permissions for the client to mirror', async () => {
    const me = await request(app).get('/api/auth/me').set(as('viewer'));
    expect(me.body.user.permissions).toEqual([PERMISSIONS.REPORTS_GENERATE]);
  });

  test('VIEWER cannot upload or create derived datasets', async () => {
    expect((await uploadTelemetry('viewer')).status).toBe(403);
    const derived = await request(app).post('/api/datasets/operations/derived').set(as('viewer')).send({});
    expect(derived.status).toBe(403);
  });

  test('VIEWER can generate reports for a dataset shared with it', async () => {
    await grant('viewer');
    expect((await request(app).get(`/api/reports/${ownerDatasetId}/profile/csv`).set(as('viewer'))).status).toBe(200);
  });

  test.each(['manager', 'analyst', 'viewer'])('%s cannot manage users or read audit logs', async (key) => {
    expect((await request(app).get('/api/users').set(as(key))).status).toBe(403);
    expect((await request(app).patch(`/api/users/${users[key]._id}`).set(as(key)).send({ role: 'ADMIN' })).status).toBe(403);
    expect((await request(app).get('/api/audit-logs').set(as(key))).status).toBe(403);
    expect((await User.findById(users[key]._id).lean()).role).not.toBe('ADMIN');
  });

  test('the last active ADMIN cannot demote or disable themselves', async () => {
    const demote = await request(app).patch(`/api/users/${users.admin._id}`).set(as('admin')).send({ role: 'VIEWER' });
    const disable = await request(app).patch(`/api/users/${users.admin._id}`).set(as('admin')).send({ status: 'DISABLED' });
    expect([demote.status, disable.status]).toEqual([400, 400]);
    expect((await User.findById(users.admin._id).lean())).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
  });
});

describe('grant recipient privacy', () => {
  test('unknown and disabled recipients get the same generic answer', async () => {
    await User.updateOne({ _id: users.viewer._id }, { status: 'DISABLED' });
    const unknown = await grant('nobody');
    const disabled = await grant('viewer');
    expect([unknown.status, disabled.status]).toEqual([400, 400]);
    expect(unknown.body).toEqual(disabled.body);
  });

  test('grant attempts are rate limited per user', async () => {
    const limitedApp = createApp({ ...env, rateLimits: { ...env.rateLimits, grant: { windowMs: 60_000, max: 2 } } });
    const attempt = (key) => request(limitedApp)
      .post(`/api/datasets/${ownerDatasetId}/grants`)
      .set(as('owner'))
      .send({ recipientEmail: `${key}@example.test` });
    expect((await attempt('probe-1')).status).toBe(400);
    expect((await attempt('probe-2')).status).toBe(400);
    const limited = await attempt('admin');
    expect(limited.status).toBe(429);
    expect(await DatasetGrant.countDocuments()).toBe(0);
  });
});

describe('last active ADMIN protection', () => {
  test('an administrator cannot demote or disable themselves', async () => {
    for (const change of [{ role: 'ANALYST' }, { status: 'DISABLED' }]) {
      const res = await request(app).patch(`/api/users/${users.admin._id}`).set(as('admin')).send(change);
      expect(res.status).toBe(400);
    }
    expect(await User.findById(users.admin._id).lean()).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
  });

  test('another administrator may demote an admin only while one active admin remains', async () => {
    await createUser('admin2', 'ADMIN');
    const res = await request(app).patch(`/api/users/${users.admin2._id}`).set(as('admin')).send({ status: 'DISABLED' });
    expect(res.status).toBe(200);
    expect(await User.countDocuments({ role: 'ADMIN', status: 'ACTIVE' })).toBe(1);
  });

  test('the last active ADMIN cannot be disabled or demoted by another administrator', async () => {
    await createUser('admin2', 'ADMIN');
    await User.updateOne({ _id: users.admin2._id }, { status: 'DISABLED' });
    for (const change of [{ status: 'DISABLED' }, { role: 'VIEWER' }]) {
      await expect(updateUser({ userId: users.admin._id.toString(), currentUserId: users.admin2._id.toString(), ...change }))
        .rejects.toMatchObject({ statusCode: 400 });
    }
    expect(await User.findById(users.admin._id).lean()).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
  });

  test('two administrators demoting each other at once never leave zero active admins', async () => {
    await createUser('admin2', 'ADMIN');
    await Promise.all([
      request(app).patch(`/api/users/${users.admin2._id}`).set(as('admin')).send({ role: 'VIEWER' }),
      request(app).patch(`/api/users/${users.admin._id}`).set(as('admin2')).send({ role: 'VIEWER' }),
    ]);
    expect(await User.countDocuments({ role: 'ADMIN', status: 'ACTIVE' })).toBeGreaterThanOrEqual(1);
  });
});

describe('permission freshness', () => {
  test('a role change applies on the next request without signing in again', async () => {
    expect((await request(app).get('/api/auth/me').set(as('analyst'))).body.user.permissions)
      .toContain(PERMISSIONS.DATASETS_CREATE);
    await request(app).patch(`/api/users/${users.analyst._id}`).set(as('admin')).send({ role: 'VIEWER' });

    const me = await request(app).get('/api/auth/me').set(as('analyst'));
    expect(me.body.user).toMatchObject({ role: 'VIEWER', permissions: [PERMISSIONS.REPORTS_GENERATE] });
    expect((await uploadTelemetry('analyst')).status).toBe(403);
  });

  test('client-supplied role or permissions are ignored', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Sneaky', email: 'sneaky@example.test', password: testPassword('primary'),
      role: 'ADMIN', permissions: ['users:manage', 'audit:read'],
    });
    expect(res.status).toBe(201);
    const token = (await request(app).post('/api/auth/login').send({ email: 'sneaky@example.test', password: testPassword('primary') })).body.token;
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
      .send({ permissions: ['users:manage'] });
    expect(me.body.user).toMatchObject({ role: 'ANALYST', permissions: [PERMISSIONS.DATASETS_CREATE, PERMISSIONS.REPORTS_GENERATE] });
    expect((await request(app).get('/api/users').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  });
});
