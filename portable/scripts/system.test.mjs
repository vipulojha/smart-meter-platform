import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { EXIT } from './context.mjs';
import {
  assertWindows11, detectVcRuntime, detectWindows, installLocationWarnings, VC_RUNTIME_DLLS, VC_RUNTIME_INSTALLER, vcRuntimeError,
} from './windowsCompatibility.mjs';
import { peMachine, verifyExecutable, verifyMongodVersion } from './integrity.mjs';

const x64 = { PROCESSOR_ARCHITECTURE: 'AMD64' };

describe('Windows 11 x64 detection', () => {
  test('accepts Windows 11 builds on x64', () => {
    expect(detectWindows({ platform: 'win32', release: '10.0.22000', env: x64 }).supported).toBe(true);
    expect(detectWindows({ platform: 'win32', release: '10.0.26100', env: x64 }).supported).toBe(true);
  });

  test('rejects Windows 10 even though it also reports major version 10', () => {
    const result = detectWindows({ platform: 'win32', release: '10.0.19045', env: x64 });
    expect(result.supported).toBe(false);
    expect(result.reason).toMatch(/Windows 10 is not supported/);
  });

  test('rejects ARM64 machines, including x64 emulation (PROCESSOR_ARCHITEW6432)', () => {
    expect(detectWindows({ platform: 'win32', release: '10.0.26100', env: { PROCESSOR_ARCHITECTURE: 'ARM64' } }).supported).toBe(false);
    expect(detectWindows({ platform: 'win32', release: '10.0.26100', env: { PROCESSOR_ARCHITECTURE: 'AMD64', PROCESSOR_ARCHITEW6432: 'ARM64' } }).supported).toBe(false);
  });

  test('rejects other operating systems with an UNSUPPORTED_SYSTEM error', () => {
    const detection = detectWindows({ platform: 'linux', release: '6.1.0', env: {} });
    expect(() => assertWindows11(detection)).toThrow(expect.objectContaining({ exitCode: EXIT.UNSUPPORTED_SYSTEM }));
  });
});

describe('Visual C++ runtime detection', () => {
  test('reports exactly the missing DLLs without installing anything', () => {
    const present = new Set(VC_RUNTIME_DLLS.slice(0, 2).map((dll) => path.join('C:\\Windows', 'System32', dll)));
    const result = detectVcRuntime({ systemRoot: 'C:\\Windows', exists: (file) => present.has(file) });
    expect(result.installed).toBe(false);
    expect(result.missing).toEqual(VC_RUNTIME_DLLS.slice(2));
  });

  test('is satisfied when every DLL is present', () => {
    expect(detectVcRuntime({ systemRoot: 'C:\\Windows', exists: () => true })).toEqual({ installed: true, missing: [] });
  });

  test('the missing-runtime error gives the direct Microsoft download link and exit code 15', () => {
    const error = vcRuntimeError(['msvcp140.dll']);
    expect(error.exitCode).toBe(EXIT.VC_RUNTIME_MISSING);
    expect(error.message).toContain('msvcp140.dll');
    expect(error.hint).toContain(VC_RUNTIME_INSTALLER);
    expect(VC_RUNTIME_INSTALLER).toBe('https://aka.ms/vc14/vc_redist.x64.exe');
  });
});

describe('install location warnings', () => {
  test('warns for OneDrive, Program Files and long paths; quiet for a short local folder', () => {
    expect(installLocationWarnings('C:\\Users\\u\\OneDrive\\Apps\\SMP', { OneDrive: 'C:\\Users\\u\\OneDrive' })[0]).toMatch(/OneDrive/);
    expect(installLocationWarnings('C:\\Program Files\\SMP', { ProgramFiles: 'C:\\Program Files' })[0]).toMatch(/Program Files/);
    expect(installLocationWarnings(`C:\\${'a'.repeat(130)}`, {}).join(' ')).toMatch(/long/);
    expect(installLocationWarnings('C:\\SmartMeterPlatform', { OneDrive: 'C:\\Users\\u\\OneDrive' })).toEqual([]);
  });
});

describe('runtime integrity', () => {
  test('reads the PE machine type of the running Node.js and rejects non-executables', () => {
    if (process.platform === 'win32' && process.arch === 'x64') expect(peMachine(process.execPath)).toBe(0x8664);
    const text = path.join(os.tmpdir(), `smp-not-exe-${process.pid}.txt`);
    fs.writeFileSync(text, 'hello');
    try {
      expect(peMachine(text)).toBeNull();
    } finally {
      fs.rmSync(text, { force: true });
    }
  });

  test('refuses an executable whose SHA-256 differs from the manifest', async () => {
    if (process.platform !== 'win32' || process.arch !== 'x64') return;
    await expect(verifyExecutable(process.execPath, { sha256: '0'.repeat(64) }, 'Node.js runtime'))
      .rejects.toMatchObject({ code: 'RUNTIME_INTEGRITY', exitCode: EXIT.RUNTIME_INTEGRITY });
  });

  test('refuses a missing executable', async () => {
    await expect(verifyExecutable(path.join(os.tmpdir(), 'no-such-file.exe'), { sha256: 'x' }, 'database'))
      .rejects.toMatchObject({ code: 'RUNTIME_INTEGRITY' });
  });

  test('mongod version must match the manifest exactly', async () => {
    const manifest = { mongod: { version: '8.0.38' } };
    await expect(verifyMongodVersion({ mongod: 'x' }, manifest, async () => '8.0.38')).resolves.toEqual({ ok: true, version: '8.0.38' });
    await expect(verifyMongodVersion({ mongod: 'x' }, manifest, async () => '8.3.7')).rejects.toMatchObject({ code: 'RUNTIME_INTEGRITY' });
    const failure = Object.assign(new Error('dll'), { code: 3221225781 });
    await expect(verifyMongodVersion({ mongod: 'x' }, manifest, async () => { throw failure; })).resolves.toMatchObject({ ok: false, error: failure });
  });
});
