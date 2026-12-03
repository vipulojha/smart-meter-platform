// @vitest-environment node
// Phase 11B.5 security regression suite. Every test here encodes either a
// confirmed vulnerability that was fixed or a protection verified by attack.
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from './app.js';
import { disconnectDatabase, startInMemoryDatabase } from './config/db.js';
import { buildLocalMongoUri } from './config/packagedRuntime.js';
import { startHttpServer } from './httpServer.js';
import Dataset from './models/Dataset.js';
import Notification from './models/Notification.js';
import GeneratedReport from './models/GeneratedReport.js';
import User from './models/User.js';
import { hashPassword, requestPasswordReset } from './services/auth/authService.js';
import { createReportCsv } from './services/reporting/reportExportService.js';
import { assertSafeXlsxArchive, MAX_XLSX_UNCOMPRESSED_BYTES } from './services/parsing/xlsxArchiveGuard.js';
import { sanitizeMetadata } from './utils/logger.js';

const JWT_SECRET = 'security-audit-secret-key-long-enough-for-tests';
const env = {
  clientUrl: 'http://127.0.0.1:5050',
  jwtSecret: JWT_SECRET,
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 1000 },
    upload: { windowMs: 60_000, max: 1000 },
    report: { windowMs: 60_000, max: 1000 },
    reportHistory: { windowMs: 60_000, max: 1000 },
    grant: { windowMs: 60_000, max: 1000 },
    recommendation: { windowMs: 60_000, max: 1000 },
    analytics: { windowMs: 60_000, max: 1000 },
  },
};
const testPassword = (stem) => `${stem}-Passw0rd-2026`;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let app;
let tempDir;
const users = {};
const tokens = {};
const createdFiles = new Set();

async function createUser(key, role = 'ANALYST') {
  users[key] = await User.create({
    name: key, email: `${key}@example.test`, role, status: 'ACTIVE',
    passwordHash: await hashPassword(testPassword('primary')),
  });
  tokens[key] = (await request(app).post('/api/auth/login').send({ email: `${key}@example.test`, password: testPassword('primary') })).body.token;
}
const as = (key) => ({ Authorization: `Bearer ${tokens[key]}` });

async function trackUpload(response) {
  if (response.body?.data?.id) {
    const dataset = await Dataset.findById(response.body.data.id).lean();
    if (dataset?.storagePath) createdFiles.add(dataset.storagePath);
  }
  return response;
}

/** Minimal ZIP writer so tests can forge central-directory fields. */
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const raw = entry.raw ?? Buffer.alloc(0);
    const data = entry.deflated ?? zlib.deflateRawSync(raw);
    const crc = zlib.crc32(raw);
    const size = entry.declaredSize ?? raw.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(size, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuffer, end]);
}

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smp-security-'));
}, 60_000);

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  for (const key of Object.keys(tokens)) delete tokens[key];
  await createUser('owner', 'ANALYST');
  await createUser('admin', 'ADMIN');
});

afterAll(async () => {
  for (const file of createdFiles) await fs.rm(file, { force: true });
  await fs.rm(tempDir, { recursive: true, force: true });
  await disconnectDatabase();
});

