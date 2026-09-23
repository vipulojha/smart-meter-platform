import { promises as fs } from 'fs';
import path from 'path';
import Papa from 'papaparse';
import readExcelFile from 'read-excel-file/node';
import { buildProfileFromRows } from './parsingUtils.js';

const DEFAULT_PREVIEW_LIMIT = 25;

export async function parseSpreadsheetFile(filePath, { previewLimit = DEFAULT_PREVIEW_LIMIT, sheetName = null } = {}) {
  const extension = path.extname(filePath).toLowerCase();
  const sources = await readSpreadsheetSources(filePath);
  const selected = sheetName ? sources.find((sheet) => sheet.sheetName === sheetName) : sources[0];

  if (!selected) {
    throw createParsingError(`Sheet "${sheetName}" could not be read.`);
  }

  const { rows } = selected;

  if (!rows.length) {
    throw createParsingError('The uploaded file does not contain any rows.');
  }

  const [headerRow, ...dataRows] = rows;
  if (!headerRow || headerRow.every((value) => value === null || value === undefined || String(value).trim() === '')) {
    throw createParsingError('The first row must contain column headers.');
  }

  const profile = buildProfileFromRows({
    headerRow,
    dataRows,
    previewLimit,
  });

  return {
    parserType: 'SPREADSHEET',
    sheetName: extension === '.csv' ? null : selected.sheetName,
    sheetNames: extension === '.csv' ? [] : sources.map((sheet) => sheet.sheetName),
    ...profile,
  };
}

export async function parseAllSpreadsheetSheets(filePath, { previewLimit = DEFAULT_PREVIEW_LIMIT } = {}) {
  const extension = path.extname(filePath).toLowerCase();
  const sources = await readSpreadsheetSources(filePath);

  return sources.map((source, sheetIndex) => {
    const [headerRow, ...dataRows] = source.rows;
    if (!headerRow || headerRow.every((value) => value === null || value === undefined || String(value).trim() === '')) {
      throw createParsingError(`Sheet "${source.sheetName}" must start with column headers.`);
    }

    const profile = buildProfileFromRows({ headerRow, dataRows, previewLimit });
    return {
      sheetName: extension === '.csv' ? 'CSV' : source.sheetName,
      sheetIndex,
      ...profile,
      rows: mapRows(dataRows, profile.columns),
    };
  });
}

async function readSpreadsheetSources(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.csv') {
    const { rows } = await readCsvRows(filePath);
    return [{ sheetName: 'CSV', rows }];
  }

  const sheets = await readExcelFile(filePath).catch(() => {
    throw createParsingError('The uploaded XLSX file could not be parsed.');
  });

  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw createParsingError('Workbook does not contain any sheets.');
  }

  return sheets.map((sheet) => ({ sheetName: sheet.sheet, rows: normalizeRows(sheet.data) }));
}

async function readCsvRows(filePath) {
  const content = await fs.readFile(filePath, 'utf8');
  const parsed = Papa.parse(content.replace(/^\uFEFF/, ''), {
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
  });

  if (parsed.errors?.length) {
    throw createParsingError('The uploaded CSV file could not be parsed.');
  }

  return {
    rows: normalizeRows(parsed.data),
    selectedSheetName: null,
    sheetNames: [],
  };
}

function normalizeRows(rows) {
  return rows
    .map((row) => (Array.isArray(row) ? row.map((value) => value ?? null) : []))
    .filter((row) => row.some((value) => value !== null && value !== undefined && String(value).trim() !== ''));
}

function mapRows(dataRows, columns) {
  return dataRows.map((row) => Object.fromEntries(columns.map((column, index) => [column.key, row[index] ?? null])));
}

function createParsingError(message) {
  const error = new Error(message);
  error.statusCode = 422;
  return error;
}
