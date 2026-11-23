// Installs the pinned MongoDB Community Server on first start. The application ZIP does not contain MongoDB:
// each user's copy is downloaded directly from MongoDB's official server, unmodified, and is refused unless the
// archive's SHA-256 matches the pinned value. It is kept in <data folder>\runtime, so later starts (and new
// application versions with the same pin) reuse it without downloading again.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { EXIT, LauncherError } from './context.mjs';
import { peMachine, sha256File } from './integrity.mjs';

const execFileAsync = promisify(execFile);
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const IMAGE_FILE_MACHINE_AMD64 = 0x8664;
// Archive members kept: the server, MongoDB's licence and notice files, and the Microsoft VC++ installer MongoDB ships.
export const KEPT_MEMBERS = ['bin/mongod.exe', 'bin/vc_redist.x64.exe', 'LICENSE-Community.txt', 'MPL-2', 'THIRD-PARTY-NOTICES', 'README'];
// The archive (0.8 GB) plus the extracted files, with some margin.
export const DOWNLOAD_FREE_BYTES = 1.5 * 1024 ** 3;
// curl exit codes meaning the partial file cannot be continued: 33 range not supported, 36 bad resume offset.
const CANNOT_RESUME = new Set([33, 36]);

export function mongoRuntimePaths(runtimeRoot, mongo) {
  const dir = path.join(runtimeRoot, `mongodb-${mongo.version}`);
  const archive = path.join(runtimeRoot, 'downloads', mongo.archive);
  return {
    dir,
    staging: `${dir}.partial`,
    mongod: path.join(dir, 'bin', 'mongod.exe'),
    vcRedist: path.join(dir, 'bin', 'vc_redist.x64.exe'),
    archive,
    partial: `${archive}.partial`,
  };
}

const integrityError = (message, hint) => new LauncherError('RUNTIME_INTEGRITY', message, { exitCode: EXIT.RUNTIME_INTEGRITY, hint });

/** True when the installed mongod.exe is an x64 program with exactly the pinned SHA-256. */
export async function installedMongodIsValid(file, expectedSha256) {
  if (!fs.existsSync(file)) return false;
  return peMachine(file) === IMAGE_FILE_MACHINE_AMD64 && (await sha256File(file)) === expectedSha256.toLowerCase();
}

/** Downloads with Windows' own curl.exe, HTTPS only (redirects too), continuing a partial file when one exists. */
export async function curlDownload(url, file) {
  const run = (resume) => new Promise((resolve, reject) => {
    // curl runs inside the downloads folder with a relative output name: its arguments use the ANSI code page.
    const args = ['--fail', '--location', '--proto', '=https', '--proto-redir', '=https', '--tlsv1.2',
      '--retry', '3', '--retry-delay', '5', '--speed-limit', '1024', '--speed-time', '120', '--progress-bar',
      ...(resume ? ['--continue-at', '-'] : []), '--output', path.basename(file), url];
    spawn(path.join(SYSTEM32, 'curl.exe'), args, { cwd: path.dirname(file), stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true })
      .on('error', reject).on('exit', resolve);
  });
  let code = await run(true);
  if (CANNOT_RESUME.has(code)) {
    await fsp.rm(file, { force: true });
    code = await run(false);
  }
  if (code !== 0) {
    throw new LauncherError('DOWNLOAD_FAILED', `The database server could not be downloaded from ${url} (curl exit code ${code}).`, {
      exitCode: EXIT.DOWNLOAD_FAILED,
      hint: 'Check the internet connection (a proxy needs HTTPS_PROXY to be set) and run START-HERE.bat again; the download continues where it stopped. See PORTABLE-TROUBLESHOOTING for an offline alternative.',
    });
  }
}