describe('JWT verification', () => {
  const me = (token) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  const claims = () => ({ sub: users.owner._id.toString(), tokenVersion: 0 });

  test('only HS256 tokens signed with the server secret are accepted', async () => {
    expect((await me(jwt.sign(claims(), JWT_SECRET, { algorithm: 'HS256' }))).status).toBe(200);

    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const forged = {
      'HS512 with the real secret': jwt.sign(claims(), JWT_SECRET, { algorithm: 'HS512' }),
      'HS384 with the real secret': jwt.sign(claims(), JWT_SECRET, { algorithm: 'HS384' }),
      'alg none': `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims())).toString('base64url')}.`,
      'RS256 (algorithm confusion)': jwt.sign(claims(), privateKey, { algorithm: 'RS256' }),
      'another secret': jwt.sign(claims(), 'x'.repeat(48)),
      expired: jwt.sign({ ...claims(), exp: Math.floor(Date.now() / 1000) - 5 }, JWT_SECRET),
      malformed: 'not.a.jwt',
      'tampered payload': (() => {
        const [h, , s] = jwt.sign(claims(), JWT_SECRET).split('.');
        const evil = Buffer.from(JSON.stringify({ sub: users.admin._id.toString(), tokenVersion: 0 })).toString('base64url');
        return `${h}.${evil}.${s}`;
      })(),
    };
    for (const [label, token] of Object.entries(forged)) {
      const res = await me(token);
      expect(res.status, label).toBe(401);
      expect(res.body.error.code, label).toBe('UNAUTHORIZED');
    }
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer ')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Basic ${tokens.owner}`)).status).toBe(401);
  });

  test('a client-supplied role claim is never trusted; role comes from the database', async () => {
    const token = jwt.sign({ ...claims(), role: 'ADMIN' }, JWT_SECRET, { algorithm: 'HS256' });
    const res = await me(token);
    expect(res.body.user.role).toBe('ANALYST');
    expect((await request(app).get('/api/users').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  });

  test('tokens die after a password reset and after the account is disabled', async () => {
    const before = tokens.owner;
    const reset = await requestPasswordReset('owner@example.test');
    await request(app).post('/api/auth/reset-password').send({ token: reset._rawToken, password: testPassword('rotated') }).expect(200);
    expect((await me(before)).status).toBe(401);

    tokens.admin2 = (await request(app).post('/api/auth/login').send({ email: 'admin@example.test', password: testPassword('primary') })).body.token;
    await User.updateOne({ _id: users.admin._id }, { status: 'DISABLED' });
    expect((await me(tokens.admin2)).status).toBe(401);
  });

  test('login works after self-service and admin resets, and each reset kills the previous token', async () => {
    const login = async (password) => (await request(app).post('/api/auth/login')
      .send({ email: 'owner@example.test', password })).body.token;

    const reset = await requestPasswordReset('owner@example.test');
    await request(app).post('/api/auth/reset-password').send({ token: reset._rawToken, password: testPassword('rotated') }).expect(200);
    const afterSelfReset = await login(testPassword('rotated'));
    expect((await me(afterSelfReset)).status).toBe(200);

    await request(app).patch(`/api/users/${users.owner._id}/password`).set(as('admin'))
      .send({ password: testPassword('admin-set') }).expect(200);
    expect((await me(afterSelfReset)).status).toBe(401);
    const afterAdminReset = await login(testPassword('admin-set'));
    expect((await me(afterAdminReset)).status).toBe(200);

    const second = await requestPasswordReset('owner@example.test');
    await request(app).post('/api/auth/reset-password').send({ token: second._rawToken, password: testPassword('third') }).expect(200);
    expect((await me(afterAdminReset)).status).toBe(401);
    expect((await me(await login(testPassword('third')))).status).toBe(200);
  });

  test('legacy accounts without a stored tokenVersion can sign in, and a reset still invalidates them', async () => {
    await User.collection.updateOne({ _id: users.owner._id }, { $unset: { tokenVersion: '' } });
    const legacy = (await request(app).post('/api/auth/login')
      .send({ email: 'owner@example.test', password: testPassword('primary') })).body.token;
    expect((await me(legacy)).status).toBe(200);

    const reset = await requestPasswordReset('owner@example.test');
    await request(app).post('/api/auth/reset-password').send({ token: reset._rawToken, password: testPassword('rotated') }).expect(200);
    expect((await me(legacy)).status).toBe(401);
  });
});

describe('login hardening', () => {
  test('operator objects and non-string credentials are rejected with 400, never queried', async () => {
    for (const body of [
      { email: { $ne: null }, password: 'x' },
      { email: { $gt: '' }, password: { $gt: '' } },
      { email: 'owner@example.test', password: { $ne: null } },
      { email: ['owner@example.test'], password: 'x' },
    ]) {
      const res = await request(app).post('/api/auth/login').send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.token).toBeUndefined();
    }
    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: { $gt: '' } });
    expect(forgot.status).toBe(400);
    const reset = await request(app).post('/api/auth/reset-password').send({ token: { $ne: null }, password: testPassword('x') });
    expect(reset.status).toBe(400);
  });

  test('an unknown email costs a bcrypt comparison too (no account-existence timing oracle)', async () => {
    const time = async (email) => {
      const start = process.hrtime.bigint();
      await request(app).post('/api/auth/login').send({ email, password: 'wrong-password-123' });
      return Number(process.hrtime.bigint() - start) / 1e6;
    };
    await time('owner@example.test');
    const known = [];
    const unknown = [];
    for (let i = 0; i < 3; i += 1) {
      known.push(await time('owner@example.test'));
      unknown.push(await time(`nobody-${i}@example.test`));
    }
    const median = (values) => values.sort((a, b) => a - b)[1];
    // bcrypt cost 12 takes tens of milliseconds; without the dummy comparison an
    // unknown email answered in a few milliseconds.
    expect(median(unknown)).toBeGreaterThan(median(known) * 0.5);
  }, 30_000);
});

