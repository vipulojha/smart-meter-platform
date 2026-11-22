// The bundled MongoDB server: start (always with --auth, always on
// 127.0.0.1), readiness, first-run user setup, and graceful shutdown.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { EXIT, LauncherError } from './context.mjs';
import { VC_RUNTIME_DLLS, vcRuntimeError } from './windowsCompatibility.mjs';

const STATUS_DLL_NOT_FOUND = 0xc0000135;
const AUTH_FAILED = 18;
const UNAUTHORIZED = 13;
const USER_NOT_FOUND = 11;

/** Command line for mongod. It holds no secrets: credentials never go on a command line. */
export function mongodArgs({ dbPath, logPath, port }) {
  return [
    '--dbpath', dbPath,
    '--port', String(port),
    '--bind_ip', '127.0.0.1',
    '--auth',
    '--logpath', logPath,
    '--logappend',
    // A small, fixed cache keeps memory use predictable on a laptop.
    '--wiredTigerCacheSizeGB', '0.25',
    // Local diagnostic capture only; turned off because nothing here uses it.
    '--setParameter', 'diagnosticDataCollectionEnabled=false',
  ];
}

/**
 * Starts mongod attached to the launcher's console: closing the window or
 * signing out of Windows then reaches mongod directly and it shuts down cleanly
 * on its own, even if the launcher cannot intervene.
 */
export function startMongod({ mongodPath, dbPath, logPath, port, spawnImpl = spawn }) {
  return spawnImpl(mongodPath, mongodArgs({ dbPath, logPath, port }), { stdio: 'ignore', windowsHide: false });
}

/** Maps an early mongod exit to an explanation the supervisor can act on. */
export function explainMongodExit(code, logPath) {
  if (code === STATUS_DLL_NOT_FOUND || code === -1073741515) {
    return vcRuntimeError(VC_RUNTIME_DLLS);
  }
  return new LauncherError('DATABASE_START', `The database server stopped while starting (exit code ${code}).`, {
    exitCode: EXIT.DATABASE_START,
    hint: `Details are in ${logPath}. If another copy of the application is running, close it first. Your data has not been changed.`,
  });
}

function uri(port, credentials) {
  const auth = credentials ? `${encodeURIComponent(credentials.username)}:${encodeURIComponent(credentials.password)}@` : '';
  return `mongodb://${auth}127.0.0.1:${port}/admin?directConnection=true`;
}

export function connect(MongoClient, port, credentials, { timeoutMs = 3000 } = {}) {
  const client = new MongoClient(uri(port, credentials), {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
    socketTimeoutMS: 10_000,
    // Shutdown and setup commands must never be retried automatically.
    retryWrites: false,
    retryReads: false,
  });
  return client.connect();
}

/** Waits until mongod answers ping (allowed without authentication). */
export async function waitForMongo({ MongoClient, port, child, logPath, timeoutMs = 60_000 }) {
  let exitCode = null;
  const onExit = (code) => { exitCode = code; };
  child?.once('exit', onExit);
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      if (exitCode !== null) throw explainMongodExit(exitCode, logPath);
      try {
        const client = await connect(MongoClient, port, null, { timeoutMs: 1500 });
        try {
          await client.db('admin').command({ ping: 1 });
          return;
        } finally {
          await client.close(true);
        }
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  } finally {
    child?.removeListener('exit', onExit);
  }
  throw new LauncherError('DATABASE_START', `The database server did not become ready within ${timeoutMs / 1000} seconds.`, {
    exitCode: EXIT.DATABASE_START,
    hint: `Details are in ${logPath}. After an unexpected power-off, recovery can take longer; try START-HERE.bat again.`,
  });
}

const isAuthFailure = (error) => error?.code === AUTH_FAILED || /Authentication failed/i.test(error?.message || '');

/**
 * Creates the database accounts once and verifies them on every launch.
 *
 * mongod always runs with --auth. On the very first start there are no users,
 * so MongoDB's localhost exception allows exactly one action without a
 * password: creating the first user. That user is the maintenance admin; the
 * exception closes as soon as it exists. The application account is then
 * created with only readWrite on the application database.
 *
 * Re-running is safe: existing accounts are detected, a half-finished setup
 * (admin created, app user missing) is completed, and credentials that no
 * longer match the database are reported, never "fixed" by recreating data.
 */
