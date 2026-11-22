import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { acquireLock, checkRecords, isSameProcess, readLock, recordProcess, releaseLock, terminateVerified, waitForExit } from './processManager.mjs';
import { assertLoopbackOnly, isPortFree } from './ports.mjs';
import { backendEnvironment, isHealthy, stopBackend, waitForHealth } from './healthCheck.mjs';
import { explainMongodExit, mongodArgs, requestMongoShutdown } from './mongoManager.mjs';
import { EXIT } from './context.mjs';
import { childExitOutcome } from './launcher.mjs';

const record = { pid: 4242, exe: 'C:\\App\\runtime\\mongodb\\bin\\mongod.exe', created: '2026-11-20T10:00:00.0000000Z', commandIncludes: 'C:\\Data\\database' };
const live = { ...record, exe: 'c:\\app\\RUNTIME\\mongodb\\bin\\mongod.exe', commandLine: '"mongod.exe" --dbpath C:\\Data\\database' };

describe('process identity', () => {
  test('matches only the same PID, executable, start time and command fragment', () => {
    expect(isSameProcess(record, live)).toBe(true);
    expect(isSameProcess(record, { ...live, created: '2026-11-20T11:00:00.0000000Z' })).toBe(false); // PID reused later
    expect(isSameProcess(record, { ...live, exe: 'C:\\Windows\\explorer.exe' })).toBe(false);
    expect(isSameProcess(record, { ...live, commandLine: 'mongod --dbpath D:\\Other' })).toBe(false);
    expect(isSameProcess(record, null)).toBe(false);
  });

  test('never terminates a PID that now belongs to another program', async () => {
    const kill = vi.fn();
    const reused = { ...live, exe: 'C:\\Windows\\System32\\notepad.exe' };
    await expect(terminateVerified(record, { query: async () => reused, kill })).resolves.toEqual({ terminated: false, reason: 'identity-mismatch' });
    await expect(terminateVerified(record, { query: async () => null, kill })).resolves.toEqual({ terminated: false, reason: 'not-running' });
    expect(kill).not.toHaveBeenCalled();
    await expect(terminateVerified(record, { query: async () => live, kill })).resolves.toEqual({ terminated: true });
    expect(kill).toHaveBeenCalledWith(4242);
  });

  test('recordProcess refuses a PID running an unexpected program', async () => {
    await expect(recordProcess(4242, { expectedExe: record.exe, query: async () => ({ ...live, exe: 'C:\\x\\other.exe' }) }))
      .rejects.toThrow(/not the expected program/);
    await expect(recordProcess(4242, { expectedExe: record.exe, commandIncludes: 'db', query: async () => live }))
      .resolves.toEqual({ pid: 4242, exe: live.exe, created: live.created, commandIncludes: 'db' });
  });

  test('checkRecords reports each recorded process separately', async () => {
    const query = async () => new Map([[4242, live]]);
    await expect(checkRecords({ mongod: record, backend: { ...record, pid: 7 }, launcher: null }, { query }))
      .resolves.toEqual({ mongod: true, backend: false, launcher: false });
  });

  test('waitForExit returns once the process is gone', async () => {
    const query = vi.fn().mockResolvedValueOnce(live).mockResolvedValueOnce(null);
    await expect(waitForExit(record, { query, intervalMs: 1, timeoutMs: 1000 })).resolves.toBe(true);
  });
});

describe('single-instance lock', () => {
  const dirs = [];
  afterEach(() => dirs.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
  const layout = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smp-lock-'));
    dirs.push(root);
    return { run: path.join(root, 'run') };
  };

  test('a second launcher is refused while the first is alive', async () => {
    const l = layout();
    await expect(acquireLock(l, record, { query: async () => null })).resolves.toEqual({ acquired: true });
    await expect(acquireLock(l, { ...record, pid: 99 }, { query: async () => live })).resolves.toMatchObject({ acquired: false, holder: record });
    expect(readLock(l)).toEqual(record);
  });

  test('a lock left by a crashed launcher is replaced', async () => {
    const l = layout();
    await acquireLock(l, record, { query: async () => null });
    const next = { ...record, pid: 99 };
    await expect(acquireLock(l, next, { query: async () => null })).resolves.toEqual({ acquired: true });
    expect(readLock(l)).toEqual(next);
    await releaseLock(l);
    expect(readLock(l)).toBeNull();
  });
});

