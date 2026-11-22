// The Express backend: start it with the packaged environment, wait for a
// healthy /health response, and stop it gracefully over its IPC channel.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { EXIT, LauncherError } from './context.mjs';

// Only what Windows itself needs is inherited; everything else (for example a
// stray NODE_OPTIONS that could inject code) is deliberately dropped.
const INHERITED = ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'];

export function backendEnvironment(packagedEnv, parentEnv = process.env) {
  const env = {};
  for (const key of INHERITED) {
    if (parentEnv[key] !== undefined) env[key] = parentEnv[key];
  }
  return { ...env, ...packagedEnv };
}

/**
 * Starts the backend on the bundled Node.js, attached to the launcher's console
 * (so closing the window reaches it) with an IPC channel for graceful stops.
 * Configuration and secrets travel in the environment, never in arguments.
 */
export function startBackend({ nodePath, serverEntry, cwd, env, logFd, spawnImpl = spawn }) {
  return spawnImpl(nodePath, [serverEntry], { cwd, env, stdio: ['ignore', logFd, logFd, 'ipc'], windowsHide: false });
}

export function getJson(url, { timeoutMs = 3000 } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { timeout: timeoutMs }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        try {
          resolve({ status: response.statusCode, body: JSON.parse(body) });
        } catch {
          resolve({ status: response.statusCode, body: null });
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}

/** A healthy response is 200 with the database reported as available. */
export function isHealthy(response) {
  return response?.status === 200 && response.body?.status === 'ok' && response.body?.services?.database === 'available';
}

export async function waitForHealth({ url, child, logPath, timeoutMs = 60_000, get = getJson }) {
  let exitCode = null;
  const onExit = (code) => { exitCode = code; };
  child?.once('exit', onExit);
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      if (exitCode !== null) {
        throw new LauncherError('BACKEND_START', `The application server stopped while starting (exit code ${exitCode}).`, {
          exitCode: EXIT.BACKEND_START, hint: `Details are in ${logPath}.`,
        });
      }
      try {
        if (isHealthy(await get(url))) return;
      } catch {
        // Not listening yet.
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } finally {
    child?.removeListener('exit', onExit);
  }
  throw new LauncherError('BACKEND_START', `The application server did not become healthy within ${timeoutMs / 1000} seconds.`, {
    exitCode: EXIT.BACKEND_START, hint: `Details are in ${logPath}.`,
  });
}

/**
 * Graceful stop: the server stops accepting connections, lets in-flight
 * requests finish (bounded by its own 10-second limit) and closes the database
 * connection. Only if it has not exited by `timeoutMs` is this exact child
 * process terminated.
 */
export function stopBackend(child, { timeoutMs = 20_000 } = {}) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve({ graceful: true, alreadyStopped: true });
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      resolve({ graceful: false, forced: true });
    }, timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve({ graceful: true });
    });
    try {
      child.send({ type: 'shutdown' });
    } catch {
      // The channel is already closed; the server shuts itself down on disconnect.
    }
  });
}
