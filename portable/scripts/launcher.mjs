// START-HERE.bat entry point: verifies the system, prepares data, starts the
// database and the application server, opens the browser and supervises both
// until the application is stopped.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EXIT, LauncherError, createLog, loadContext, requireServerPackage } from './context.mjs';
import { assertWindows11, detectVcRuntime, installLocationWarnings, vcRuntimeError } from './windowsCompatibility.mjs';
import { verifyMongodVersion, verifyRuntime } from './integrity.mjs';
import { ensureMongoRuntime } from './mongoRuntime.mjs';
import {
  acquireLock, checkRecords, describeProcess, readState, recordProcess, releaseLock, removeState,
  terminateVerified, waitForExit, writeState,
} from './processManager.mjs';
import { assertLoopbackOnly, isPortFree, listListeners } from './ports.mjs';
import { ensureDatabaseUsers, explainMongodExit, requestMongoShutdown, startMongod, waitForMongo, wasCleanShutdown } from './mongoManager.mjs';
import {
  administratorExists, checkDataVersion, prepareDataDirectories, prepareSecrets, recordDataVersion, runAdminBootstrap,
} from './firstRun.mjs';
import { backendEnvironment, startBackend, stopBackend, waitForHealth } from './healthCheck.mjs';

const SCRIPT = fileURLToPath(import.meta.url);

/** Verifies the system, runtime and data folder. Shared by start, backup and restore. */
export async function prepare({ log, env = process.env, verify = true } = {}) {
  assertWindows11();
  const ctx = await loadContext({ env });
  for (const warning of installLocationWarnings(ctx.appRoot, env)) log.warn(warning);
  if (verify) await verifyRuntime({ paths: ctx.paths, manifest: ctx.manifest });
  await prepareDataDirectories(ctx.layout);
  if (verify) {
    await installMongoRuntime(ctx, log);
    // After the install, so the hint can name the Microsoft installer that MongoDB's own archive contains.
    const vc = detectVcRuntime();
    if (!vc.installed) throw vcRuntimeError(vc.missing, path.join(path.dirname(ctx.paths.mongod), 'vc_redist.x64.exe'));
  }
  return ctx;
}

const DOWNLOAD_LOCK = 'mongodb-download.lock';

/** Installs or re-verifies mongod.exe, holding a lock so two windows never download into the same files. */
async function installMongoRuntime(ctx, log) {
  const self = await recordProcess(process.pid, { expectedExe: ctx.paths.node, commandIncludes: path.basename(process.argv[1] || '') });
  const lock = await acquireLock(ctx.layout, self, { name: DOWNLOAD_LOCK });
  if (!lock.acquired) {
    throw new LauncherError('DOWNLOAD_BUSY', 'Another Smart Meter Platform window is installing the database server.', {
      exitCode: EXIT.DOWNLOAD_FAILED, hint: 'Wait for that window to finish, then run this again.',
    });
  }
  try {
    await ensureMongoRuntime({ runtimeRoot: ctx.layout.runtime, mongo: ctx.manifest.mongod, log });
  } finally {
    await releaseLock(ctx.layout, DOWNLOAD_LOCK);
  }
}

async function explainPortConflict(port, label) {
  let owner = '';
  try {
    const listener = (await listListeners([port])).find((entry) => entry.port === port);
    const info = listener ? await describeProcess(listener.pid) : null;
    if (info) owner = ` It is used by "${info.exe || 'unknown program'}" (process ${info.pid}).`;
  } catch {
    // Owner details are a courtesy; the conflict itself is what matters.
  }
  return new LauncherError('PORT_CONFLICT', `Port ${port} (${label}) is already in use on this computer.${owner}`, {
    exitCode: EXIT.PORT_CONFLICT,
    hint: 'Close the other program, or set a different port in the "config\\settings.json" file in your data folder (see PORTABLE-TROUBLESHOOTING). Nothing else was started.',
  });
}

/**
 * Starts mongod and the backend, verifying each before moving on. Any failure
 * stops only what this call started and leaves every data file in place.
 */
