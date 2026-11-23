// @vitest-environment node
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { PassThrough } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from './app.js';
import { disconnectDatabase, startInMemoryDatabase } from './config/db.js';
import { validateEnv } from './config/env.js';
import {
  buildLocalMongoUri,
  buildPackagedServerEnv,
  loadOrCreateRuntimeSecrets,
  SECRETS_FILE_NAME,
} from './config/packagedRuntime.js';
import {
  getDerivedDatasetDirectory,
  getReportArtifactDirectory,
  getStorageLayout,
  getStorageRoot,
  getUploadDirectory,
  resolveDatasetFilePath,
} from './config/storagePaths.js';
import { startHttpServer } from './httpServer.js';
import AuditLog from './models/AuditLog.js';
import User from './models/User.js';
import { hashPassword, verifyPassword } from './services/auth/authService.js';
import { bootstrapAdministrator, promptLine } from './scripts/bootstrapAdmin.js';
import { sanitizeMetadata } from './utils/logger.js';

const execFileAsync = promisify(execFile);
const SERVER_SRC = path.dirname(fileURLToPath(import.meta.url));
const testPassword = (stem) => `${stem}-Passw0rd-2026`;

const baseEnv = {
  clientUrl: 'http://127.0.0.1:5050',
  jwtSecret: 'packaged-mode-test-secret-key-long-enough-for-tests',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 500 },
    upload: { windowMs: 60_000, max: 500 },
    report: { windowMs: 60_000, max: 500 },
    recommendation: { windowMs: 60_000, max: 500 },
    analytics: { windowMs: 60_000, max: 500 },
  },
};

let tempRoot;
let clientDist;

async function makeClientDist(dir) {
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.writeFile(path.join(dir, 'index.html'), '<!doctype html><title>SMP</title><div id="root"></div>');
  await fs.writeFile(path.join(dir, 'assets', 'app.js'), 'console.log("app")');
  await fs.writeFile(path.join(dir, '.env'), 'JWT_SECRET=should-never-be-served');
}

/** Clears every variable validateEnv reads, then applies `values`. */
function stubServerEnv(values) {
  for (const key of ['HOST', 'PACKAGED_MODE', 'ADMIN_SEED_ENABLED', 'MAIL_ENABLED', 'USE_MEMORY_DB', 'DATA_DIR',
    'CLIENT_DIST_DIR', 'SERVE_CLIENT', 'EXTRA_CLIENT_URLS', 'NODE_ENV']) {
    vi.stubEnv(key, undefined);
  }
  for (const [key, value] of Object.entries(values)) {
    vi.stubEnv(key, value);
  }
}

function packagedEnvValues(overrides = {}) {
  return {
    ...buildPackagedServerEnv({
      appPort: 5050,
      dataDir: path.join(tempRoot, 'data-root'),
      secrets: { jwtSecret: 'j'.repeat(64), mongoAppPassword: 'm'.repeat(43) },
      clientDistDir: clientDist,
    }),
    ...overrides,
  };
}

beforeAll(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'smp-packaged-'));
  clientDist = path.join(tempRoot, 'dist');
  await makeClientDist(clientDist);
});

