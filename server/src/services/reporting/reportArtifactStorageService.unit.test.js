// @vitest-environment node
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  createReportArtifactFilename,
  getReportArtifactContentType,
  readReportArtifact,
  removeReportArtifact,
  saveReportArtifact,
} from './reportArtifactStorageService.js';

const baseTmp = path.join(os.tmpdir(), 'report-artifact-unit-tests');
let artifactDir;

beforeEach(async () => {
  artifactDir = path.join(baseTmp, `dir-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  process.env.REPORT_ARTIFACT_DIR = artifactDir;
});

afterEach(async () => {
  delete process.env.REPORT_ARTIFACT_DIR;
  vi.restoreAllMocks();
  await fs.rm(artifactDir, { force: true, recursive: true });
});

afterAll(async () => {
  await fs.rm(baseTmp, { force: true, recursive: true });
});

describe('createReportArtifactFilename', () => {
  test('matches the server-generated private naming scheme', () => {
    for (const format of ['pdf', 'csv', 'xlsx']) {
      const filename = createReportArtifactFilename(format);
      expect(filename).toMatch(new RegExp(`^report-\\d+-[0-9a-f-]{36}\\.${format}$`));
    }
  });
});

describe('getReportArtifactContentType', () => {
  test('maps each supported format and falls back for unknown ones', () => {
    expect(getReportArtifactContentType('pdf')).toBe('application/pdf');
    expect(getReportArtifactContentType('csv')).toBe('text/csv; charset=utf-8');
    expect(getReportArtifactContentType('xlsx')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(getReportArtifactContentType('docx')).toBe('application/octet-stream');
  });
});

describe('save/read/remove artifact lifecycle', () => {
  test('writes bytes atomically and returns metadata without a leftover temp file', async () => {
    const buffer = Buffer.from('%PDF-1.7 test');
    const saved = await saveReportArtifact('pdf', buffer);

    expect(saved.filename).toMatch(/^report-\d+-[0-9a-f-]{36}\.pdf$/);
    expect(saved.contentType).toBe('application/pdf');
    expect(saved.size).toBe(buffer.length);

    const files = await fs.readdir(artifactDir);
    expect(files).toEqual([saved.filename]);
    expect(files.some((name) => name.endsWith('.tmp'))).toBe(false);

    const read = await readReportArtifact(saved.filename);
    expect(read.equals(buffer)).toBe(true);
  });

  test('removeReportArtifact deletes the file and is idempotent', async () => {
    const saved = await saveReportArtifact('csv', Buffer.from('a,b\n1,2\n'));
    await removeReportArtifact(saved.filename);
    expect(await fs.readdir(artifactDir)).toEqual([]);
    await expect(removeReportArtifact(saved.filename)).resolves.not.toThrow();
  });

  test('cleans up both temp and final files when the rename fails', async () => {
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('disk full'));

    await expect(saveReportArtifact('xlsx', Buffer.from('PK'))).rejects.toThrow('disk full');
    expect(await fs.readdir(artifactDir)).toEqual([]);
  });

  test('rejects unsafe names on read and remove', async () => {
    await expect(readReportArtifact('../secret.pdf')).rejects.toThrow();
    await expect(readReportArtifact('nested/dir.pdf')).rejects.toThrow();
    await expect(removeReportArtifact('..\\secret.pdf')).rejects.toThrow();
  });

  test('read of a missing artifact rejects so the API can return 410', async () => {
    await expect(readReportArtifact(createReportArtifactFilename('pdf'))).rejects.toThrow();
  });
});