describe('password and account input validation', () => {
  test('passwords longer than 72 bytes are rejected everywhere bcrypt would silently truncate them', async () => {
    const long = 'p'.repeat(73);
    const create = await request(app).post('/api/users').set(as('admin'))
      .send({ name: 'Long', email: 'long@example.test', password: long, role: 'VIEWER' });
    expect(create.status).toBe(400);
    const adminReset = await request(app).patch(`/api/users/${users.owner._id}/password`).set(as('admin')).send({ password: long });
    expect(adminReset.status).toBe(400);
    const reset = await requestPasswordReset('owner@example.test');
    const tokenReset = await request(app).post('/api/auth/reset-password').send({ token: reset._rawToken, password: long });
    expect(tokenReset.status).toBe(400);
    expect((await request(app).post('/api/auth/register').send({ name: 'L', email: 'l@example.test', password: long })).status).toBe(400);
  });

  test('reset tokens are single-use, expire, and reject unknown values', async () => {
    const reset = await requestPasswordReset('owner@example.test');
    const body = { token: reset._rawToken, password: testPassword('first') };
    expect((await request(app).post('/api/auth/reset-password').send(body)).status).toBe(200);
    expect((await request(app).post('/api/auth/reset-password').send({ ...body, password: testPassword('replay') })).status).toBe(400);
    expect((await request(app).post('/api/auth/reset-password').send({ token: 'f'.repeat(64), password: testPassword('guess') })).status).toBe(400);

    const second = await requestPasswordReset('owner@example.test');
    await User.updateOne({ _id: users.owner._id }, { resetPasswordExpires: new Date(Date.now() - 1000) });
    expect((await request(app).post('/api/auth/reset-password').send({ token: second._rawToken, password: testPassword('late') })).status).toBe(400);
  });

  test('names and emails are length-bounded, control characters are rejected, and case cannot create duplicates', async () => {
    const register = (name, email) => request(app).post('/api/auth/register').send({ name, email, password: testPassword('primary') });
    const longName = await register('N'.repeat(5000), 'long-name@example.test');
    expect(longName.status).toBe(201);
    expect(longName.body.user.name).toHaveLength(120);
    expect((await register('Long Email', `${'a'.repeat(245)}@example.test`)).status).toBe(400);
    expect((await register('Bad\u0000Name', 'nul@example.test')).status).toBe(400);
    expect((await register('Bad\nName', 'newline@example.test')).status).toBe(400);
    expect((await register('Fifty Two', `${'u'.repeat(52)}@example.test`)).status).toBe(201);

    expect((await register('Owner Again', ' OWNER@EXAMPLE.TEST ')).status).toBe(409);
    // A visually confusable address (Cyrillic "о") is a different mailbox and a different account.
    const confusable = await register('Confusable', 'оwner@example.test');
    expect(confusable.status).toBe(201);
    expect(confusable.body.user.email).not.toBe('owner@example.test');
  });
});