/** Extracts only KEPT_MEMBERS with Windows' tar.exe, run inside dest with a relative archive path (ANSI code page). */
export async function tarExtract(archive, dest) {
  await execFileAsync(path.join(SYSTEM32, 'tar.exe'), ['-xf', path.relative(dest, archive), ...KEPT_MEMBERS.map((member) => `*/${member}`)], {
    cwd: dest, windowsHide: true,
  });
}

async function freeBytes(dir) {
  const stats = await fsp.statfs(dir);
  return stats.bavail * stats.bsize;
}

/**
 * Makes sure the pinned mongod.exe is installed and intact, downloading it when needed. The working runtime is never
 * touched by a download: files go to *.partial paths and the folder is renamed into place only after every check.
 * The caller must hold the download lock.
 */
export async function ensureMongoRuntime({ runtimeRoot, mongo, log, download = curlDownload, extract = tarExtract, free = freeBytes }) {
  const p = mongoRuntimePaths(runtimeRoot, mongo);
  if (await installedMongodIsValid(p.mongod, mongo.sha256)) return { ...p, installed: false };
  if (fs.existsSync(p.dir)) {
    log.warn(`The database program in ${p.dir} is incomplete or does not match the official file; it is installed again.`);
    await fsp.rm(p.dir, { recursive: true, force: true });
  }
  await fsp.mkdir(path.dirname(p.archive), { recursive: true });

  // A verified archive already in "downloads" (an earlier interrupted install, or copied there for offline use) is reused.
  if (!fs.existsSync(p.archive) || (await sha256File(p.archive)) !== mongo.archiveSha256) {
    await fsp.rm(p.archive, { force: true });
    if ((await free(runtimeRoot)) < DOWNLOAD_FREE_BYTES) {
      throw new LauncherError('DOWNLOAD_DISK_SPACE', `Not enough free disk space to download the database server (about ${Math.ceil(DOWNLOAD_FREE_BYTES / 1024 ** 3)} GB needed on the drive of ${runtimeRoot}).`, {
        exitCode: EXIT.DOWNLOAD_FAILED, hint: 'Free some disk space and run START-HERE.bat again.',
      });
    }
    log.info(`First start: downloading MongoDB Community Server ${mongo.version} (about 810 MB) from MongoDB's official server. This happens only once.`);
    log.info(`  ${mongo.url}`);
    await download(mongo.url, p.partial);
    const actual = await sha256File(p.partial);
    if (actual !== mongo.archiveSha256) {
      await fsp.rm(p.partial, { force: true });
      throw integrityError(`The downloaded MongoDB archive does not match the official SHA-256 checksum (got ${actual}). It was deleted and nothing was installed.`,
        'Run START-HERE.bat again to download it again. If this keeps happening, something on the network is altering the download: do not use that network.');
    }
    await fsp.rename(p.partial, p.archive);
  }

  log.info('Verifying and unpacking the database server...');
  await fsp.rm(p.staging, { recursive: true, force: true });
  await fsp.mkdir(p.staging, { recursive: true });
  await extract(p.archive, p.staging);
  const [top] = await fsp.readdir(p.staging);
  const unpacked = top ? path.join(p.staging, top) : p.staging;
  if (!(await installedMongodIsValid(path.join(unpacked, 'bin', 'mongod.exe'), mongo.sha256))) {
    await fsp.rm(p.staging, { recursive: true, force: true });
    throw integrityError('The unpacked mongod.exe does not match the pinned SHA-256 checksum. Nothing was installed.',
      'Run START-HERE.bat again. If this keeps happening, run DIAGNOSTICS.bat and report the result.');
  }
  await fsp.rename(unpacked, p.dir);
  await fsp.rm(p.staging, { recursive: true, force: true });
  // The archive is only needed until the install succeeds; a damaged install later downloads it again.
  await fsp.rm(p.archive, { force: true });
  log.info(`MongoDB ${mongo.version} installed in ${p.dir}. It is provided by MongoDB, Inc. under its own licence (Server Side Public License); see LICENSE-Community.txt in that folder.`);
  return { ...p, installed: true };
}
