// DIAGNOSTICS.bat entry point: a plain-text report for support. It never
// includes passwords or keys; as a final safety net every known secret value
// is replaced with [REDACTED] before the report is written.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT, loadContext, resolveAppRoot, timestamp } from './context.mjs';
import { detectVcRuntime, detectWindows, installLocationWarnings } from './windowsCompatibility.mjs';
import { readMongodVersion, verifyRuntime } from './integrity.mjs';
import { installedMongodIsValid } from './mongoRuntime.mjs';
import { checkRecords, readState } from './processManager.mjs';
import { isPortFree, listListeners } from './ports.mjs';
import { aclIsPrivate, describeAcl } from './firstRun.mjs';
import { folderSize, freeSpace, listBackups } from './backup.mjs';
import { wasCleanShutdown } from './mongoManager.mjs';
import { getJson, isHealthy } from './healthCheck.mjs';

const SCRIPT = fileURLToPath(import.meta.url);
const LOG_TAIL_LINES = 40;

async function section(lines, title, fn) {
  lines.push('', `== ${title} ==`);
  try {
    await fn((line) => lines.push(line));
  } catch (error) {
    lines.push(`(could not check: ${error.message})`);
  }
}

function tail(file, count) {
  if (!fs.existsSync(file)) return ['(no file)'];
  const text = fs.readFileSync(file, 'utf8');
  return text.split(/\r?\n/).filter(Boolean).slice(-count);
}

export function redact(text, secrets) {
  let out = text;
  for (const value of Object.values(secrets || {})) {
    if (typeof value === 'string' && value.length >= 8) out = out.split(value).join('[REDACTED]');
    if (typeof value === 'string' && value.length >= 8) out = out.split(encodeURIComponent(value)).join('[REDACTED]');
  }
  return out.replace(/(mongodb:\/\/[^:\s/]+:)[^@\s]+@/gi, '$1[REDACTED]@');
}

async function readSecretsQuietly(ctx) {
  try {
    return JSON.parse(await fsp.readFile(path.join(ctx.layout.secrets, ctx.runtime.SECRETS_FILE_NAME), 'utf8'));
  } catch {
    return null;
  }
}