export async function startServices(ctx, { log, interactive = true, requireAdmin = true }) {
  const { paths, layout, runtime, settings } = ctx;
  const started = { mongod: null, backend: null, records: {} };
  const { MongoClient } = requireServerPackage(paths, 'mongodb');
  const secrets = ctx.secrets;

  const mongoLog = path.join(layout.logs, 'mongod.log');
  const version = await verifyMongodVersion(paths, ctx.manifest);
  if (!version.ok) throw explainMongodExit(version.error?.code, mongoLog);

  if (!(await isPortFree(settings.mongoPort))) throw await explainPortConflict(settings.mongoPort, 'database');
  if (!(await isPortFree(settings.appPort))) throw await explainPortConflict(settings.appPort, 'application');

  try {
    log.info('Starting the database...');
    started.mongod = startMongod({ mongodPath: paths.mongod, dbPath: layout.database, logPath: mongoLog, port: settings.mongoPort });
    // Readiness first: a mongod that exits at once is then reported with its real cause.
    await waitForMongo({ MongoClient, port: settings.mongoPort, child: started.mongod, logPath: mongoLog });
    started.records.mongod = await recordProcess(started.mongod.pid, { expectedExe: paths.mongod, commandIncludes: layout.database });
    const users = await ensureDatabaseUsers({ MongoClient, port: settings.mongoPort, secrets, runtime });
    if (users.createdAdmin) log.info('Database accounts created (first start).');
    if (users.repairedApp) log.warn('The application database account was realigned with the saved credentials.');
    const mongoProblems = assertLoopbackOnly(await listListeners([settings.mongoPort]), settings.mongoPort, started.mongod.pid);
    if (mongoProblems.length) throw new LauncherError('NOT_LOOPBACK', `Database network check failed: ${mongoProblems.join('; ')}`, { exitCode: EXIT.DATABASE_START });

    const serverEnv = backendEnvironment(runtime.buildPackagedServerEnv({
      appPort: settings.appPort, mongoPort: settings.mongoPort, dataDir: layout.root, secrets, clientDistDir: paths.clientDist,
    }));

    if (requireAdmin && !(await administratorExists({ MongoClient, appUri: serverEnv.MONGODB_URI }))) {
      if (!interactive || !process.stdin.isTTY) {
        throw new LauncherError('ADMIN_SETUP', 'No administrator account exists yet, and setup needs a console window to type into.', {
          exitCode: EXIT.ADMIN_SETUP, hint: 'Double-click START-HERE.bat to create the administrator.',
        });
      }
      log.info('');
      log.info('First start: create the administrator account. The password is not shown while you type.');
      const code = await runAdminBootstrap({
        nodePath: paths.node, script: paths.bootstrapAdmin,
        env: backendEnvironment({ MONGODB_URI: serverEnv.MONGODB_URI, NODE_ENV: 'production' }),
      });
      if (code !== 0 || !(await administratorExists({ MongoClient, appUri: serverEnv.MONGODB_URI }))) {
        throw new LauncherError('ADMIN_SETUP', 'The administrator account was not created.', {
          exitCode: EXIT.ADMIN_SETUP, hint: 'Run START-HERE.bat again to repeat the setup. Nothing else was changed.',
        });
      }
    }

    log.info('Starting the application server...');
    const backendLogPath = path.join(layout.logs, 'backend.log');
    const backendLog = fs.openSync(backendLogPath, 'a');
    try {
      started.backend = startBackend({ nodePath: paths.node, serverEntry: paths.serverEntry, cwd: paths.server, env: serverEnv, logFd: backendLog });
    } finally {
      fs.closeSync(backendLog);
    }
    await waitForHealth({ url: `http://127.0.0.1:${settings.appPort}/health`, child: started.backend, logPath: backendLogPath });
    started.records.backend = await recordProcess(started.backend.pid, { expectedExe: paths.node, commandIncludes: 'server.js' });
    const appProblems = assertLoopbackOnly(await listListeners([settings.appPort]), settings.appPort, started.backend.pid);
    if (appProblems.length) throw new LauncherError('NOT_LOOPBACK', `Application network check failed: ${appProblems.join('; ')}`, { exitCode: EXIT.BACKEND_START });
    return started;
  } catch (error) {
    log.debug(`Startup failed, stopping what was started: ${error.message}`);
    await stopServices(ctx, started, { log });
    throw error;
  }
}

