import { promises as fs } from 'node:fs';

/**
 * Minimal deterministic CSV writer for generated datasets.
 *
 * - UTF-8 output. Missing values (null/undefined) serialize as an empty
 *   field; they are never replaced with zero or the literal text "null".
 * - Dates serialize as ISO-8601 strings, matching preview representation.
 * - Fields containing a comma, quote or newline are quoted; embedded quotes
 *   are doubled. Non-scalar values are rejected instead of stringified.
 */
export function toCsvField(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Date) {
    return escapeCsvField(Number.isNaN(value.getTime()) ? '' : value.toISOString());
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Cannot serialize a non-finite number to CSV.');
    }
    return escapeCsvField(String(value === 0 ? 0 : value));
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'string') {
    return escapeCsvField(value);
  }
  throw new Error(`Cannot serialize a value of type ${typeof value} to CSV.`);
}

function escapeCsvField(text) {
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsvLine(values) {
  return values.map(toCsvField).join(',');
}

/**
 * Stream rows to a file handle. `rowIterator` yields one array of cell values
 * per record in deterministic order; the caller enforces record limits.
 */
export async function writeCsvRows(fileHandle, columns, rowIterator) {
  await fileHandle.write('\uFEFF');
  await fileHandle.write(`${toCsvLine(columns)}\n`);
  let records = 0;
  for await (const row of rowIterator) {
    await fileHandle.write(`${toCsvLine(columns.map((column) => row?.[column] ?? null))}\n`);
    records += 1;
  }
  return records;
}

export async function countCsvRecords(filePath) {
  const content = await fs.readFile(filePath, 'utf8');
  const lines = content.replace(/^\uFEFF/, '').split('\n');
  while (lines.length && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return Math.max(0, lines.length - 1);
}
