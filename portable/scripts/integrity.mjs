// Verifies the bundled runtimes and application files before anything runs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EXIT, LauncherError } from './context.mjs';

const execFileAsync = promisify(execFile);
const IMAGE_FILE_MACHINE_AMD64 = 0x8664;

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex')));
  });
}

/** Reads the PE header machine type of a Windows executable. */
export function peMachine(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(4096);
    fs.readSync(fd, header, 0, header.length, 0);
    if (header.toString('latin1', 0, 2) !== 'MZ') return null;
    const peOffset = header.readUInt32LE(0x3c);
    if (peOffset + 6 > header.length || header.toString('latin1', peOffset, peOffset + 4) !== 'PE\0\0') return null;
    return header.readUInt16LE(peOffset + 4);
  } finally {
    fs.closeSync(fd);
  }
}

function integrityError(message, hint = 'Extract the application again from the original ZIP file. Do not replace files inside the "runtime" folder.') {
  return new LauncherError('RUNTIME_INTEGRITY', message, { exitCode: EXIT.RUNTIME_INTEGRITY, hint });
}

/**
 * Checks one bundled executable against the manifest: present, x64, and the
 * exact approved SHA-256. Anything else is refused before it can be executed.
 */
export async function verifyExecutable(file, expected, label) {
  if (!fs.existsSync(file)) throw integrityError(`The bundled ${label} is missing: ${file}`);
  if (peMachine(file) !== IMAGE_FILE_MACHINE_AMD64) throw integrityError(`The bundled ${label} is not a 64-bit (x64) Windows program: ${file}`);
  const actual = await sha256File(file);
  if (!expected?.sha256 || actual !== expected.sha256.toLowerCase()) {
    throw integrityError(`The bundled ${label} does not match the approved version (SHA-256 mismatch): ${file}`);
  }
  return actual;
}

/** Runs the already hash-verified mongod.exe to confirm its reported version. */
export async function readMongodVersion(mongodPath) {
  const { stdout } = await execFileAsync(mongodPath, ['--version'], { timeout: 30_000, windowsHide: true });
  const match = stdout.match(/db version v(\d+\.\d+\.\d+)/);
  return match ? match[1] : null;
}

export async function verifyRuntime({ paths, manifest, currentNodePath = process.execPath, currentNodeVersion = process.version }) {
  for (const required of [paths.serverEntry, paths.bootstrapAdmin, `${paths.clientDist}/index.html`]) {
    if (!fs.existsSync(required)) throw integrityError(`A required application file is missing: ${required}`);
  }

  await verifyExecutable(paths.node, manifest.node, 'Node.js runtime');
  // The launcher must itself be running on the verified bundled runtime.
  if (currentNodePath.toLowerCase() !== paths.node.toLowerCase()) {
    throw integrityError(`The launcher was started with an unexpected Node.js (${currentNodePath}). Start the application with START-HERE.bat.`);
  }
  if (currentNodeVersion !== `v${manifest.node.version}`) {
    throw integrityError(`Unexpected Node.js version ${currentNodeVersion}; this package requires v${manifest.node.version}.`);
  }

  await verifyExecutable(paths.mongod, manifest.mongod, 'database server (mongod.exe)');
  return { verified: true };
}

export async function verifyMongodVersion(paths, manifest, read = readMongodVersion) {
  let version;
  try {
    version = await read(paths.mongod);
  } catch (error) {
    return { ok: false, error };
  }
  if (version !== manifest.mongod.version) {
    throw integrityError(`The database server reports version ${version}; this package requires ${manifest.mongod.version}.`);
  }
  return { ok: true, version };
}