export async function buildReport({ env = process.env } = {}) {
  const lines = [`Smart Meter Platform diagnostics - ${new Date().toISOString()}`];
  const appRoot = resolveAppRoot(import.meta.url);
  let ctx = null;

  await section(lines, 'System', async (out) => {
    const win = detectWindows({ env });
    out(`Windows: ${win.supported ? 'supported (Windows 11 x64)' : `NOT SUPPORTED - ${win.reason}`}`);
    out(`Build: ${win.build ?? 'unknown'}; machine: ${win.machine || 'unknown'}`);
    out(`Memory: ${Math.round(os.totalmem() / 1024 ** 3)} GB total, ${Math.round(os.freemem() / 1024 ** 3)} GB free`);
    const vc = detectVcRuntime();
    out(`Visual C++ runtime: ${vc.installed ? 'present' : `MISSING (${vc.missing.join(', ')})`}`);
  });

  await section(lines, 'Application folder', async (out) => {
    out(`Location: ${appRoot}`);
    for (const warning of installLocationWarnings(appRoot, env)) out(`Warning: ${warning}`);
    ctx = await loadContext({ appRoot, env });
    out(`Version: ${ctx.manifest.appVersion}; Node.js ${ctx.manifest.node.version}; MongoDB ${ctx.manifest.mongod.version}`);
    try {
      await verifyRuntime({ paths: ctx.paths, manifest: ctx.manifest });
      out('Runtime files: verified');
    } catch (error) {
      out(`Runtime files: PROBLEM - ${error.message}`);
    }
    if (!(await installedMongodIsValid(ctx.paths.mongod, ctx.manifest.mongod.sha256))) {
      out(`Database server: not installed or damaged (${ctx.paths.mongod}); START-HERE.bat downloads it`);
    } else {
      out(`Database server reports version: ${await readMongodVersion(ctx.paths.mongod)}`);
    }
  });

  if (ctx) {
    await section(lines, 'Data folder', async (out) => {
      out(`Location: ${ctx.layout.root}`);
      out(`Exists: ${fs.existsSync(ctx.layout.root)}`);
      if (!fs.existsSync(ctx.layout.root)) return;
      out(`Access limited to this user: ${aclIsPrivate(await describeAcl(ctx.layout.root)) ? 'yes' : 'NO'}`);
      out(`Free disk space: ${Math.round((await freeSpace(ctx.layout.root)) / 1024 ** 2)} MB`);
      for (const key of ['database', 'uploads', 'reports', 'backups', 'logs']) {
        out(`${key}: ${Math.round((await folderSize([ctx.layout[key]])) / 1024)} KB`);
      }
      out(`Database closed cleanly: ${wasCleanShutdown(ctx.layout.database) ? 'yes' : 'no (it will recover on next start)'}`);
      const keys = await readSecretsQuietly(ctx);
      const required = ['jwtSecret', 'mongoAppPassword', 'mongoAdminPassword'];
      const keysOk = keys && required.every((key) => typeof keys[key] === 'string' && keys[key].length >= 32);
      out(`Keys file: ${keys ? (keysOk ? 'present and complete' : 'DAMAGED (restore the secrets folder from a backup)') : 'missing or unreadable'}`);
      const versionFile = path.join(ctx.layout.config, 'data-version.json');
      out(`Data version: ${fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : '(first start not completed)'}`);
      const backups = await listBackups(ctx.layout.backups);
      out(`Backups: ${backups.length}${backups.length ? `; newest ${path.basename(backups[0])}` : ''}`);
    });

    await section(lines, 'Running state', async (out) => {
      const state = readState(ctx.layout);
      if (!state) {
        out('Not running (no status file).');
      } else {
        const alive = await checkRecords(state.processes || {});
        out(`Started: ${state.startedAt}; from ${state.appRoot}`);
        for (const [name, isAlive] of Object.entries(alive)) out(`${name}: ${isAlive ? 'running' : 'not running'}`);
        try {
          const health = await getJson(`http://127.0.0.1:${state.appPort}/health`);
          out(`Application health: ${isHealthy(health) ? 'healthy, database available' : `NOT HEALTHY (HTTP ${health.status}, database ${health.body?.services?.database ?? 'unknown'})`}`);
        } catch (error) {
          out(`Application health: not answering (${error.message})`);
        }
      }
      for (const [name, port] of [['application', ctx.settings.appPort], ['database', ctx.settings.mongoPort]]) {
        const free = await isPortFree(port);
        const listeners = free ? [] : (await listListeners([port])).map((l) => `${l.address} (process ${l.pid})`);
        out(`Port ${port} (${name}): ${free ? 'free' : `in use by ${listeners.join(', ') || 'unknown'}`}`);
      }
    });

    for (const name of ['launcher.log', 'backend.log', 'mongod.log']) {
      await section(lines, `Last lines of ${name}`, async (out) => {
        for (const line of tail(path.join(ctx.layout.logs, name), LOG_TAIL_LINES)) out(line);
      });
    }
  }

  const secrets = ctx ? await readSecretsQuietly(ctx) : null;
  return { text: redact(lines.join('\n'), secrets), ctx };
}

async function main() {
  const { runCommand } = await import('./launcher.mjs');
  return runCommand('diagnostics', async () => {
    const { text, ctx } = await buildReport();
    console.log(text);
    if (ctx && fs.existsSync(ctx.layout.logs)) {
      const file = path.join(ctx.layout.logs, `diagnostics-${timestamp()}.txt`);
      await fsp.writeFile(file, `${text}\n`);
      console.log('');
      console.log(`Saved to ${file}`);
      console.log('This report contains no passwords or keys. You can send it to your support contact.');
    }
    return EXIT.OK;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
  await main();
}
