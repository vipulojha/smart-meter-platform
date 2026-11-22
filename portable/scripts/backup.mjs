// BACKUP.bat entry point and the backup format shared with restore.
//
// Backups are "cold": the database is shut down cleanly first, so the copied
// files are exactly what MongoDB wrote at a consistent point. A live copy of
// database files is never taken. Every file is listed in manifest.json with
// its size and SHA-256, and the finished backup is re-read and checked before
// it is reported as good.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_FORMAT_VERSION, EXIT, LauncherError, createLog, requireServerPackage, timestamp } from './context.mjs';
import { readMongodVersion, sha256File } from './integrity.mjs';
import { prepareSecrets } from './firstRun.mjs';
import { readState, recordProcess, terminateVerified, waitForExit } from './processManager.mjs';
import { requestMongoShutdown, startMongod, waitForMongo, wasCleanShutdown } from './mongoManager.mjs';

const SCRIPT = fileURLToPath(import.meta.url);
export const BACKUP_FORMAT = 'smart-meter-platform-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_PREFIX = 'smp-backup-';
/** Data folders that make up a backup. Logs, temp files and old backups are not included. */
export const BACKUP_PARTS = ['database', 'uploads', 'reports', 'secrets', 'config'];
const MANIFEST = 'manifest.json';
const SPACE_MARGIN = 1.1;

/** Every file under `dir`, as forward-slash paths relative to `dir`. */
export async function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = await fsp.readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep).join('/'))
    .sort();
}

export async function folderSize(dirs) {
  let total = 0;
  for (const dir of dirs) {
    for (const file of await listFiles(dir)) total += (await fsp.stat(path.join(dir, file))).size;
  }
  return total;
}

export async function freeSpace(dir) {
  const stats = await fsp.statfs(dir);
  return stats.bavail * stats.bsize;
}

export async function assertFreeSpace(dir, needed, action) {
  const free = await freeSpace(dir);
  if (free < needed * SPACE_MARGIN) {
    const mb = (bytes) => `${Math.ceil(bytes / 1024 / 1024)} MB`;
    throw new LauncherError('DISK_SPACE', `Not enough free disk space to ${action}: ${mb(needed * SPACE_MARGIN)} needed, ${mb(free)} free.`, {
      exitCode: action.startsWith('restore') ? EXIT.RESTORE_FAILED : EXIT.BACKUP_FAILED,
      hint: 'Free some disk space and try again. Nothing was changed.',
    });
  }
}

/**
 * Makes sure mongod is not running and its files are cleanly closed. After a
 * power cut the lock file is left behind; the database is then started once
 * and shut down properly so its journal is applied before anything is copied.
 */
export async function ensureDatabaseClosed(ctx, { log }) {
  const state = readState(ctx.layout);
  if (state) {
    throw new LauncherError('APP_RUNNING', 'Smart Meter Platform is still running.', {
      exitCode: EXIT.BACKUP_FAILED, hint: 'Run STOP.bat first, then try again.',
    });
  }
  if (wasCleanShutdown(ctx.layout.database)) return;
  log.info('The database was not shut down cleanly last time; letting it recover first...');
  const { MongoClient } = requireServerPackage(ctx.paths, 'mongodb');
  const port = ctx.settings.mongoPort;
  const logPath = path.join(ctx.layout.logs, 'mongod.log');
  const child = startMongod({ mongodPath: ctx.paths.mongod, dbPath: ctx.layout.database, logPath, port });
  const record = await recordProcess(child.pid, { expectedExe: ctx.paths.mongod, commandIncludes: ctx.layout.database });
  try {
    await waitForMongo({ MongoClient, port, child, logPath });
  } finally {
    await requestMongoShutdown({ MongoClient, port, secrets: ctx.secrets, runtime: ctx.runtime });
    if (!(await waitForExit(record, { timeoutMs: 60_000 }))) {
      await terminateVerified(record);
      await waitForExit(record, { timeoutMs: 15_000 });
    }
  }
  if (!wasCleanShutdown(ctx.layout.database)) {
    throw new LauncherError('DATABASE_NOT_CLOSED', 'The database could not be closed cleanly, so a safe backup is not possible right now.', {
      exitCode: EXIT.BACKUP_FAILED, hint: `Run DIAGNOSTICS.bat and see PORTABLE-TROUBLESHOOTING. Details: ${logPath}`,
    });
  }
}

async function uniqueBackupDir(backupsDir, label) {
  const safeLabel = label ? `-${String(label).replace(/[^A-Za-z0-9.-]/g, '_').slice(0, 40)}` : '';
  const base = `${BACKUP_PREFIX}${timestamp()}${safeLabel}`;
  for (let n = 0; n < 100; n += 1) {
    const name = n ? `${base}-${n + 1}` : base;
    if (!fs.existsSync(path.join(backupsDir, name))) return path.join(backupsDir, name);
  }
  throw new LauncherError('BACKUP_NAME', 'Could not choose a unique backup folder name.', { exitCode: EXIT.BACKUP_FAILED });
}

