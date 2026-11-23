// Shared paths, settings and logging for every portable-launcher command.
// All locations are derived from this file's own location (the extracted
// application folder) and from %LOCALAPPDATA%, never from the working directory.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mongoRuntimePaths } from './mongoRuntime.mjs';

export const PRODUCT_DIRECTORY = 'SmartMeterPlatform';
export const DATA_FORMAT_VERSION = 1;

/** Error that carries a user-facing explanation, a recovery hint and an exit code. */
export class LauncherError extends Error {
  constructor(code, message, { hint = '', exitCode = 1, cause } = {}) {
    super(message, { cause });
    this.code = code;
    this.hint = hint;
    this.exitCode = exitCode;
  }
}

export const EXIT = Object.freeze({
  OK: 0,
  UNSUPPORTED_SYSTEM: 10,
  RUNTIME_INTEGRITY: 11,
  DATA_DIRECTORY: 12,
  CONFIGURATION: 13,
  PORT_CONFLICT: 14,
  VC_RUNTIME_MISSING: 15,
  DATABASE_START: 16,
  DATABASE_AUTH: 17,
  ADMIN_SETUP: 18,
  BACKEND_START: 19,
  CRASHED: 21,
  STOP_FAILED: 22,
  BACKUP_FAILED: 23,
  RESTORE_FAILED: 24,
  DOWNLOAD_FAILED: 25,
  INCOMPATIBLE_DATA: 30,
});

export function resolveAppRoot(scriptUrl = import.meta.url) {
  return path.resolve(path.dirname(fileURLToPath(scriptUrl)), '..');
}

/**
 * %LOCALAPPDATA%\SmartMeterPlatform. SMP_DATA_ROOT exists only so automated
 * tests can run against an isolated folder; the supervisor never sets it.
 */
export function resolveDataRoot(env = process.env) {
  if (env.SMP_DATA_ROOT) return path.resolve(env.SMP_DATA_ROOT);
  if (!env.LOCALAPPDATA) {
    throw new LauncherError('NO_LOCALAPPDATA', 'Windows did not provide a LOCALAPPDATA folder for this user.', {
      exitCode: EXIT.DATA_DIRECTORY,
      hint: 'Sign in to Windows with a normal user account and try again.',
    });
  }
  return path.join(env.LOCALAPPDATA, PRODUCT_DIRECTORY);
}

export function appPaths(appRoot) {
  const server = path.join(appRoot, 'app', 'server');
  return {
    appRoot,
    node: path.join(appRoot, 'runtime', 'node', 'node.exe'),
    server,
    serverEntry: path.join(server, 'src', 'server.js'),
    bootstrapAdmin: path.join(server, 'src', 'scripts', 'bootstrapAdmin.js'),
    clientDist: path.join(appRoot, 'app', 'client', 'dist'),
    manifest: path.join(appRoot, 'config', 'runtime-manifest.json'),
    version: path.join(appRoot, 'VERSION.txt'),
  };
}

/** Loads a server module (ESM) from the bundled application. */
export function importServerModule(paths, relative) {
  return import(pathToFileURL(path.join(paths.server, 'src', relative)).href);
}

/** Loads a package from the bundled application's production node_modules. */
export function requireServerPackage(paths, name) {
  return createRequire(path.join(paths.server, 'package.json'))(name);
}

export async function loadContext({ appRoot = resolveAppRoot(), env = process.env } = {}) {
  const paths = appPaths(appRoot);
  const { getStorageLayout } = await importServerModule(paths, 'config/storagePaths.js');
  const runtime = await importServerModule(paths, 'config/packagedRuntime.js');
  const dataRoot = resolveDataRoot(env);
  // MongoDB is not in the application folder: it is downloaded on first start into the data folder (mongoRuntime.mjs).
  const layout = getStorageLayout({ DATA_DIR: dataRoot });
  const manifest = readJson(paths.manifest);
  paths.mongod = mongoRuntimePaths(layout.runtime, manifest.mongod).mongod;
  const settings = readSettings(layout, runtime);
  return { appRoot, paths, dataRoot, layout, manifest, runtime, settings, env };
}

function readSettings(layout, runtime) {
  const file = path.join(layout.config, 'settings.json');
  const defaults = { appPort: runtime.PACKAGED_APP_PORT, mongoPort: runtime.PACKAGED_MONGO_PORT };
  if (!fs.existsSync(file)) return defaults;
  let settings;
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new LauncherError('BAD_SETTINGS', `The settings file is damaged: ${file}`, {
      exitCode: EXIT.CONFIGURATION,
      hint: 'Fix the file or delete it to go back to the default ports (5000 and 27917).',
    });
  }
  const merged = { ...defaults, ...settings };
  for (const key of ['appPort', 'mongoPort']) {
    if (!Number.isInteger(merged[key]) || merged[key] < 1024 || merged[key] > 65535) {
      throw new LauncherError('BAD_SETTINGS', `settings.json has an invalid ${key}: ${merged[key]}`, {
        exitCode: EXIT.CONFIGURATION,
        hint: 'Use a whole number between 1024 and 65535.',
      });
    }
  }
  if (merged.appPort === merged.mongoPort) {
    throw new LauncherError('BAD_SETTINGS', 'appPort and mongoPort in settings.json must be different.', { exitCode: EXIT.CONFIGURATION });
  }
  return merged;
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new LauncherError('BAD_APP_FILE', `A required application file is missing or damaged: ${file}`, {
      exitCode: EXIT.RUNTIME_INTEGRITY,
      hint: 'Extract the application again from the original ZIP file.',
      cause: error,
    });
  }
}

export async function writeJsonAtomic(file, value) {
  const temp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`);
  await fsp.rename(temp, file);
}

export function timestamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

/** Rotates a log file once it passes maxBytes, keeping `keep` older copies. */
export function rotateLog(file, { maxBytes = 10 * 1024 * 1024, keep = 5 } = {}) {
  try {
    if (fs.statSync(file).size < maxBytes) return;
  } catch {
    return;
  }
  for (let i = keep - 1; i >= 1; i -= 1) {
    if (fs.existsSync(`${file}.${i}`)) fs.renameSync(`${file}.${i}`, `${file}.${i + 1}`);
  }
  fs.renameSync(file, `${file}.1`);
}

/**
 * Console + file logger. Callers only pass messages they compose themselves;
 * secrets are never given to it.
 */
export function createLog(logFile, { quiet = false } = {}) {
  if (logFile) {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    rotateLog(logFile);
  }
  const write = (level, message) => {
    const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${message}`;
    if (logFile) fs.appendFileSync(logFile, `${line}\n`);
    if (!quiet) (level === 'error' ? console.error : console.log)(level === 'info' ? message : `${level.toUpperCase()}: ${message}`);
  };
  return {
    file: logFile,
    info: (message) => write('info', message),
    warn: (message) => write('warn', message),
    error: (message) => write('error', message),
    debug: (message) => { if (logFile) fs.appendFileSync(logFile, `${new Date().toISOString()} DEBUG ${message}\n`); },
  };
}

