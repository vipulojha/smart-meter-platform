// First-run preparation of the private data folder: directories, Windows
// permissions, secrets, data-format metadata and the first administrator.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_FORMAT_VERSION, EXIT, LauncherError, writeJsonAtomic } from './context.mjs';

const execFileAsync = promisify(execFile);
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const LOCAL_SYSTEM_SID = 'S-1-5-18';
const DATA_DIRECTORIES = ['database', 'uploads', 'derivedDatasets', 'reports', 'backups', 'logs', 'secrets', 'config', 'temp', 'run', 'recovery', 'runtime'];

export async function currentUserSid({ exec = execFileAsync } = {}) {
  const { stdout } = await exec(path.join(SYSTEM32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { windowsHide: true });
  const sid = stdout.trim().split(',').pop()?.replace(/"/g, '');
  if (!/^S-1-[\d-]+$/.test(sid || '')) throw new Error('Could not determine the current Windows user.');
  return sid;
}

/**
 * Restricts a folder (and everything created inside it later) to the current
 * Windows user and the SYSTEM account. Inherited permissions are removed.
 */
export async function restrictToCurrentUser(dir, { exec = execFileAsync, sid } = {}) {
  const userSid = sid || await currentUserSid({ exec });
  await exec(path.join(SYSTEM32, 'icacls.exe'), [
    dir, '/inheritance:r',
    '/grant:r', `*${userSid}:(OI)(CI)F`,
    '/grant:r', `*${LOCAL_SYSTEM_SID}:(OI)(CI)F`,
  ], { windowsHide: true });
}

/** Lists who has access to a folder, as reported by icacls. */
export async function describeAcl(dir, { exec = execFileAsync } = {}) {
  const { stdout } = await exec(path.join(SYSTEM32, 'icacls.exe'), [dir], { windowsHide: true });
  return stdout;
}

const BROAD_GROUPS = /\\Users:|Authenticated Users:|Everyone:|BUILTIN\\Users/i;
export function aclIsPrivate(icaclsOutput) {
  return !BROAD_GROUPS.test(icaclsOutput);
}

/**
 * Creates every data folder and proves each is writable. A new root holds only
 * this application's data and is locked down whole. A root that already exists
 * may hold other data (for example an older developer setup's "mongodb" folder),
 * so its permissions are left alone and only the folders this application
 * creates in it are locked down. Nothing else in the root is read or changed.
 */
export async function prepareDataDirectories(layout, { restrict = restrictToCurrentUser } = {}) {
  const createdRoot = !fs.existsSync(layout.root);
  await fsp.mkdir(layout.root, { recursive: true });
  if (createdRoot) await restrict(layout.root);
  for (const key of DATA_DIRECTORIES) {
    const probe = path.join(layout[key], `.write-test-${process.pid}`);
    if (!createdRoot && !fs.existsSync(layout[key])) {
      await fsp.mkdir(layout[key], { recursive: true });
      await restrict(layout[key]);
    }
    try {
      await fsp.mkdir(layout[key], { recursive: true });
      await fsp.writeFile(probe, 'ok');
      await fsp.rm(probe, { force: true });
    } catch (error) {
      throw new LauncherError('DATA_NOT_WRITABLE', `The data folder is not writable: ${layout[key]}`, {
        exitCode: EXIT.DATA_DIRECTORY,
        hint: 'Check the folder permissions and free disk space, or ask your IT administrator.',
        cause: error,
      });
    }
  }
  return { createdRoot };
}

export async function prepareSecrets(layout, runtime) {
  try {
    return await runtime.loadOrCreateRuntimeSecrets(layout.secrets);
  } catch (error) {
    throw new LauncherError('SECRETS_DAMAGED', error.message, {
      exitCode: EXIT.CONFIGURATION,
      hint: 'Restore the "secrets" folder from your latest backup with RESTORE.bat. The application never replaces it automatically, because new keys would lock you out of your data.',
      cause: error,
    });
  }
}

/**
 * Data-format metadata kept with the data, not the application, so an update
 * (a new application folder) can tell whether it understands existing data.
 */
export async function checkDataVersion(layout, appVersion) {
  const file = path.join(layout.config, 'data-version.json');
  let meta = null;
  if (fs.existsSync(file)) {
    try {
      meta = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new LauncherError('BAD_DATA_VERSION', `The data version file is damaged: ${file}`, {
        exitCode: EXIT.CONFIGURATION, hint: 'Restore the "config" folder from a backup with RESTORE.bat.', cause: error,
      });
    }
  }
  if (meta && meta.dataFormatVersion > DATA_FORMAT_VERSION) {
    throw new LauncherError('INCOMPATIBLE_DATA',
      `Your data was written by a newer version of the application (data format ${meta.dataFormatVersion}; this version understands ${DATA_FORMAT_VERSION}).`, {
        exitCode: EXIT.INCOMPATIBLE_DATA,
        hint: 'Use the newer application folder. Nothing was changed.',
      });
  }
  const previousAppVersion = meta?.lastRunAppVersion ?? null;
  return { file, meta, previousAppVersion, upgraded: Boolean(meta) && previousAppVersion !== appVersion };
}

export async function recordDataVersion(layout, appVersion, previous) {
  const file = path.join(layout.config, 'data-version.json');
  await writeJsonAtomic(file, {
    dataFormatVersion: DATA_FORMAT_VERSION,
    createdWithAppVersion: previous?.createdWithAppVersion ?? appVersion,
    createdAt: previous?.createdAt ?? new Date().toISOString(),
    lastRunAppVersion: appVersion,
    lastRunAt: new Date().toISOString(),
  });
}

/** True when the application database already has an ADMIN account. */
export async function administratorExists({ MongoClient, appUri }) {
  const client = await new MongoClient(appUri, { serverSelectionTimeoutMS: 5000 }).connect();
  try {
    return Boolean(await client.db().collection('users').findOne({ role: 'ADMIN' }, { projection: { _id: 1 } }));
  } finally {
    await client.close(true);
  }
}

/**
 * Runs the interactive first-administrator setup in this console. The
 * password is typed into bootstrapAdmin.js directly (no echo); the launcher
 * never sees it. The database URI is passed in the environment only.
 */
export function runAdminBootstrap({ nodePath, script, env, spawnImpl = spawn }) {
  return new Promise((resolve) => {
    const child = spawnImpl(nodePath, [script], { stdio: 'inherit', env, windowsHide: false });
    child.once('exit', (code) => resolve(code ?? 1));
    child.once('error', () => resolve(1));
  });
}