describe('administrative mass assignment', () => {
  test('a request body cannot replace the acting user id to bypass the self-demotion guard', async () => {
    await createUser('admin2', 'ADMIN');
    const res = await request(app).patch(`/api/users/${users.admin._id}`).set(as('admin'))
      .send({ role: 'VIEWER', currentUserId: users.admin2._id.toString() });
    expect(res.status).toBe(400);
    expect((await User.findById(users.admin._id).lean()).role).toBe('ADMIN');
  });

  test('a request body cannot redirect the update to a different user', async () => {
    const res = await request(app).patch(`/api/users/${users.owner._id}`).set(as('admin'))
      .send({ name: 'Renamed', userId: users.admin._id.toString() });
    expect(res.status).toBe(200);
    expect((await User.findById(users.owner._id).lean()).name).toBe('Renamed');
    expect((await User.findById(users.admin._id).lean()).name).toBe('admin');
  });

  test('unknown or protected fields in the body are ignored', async () => {
    await request(app).patch(`/api/users/${users.owner._id}`).set(as('admin'))
      .send({ name: 'Still Owner', passwordHash: 'x', tokenVersion: 99, email: 'hijack@example.test' }).expect(200);
    const after = await User.findById(users.owner._id).select('+passwordHash +tokenVersion').lean();
    expect(after.email).toBe('owner@example.test');
    expect(after.passwordHash).not.toBe('x');
    expect(after.tokenVersion ?? 0).not.toBe(99);
  });
});

describe('prototype pollution', () => {
  test('__proto__ and constructor payloads change neither prototypes nor authorization', async () => {
    const payloads = [
      JSON.parse('{"name":"P","email":"proto@example.test","password":"Proto-Passw0rd-2026","__proto__":{"role":"ADMIN","isAdmin":true}}'),
      { name: 'C', email: 'ctor@example.test', password: 'Ctor-Passw0rd-2026', constructor: { prototype: { isAdmin: true } } },
    ];
    for (const body of payloads) {
      const res = await request(app).post('/api/auth/register').send(body);
      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('ANALYST');
    }
    await request(app).patch('/api/settings/notifications').set(as('owner'))
      .send(JSON.parse('{"uploads":false,"__proto__":{"polluted":true}}'));
    await request(app).patch(`/api/users/${users.owner._id}`).set(as('admin'))
      .send(JSON.parse('{"name":"Proto","__proto__":{"role":"ADMIN"}}'));

    expect({}.isAdmin).toBeUndefined();
    expect({}.polluted).toBeUndefined();
    expect({}.role).toBeUndefined();
    expect((await User.findById(users.owner._id).lean()).role).toBe('ANALYST');
  });
});

describe('query-string operator injection', () => {
  test('bracket syntax cannot build MongoDB operators and repeated keys do not crash handlers', async () => {
    for (const url of [
      '/api/notifications?status[$ne]=READ',
      '/api/notifications?status=UNREAD&status=READ',
      '/api/audit-logs?actorId[$ne]=x',
      '/api/audit-logs?action=A&action=B',
      '/api/upload?page[$gt]=1&pageSize=1&pageSize=2',
    ]) {
      const res = await request(app).get(url).set(as('admin'));
      expect(res.status, url).toBeLessThan(500);
    }
  });
});