afterAll(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('production database startup', () => {
  test('production modules never resolve mongodb-memory-server; an unreachable database fails without fallback', async () => {
    const hooks = path.join(tempRoot, 'block-dev-package.mjs');
    await fs.writeFile(hooks, [
      "import { registerHooks } from 'node:module';",
      'registerHooks({',
      '  resolve(specifier, context, next) {',
      "    if (specifier === 'mongodb-memory-server') throw new Error('DEV_PACKAGE_RESOLVED');",
      '    return next(specifier, context);',
      '  },',
      '});',
    ].join('\n'));
    const url = (file) => pathToFileURL(path.join(SERVER_SRC, file)).href;
    const script = [
      `await import(${JSON.stringify(url('config/env.js'))});`,
      `await import(${JSON.stringify(url('config/packagedRuntime.js'))});`,
      `await import(${JSON.stringify(url('scripts/bootstrapAdmin.js'))});`,
      `const { createApp } = await import(${JSON.stringify(url('app.js'))});`,
      `const db = await import(${JSON.stringify(url('config/db.js'))});`,
      "createApp({ clientUrl: 'http://127.0.0.1:5050', jwtSecret: 'x'.repeat(40), jwtExpiresIn: '1h', rateLimits: { auth: { windowMs: 1000, max: 1 }, upload: { windowMs: 1000, max: 1 }, report: { windowMs: 1000, max: 1 }, recommendation: { windowMs: 1000, max: 1 } } });",
      'const out = {};',
      "try { await db.connectDatabaseWithRetry({ mongodbUri: 'mongodb://127.0.0.1:1/unreachable', retries: 1 }); out.connected = true; }",
      'catch (error) { out.connectError = error.name; }',
      "out.readyState = (await import('mongoose')).default.connection.readyState;",
      'try { await db.startInMemoryDatabase(); out.memory = "started"; } catch (error) { out.memory = error.message; }',
      'console.log(JSON.stringify(out));',
    ].join('\n');

    const { stdout } = await execFileAsync(process.execPath, ['--import', pathToFileURL(hooks).href, '--input-type=module', '-e', script], {
      cwd: SERVER_SRC,
      timeout: 60_000,
    });
    const result = JSON.parse(stdout.trim().split('\n').pop());

    expect(result.connected).toBeUndefined();
    expect(result.connectError).toMatch(/MongoServerSelectionError|MongooseServerSelectionError/);
    expect(result.readyState).toBe(0);
    // Memory mode is the only path that loads the dev package, and only when explicitly called.
    expect(result.memory).toContain('DEV_PACKAGE_RESOLVED');
  }, 60_000);

  test('explicit memory mode still works for development and tests', async () => {
    await startInMemoryDatabase();
    expect((await import('mongoose')).default.connection.readyState).toBe(1);
    await disconnectDatabase();
  }, 60_000);
});

describe('packaged environment validation', () => {
  test('packaged mode is production, loopback-only, registration off, frontend served', () => {
    stubServerEnv(packagedEnvValues());
    const env = validateEnv();
    expect(env).toMatchObject({
      packaged: true,
      isProduction: true,
      host: '127.0.0.1',
      registrationEnabled: false,
      serveClient: true,
      clientDistDir: path.resolve(clientDist),
    });
  });

  test.each([
    ['a non-loopback HOST', { HOST: '0.0.0.0' }, /only listens on 127\.0\.0\.1/],
    ['development NODE_ENV', { NODE_ENV: 'development' }, /requires NODE_ENV=production/],
    ['a remote database', { MONGODB_URI: 'mongodb://db.example.test:27917/smart_meter_platform' }, /local database/],
    ['an env-supplied admin password', { ADMIN_SEED_ENABLED: 'true', ADMIN_SEED_EMAIL: 'a@example.test', ADMIN_SEED_PASSWORD: 'x'.repeat(16) }, /first-run bootstrap/],
    ['a missing frontend build', { CLIENT_DIST_DIR: path.join(os.tmpdir(), 'smp-no-such-dist') }, /built frontend/],
    ['the in-memory database', { USE_MEMORY_DB: 'true' }, /USE_MEMORY_DB cannot be enabled in production/],
  ])('rejects %s', (_label, overrides, message) => {
    stubServerEnv(packagedEnvValues(overrides));
    expect(() => validateEnv()).toThrow(message);
  });

  test('development keeps its configurable binding and registration', () => {
    stubServerEnv({ PORT: '5000', CLIENT_URL: 'http://localhost:5173', JWT_SECRET: 'dev-secret-value', JWT_EXPIRES_IN: '1h', USE_MEMORY_DB: 'true' });
    expect(validateEnv()).toMatchObject({ packaged: false, host: undefined, registrationEnabled: true, serveClient: false });
    vi.stubEnv('HOST', '0.0.0.0');
    expect(validateEnv().host).toBe('0.0.0.0');
  });
});

describe('localhost-only binding', () => {
  test('the packaged host binds the listener to 127.0.0.1 only', async () => {
    const server = await startHttpServer(express(), { port: 0, host: '127.0.0.1' });
    try {
      expect(server.address().address).toBe('127.0.0.1');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('a port that is already taken fails clearly instead of hanging', async () => {
    const first = await startHttpServer(express(), { port: 0, host: '127.0.0.1' });
    try {
      await expect(startHttpServer(express(), { port: first.address().port, host: '127.0.0.1' }))
        .rejects.toMatchObject({ code: 'EADDRINUSE' });
    } finally {
      await new Promise((resolve) => first.close(resolve));
    }
  });
});

describe('built frontend serving and packaged headers', () => {
  const packagedApp = () => createApp({ ...baseEnv, packaged: true, isProduction: true, serveClient: true, clientDistDir: clientDist });

  test.each(['/login', '/dashboard', '/reports', '/audit-logs', '/users', '/upload/abc123/preview', '/analytics/dashboard'])(
    'deep link %s returns the React app',
    async (route) => {
      const res = await request(packagedApp()).get(route).set('Accept', 'text/html');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).toContain('<div id="root"></div>');
      expect(res.headers['cache-control']).toBe('no-cache');
    },
  );

  test('serves built assets but never dotfiles, missing assets, or files outside the build', async () => {
    const app = packagedApp();
    const asset = await request(app).get('/assets/app.js');
    expect(asset.status).toBe(200);
    expect(asset.headers['content-type']).toMatch(/javascript/);

    for (const url of ['/.env', '/assets/missing.js', '/../server/src/app.js', '/%2e%2e/%2e%2e/package.json']) {
      const res = await request(app).get(url).set('Accept', 'text/html');
      expect(res.status, url).toBe(404);
      expect(res.text).not.toContain('should-never-be-served');
    }
  });

  test('unknown API routes and non-GET requests stay JSON 404s', async () => {
    const app = packagedApp();
    const api = await request(app).get('/api/does-not-exist').set('Accept', 'text/html');
    expect(api.status).toBe(404);
    expect(api.body.error.code).toBe('NOT_FOUND');
    expect((await request(app).post('/dashboard')).status).toBe(404);
  });

  test('without serveClient (development) the API does not serve the frontend', async () => {
    const res = await request(createApp(baseEnv)).get('/dashboard').set('Accept', 'text/html');
    expect(res.status).toBe(404);
  });

  test('packaged CSP never upgrades local HTTP and keeps fonts local; HSTS is off', async () => {
    const res = await request(packagedApp()).get('/login').set('Accept', 'text/html');
    const csp = res.headers['content-security-policy'];
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/https:|googleapis|gstatic/);
    expect(res.headers['strict-transport-security']).toBeUndefined();
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  test('non-packaged production headers are unchanged', async () => {
    const res = await request(createApp({ ...baseEnv, isProduction: true })).get('/health');
    expect(res.headers['content-security-policy']).toContain('upgrade-insecure-requests');
    expect(res.headers['strict-transport-security']).toContain('max-age=15552000');
  });
});

describe('persistent storage root', () => {
  test('packaged mode stores everything under %LOCALAPPDATA%\\SmartMeterPlatform, independent of the working directory', () => {
    const env = { PACKAGED_MODE: 'true', LOCALAPPDATA: path.join(tempRoot, 'LocalAppData') };
    const root = path.join(env.LOCALAPPDATA, 'SmartMeterPlatform');
    expect(getStorageRoot(env)).toBe(root);
    expect(getStorageLayout(env)).toEqual({
      root,
      database: path.join(root, 'database'),
      uploads: path.join(root, 'uploads'),
      derivedDatasets: path.join(root, 'uploads', 'generated-datasets'),
      reports: path.join(root, 'reports'),
      backups: path.join(root, 'backups'),
      logs: path.join(root, 'logs'),
      secrets: path.join(root, 'secrets'),
      config: path.join(root, 'config'),
      temp: path.join(root, 'temp'),
      run: path.join(root, 'run'),
      recovery: path.join(root, 'recovery'),
      runtime: path.join(root, 'runtime'),
    });
    expect(getUploadDirectory(env)).toBe(path.join(root, 'uploads'));
    expect(getReportArtifactDirectory(env)).toBe(path.join(root, 'reports'));
  });

  test('DATA_DIR overrides the root; explicit directory overrides still win; development keeps cwd paths', () => {
    const dataDir = path.join(tempRoot, 'custom');
    expect(getUploadDirectory({ DATA_DIR: dataDir, PACKAGED_MODE: 'true', LOCALAPPDATA: 'ignored' }))
      .toBe(path.join(dataDir, 'uploads'));
    expect(getReportArtifactDirectory({ DATA_DIR: dataDir, REPORT_ARTIFACT_DIR: path.join(tempRoot, 'r') }))
      .toBe(path.join(tempRoot, 'r'));
    expect(getStorageLayout({})).toBeNull();
    expect(getUploadDirectory({})).toBe(path.resolve(process.cwd(), 'uploads'));
    expect(getDerivedDatasetDirectory({})).toBe(path.resolve(process.cwd(), 'uploads', 'generated-datasets'));
    expect(getReportArtifactDirectory({})).toBe(path.resolve(process.cwd(), 'generated-reports'));
  });

  test('a stored absolute path is re-found by file name after the data folder moves, and only there', async () => {
    const oldUploads = path.join(tempRoot, 'old-root', 'data', 'uploads');
    const newRoot = path.join(tempRoot, 'new-root');
    await fs.mkdir(path.join(newRoot, 'uploads'), { recursive: true });
    await fs.writeFile(path.join(newRoot, 'uploads', 'file-1.csv'), 'a,b\n1,2\n');
    const env = { DATA_DIR: newRoot };

    expect(await resolveDatasetFilePath(path.join(oldUploads, 'file-1.csv'), env))
      .toBe(path.join(newRoot, 'uploads', 'file-1.csv'));
    // Unknown files keep their original path so "missing file" handling still applies.
    expect(await resolveDatasetFilePath(path.join(oldUploads, 'gone.csv'), env)).toBe(path.join(oldUploads, 'gone.csv'));
    // Only the base name is reused: a crafted path cannot reach outside the upload directories.
    await fs.writeFile(path.join(tempRoot, 'outside.csv'), 'secret');
    const crafted = path.join(newRoot, 'uploads', '..', '..', 'nowhere', 'outside.csv');
    expect(await resolveDatasetFilePath(crafted, env)).toBe(crafted);
  });
});

describe('first-run configuration', () => {
  test('secrets are generated once, persisted, and never regenerated over a damaged file', async () => {
    const configDir = path.join(tempRoot, 'config-a');
    const first = await loadOrCreateRuntimeSecrets(configDir);
    const second = await loadOrCreateRuntimeSecrets(configDir);
    expect(first.created).toBe(true);
    expect(second).toEqual({ secrets: first.secrets, created: false });
    expect(first.secrets.jwtSecret.length).toBeGreaterThanOrEqual(64);
    expect(first.secrets.mongoAppPassword.length).toBeGreaterThanOrEqual(32);
    expect((await loadOrCreateRuntimeSecrets(path.join(tempRoot, 'config-b'))).secrets.jwtSecret)
      .not.toBe(first.secrets.jwtSecret);

    await fs.writeFile(path.join(configDir, SECRETS_FILE_NAME), '{ not json');
    await expect(loadOrCreateRuntimeSecrets(configDir)).rejects.toThrow(/not regenerated/);
    expect(await fs.readFile(path.join(configDir, SECRETS_FILE_NAME), 'utf8')).toBe('{ not json');
  });

  test('the local MongoDB URI targets 127.0.0.1:27917 with encoded credentials that logs redact', () => {
    const password = 'p@ss/word:with#chars-and-enough-length-123';
    const uri = buildLocalMongoUri({ password });
    const parsed = new URL(uri);
    expect(parsed).toMatchObject({
      protocol: 'mongodb:',
      hostname: '127.0.0.1',
      port: '27917',
      pathname: '/smart_meter_platform',
      search: '?authSource=admin',
      username: 'smart_meter_app',
    });
    expect(decodeURIComponent(parsed.password)).toBe(password);
    const generated = buildLocalMongoUri({ password: 'Q'.repeat(43) });
    expect(JSON.stringify(sanitizeMetadata({ uri: generated }))).not.toContain('Q'.repeat(43));
  });
});

describe('registration in packaged mode', () => {
  beforeAll(async () => {
    await startInMemoryDatabase();
  }, 60_000);

  afterAll(async () => {
    await disconnectDatabase();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await AuditLog.deleteMany({});
  });

  test('registration is refused and advertised as off; development registration still works', async () => {
    const packaged = createApp({ ...baseEnv, registrationEnabled: false });
    const body = { name: 'Someone', email: 'someone@example.test', password: testPassword('primary') };
    const refused = await request(packaged).post('/api/auth/register').send(body);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('REGISTRATION_DISABLED');
    expect(await User.countDocuments()).toBe(0);
    expect((await request(packaged).get('/api/auth/options')).body).toEqual({ registrationEnabled: false });

    const dev = createApp(baseEnv);
    expect((await request(dev).get('/api/auth/options')).body).toEqual({ registrationEnabled: true });
    expect((await request(dev).post('/api/auth/register').send(body)).status).toBe(201);
  });

  describe('administrator bootstrap', () => {
    function scriptedIo(answers, hiddenAnswers) {
      const logs = [];
      return {
        logs,
        ask: vi.fn(async () => answers.shift()),
        askHidden: vi.fn(async () => hiddenAnswers.shift()),
        log: (message) => logs.push(message),
      };
    }

    test('creates one ADMIN with a bcrypt hash and never logs the password', async () => {
      const password = testPassword('admin-bootstrap');
      const io = scriptedIo(['Site Supervisor', 'supervisor@example.test'], ['short', password, password]);
      const result = await bootstrapAdministrator(io);

      expect(result).toEqual({ created: true, email: 'supervisor@example.test' });
      const admin = await User.findOne({ email: 'supervisor@example.test' }).select('+passwordHash').lean();
      expect(admin).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
      expect(admin.passwordHash).not.toContain(password);
      expect(await verifyPassword(password, admin.passwordHash)).toBe(true);
      expect(io.logs.join('\n')).not.toContain(password);
      expect(io.logs).toContain('The password must be at least 12 characters.');
      expect(await AuditLog.exists({ action: 'ADMIN_BOOTSTRAPPED' })).toBeTruthy();
    });

    test('never recreates or resets an existing administrator', async () => {
      const existing = await User.create({
        name: 'Existing', email: 'existing@example.test', role: 'ADMIN', status: 'ACTIVE',
        passwordHash: await hashPassword(testPassword('existing')),
      });
      const io = scriptedIo([], []);
      expect(await bootstrapAdministrator(io)).toEqual({ created: false });
      expect(io.ask).not.toHaveBeenCalled();
      expect(io.askHidden).not.toHaveBeenCalled();
      const after = await User.findById(existing._id).select('+passwordHash').lean();
      expect(after.passwordHash).toBe(existing.passwordHash);
      expect(await User.countDocuments()).toBe(1);
    });

    test('stops after repeated invalid passwords without creating anything', async () => {
      const io = scriptedIo(['Admin', 'admin@example.test'], ['short', 'a-long-password-1', 'different-password-2', ' padded-password-3 ']);
      await expect(bootstrapAdministrator(io)).rejects.toThrow(/Nothing was created/);
      expect(await User.countDocuments()).toBe(0);
    });
  });
});

describe('hidden password prompt', () => {
  function fakeTty() {
    const input = new PassThrough();
    input.isTTY = true;
    input.setRawMode = vi.fn();
    const output = new PassThrough();
    let written = '';
    output.on('data', (chunk) => { written += chunk; });
    return { input, output, written: () => written };
  }

  test('typed characters are never echoed; backspace edits; raw mode is restored', async () => {
    const tty = fakeTty();
    const answer = promptLine('Password: ', { input: tty.input, output: tty.output });
    tty.input.write('secretX\u007f-value\r');
    expect(await answer).toBe('secret-value');
    expect(tty.written()).toBe('Password: \n');
    expect(tty.input.setRawMode).toHaveBeenLastCalledWith(false);
  });

  test('visible prompts echo, Ctrl+C cancels, and a non-interactive console is refused', async () => {
    const tty = fakeTty();
    const name = promptLine('Name: ', { input: tty.input, output: tty.output, hidden: false });
    tty.input.write('Ann\r');
    expect(await name).toBe('Ann');
    expect(tty.written()).toContain('Ann');

    const cancelled = fakeTty();
    const pending = promptLine('Password: ', { input: cancelled.input, output: cancelled.output });
    cancelled.input.write('abc\u0003');
    await expect(pending).rejects.toThrow(/cancelled/);

    await expect(promptLine('Password: ', { input: new PassThrough(), output: new PassThrough() }))
      .rejects.toThrow(/interactive console/);
  });
});

describe('application folder relocation', () => {
  beforeAll(async () => {
    await startInMemoryDatabase();
  }, 60_000);

  afterAll(async () => {
    await disconnectDatabase();
  });

  test('an upload stays readable after the data folder moves, and responses never contain file paths', async () => {
    const before = path.join(tempRoot, 'relocate-before');
    const after = path.join(tempRoot, 'relocate-after');
    vi.stubEnv('DATA_DIR', before);
    const app = createApp(baseEnv);

    await User.deleteMany({});
    await User.create({
      name: 'Mover', email: 'mover@example.test', role: 'ANALYST', status: 'ACTIVE',
      passwordHash: await hashPassword(testPassword('primary')),
    });
    const token = (await request(app).post('/api/auth/login').send({ email: 'mover@example.test', password: testPassword('primary') })).body.token;
    const upload = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('meter_id,reading\nM-1,12\nM-2,15\n'), { filename: 'move.csv', contentType: 'text/csv' });
    expect(upload.status).toBe(201);
    expect(JSON.stringify(upload.body)).not.toContain(before);

    await fs.rename(before, after);
    vi.stubEnv('DATA_DIR', after);

    const preview = await request(app)
      .get(`/api/datasets/${upload.body.data.id}/preview`)
      .set('Authorization', `Bearer ${token}`);
    expect(preview.status).toBe(200);
    const serialized = JSON.stringify(preview.body);
    expect(serialized).toContain('M-2');
    expect(serialized).not.toContain(before);
    expect(serialized).not.toContain(after);
  }, 60_000);
});
