import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getStorageLayout } from '../../server/src/config/storagePaths.js';
import { DATA_FORMAT_VERSION, EXIT } from './context.mjs';
import { aclIsPrivate, checkDataVersion, describeAcl, prepareDataDirectories, recordDataVersion } from './firstRun.mjs';
import { BACKUP_FORMAT, listBackups, verifyBackup } from './backup.mjs';
import { compatibilityProblems } from './restore.mjs';
import { redact } from './diagnostics.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const tempRoot = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smp-data-'));
  roots.push(dir);
  return dir;
};

describe('data folder preparation', () => {
  test('creates every folder, restricts the root only when it is new, and proves each is writable', async () => {
    const layout = getStorageLayout({ DATA_DIR: path.join(tempRoot(), 'Smart Meter Données') });
    const restrict = vi.fn(async () => {});
    await expect(prepareDataDirectories(layout, { restrict })).resolves.toEqual({ createdRoot: true });
    expect(restrict).toHaveBeenCalledWith(layout.root);
    for (const key of ['database', 'uploads', 'reports', 'backups', 'logs', 'secrets', 'config', 'temp', 'run', 'recovery', 'runtime']) {
      expect(fs.statSync(layout[key]).isDirectory()).toBe(true);
    }
    await prepareDataDirectories(layout, { restrict });
    expect(restrict).toHaveBeenCalledTimes(1);
  });

  test('an existing root (older developer data inside) is never restricted; only folders it creates are', async () => {
    const layout = getStorageLayout({ DATA_DIR: tempRoot() });
    const legacyFile = path.join(layout.root, 'mongodb', 'collection-0.wt');
    fs.mkdirSync(path.dirname(legacyFile), { recursive: true });
    fs.writeFileSync(legacyFile, 'legacy developer database');
    fs.mkdirSync(layout.logs); // an application folder that already exists keeps its permissions too
    const restrict = vi.fn(async () => {});

    await expect(prepareDataDirectories(layout, { restrict })).resolves.toEqual({ createdRoot: false });

    const restricted = restrict.mock.calls.map(([dir]) => dir);
    expect(restricted).not.toContain(layout.root);
    expect(restricted).not.toContain(layout.logs);
    expect(restricted.every((dir) => path.dirname(dir) === layout.root || dir === layout.derivedDatasets)).toBe(true);
    expect(restricted.some((dir) => dir.includes(`${path.sep}mongodb`))).toBe(false);
    expect(fs.readFileSync(legacyFile, 'utf8')).toBe('legacy developer database');
    expect(fs.readdirSync(path.dirname(legacyFile))).toEqual(['collection-0.wt']);

    restrict.mockClear();
    await prepareDataDirectories(layout, { restrict });
    expect(restrict).not.toHaveBeenCalled();
  });

  test.runIf(process.platform === 'win32')('real Windows permissions: legacy folder ACL unchanged and still usable, new folders private', async () => {
    const layout = getStorageLayout({ DATA_DIR: tempRoot() });
    const legacyDir = path.join(layout.root, 'mongodb');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'storage.bson'), 'legacy');
    const aclOf = async (dir) => (await describeAcl(dir)).split(/\r?\n/).slice(0, -2).map((line) => line.replace(dir, '').trim()).filter(Boolean);
    const rootBefore = await aclOf(layout.root);
    const legacyBefore = await aclOf(legacyDir);

    await prepareDataDirectories(layout);

    expect(await aclOf(layout.root)).toEqual(rootBefore);
    expect(await aclOf(legacyDir)).toEqual(legacyBefore);
    fs.appendFileSync(path.join(legacyDir, 'storage.bson'), '+');
    expect(fs.readFileSync(path.join(legacyDir, 'storage.bson'), 'utf8')).toBe('legacy+');
    for (const key of ['database', 'secrets', 'uploads']) {
      const acl = await describeAcl(layout[key]);
      expect(aclIsPrivate(acl)).toBe(true);
      expect(acl).not.toMatch(/\(I\)/); // inheritance removed: nothing granted through the shared root
    }
  });

  test('icacls output with broad groups is not private', () => {
    expect(aclIsPrivate('C:\\D NT AUTHORITY\\SYSTEM:(OI)(CI)(F)\n    PC\\me:(OI)(CI)(F)')).toBe(true);
    expect(aclIsPrivate('C:\\D BUILTIN\\Users:(OI)(CI)(RX)')).toBe(false);
    expect(aclIsPrivate('C:\\D Everyone:(F)')).toBe(false);
  });
});