describe('CSV formula injection', () => {
  const analytics = (category, value) => ({
    header: { reportType: 'analytics', appName: 'Smart Meter Platform', generatedAt: '2026-07-14T12:00:00Z' },
    report: {
      dataset: { originalName: 'Synthetic.csv', rowCount: 1, columnCount: 2 },
      domainMode: 'generic',
      visuals: [{
        definition: { id: 'v', type: 'column', title: '=TITLE()', description: 'd' },
        result: { data: [{ x: category, value }] },
      }],
    },
  });

  test('cells that a spreadsheet would execute are neutralised; numbers and plain text are untouched', () => {
    for (const payload of ['=HYPERLINK("http://example.invalid","x")', '+1+1', '-1+cmd|x', '@SUM(A1)', '\t=1', '\r=1']) {
      const csv = createReportCsv(analytics(payload, 5)).toString('utf8');
      expect(csv, payload).toContain(`'${payload.trim() === payload ? payload : payload}`.slice(0, 2));
      expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
      expect(csv).not.toMatch(/(^|,)"?=TITLE/m);
    }
    const negative = createReportCsv(analytics('Meter A', -12.5)).toString('utf8');
    expect(negative).toMatch(/,-12\.5(,|$)/m);
    const plain = createReportCsv(analytics('-12.5', 3)).toString('utf8');
    expect(plain).toMatch(/,-12\.5,/);
  });
});

describe('XLSX archive hardening', () => {
  const sheet = (xml) => Buffer.from(`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xml}</sheetData></worksheet>`);

  test('an archive that inflates past the limit is rejected, even when its declared sizes are forged', async () => {
    const big = Buffer.alloc(2 * 1024 * 1024, 'A');
    const honest = path.join(tempDir, 'bomb.xlsx');
    await fs.writeFile(honest, buildZip([{ name: 'xl/worksheets/sheet1.xml', raw: big }]));
    await expect(assertSafeXlsxArchive(honest, { maxUncompressedBytes: 1024 * 1024 })).rejects.toThrow(/too large when uncompressed/);

    const forged = path.join(tempDir, 'forged.xlsx');
    await fs.writeFile(forged, buildZip([{ name: 'xl/worksheets/sheet1.xml', raw: big, declaredSize: 100 }]));
    await expect(assertSafeXlsxArchive(forged, { maxUncompressedBytes: 1024 * 1024 })).rejects.toThrow(/too large when uncompressed/);

    const ok = path.join(tempDir, 'ok.xlsx');
    await fs.writeFile(ok, buildZip([{ name: 'xl/worksheets/sheet1.xml', raw: sheet('<row/>') }]));
    await expect(assertSafeXlsxArchive(ok, { maxUncompressedBytes: 1024 * 1024 })).resolves.toBeUndefined();
  });

  test('truncated, encrypted-looking, and path-traversing archives are rejected', async () => {
    const truncated = path.join(tempDir, 'truncated.xlsx');
    const deflated = zlib.deflateRawSync(Buffer.alloc(4096, 'B'));
    await fs.writeFile(truncated, buildZip([{ name: 'xl/a.xml', raw: Buffer.alloc(4096, 'B'), deflated: deflated.subarray(0, 8) }]));
    await expect(assertSafeXlsxArchive(truncated)).rejects.toThrow(/could not be read/);

    const traversal = path.join(tempDir, 'traversal.xlsx');
    await fs.writeFile(traversal, buildZip([{ name: '../../evil.xml', raw: Buffer.from('x') }]));
    await expect(assertSafeXlsxArchive(traversal)).rejects.toThrow(/unsafe entry/);

    const notZip = path.join(tempDir, 'not-zip.xlsx');
    await fs.writeFile(notZip, 'PK\u0003\u0004 not really a zip');
    await expect(assertSafeXlsxArchive(notZip)).rejects.toThrow(/could not be read/);
  });

  test('the upload endpoint refuses a zip bomb before parsing it', async () => {
    const bomb = buildZip([
      { name: '[Content_Types].xml', raw: Buffer.from('<Types/>') },
      { name: 'xl/worksheets/sheet1.xml', raw: Buffer.alloc(MAX_XLSX_UNCOMPRESSED_BYTES + 1024, 'A') },
    ]);
    expect(bomb.length).toBeLessThan(1024 * 1024);
    const res = await trackUpload(await request(app).post('/api/upload').set(as('owner'))
      .attach('file', bomb, { filename: 'bomb.xlsx', contentType: XLSX }));
    expect(res.status).toBe(400);
    expect(await Dataset.countDocuments()).toBe(0);
  }, 60_000);

  test('XML external entities are never resolved and entity chains are not expanded', async () => {
    const marker = path.join(tempDir, 'xxe-marker.txt');
    await fs.writeFile(marker, 'XXE_MARKER_7f3a91');
    const { default: readExcelFile } = await import('read-excel-file/node');
    const doctype = `<!DOCTYPE w [<!ENTITY ext SYSTEM "file:///${marker.replace(/\\/g, '/')}"><!ENTITY l0 "lol">${
      Array.from({ length: 6 }, (_, i) => `<!ENTITY l${i + 1} "${`&l${i};`.repeat(10)}">`).join('')}]>`;
    const xml = Buffer.from(`<?xml version="1.0"?>${doctype}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&ext;</t></is></c><c r="B1" t="inlineStr"><is><t>&l6;</t></is></c></row></sheetData></worksheet>`);
    const { default: writeExcelFile } = await import('write-excel-file/node');
    const { unzipSync, zipSync } = await import('fflate');
    const entries = unzipSync(new Uint8Array(await writeExcelFile([['a']]).toBuffer()));
    const sheetName = Object.keys(entries).find((name) => /worksheets\/sheet1\.xml$/.test(name));
    const file = path.join(tempDir, 'xxe.xlsx');
    await fs.writeFile(file, zipSync({ ...entries, [sheetName]: new Uint8Array(xml) }));

    const sheets = await readExcelFile(file);
    const text = JSON.stringify(sheets);
    expect(text).not.toContain('XXE_MARKER_7f3a91');
    expect(text.length).toBeLessThan(500);
  });
});

describe('path traversal', () => {
  test('hostile upload file names are stored inside the upload directory under a generated name', async () => {
    // A NUL inside the multipart header is a malformed request: a clean 400, never a 500.
    const nul = await request(app).post('/api/upload').set(as('owner'))
      .attach('file', Buffer.from('meter_id,reading\nM-1,1\n'), { filename: 'esc\u0000ape.csv', contentType: 'text/csv' });
    expect(nul.status).toBe(400);

    for (const name of ['../../escape.csv', '..\\..\\escape.csv', 'C:\\Windows\\escape.csv', '\\\\server\\share\\escape.csv', '%2e%2e%2fescape.csv']) {
      const res = await trackUpload(await request(app).post('/api/upload').set(as('owner'))
        .attach('file', Buffer.from('meter_id,reading\nM-1,1\n'), { filename: name, contentType: 'text/csv' }));
      expect(res.status, name).toBe(201);
      const dataset = await Dataset.findById(res.body.data.id).lean();
      expect(path.dirname(dataset.storagePath), name).toBe(path.resolve(process.cwd(), 'uploads'));
      expect(path.basename(dataset.storagePath), name).toMatch(/^[A-Za-z0-9_-]+-\d+-[0-9a-f-]{36}\.csv$/);
      expect(JSON.stringify(res.body)).not.toContain(dataset.storagePath);
    }
  });

  test('traversal-shaped ids never reach the filesystem', async () => {
    for (const id of ['..%2F..%2Fpackage.json', '..%5C..%5Cpackage.json', '%252e%252e%252f', 'C:%5CWindows', '..']) {
      const dataset = await request(app).get(`/api/datasets/${id}/preview`).set(as('owner'));
      expect([400, 404], id).toContain(dataset.status);
      const report = await request(app).get(`/api/reports/reconciliation/history/${id}/download`).set(as('owner'));
      expect([400, 404], id).toContain(report.status);
    }
  });

  test('another user cannot download a stored report by guessing its id', async () => {
    await createUser('intruder', 'ANALYST');
    const report = await GeneratedReport.create({
      userId: users.owner._id, reportType: 'reconciliation', title: 'Private', format: 'pdf', status: 'ready', generatedAt: new Date(), sources: [],
    });
    const res = await request(app).get(`/api/reports/reconciliation/history/${report._id}/download`).set(as('intruder'));
    expect(res.status).toBe(404);
    const admin = await request(app).get(`/api/reports/reconciliation/history/${report._id}/download`).set(as('admin'));
    expect(admin.status).toBe(404);
  });
});

describe('rate limiting cannot be bypassed with forwarded headers', () => {
  test('X-Forwarded-For and X-Real-IP do not create fresh login allowances', async () => {
    const limited = createApp({ ...env, rateLimits: { ...env.rateLimits, auth: { windowMs: 60_000, max: 3 } } });
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await request(limited).post('/api/auth/login')
        .set('X-Forwarded-For', `203.0.113.${i}`).set('X-Real-IP', `198.51.100.${i}`).set('Forwarded', `for=192.0.2.${i}`)
        .send({ email: 'owner@example.test', password: 'wrong-password-123' });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses.slice(3)).toEqual([429, 429, 429]);
    expect(limited.get('trust proxy')).toBeFalsy();
  });
});