/**
 * Graceful shutdown of what `startServices` started: the server first (it
 * drains requests and closes its database connection), then the database via
 * an authenticated shutdown command, then confirmation that mongod has exited
 * cleanly. A process is force-stopped only after its identity is re-verified.
 */
export async function stopServices(ctx, started, { log }) {
  const result = { backend: 'not-running', mongod: 'not-running', cleanDatabase: true };
  if (started.backend) {
    const outcome = await stopBackend(started.backend);
    result.backend = outcome.forced ? 'forced' : 'stopped';
  }
  if (started.mongod || started.records?.mongod) {
    const { MongoClient } = requireServerPackage(ctx.paths, 'mongodb');
    const record = started.records?.mongod;
    if (record && (await describeProcess(record.pid))) {
      await requestMongoShutdown({ MongoClient, port: ctx.settings.mongoPort, secrets: ctx.secrets, runtime: ctx.runtime });
      const exited = await waitForExit(record, { timeoutMs: 60_000 });
      if (exited) {
        result.mongod = 'stopped';
      } else {
        log.warn('The database did not stop in time; stopping that exact process.');
        await terminateVerified(record);
        await waitForExit(record, { timeoutMs: 15_000 });
        result.mongod = 'forced';
      }
    } else if (started.mongod && started.mongod.exitCode === null) {
      started.mongod.kill();
      result.mongod = 'forced';
    }
    result.cleanDatabase = wasCleanShutdown(ctx.layout.database);
  }
  return result;
}

/** Cleans up after a launcher that crashed: stops its surviving processes safely. */
export async function recoverStaleInstance(ctx, { log }) {
  const state = readState(ctx.layout);
  if (!state) return false;
  const alive = await checkRecords(state.processes || {});
  if (alive.launcher) return false;
  log.warn('The previous session did not shut down normally; cleaning up.');
  if (alive.backend) await terminateVerified(state.processes.backend);
  if (alive.mongod) {
    await stopServices(ctx, { records: { mongod: state.processes.mongod } }, { log });
  }
  await removeState(ctx.layout);
  return true;
}

