import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EXIT } from './context.mjs';
import { ensureMongoRuntime, mongoRuntimePaths } from './mongoRuntime.mjs';

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
// Smallest file the PE check accepts as an x64 Windows program.
function fakeExe(tag) {
  const buf = Buffer.alloc(4096);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x40, 0x3c);
  buf.write('PE\0\0', 0x40, 'latin1');
  buf.writeUInt16LE(0x8664, 0x44);
  buf.write(tag, 0x100, 'latin1');
  return buf;
}

const ARCHIVE = Buffer.from('official archive bytes');
const MONGOD = fakeExe('mongod 8.0.38');
const mongo = { version: '8.0.38', archive: 'mongodb.zip', url: 'https://fastdl.mongodb.org/x.zip', archiveSha256: sha(ARCHIVE), sha256: sha(MONGOD) };
const log = { info: () => {}, warn: () => {} };

let root;
let p;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'smp-mongo-runtime-'));
  p = mongoRuntimePaths(root, mongo);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const goodDownload = async (url, file) => fs.writeFileSync(file, ARCHIVE);
const goodExtract = (exe = MONGOD) => vi.fn(async (archive, dest) => {
  expect(fs.readFileSync(archive)).toEqual(ARCHIVE);
  const bin = path.join(dest, 'mongodb-win32-x86_64-windows-8.0.38', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'mongod.exe'), exe);
});
const run = (options) => ensureMongoRuntime({ runtimeRoot: root, mongo, log, free: async () => 1e12, ...options });

describe('MongoDB runtime install', () => {
  test('first start downloads, verifies and installs; the archive and staging folders are removed', async () => {
    const download = vi.fn(goodDownload);
    const result = await run({ download, extract: goodExtract() });
    expect(result.installed).toBe(true);
    expect(download).toHaveBeenCalledWith(mongo.url, p.partial);
    expect(fs.readFileSync(p.mongod)).toEqual(MONGOD);
    for (const leftover of [p.partial, p.archive, p.staging]) expect(fs.existsSync(leftover)).toBe(false);
  });

  test('a later start reuses the installed runtime without downloading', async () => {
    await run({ download: goodDownload, extract: goodExtract() });
    const download = vi.fn();
    expect((await run({ download, extract: vi.fn() })).installed).toBe(false);
    expect(download).not.toHaveBeenCalled();
  });

  test('a corrupt or tampered download is rejected and deleted, and nothing is installed', async () => {
    const download = vi.fn(async (url, file) => fs.writeFileSync(file, 'tampered'));
    const extract = vi.fn();
    await expect(run({ download, extract })).rejects.toMatchObject({ code: 'RUNTIME_INTEGRITY', exitCode: EXIT.RUNTIME_INTEGRITY });
    expect(extract).not.toHaveBeenCalled();
    expect(fs.existsSync(p.partial)).toBe(false);
    expect(fs.existsSync(p.dir)).toBe(false);
  });

  test('an interrupted download keeps its partial file and the next start continues it', async () => {
    const interrupted = vi.fn(async (url, file) => {
      fs.writeFileSync(file, ARCHIVE.subarray(0, 5));
      throw Object.assign(new Error('network lost'), { exitCode: EXIT.DOWNLOAD_FAILED });
    });
    await expect(run({ download: interrupted, extract: vi.fn() })).rejects.toThrow('network lost');
    expect(fs.readFileSync(p.partial)).toEqual(ARCHIVE.subarray(0, 5));
    expect(fs.existsSync(p.dir)).toBe(false);

    const resume = vi.fn(async (url, file) => fs.appendFileSync(file, ARCHIVE.subarray(5)));
    await run({ download: resume, extract: goodExtract() });
    expect(fs.readFileSync(p.mongod)).toEqual(MONGOD);
  });

  test('a failed unpack keeps the verified archive (no new download) and clears the staging folder next time', async () => {
    const failing = vi.fn(async () => { throw new Error('disk error'); });
    await expect(run({ download: goodDownload, extract: failing })).rejects.toThrow('disk error');
    expect(fs.existsSync(p.archive)).toBe(true);
    expect(fs.existsSync(p.dir)).toBe(false);

    const download = vi.fn();
    await run({ download, extract: goodExtract() });
    expect(download).not.toHaveBeenCalled();
    expect(fs.existsSync(p.staging)).toBe(false);
  });

  test('an archive whose mongod.exe differs from the pin is not installed', async () => {
    await expect(run({ download: goodDownload, extract: goodExtract(fakeExe('other build')) }))
      .rejects.toMatchObject({ code: 'RUNTIME_INTEGRITY' });
    expect(fs.existsSync(p.dir)).toBe(false);
    expect(fs.existsSync(p.staging)).toBe(false);
  });

  test('an installed mongod.exe that was altered is replaced by a fresh verified install', async () => {
    await run({ download: goodDownload, extract: goodExtract() });
    fs.writeFileSync(p.mongod, fakeExe('altered'));
    const download = vi.fn(goodDownload);
    expect((await run({ download, extract: goodExtract() })).installed).toBe(true);
    expect(download).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(p.mongod)).toEqual(MONGOD);
  });

  test('refuses to start a download without enough free disk space', async () => {
    const download = vi.fn();
    await expect(run({ download, extract: vi.fn(), free: async () => 100 })).rejects.toMatchObject({ code: 'DOWNLOAD_DISK_SPACE', exitCode: EXIT.DOWNLOAD_FAILED });
    expect(download).not.toHaveBeenCalled();
  });
});
