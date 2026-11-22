import { promises as fs } from 'fs';
import path from 'path';
import Papa from 'papaparse';
import readExcelFile from 'read-excel-file/node';
import { assertSafeXlsxArchive } from './xlsxArchiveGuard.js';
import { buildProfileFromRows } from './parsingUtils.js';
import { classifySheetStructure } from './sheetStructure.js';

const DEFAULT_PREVIEW_LIMIT = 25;

export async function parseSpreadsheetFile(filePath, { previewLimit = DEFAULT_PREVIEW_LIMIT, sheetName = null } = {}) {
  const extension = path.extname(filePath).toLowerCase();
  const sources = await readSpreadsheetSources(filePath);
  const analysed = sources.map((source, sheetIndex) => analyseSource(source, sheetIndex, previewLimit));

  const usable = analysed.filter((entry) => entry.structural.tabular);
  const excludedSheets = analysed
    .filter((entry) => entry.exclusion)
    .map((entry) => entry.exclusion);

  const selectedEntry = sheetName
    ? analysed.find((entry) => entry.source.sheetName === sheetName)
    : usable[0] || null;

  if (!selectedEntry) {
    throw createParsingError(
      sheetName
        ? `Sheet "${sheetName}" could not be read.`
        : 'The uploaded file does not contain any tabular sheet.',
    );
  }

  if (!selectedEntry.sheet) {
    throw createParsingError(
      `Sheet "${sheetName}" is not a readable table (${selectedEntry.exclusion.exclusionReason}).`,
    );
  }

  const isCsv = extension === '.csv';
  const profile = buildProfileFromRows({
    headerRow: selectedEntry.sheet.headerRow,
    dataRows: selectedEntry.sheet.dataRows,
    previewLimit,
  });

  return {
    parserType: 'SPREADSHEET',
    sheetName: isCsv ? null : selectedEntry.source.sheetName,
    sheetNames: isCsv ? [] : analysed.map((entry) => entry.source.sheetName),
    excludedSheets,
    headerRowIndex: selectedEntry.sheet.headerRowIndex,
    ...profile,
  };
}

export async function parseAllSpreadsheetSheets(filePath, { previewLimit = DEFAULT_PREVIEW_LIMIT } = {}) {
  const extension = path.extname(filePath).toLowerCase();
  const sources = await readSpreadsheetSources(filePath);
  const analysed = sources.map((source, sheetIndex) => analyseSource(source, sheetIndex, previewLimit));

  const sheets = analysed
    .filter((entry) => entry.sheet)
    .map((entry) => {
      const profile = buildProfileFromRows({
        headerRow: entry.sheet.headerRow,
        dataRows: entry.sheet.dataRows,
        previewLimit,
      });
      return {
        sheetName: extension === '.csv' ? 'CSV' : entry.source.sheetName,
        sheetIndex: entry.sheetIndex,
        headerRowIndex: entry.sheet.headerRowIndex,
        ...profile,
        rows: mapRows(entry.sheet.dataRows, profile.columns),
      };
    });

  const excludedSheets = analysed.filter((entry) => entry.exclusion).map((entry) => entry.exclusion);

  if (!sheets.length) {
    throw createParsingError('The uploaded workbook does not contain any readable tabular sheet.');
  }

  return { sheets, excludedSheets };
}

function analyseSource(source, sheetIndex, previewLimit) {
  const structural = classifySheetStructure(source.rawRows);

  if (!structural.tabular) {
    return {
      source,
      sheetIndex,
      sheet: null,
      structural,
      exclusion: {
        sheetName: source.sheetName,
        sheetIndex,
        exclusionReason: structural.exclusionReason,
        detail: structural.exclusionDetail,
      },
    };
  }

  const headerRow = source.rawRows[structural.headerRowIndex];
  const dataRows = source.rawRows
    .slice(structural.dataStartRow)
    .filter((row) => row.some((value) => value !== null && value !== undefined && String(value).trim() !== ''));

  if (!dataRows.length) {
    return {
      source,
      sheetIndex,
      sheet: null,
      structural,
      exclusion: {
        sheetName: source.sheetName,
        sheetIndex,
        exclusionReason: 'non_tabular_no_data_rows',
        detail: 'Header row found but no populated data rows follow it.',
      },
    };
  }

  // Fail fast on profiles that cannot be built, but keep the classification honest.
  buildProfileFromRows({ headerRow, dataRows, previewLimit });

  return { source, sheetIndex, sheet: { headerRow, dataRows, headerRowIndex: structural.headerRowIndex }, structural, exclusion: null };
}

async function readSpreadsheetSources(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.csv') {
    const { rows } = await readCsvRows(filePath);
    return [{ sheetName: 'CSV', rows, rawRows: rows }];
  }

  // Also guards files stored before the upload check existed.
  await assertSafeXlsxArchive(filePath).catch((error) => {
    throw createParsingError(error.message);
  });
  const sheets = await readExcelFile(filePath).catch(() => {
    throw createParsingError('The uploaded XLSX file could not be parsed.');
  });

  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw createParsingError('Workbook does not contain any sheets.');
  }

  return sheets.map((sheet) => {
    const rawRows = normalizeCellValues(sheet.data);
    return {
      sheetName: sheet.sheet,
      rawRows,
      rows: dropEmptyRows(rawRows),
    };
  });
}

async function readCsvRows(filePath) {
  const content = await fs.readFile(filePath, 'utf8');
  const parsed = Papa.parse(content.replace(/^\uFEFF/, ''), {
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
  });

  // Papa reports "UndetectableDelimiter" for single-column files; the rows
  // still parse correctly, so only real data errors reject the upload.
  const dataErrors = (parsed.errors ?? []).filter((error) => error?.code !== 'UndetectableDelimiter');
  if (dataErrors.length) {
    throw createParsingError('The uploaded CSV file could not be parsed.');
  }

  const rawRows = normalizeCellValues(parsed.data);
  return { rows: dropEmptyRows(rawRows), rawRows };
}

function normalizeCellValues(rows) {
  return rows.map((row) => (Array.isArray(row) ? row.map((value) => value ?? null) : []));
}

function dropEmptyRows(rows) {
  return rows.filter((row) => row.some((value) => value !== null && value !== undefined && String(value).trim() !== ''));
}

function mapRows(dataRows, columns) {
  return dataRows.map((row) => Object.fromEntries(columns.map((column, index) => [column.key, row[index] ?? null])));
}

function createParsingError(message) {
  const error = new Error(message);
  error.statusCode = 422;
  return error;
}
