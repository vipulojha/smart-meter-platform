// STOP.bat entry point. Asks the running launcher to shut everything down
// gracefully. If the launcher itself is gone, the processes it recorded are
// stopped directly, but only after their identity is re-verified.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT, LauncherError, createLog, loadContext } from './context.mjs';
import { assertWindows11 } from './windowsCompatibility.mjs';
import { checkRecords, readLock, readState, removeState, terminateVerified, waitForExit } from './processManager.mjs';
import { prepareSecrets } from './firstRun.mjs';
import { runCommand, stopServices } from './launcher.mjs';

const SCRIPT = fileURLToPath(import.meta.url);

export function requestStop(control, { timeoutMs = 120_000, request = http.request } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: control.port, path: '/stop', method: 'POST',
      headers: { 'x-smp-token': control.token, 'Content-Length': 0 }, timeout: timeoutMs,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`The launcher refused the stop request (HTTP ${res.statusCode}).`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch {
          resolve({});
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('The launcher did not answer in time.')));
    req.on('error', reject);
    req.end();
  });
}

async function assertNotStarting(layout) {
  const holder = readLock(layout);
  if (holder && (await checkRecords({ launcher: holder })).launcher) {
    throw new LauncherError('STILL_STARTING', 'Smart Meter Platform is still starting.', {
      exitCode: EXIT.STOP_FAILED, hint: 'Wait until the application has opened in your browser, then run STOP.bat again.',
    });
  }
}

/**
 * Stops the application. Returns a summary; throws only when something could
 * not be stopped. The launcher lock is never removed here: a lock whose holder
 * has exited is detected and replaced by the next START-HERE.bat.
 */
export async function stopApplication(ctx, { log }) {
  const state = readState(ctx.layout);
  if (!state) {
    await assertNotStarting(ctx.layout);
    log.info('Smart Meter Platform is not running.');
    return { wasRunning: false };
  }
  const alive = await checkRecords(state.processes || {});
  if (!alive.launcher && !alive.mongod && !alive.backend) {
    await assertNotStarting(ctx.layout);
    log.info('Smart Meter Platform is not running (cleaning up a leftover status file).');
    await removeState(ctx.layout);
    return { wasRunning: false };
  }

  if (alive.launcher && state.control) {
    try {
      const result = await requestStop(state.control);
      // The launcher exits right after answering; confirm it really has.
      await waitForExit(state.processes.launcher, { timeoutMs: 30_000 });
      return { wasRunning: true, via: 'launcher', ...result };
    } catch (error) {
      log.warn(`The launcher did not complete the stop request (${error.message}). Stopping the recorded processes directly.`);
    }
  }

  // The launcher is gone or unresponsive: stop exactly the recorded processes.
  const { secrets } = await prepareSecrets(ctx.layout, ctx.runtime);
  ctx.secrets = secrets;
  const records = state.processes || {};
  if (alive.backend) await terminateVerified(records.backend);
  const result = await stopServices(ctx, { records: { mongod: alive.mongod ? records.mongod : null } }, { log });
  if (alive.launcher) await terminateVerified(records.launcher);

  const still = await checkRecords(records);
  if (still.mongod || still.backend) {
    throw new LauncherError('STOP_FAILED', 'Some application processes could not be stopped.', {
      exitCode: EXIT.STOP_FAILED,
      hint: 'Close the Smart Meter Platform window, or sign out of Windows. Do not delete any data files.',
    });
  }
  await removeState(ctx.layout);
  return { wasRunning: true, via: 'direct', ...result };
}

async function main() {
  assertWindows11();
  const ctx = await loadContext();
  const log = createLog(path.join(ctx.layout.logs, 'launcher.log'));
  const result = await stopApplication(ctx, { log });
  if (result.wasRunning) {
    log.info(result.cleanDatabase === false
      ? 'Stopped. The database did not confirm a clean shutdown; it will recover automatically on the next start.'
      : 'Smart Meter Platform has stopped. Your data is saved.');
  }
  return EXIT.OK;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
  runCommand('stop', main);
}