export async function ensureDatabaseUsers({ MongoClient, port, secrets, runtime }) {
  const admin = { username: runtime.PACKAGED_MONGO_ADMIN_USER, password: secrets.mongoAdminPassword };
  const app = { username: runtime.PACKAGED_MONGO_APP_USER, password: secrets.mongoAppPassword };
  const result = { createdAdmin: false, createdApp: false, repairedApp: false };

  let adminClient;
  try {
    adminClient = await connect(MongoClient, port, admin);
    await adminClient.db('admin').command({ connectionStatus: 1 });
  } catch (error) {
    await adminClient?.close(true);
    if (!isAuthFailure(error)) throw databaseAuthError('The database server refused the maintenance connection.', error);
    await createFirstAdmin(MongoClient, port, admin);
    result.createdAdmin = true;
    adminClient = await connect(MongoClient, port, admin);
  }

  try {
    const adminDb = adminClient.db('admin');
    const info = await adminDb.command({ usersInfo: { user: app.username, db: 'admin' } });
    const roles = [{ role: 'readWrite', db: runtime.PACKAGED_DATABASE_NAME }];
    if (!info.users.length) {
      await adminDb.command({ createUser: app.username, pwd: app.password, roles });
      result.createdApp = true;
    } else if (!(await canAuthenticate(MongoClient, port, app))) {
      // The admin account proves secrets.json is the authoritative copy, so the
      // application account is realigned to it (e.g. setup interrupted mid-way).
      await adminDb.command({ updateUser: app.username, pwd: app.password, roles });
      result.repairedApp = true;
    }
  } finally {
    await adminClient.close(true);
  }

  if (!(await canAuthenticate(MongoClient, port, app))) {
    throw databaseAuthError('The application database account could not sign in after setup.');
  }
  return result;
}

async function createFirstAdmin(MongoClient, port, admin) {
  const client = await connect(MongoClient, port, null);
  try {
    await client.db('admin').command({ createUser: admin.username, pwd: admin.password, roles: [{ role: 'root', db: 'admin' }] });
  } catch (error) {
    if (error?.code === UNAUTHORIZED) {
      throw databaseAuthError(
        'The database already has accounts, but the saved credentials do not match them.',
        error,
        'The file "secrets\\secrets.json" does not belong to this database. Restore both from the same backup (RESTORE.bat). Nothing was deleted.',
      );
    }
    throw databaseAuthError('Creating the database maintenance account failed.', error);
  } finally {
    await client.close(true);
  }
}

export async function canAuthenticate(MongoClient, port, credentials) {
  let client;
  try {
    client = await connect(MongoClient, port, credentials);
    await client.db('admin').command({ connectionStatus: 1 });
    return true;
  } catch (error) {
    if (isAuthFailure(error) || error?.code === USER_NOT_FOUND) return false;
    throw error;
  } finally {
    await client?.close(true);
  }
}

function databaseAuthError(message, cause, hint = 'Run DIAGNOSTICS.bat and see PORTABLE-TROUBLESHOOTING. Your data has not been changed.') {
  return new LauncherError('DATABASE_AUTH', message, { exitCode: EXIT.DATABASE_AUTH, hint, cause });
}

/**
 * Asks mongod to shut down cleanly. mongod usually drops the connection
 * instead of replying, so a closed connection after the command is sent is the
 * expected outcome, not a failure; the real confirmation is the process exit.
 */
export async function requestMongoShutdown({ MongoClient, port, secrets, runtime, timeoutMs = 10_000 }) {
  const admin = { username: runtime.PACKAGED_MONGO_ADMIN_USER, password: secrets.mongoAdminPassword };
  let client;
  try {
    client = await connect(MongoClient, port, admin);
  } catch (error) {
    return { sent: false, error };
  }
  const command = client.db('admin').command({ shutdown: 1, timeoutSecs: 15 }).then(
    () => ({ sent: true }),
    (error) => ({ sent: !isAuthFailure(error), error }),
  );
  const timer = new Promise((resolve) => setTimeout(() => resolve({ sent: true, timedOut: true }), timeoutMs));
  const outcome = await Promise.race([command, timer]);
  await client.close(true).catch(() => {});
  return outcome;
}

/** mongod leaves an empty mongod.lock after a clean shutdown. */
export function wasCleanShutdown(dbPath) {
  try {
    return fs.statSync(`${dbPath}/mongod.lock`).size === 0;
  } catch {
    return true;
  }
}