describe('ports', () => {
  test('flags any address other than 127.0.0.1 and any foreign owner', () => {
    expect(assertLoopbackOnly([{ address: '127.0.0.1', port: 5000, pid: 1 }], 5000, 1)).toEqual([]);
    expect(assertLoopbackOnly([{ address: '0.0.0.0', port: 5000, pid: 1 }], 5000, 1)[0]).toMatch(/0\.0\.0\.0/);
    expect(assertLoopbackOnly([{ address: '::', port: 5000, pid: 1 }], 5000, 1)[0]).toMatch(/::/);
    expect(assertLoopbackOnly([{ address: '127.0.0.1', port: 5000, pid: 2 }], 5000, 1)[0]).toMatch(/held by process 2/);
    expect(assertLoopbackOnly([], 5000, 1)[0]).toMatch(/nothing is listening/);
  });

  test('detects a port that is already taken', async () => {
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    try {
      await expect(isPortFree(port)).resolves.toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    await expect(isPortFree(port)).resolves.toBe(true);
  });
});

describe('backend process', () => {
  test('passes only Windows essentials from the parent environment', () => {
    const env = backendEnvironment({ MONGODB_URI: 'u' }, { SystemRoot: 'C:\\Windows', NODE_OPTIONS: '--require evil.js', PATH: 'C:\\x', MONGODB_URI: 'other' });
    expect(env).toEqual({ SystemRoot: 'C:\\Windows', MONGODB_URI: 'u' });
  });

  test('healthy only when the database is reported available', () => {
    expect(isHealthy({ status: 200, body: { status: 'ok', services: { database: 'available' } } })).toBe(true);
    expect(isHealthy({ status: 503, body: { status: 'degraded', services: { database: 'unavailable' } } })).toBe(false);
  });

  test('waitForHealth reports a server that exits during startup', async () => {
    const child = new EventEmitter();
    setTimeout(() => child.emit('exit', 1), 5);
    await expect(waitForHealth({ url: 'x', child, logPath: 'backend.log', timeoutMs: 5000, get: async () => { throw new Error('refused'); } }))
      .rejects.toMatchObject({ code: 'BACKEND_START', exitCode: EXIT.BACKEND_START });
  });

  test('stopBackend asks over IPC and only kills after the timeout', async () => {
    const graceful = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, kill: vi.fn() });
    graceful.send = vi.fn(() => setTimeout(() => graceful.emit('exit', 0), 5));
    await expect(stopBackend(graceful, { timeoutMs: 1000 })).resolves.toEqual({ graceful: true });
    expect(graceful.send).toHaveBeenCalledWith({ type: 'shutdown' });
    expect(graceful.kill).not.toHaveBeenCalled();

    const stuck = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, kill: vi.fn(), send: vi.fn() });
    await expect(stopBackend(stuck, { timeoutMs: 20 })).resolves.toEqual({ graceful: false, forced: true });
    expect(stuck.kill).toHaveBeenCalledTimes(1);
  });
});

describe('mongod', () => {
  test('always starts with --auth on 127.0.0.1 and never with credentials on the command line', () => {
    const args = mongodArgs({ dbPath: 'C:\\D\\database', logPath: 'C:\\D\\logs\\mongod.log', port: 27917 });
    expect(args).toContain('--auth');
    expect(args[args.indexOf('--bind_ip') + 1]).toBe('127.0.0.1');
    expect(args[args.indexOf('--port') + 1]).toBe('27917');
    expect(args.join(' ')).not.toMatch(/pass|pwd|mongodb:\/\//i);
  });

  test('maps a missing-DLL exit code to the Visual C++ guidance', () => {
    expect(explainMongodExit(0xc0000135, 'l')).toMatchObject({ code: 'VC_RUNTIME_MISSING', exitCode: EXIT.VC_RUNTIME_MISSING });
    expect(explainMongodExit(-1073741515, 'l')).toMatchObject({ code: 'VC_RUNTIME_MISSING' });
    expect(explainMongodExit(100, 'l')).toMatchObject({ code: 'DATABASE_START', exitCode: EXIT.DATABASE_START });
  });

  test('a shutdown command whose connection drops still counts as sent, and never hangs', async () => {
    const close = vi.fn(async () => {});
    class HangingClient {
      async connect() { return this; }
      db() { return { command: () => new Promise(() => {}) }; }
      close = close;
    }
    const runtime = { PACKAGED_MONGO_ADMIN_USER: 'admin' };
    await expect(requestMongoShutdown({ MongoClient: HangingClient, port: 1, secrets: { mongoAdminPassword: 'p' }, runtime, timeoutMs: 20 }))
      .resolves.toEqual({ sent: true, timedOut: true });
    expect(close).toHaveBeenCalled();

    class DroppingClient extends HangingClient {
      db() { return { command: async () => { throw Object.assign(new Error('connection closed'), { name: 'MongoNetworkError' }); } }; }
    }
    await expect(requestMongoShutdown({ MongoClient: DroppingClient, port: 1, secrets: { mongoAdminPassword: 'p' }, runtime }))
      .resolves.toMatchObject({ sent: true });
  });
});

describe('child exit while running', () => {
  test('a clean exit (window closed) is a requested stop, not a crash', () => {
    expect(childExitOutcome('application server', 0, 'logs')).toMatchObject({ level: 'info', exitCode: EXIT.OK });
  });

  test('any other exit code is reported as a crash', () => {
    for (const code of [1, 3221225477, null]) {
      expect(childExitOutcome('database', code, 'logs')).toMatchObject({ level: 'error', exitCode: EXIT.CRASHED });
    }
  });
});
