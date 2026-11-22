// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseSpreadsheetFile } from './spreadsheetParser.js';

const tmpDir = path.join(os.tmpdir(), 'spreadsheet-parser-boundary-tests');

async function writeCsv(name, content) {
  await fs.mkdir(tmpDir, { recursive: true });
  const filePath = path.join(tmpDir, name);
  await fs.writeFile(filePath, content, 'utf8');
  return filePath;
}

afterAll(async () => {
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
});

describe('spreadsheetParser - small single-column boundary', () => {
  it('rejects a header with a single text value (KPI tile, not a table)', async () => {
    const filePath = await writeCsv('one-value.csv', 'id\nA\n');
    await expect(parseSpreadsheetFile(filePath)).rejects.toThrow('does not contain any tabular sheet');
  });

  it('rejects a header with two label-like values (title banner, not a table)', async () => {
    const filePath = await writeCsv('two-values.csv', 'id\nA\nB\n');
    await expect(parseSpreadsheetFile(filePath)).rejects.toThrow('does not contain any tabular sheet');
  });

  it('accepts a header with three label-like values', async () => {
    const filePath = await writeCsv('three-values.csv', 'id\nA\nB\nC\n');
    const parsed = await parseSpreadsheetFile(filePath);
    expect(parsed.rowCount).toBe(3);
    expect(parsed.columnCount).toBe(1);
  });

  it('rejects even a typed single value under the header (indistinguishable from a KPI tile)', async () => {
    const numeric = await writeCsv('one-number.csv', 'id\n42\n');
    await expect(parseSpreadsheetFile(numeric)).rejects.toThrow('does not contain any tabular sheet');

    const dated = await writeCsv('one-date.csv', 'observed_on\n2026-01-04\n');
    await expect(parseSpreadsheetFile(dated)).rejects.toThrow('does not contain any tabular sheet');
  });

  it('accepts two rows when at least one value is typed', async () => {
    const filePath = await writeCsv('two-rows-typed.csv', 'id\nA\n42\n');
    const parsed = await parseSpreadsheetFile(filePath);
    expect(parsed.rowCount).toBe(2);
  });

  it('rejects a header with no data rows', async () => {
    const filePath = await writeCsv('header-only.csv', 'id\n');
    await expect(parseSpreadsheetFile(filePath)).rejects.toThrow('does not contain any tabular sheet');
  });

  it('accepts multiple columns with a single data row', async () => {
    const filePath = await writeCsv('small-wide.csv', 'a,b\n1,2\n');
    const parsed = await parseSpreadsheetFile(filePath);
    expect(parsed.rowCount).toBe(1);
    expect(parsed.columnCount).toBe(2);
  });
});