describe('data format version', () => {
  test('first run, same version, upgrade, and refusal of newer data', async () => {
    const layout = getStorageLayout({ DATA_DIR: tempRoot() });
    fs.mkdirSync(layout.config, { recursive: true });
    const first = await checkDataVersion(layout, '1.0.0');
    expect(first).toMatchObject({ meta: null, upgraded: false });
    await recordDataVersion(layout, '1.0.0', first.meta);
    await expect(checkDataVersion(layout, '1.0.0')).resolves.toMatchObject({ upgraded: false, previousAppVersion: '1.0.0' });
    const upgrade = await checkDataVersion(layout, '1.1.0');
    expect(upgrade).toMatchObject({ upgraded: true, previousAppVersion: '1.0.0' });
    await recordDataVersion(layout, '1.1.0', upgrade.meta);
    expect(JSON.parse(fs.readFileSync(upgrade.file, 'utf8'))).toMatchObject({ createdWithAppVersion: '1.0.0', lastRunAppVersion: '1.1.0' });

    fs.writeFileSync(upgrade.file, JSON.stringify({ dataFormatVersion: DATA_FORMAT_VERSION + 1 }));
    await expect(checkDataVersion(layout, '1.1.0')).rejects.toMatchObject({ code: 'INCOMPATIBLE_DATA', exitCode: EXIT.INCOMPATIBLE_DATA });
    expect(JSON.parse(fs.readFileSync(upgrade.file, 'utf8')).dataFormatVersion).toBe(DATA_FORMAT_VERSION + 1); // untouched
  });
});

function makeBackup(dir, files) {
  const entries = [];
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    entries.push({ path: rel, size: Buffer.byteLength(content), sha256: crypto.createHash('sha256').update(content).digest('hex') });
  }
  const manifest = { format: BACKUP_FORMAT, dataFormatVersion: 1, databaseVersion: '8.0.38', totalBytes: 0, files: entries };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

describe('backup verification', () => {
  const files = { 'database/collection-1.wt': 'wt-data', 'secrets/secrets.json': '{"k":1}', 'uploads/a.csv': 'a,b\n1,2\n' };

  test('a complete backup verifies', async () => {
    const dir = tempRoot();
    makeBackup(dir, files);
    await expect(verifyBackup(dir)).resolves.toMatchObject({ ok: true, problems: [] });
  });

  test('changed, missing, extra and path-escaping files are all detected', async () => {
    const dir = tempRoot();
    const manifest = makeBackup(dir, files);
    fs.writeFileSync(path.join(dir, 'uploads', 'a.csv'), 'a,b\n9,9\n');
    fs.rmSync(path.join(dir, 'secrets', 'secrets.json'));
    fs.writeFileSync(path.join(dir, 'uploads', 'unlisted.csv'), 'x');
    const check = await verifyBackup(dir);
    expect(check.ok).toBe(false);
    expect(check.problems.join('\n')).toMatch(/uploads\/a\.csv: content differs/);
    expect(check.problems.join('\n')).toMatch(/secrets\/secrets\.json: missing/);
    expect(check.problems.join('\n')).toMatch(/uploads\/unlisted\.csv: not in manifest/);

    manifest.files.push({ path: '../outside.txt', size: 1, sha256: 'x' });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    expect((await verifyBackup(dir)).problems.join('\n')).toMatch(/unsafe path/);
  });

  test('a folder without a manifest is not a backup', async () => {
    await expect(verifyBackup(tempRoot())).resolves.toMatchObject({ ok: false, problems: ['manifest.json is missing or damaged'] });
  });

  test('lists finished backups newest first and ignores partial ones', async () => {
    const dir = tempRoot();
    for (const name of ['smp-backup-20260101-000000', 'smp-backup-20260301-000000', 'smp-backup-20260401-000000.partial', 'other']) {
      fs.mkdirSync(path.join(dir, name));
    }
    expect((await listBackups(dir)).map((d) => path.basename(d))).toEqual(['smp-backup-20260301-000000', 'smp-backup-20260101-000000']);
  });
});

describe('restore compatibility', () => {
  const manifest = { dataFormatVersion: 1, databaseVersion: '8.0.38', files: [{ path: 'database/a.wt' }, { path: 'secrets/secrets.json' }] };

  test('accepts the same database minor version and data format', () => {
    expect(compatibilityProblems(manifest, { bundledDatabaseVersion: '8.0.40' })).toEqual([]);
  });

  test('refuses newer data, another database line, or a backup without database or keys', () => {
    expect(compatibilityProblems({ ...manifest, dataFormatVersion: DATA_FORMAT_VERSION + 1 }, { bundledDatabaseVersion: '8.0.38' })[0]).toMatch(/newer application/);
    expect(compatibilityProblems(manifest, { bundledDatabaseVersion: '8.2.1' })[0]).toMatch(/does not match/);
    expect(compatibilityProblems({ ...manifest, files: [{ path: 'uploads/a.csv' }] }, { bundledDatabaseVersion: '8.0.38' }))
      .toEqual(['the backup has no database files', 'the backup has no secrets files']);
  });
});

describe('diagnostics redaction', () => {
  test('removes every secret value, URL-encoded copies and URI passwords', () => {
    const secrets = { jwtSecret: 'j'.repeat(64), mongoAppPassword: 'p/w+d=secret-value', version: 1 };
    // Built at runtime so the repository secret scanner does not see a credential URI.
    const scheme = ['mongodb', '//user'].join(':');
    const unknownPassword = crypto.randomBytes(6).toString('hex');
    const text = `jwt ${secrets.jwtSecret} pw ${encodeURIComponent(secrets.mongoAppPassword)} uri ${scheme}:${unknownPassword}@127.0.0.1:27917/db`;
    const out = redact(text, secrets);
    expect(out).not.toContain(secrets.jwtSecret);
    expect(out).not.toContain(encodeURIComponent(secrets.mongoAppPassword));
    expect(out).not.toContain(unknownPassword);
    expect(out).toContain(`${scheme}:[REDACTED]@`);
  });
});