describe('private response caching', () => {
  test('authenticated API responses are marked no-store', async () => {
    const upload = await trackUpload(await request(app).post('/api/upload').set(as('owner'))
      .attach('file', Buffer.from('meter_id,reading\nM-1,1\n'), { filename: 'c.csv', contentType: 'text/csv' }));
    for (const url of ['/api/auth/me', '/api/upload', `/api/datasets/${upload.body.data.id}/preview`, '/api/notifications', `/api/reports/${upload.body.data.id}/profile`]) {
      const res = await request(app).get(url).set(as('owner'));
      expect(res.status, url).toBe(200);
      expect(res.headers['cache-control'], url).toBe('no-store');
    }
    const download = await request(app).get(`/api/reports/${upload.body.data.id}/profile/csv`).set(as('owner'));
    expect(download.headers['cache-control']).toBe('no-store');
  });
});

describe('sensitive data exposure', () => {
  test('user payloads never include hashes, reset tokens or token versions', async () => {
    await requestPasswordReset('owner@example.test');
    for (const url of ['/api/users', '/api/auth/me']) {
      const text = JSON.stringify((await request(app).get(url).set(as('admin'))).body);
      expect(text).not.toMatch(/passwordHash|resetPassword|tokenVersion|\$2[aby]\$/);
    }
  });

  test('logs redact secrets, credentials in URIs and authorization headers', () => {
    const secret = crypto.randomBytes(48).toString('base64url');
    const sanitized = JSON.stringify(sanitizeMetadata({
      jwtSecret: secret,
      authorization: `Bearer ${secret}`,
      message: `failed ${buildLocalMongoUri({ password: secret })}`,
      password: 'hunter2',
    }));
    expect(sanitized).not.toContain(secret);
    expect(sanitized).not.toContain('hunter2');
  });
});