function startControlServer(token, onStop) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const supplied = Buffer.from(String(req.headers['x-smp-token'] || ''));
      const expected = Buffer.from(token);
      const authorized = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
      if (!authorized) {
        res.writeHead(403).end();
        return;
      }
      if (req.method === 'GET' && req.url === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ running: true }));
        return;
      }
      if (req.method === 'POST' && req.url === '/stop') {
        onStop().then((result) => {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
        });
        return;
      }
      res.writeHead(404).end();
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function openBrowser(url, env) {
  if (env.SMP_NO_BROWSER === '1') return;
  spawn(path.join(env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [url], { detached: true, stdio: 'ignore' }).unref();
}

async function start() {
  let log = createLog(null);
  const ctx = await prepare({ log });
  log = createLog(path.join(ctx.layout.logs, 'launcher.log'));
  log.debug(`Launcher starting from ${ctx.appRoot}`);

  const self = await recordProcess(process.pid, { expectedExe: ctx.paths.node, commandIncludes: 'launcher.mjs' });
  const lock = await acquireLock(ctx.layout, self);
  if (!lock.acquired) {
    const state = readState(ctx.layout);
    const url = `http://127.0.0.1:${state?.appPort || ctx.settings.appPort}/`;
    log.info(`Smart Meter Platform is already running. Opening ${url}`);
    openBrowser(url, ctx.env);
    return EXIT.OK;
  }

  let started = { records: {} };
  let shuttingDown = false;
  let controlServer;
  const finish = async (reason, exitCode) => {
    if (shuttingDown) return null;
    shuttingDown = true;
    log.info(`Stopping (${reason})...`);
    const result = await stopServices(ctx, started, { log });
    controlServer?.close();
    await removeState(ctx.layout);
    await releaseLock(ctx.layout);
    log.info(result.cleanDatabase ? 'Stopped. The database was shut down cleanly.' : 'Stopped, but the database did not report a clean shutdown; it will recover on the next start.');
    // Give STOP.bat time to receive the reply before this process exits.
    setTimeout(() => process.exit(exitCode), 500);
    return result;
  };

  try {
    const { secrets, created } = await prepareSecrets(ctx.layout, ctx.runtime);
    if (created) log.info('First start: private keys created in your data folder.');
    ctx.secrets = secrets;
    await recoverStaleInstance(ctx, { log });
    const appVersion = ctx.manifest.appVersion;
    const version = await checkDataVersion(ctx.layout, appVersion);
    if (version.upgraded) {
      const { createBackup } = await import('./backup.mjs');
      log.info(`Application updated from ${version.previousAppVersion} to ${appVersion}; taking a safety backup first...`);
      const backup = await createBackup(ctx, { log, label: `pre-update-${version.previousAppVersion}` });
      log.info(`Safety backup saved: ${backup.dir}`);
    }

    started = await startServices(ctx, { log });
    await recordDataVersion(ctx.layout, appVersion, version.meta);

    const token = crypto.randomBytes(32).toString('base64url');
    controlServer = await startControlServer(token, () => finish('STOP.bat', EXIT.OK));
    await writeState(ctx.layout, {
      instanceId: crypto.randomUUID(),
      appRoot: ctx.appRoot,
      startedAt: new Date().toISOString(),
      appPort: ctx.settings.appPort,
      mongoPort: ctx.settings.mongoPort,
      control: { port: controlServer.address().port, token },
      processes: { launcher: self, mongod: started.records.mongod, backend: started.records.backend },
    });
  } catch (error) {
    await releaseLock(ctx.layout);
    throw error;
  }

  const crashed = (name) => (code) => {
    if (shuttingDown) return;
    const outcome = childExitOutcome(name, code, ctx.layout.logs);
    log[outcome.level](outcome.message);
    finish(`${name} stopped`, outcome.exitCode);
  };
  started.mongod.once('exit', crashed('database'));
  started.backend.once('exit', crashed('application server'));
  for (const signal of ['SIGINT', 'SIGHUP', 'SIGBREAK', 'SIGTERM']) {
    process.on(signal, () => finish(signal, EXIT.OK));
  }

  const url = `http://127.0.0.1:${ctx.settings.appPort}/`;
  log.info('');
  log.info(`Smart Meter Platform is running at ${url}`);
  log.info('Keep this window open while you use the application.');
  log.info('To stop: run STOP.bat (or close this window).');
  openBrowser(url, ctx.env);
  return null;
}

/**
 * Closing the window delivers the close event to every attached process at once, so the
 * database or server may finish its own clean shutdown (exit code 0) before the launcher's
 * signal handler runs. Exit code 0 is a requested stop; anything else is a crash.
 */
export function childExitOutcome(name, code, logsDir) {
  if (code === 0) {
    return { level: 'info', exitCode: EXIT.OK, message: `The ${name} shut down on request (for example, the window was closed). Stopping the rest.` };
  }
  return {
    level: 'error', exitCode: EXIT.CRASHED,
    message: `The ${name} stopped unexpectedly (exit code ${code}). Shutting down the rest safely. Details: ${logsDir}`,
  };
}

export async function runCommand(command, handler) {
  try {
    const code = await handler();
    if (code !== null && code !== undefined) process.exitCode = code;
  } catch (error) {
    const known = error instanceof LauncherError;
    console.error('');
    console.error(`ERROR: ${error.message}`);
    if (known && error.hint) console.error(`What to do: ${error.hint}`);
    try {
      const { resolveDataRoot } = await import('./context.mjs');
      const logDir = path.join(resolveDataRoot(), 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      fs.appendFileSync(path.join(logDir, 'launcher.log'),
        `${new Date().toISOString()} ERROR ${command}: ${error.message}${error.cause ? ` (cause: ${error.cause.message})` : ''}\n${known ? '' : `${error.stack}\n`}`);
      console.error(`Log files: ${logDir}`);
    } catch {
      // The data folder itself may be the problem; the console message stands.
    }
    process.exitCode = known ? error.exitCode : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
  const command = process.argv[2] || 'start';
  if (command !== 'start') {
    console.error(`Unknown command: ${command}`);
    process.exitCode = 2;
  } else {
    runCommand('start', start);
  }
}
