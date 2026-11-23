// Process ownership: which processes this application started, and proof that
// a PID still belongs to them before anything is ever stopped.
//
// Identity = PID + executable path + process creation time (+ an expected
// command-line fragment). A reused PID has a different creation time, so an
// unrelated process can never match a stale record. Nothing is ever killed by
// image name.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { writeJsonAtomic } from './context.mjs';

const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

export function runPowerShell(command, { timeoutMs = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    // UTF-8 output keeps non-ASCII folder names (e.g. "Données") intact for identity checks.
    const script = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ${command}`;
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

/** Live information for the given PIDs, keyed by PID. Missing PIDs are simply absent. */
export async function queryProcesses(pids, { run = runPowerShell } = {}) {
  const ids = [...new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0))];
  if (!ids.length) return new Map();
  const filter = ids.map((pid) => `ProcessId=${pid}`).join(' OR ');
  const output = await run(
    `@(Get-CimInstance Win32_Process -Filter '${filter}' | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; exe = $_.ExecutablePath; created = $_.CreationDate.ToUniversalTime().ToString('o'); commandLine = $_.CommandLine } }) | ConvertTo-Json -Compress -Depth 2`,
  );
  const text = output.trim();
  const list = text ? [].concat(JSON.parse(text)) : [];
  return new Map(list.map((info) => [info.pid, info]));
}

export async function describeProcess(pid, options) {
  return (await queryProcesses([pid], options)).get(pid) || null;
}

const samePath = (a, b) => Boolean(a && b) && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** True only when every recorded property still matches the live process. */
export function isSameProcess(record, info) {
  if (!record || !info) return false;
  if (info.pid !== record.pid) return false;
  if (!samePath(info.exe, record.exe)) return false;
  if (info.created !== record.created) return false;
  if (record.commandIncludes && !String(info.commandLine || '').toLowerCase().includes(record.commandIncludes.toLowerCase())) return false;
  return true;
}

/** Record for a process we just started: captured from the OS, not assumed. */
export async function recordProcess(pid, { expectedExe, commandIncludes, query = describeProcess, attempts = 10 } = {}) {
  for (let i = 0; i < attempts; i += 1) {
    const info = await query(pid);
    if (info) {
      if (!samePath(info.exe, expectedExe)) {
        throw new Error(`Process ${pid} is not the expected program (${info.exe}).`);
      }
      return { pid, exe: info.exe, created: info.created, commandIncludes };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Process ${pid} could not be identified.`);
}

/** Which recorded processes are still alive and still ours. */
export async function checkRecords(records, { query = queryProcesses } = {}) {
  const live = await query(Object.values(records).filter(Boolean).map((record) => record.pid));
  const result = {};
  for (const [name, record] of Object.entries(records)) {
    result[name] = record ? isSameProcess(record, live.get(record.pid)) : false;
  }
  return result;
}

/**
 * Last-resort stop for exactly one process this application started. The
 * identity is re-checked immediately before terminating; a PID that now
 * belongs to anything else is left alone.
 */
export async function terminateVerified(record, { query = describeProcess, kill = (pid) => process.kill(pid) } = {}) {
  if (!record) return { terminated: false, reason: 'no-record' };
  const info = await query(record.pid);
  if (!info) return { terminated: false, reason: 'not-running' };
  if (!isSameProcess(record, info)) return { terminated: false, reason: 'identity-mismatch' };
  kill(record.pid);
  return { terminated: true };
}

/** Waits until a recorded process is gone (or no longer ours). */
export async function waitForExit(record, { timeoutMs = 30_000, intervalMs = 500, query = describeProcess } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isSameProcess(record, await query(record.pid))) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

// --- persisted state -------------------------------------------------------

export const stateFile = (layout) => path.join(layout.run, 'state.json');
const lockFile = (layout, name = 'launcher.lock') => path.join(layout.run, name);

export function readState(layout) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(layout), 'utf8'));
  } catch {
    return null;
  }
}

export async function writeState(layout, state) {
  await fsp.mkdir(layout.run, { recursive: true });
  await writeJsonAtomic(stateFile(layout), state);
}

export async function removeState(layout) {
  await fsp.rm(stateFile(layout), { force: true });
}

/**
 * Single-instance lock. Created exclusively so two simultaneous START-HERE runs
 * cannot both proceed. A lock left by a crashed launcher is detected by
 * checking the recorded launcher identity, never by age alone.
 */
export async function acquireLock(layout, launcherRecord, { query = describeProcess, name } = {}) {
  await fsp.mkdir(layout.run, { recursive: true });
  const file = lockFile(layout, name);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await fsp.writeFile(file, JSON.stringify(launcherRecord), { flag: 'wx' });
      return { acquired: true };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let holder = null;
      try {
        holder = JSON.parse(await fsp.readFile(file, 'utf8'));
      } catch {
        holder = null;
      }
      if (holder && isSameProcess(holder, await query(holder.pid))) {
        return { acquired: false, holder };
      }
      await fsp.rm(file, { force: true });
    }
  }
  return { acquired: false, holder: null };
}

/** The launcher record stored in the lock file, or null. */
export function readLock(layout) {
  try {
    return JSON.parse(fs.readFileSync(lockFile(layout), 'utf8'));
  } catch {
    return null;
  }
}

export async function releaseLock(layout, name) {
  await fsp.rm(lockFile(layout, name), { force: true });
}