describe('ReDoS resistance of input-facing patterns', () => {
  test('email validation and log redaction stay linear on pathological input', async () => {
    const inputs = [
      `a@${'.'.repeat(60_000)}@`,
      `${'a@'.repeat(30_000)}`,
      `a@${'a.'.repeat(30_000)}!`,
      `/Users${'/a'.repeat(30_000)}!`,
      `C:\\${'a'.repeat(60_000)}`,
      `${'a='.repeat(30_000)}`,
    ];
    for (const value of inputs) {
      const start = Date.now();
      const res = await request(app).post('/api/auth/forgot-password').send({ email: value.slice(0, 90_000) });
      expect(res.status).toBeLessThan(500);
      sanitizeMetadata({ message: value });
      expect(Date.now() - start, value.slice(0, 12)).toBeLessThan(2000);
    }
  });
});

describe('security-sensitive randomness', () => {
  test('no server module uses Math.random', async () => {
    const roots = [path.dirname(fileURLToPath(import.meta.url))];
    const offenders = [];
    while (roots.length) {
      const dir = roots.pop();
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) roots.push(full);
        else if (/\.js$/.test(entry.name) && !/\.test\.js$/.test(entry.name)) {
          if ((await fs.readFile(full, 'utf8')).includes('Math.random')) offenders.push(full);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('cross-user notifications', () => {
  test('a user cannot read or mark another user notification', async () => {
    const note = await Notification.create({
      userId: users.owner._id, type: 'SYSTEM', title: 'Private', message: 'Owner only', severity: 'info', status: 'UNREAD',
    });
    await createUser('intruder', 'ANALYST');
    expect((await request(app).patch(`/api/notifications/${note._id}/read`).set(as('intruder'))).status).toBe(404);
    expect((await request(app).patch(`/api/notifications/${note._id}/read`).set(as('admin'))).status).toBe(404);
    const list = await request(app).get('/api/notifications').set(as('intruder'));
    expect(JSON.stringify(list.body)).not.toContain('Owner only');
    expect((await Notification.findById(note._id).lean()).status).toBe('UNREAD');
  });
});

describe('HTTP request parsing', () => {
  function rawRequest(port, text) {
    return new Promise((resolve) => {
      const socket = net.connect(port, '127.0.0.1', () => socket.end(text));
      let data = '';
      socket.on('data', (chunk) => { data += chunk; });
      socket.on('close', () => resolve(data));
      socket.on('error', () => resolve(data));
    });
  }

  test('ambiguous framing (Content-Length with Transfer-Encoding), oversized headers and bodies are refused', async () => {
    const server = await startHttpServer(app, { port: 0, host: '127.0.0.1' });
    const { port } = server.address();
    try {
      const smuggle = await rawRequest(port, [
        'POST /api/auth/login HTTP/1.1', 'Host: 127.0.0.1', 'Content-Type: application/json',
        'Content-Length: 4', 'Transfer-Encoding: chunked', '', '0', '', 'GET /api/users HTTP/1.1', 'Host: 127.0.0.1', '', '',
      ].join('\r\n'));
      expect(smuggle).toMatch(/^HTTP\/1\.1 400/);
      expect(smuggle).not.toMatch(/\/api\/users|"data"/);

      const hugeHeader = await rawRequest(port, `GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Big: ${'a'.repeat(20_000)}\r\n\r\n`);
      expect(hugeHeader).toMatch(/^HTTP\/1\.1 431/);
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }

    const bigBody = await request(app).post('/api/auth/login').set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@example.test', password: 'x'.repeat(200_000) }));
    expect(bigBody.status).toBe(413);
  });
});

describe('template injection', () => {
  test('dataset names, titles and values are rendered as literal text in PDF and CSV reports', async () => {
    const { createReportPdf } = await import('./services/reporting/reportPdfService.js');
    const { pdfContent } = await import('./test/pdfReader.js');
    const payloads = ['{{7*7}}', '#{7*7}', '<%= 7*7 %>', '<i>x</i>'];
    const report = {
      header: { reportType: 'analytics', appName: 'Smart Meter Platform', generatedAt: '2026-07-14T12:00:00Z' },
      report: {
        dataset: { originalName: '{{7*7}}.csv', rowCount: 4, columnCount: 2 },
        domainMode: 'generic',
        visuals: [{
          definition: { id: 'v', type: 'column', title: '#{7*7}', description: '<%= 7*7 %>' },
          result: { data: payloads.map((x, i) => ({ x, value: i + 1 })) },
        }],
      },
    };
    const text = pdfContent(await createReportPdf(report)).text.replace(/\s+/g, '');
    for (const payload of payloads) {
      expect(text, payload).toContain(payload.replace(/\s+/g, ''));
    }
    const csv = createReportCsv(report).toString('utf8');
    for (const payload of payloads) expect(csv).toContain(payload);
  });
});