/** Reads and checks a backup: format, then every file's size and SHA-256. */
export async function verifyBackup(dir) {
  const problems = [];
  let manifest;
  try {
    manifest = JSON.parse(await fsp.readFile(path.join(dir, MANIFEST), 'utf8'));
  } catch {
    return { ok: false, manifest: null, problems: ['manifest.json is missing or damaged'] };
  }
  if (manifest.format !== BACKUP_FORMAT) problems.push('not a Smart Meter Platform backup');
  if (!Array.isArray(manifest.files)) return { ok: false, manifest, problems: [...problems, 'manifest lists no files'] };
  for (const entry of manifest.files) {
    const file = path.resolve(dir, entry.path);
    if (!file.startsWith(path.resolve(dir) + path.sep)) {
      problems.push(`unsafe path in manifest: ${entry.path}`);
      continue;
    }
    try {
      const stat = await fsp.stat(file);
      if (stat.size !== entry.size) problems.push(`${entry.path}: size differs`);
      else if ((await sha256File(file)) !== entry.sha256) problems.push(`${entry.path}: content differs`);
    } catch {
      problems.push(`${entry.path}: missing`);
    }
  }
  const listed = new Set(manifest.files.map((entry) => entry.path));
  for (const part of BACKUP_PARTS) {
    for (const file of await listFiles(path.join(dir, part))) {
      if (!listed.has(`${part}/${file}`)) problems.push(`${part}/${file}: not in manifest`);
    }
  }
  return { ok: problems.length === 0, manifest, problems };
}

/**
 * Creates a verified backup. The application must not be running. Returns
 * { dir, manifest }. A failed attempt leaves only a ".partial" folder, never a
 * folder that looks like a good backup.
 */
export async function createBackup(ctx, { log, label } = {}) {
  await ensureDatabaseClosed(ctx, { log });
  const sources = BACKUP_PARTS.map((part) => ctx.layout[part]);
  await assertFreeSpace(ctx.layout.backups, await folderSize(sources), 'create the backup');

  const finalDir = await uniqueBackupDir(ctx.layout.backups, label);
  const partialDir = `${finalDir}.partial`;
  await fsp.mkdir(partialDir, { recursive: true });
  try {
    const files = [];
    for (const part of BACKUP_PARTS) {
      const source = ctx.layout[part];
      const target = path.join(partialDir, part);
      await fsp.mkdir(target, { recursive: true });
      for (const relative of await listFiles(source)) {
        // Temporary write probes and lock leftovers are not data.
        if (part === 'database' && relative === 'mongod.lock') continue;
        const from = path.join(source, relative);
        const to = path.join(target, relative);
        await fsp.mkdir(path.dirname(to), { recursive: true });
        await fsp.copyFile(from, to);
        const stat = await fsp.stat(to);
        files.push({ path: `${part}/${relative}`, size: stat.size, sha256: await sha256File(to) });
      }
    }
    const manifest = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      appVersion: ctx.manifest.appVersion,
      dataFormatVersion: DATA_FORMAT_VERSION,
      databaseVersion: await readMongodVersion(ctx.paths.mongod),
      createdAt: new Date().toISOString(),
      label: label || null,
      consistency: 'cold (database cleanly shut down before copying)',
      fileCount: files.length,
      totalBytes: files.reduce((sum, entry) => sum + entry.size, 0),
      files,
    };
    await fsp.writeFile(path.join(partialDir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
    const check = await verifyBackup(partialDir);
    if (!check.ok) throw new Error(`verification failed: ${check.problems.slice(0, 5).join('; ')}`);
    await fsp.rename(partialDir, finalDir);
    log?.info?.(`Backup verified: ${files.length} files, ${Math.ceil(manifest.totalBytes / 1024)} KB.`);
    return { dir: finalDir, manifest };
  } catch (error) {
    if (error instanceof LauncherError) throw error;
    throw new LauncherError('BACKUP_FAILED', `The backup could not be completed: ${error.message}`, {
      exitCode: EXIT.BACKUP_FAILED,
      hint: `The incomplete copy is in ${partialDir} and can be deleted. Your data was not changed.`,
      cause: error,
    });
  }
}

/** Finished backups, newest first. Partial folders are ignored. */
export async function listBackups(backupsDir) {
  if (!fs.existsSync(backupsDir)) return [];
  const entries = await fsp.readdir(backupsDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(BACKUP_PREFIX) && !entry.name.endsWith('.partial'))
    .map((entry) => path.join(backupsDir, entry.name))
    .sort()
    .reverse();
}

async function main() {
  const { prepare, runCommand } = await import('./launcher.mjs');
  return runCommand('backup', async () => {
    let log = createLog(null);
    const ctx = await prepare({ log });
    log = createLog(path.join(ctx.layout.logs, 'launcher.log'));
    if (readState(ctx.layout)) {
      const { stopApplication } = await import('./stop.mjs');
      log.info('A consistent backup needs the application to be stopped. Stopping it now...');
      await stopApplication(ctx, { log });
    }
    ctx.secrets = (await prepareSecrets(ctx.layout, ctx.runtime)).secrets;
    log.info('Creating backup...');
    const { dir } = await createBackup(ctx, { log });
    log.info(`Backup saved and verified: ${dir}`);
    log.info('Copy this folder to a USB drive or another safe place. Run START-HERE.bat to use the application again.');
    return EXIT.OK;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
  await main();
}
