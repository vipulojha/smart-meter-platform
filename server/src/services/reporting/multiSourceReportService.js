import { getAnalyticsMetadata } from '../analytics/analyticsEngineService.js';
import { iterateSheetRows, toDateKey } from '../domains/sheetReader.js';
import {
  normalizeSourceColumns,
  requireNonEmptyString,
  resolveSourceSheet,
} from '../operations/datasetSourceService.js';

export const DEFAULT_MULTI_SOURCE_TITLE = 'Multi-Source Analytical Report';
export const MULTI_SOURCE_OVERVIEW_SECTION = 'overview';

const MAX_TITLE_LENGTH = 120;
const MIN_SOURCES = 2;
const MAX_SOURCES = 8;
const MAX_SOURCE_ROWS = 250_000;
const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;

export async function validateMultiSources({ body, userId, role } = {}) {
  const { validation } = await runMultiSourceValidation({ body, userId, role });
  return validation;
}

export async function generateMultiSourceReport({ body, userId, role } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'A JSON request body is required.');
  }

  const title = parseTitle(body.title);
  const { validation, summaries } = await runMultiSourceValidation({ body, userId, role });

  if (validation.blockers.length) {
    throw createValidationError(
      422,
      `The selected sources reported ${validation.blockers.length} blocking issue(s): ${validation.blockers
        .map((blocker) => blocker.message)
        .join(' ')}`,
      validation,
    );
  }

  const selectedSections = parseSections(body.sections, summaries);
  const selectedKeys = new Set(selectedSections.filter((section) => section !== MULTI_SOURCE_OVERVIEW_SECTION));
  const selectedSources = summaries.filter((summary) => selectedKeys.has(summary.key));
  const sources = Object.fromEntries(selectedSources.map((summary) => [summary.key, toReportSource(summary)]));

  const report = {
    title,
    status: validation.status,
    generatedAt: new Date().toISOString(),
    selectedSections,
    sections: Object.fromEntries(selectedSections.map((section) => [section, validation.sections[section]])),
    sources,
    warnings: validation.warnings,
    relationshipCheck: summarizeRelationship(summaries),
    completenessNote: 'Each dataset was checked separately and has its own summary. The report does not combine the datasets into one group.',
  };

  report.completenessNote = `${report.completenessNote} ${report.relationshipCheck.note}`;
  return {
    header: {
      appName: 'Smart Meter Platform',
      reportType: 'multi-source',
      reportTitle: title,
      generatedAt: report.generatedAt,
    },
    report,
  };
}

async function runMultiSourceValidation({ body, userId, role } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'A JSON request body is required.');
  }

  const rawSources = body.sources;
  if (!Array.isArray(rawSources) || rawSources.length < MIN_SOURCES) {
    throw createHttpError(400, `At least ${MIN_SOURCES} sources are required for a multi-source report.`);
  }
  if (rawSources.length > MAX_SOURCES) {
    throw createHttpError(400, `No more than ${MAX_SOURCES} sources can be included in one multi-source report.`);
  }

  const parsedSources = rawSources.map((raw, index) => parseSourceShape(raw, index));
  assertUniqueSources(parsedSources);

  const access = { userId, role };
  const metadataByDataset = new Map();
  for (const source of parsedSources) {
    if (!metadataByDataset.has(source.datasetId)) {
      metadataByDataset.set(source.datasetId, await getAnalyticsMetadata(source.datasetId, access));
    }
  }

  const summaries = [];
  const warnings = [];
  const blockers = [];
  for (let index = 0; index < parsedSources.length; index += 1) {
    const source = parsedSources[index];
    const metadata = metadataByDataset.get(source.datasetId);
    const sheet = resolveSourceSheet(metadata, source.worksheet);
    const columns = normalizeSourceColumns(sheet.fields || []);
    const dateField = resolveDateField(columns, source.fields?.date, sheet.sheetName, metadata.originalName);
    const period = parsePeriod(source.period, sheet.sheetName);
    const summary = await summarizeSource({
      key: `source-${index + 1}`,
      source,
      metadata,
      sheet,
      columns,
      dateField,
      period,
    });
    summaries.push(summary);
    warnings.push(...summary.warnings);
    blockers.push(...summary.blockers);
  }

  const sections = {
    [MULTI_SOURCE_OVERVIEW_SECTION]: { status: 'ready', label: 'Report scope' },
    ...Object.fromEntries(
      summaries.map((summary) => [summary.key, { status: 'ready', label: `${summary.originalName} › ${summary.worksheet}` }]),
    ),
  };
  const validation = {
    status: warnings.length ? 'ready_with_limitations' : 'ready',
    generatedAt: new Date().toISOString(),
    sourceCount: summaries.length,
    sources: summaries,
    sections,
    blockers,
    warnings,
  };

  if (body.sections !== undefined) {
    const requested = parseSections(body.sections, summaries);
    if (requested.includes('comparison')) {
      validation.blockers.push({
        code: 'multi_source_comparison_unsupported',
        message: 'A section comparing the data sources is not available yet. Remove that section to continue.',
        section: 'comparison',
      });
      throw createValidationError(
        422,
        'Explicit source comparison is not available in the multi-source report yet; remove the comparison section.',
        { ...validation, status: 'needs_attention' },
      );
    }
  }

  return { validation, summaries };
}

function parseSourceShape(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw createHttpError(400, `Source ${index + 1} must be an object.`);
  }

  const datasetId = requireNonEmptyString(raw.datasetId, `Source ${index + 1} requires a datasetId.`);
  const worksheet = requireNonEmptyString(raw.worksheet, `Source ${index + 1} requires a worksheet name.`);
  const source = { datasetId: datasetId.trim(), worksheet: worksheet.trim() };

  if (raw.fields !== undefined && raw.fields !== null) {
    if (typeof raw.fields !== 'object' || Array.isArray(raw.fields)) {
      throw createHttpError(400, `Source ${index + 1} fields must be an object.`);
    }
    const known = new Set(['date']);
    for (const key of Object.keys(raw.fields)) {
      if (!known.has(key)) {
        throw createHttpError(400, `Source ${index + 1} field "${key}" is not supported.`);
      }
    }
    if (raw.fields.date !== undefined && raw.fields.date !== null) {
      if (typeof raw.fields.date !== 'string' || !raw.fields.date.trim()) {
        throw createHttpError(400, `Source ${index + 1} date field must be a non-empty string.`);
      }
      source.fields = { date: raw.fields.date.trim() };
    }
  }

  if (raw.period !== undefined && raw.period !== null) {
    if (typeof raw.period !== 'object' || Array.isArray(raw.period)) {
      throw createHttpError(400, `Source ${index + 1} period must be an object with optional "from" and "to" dates.`);
    }
    source.period = { ...(raw.period.from !== undefined ? { from: raw.period.from } : {}), ...(raw.period.to !== undefined ? { to: raw.period.to } : {}) };
  }

  return source;
}

function assertUniqueSources(sources) {
  const seen = new Set();
  for (const source of sources) {
    const key = `${source.datasetId}::${source.worksheet}`;
    if (seen.has(key)) {
      throw createHttpError(400, 'Each dataset worksheet may be selected only once in a multi-source report.');
    }
    seen.add(key);
  }
}

function resolveDateField(columns, selectedDate, worksheet, originalName) {
  if (selectedDate !== undefined && selectedDate !== null) {
    const match = columns.find((column) => column.key === selectedDate);
    if (!match) {
      throw createHttpError(400, `Unknown date field "${selectedDate}" on worksheet "${worksheet}" of dataset "${originalName}".`);
    }
    return match.key;
  }
  return columns.find((column) => column.inferredType === 'date')?.key || null;
}

function parsePeriod(rawPeriod, worksheet) {
  if (rawPeriod === undefined || rawPeriod === null) return null;
  const period = {};
  for (const bound of ['from', 'to']) {
    const value = rawPeriod?.[bound];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string' || !DAY_FORMAT.test(value.trim())) {
      throw createHttpError(400, `Worksheet "${worksheet}" period ${bound} must be a calendar date in YYYY-MM-DD format.`);
    }
    period[bound] = value.trim();
  }
  if (period.from && period.to && period.from > period.to) {
    throw createHttpError(400, `Worksheet "${worksheet}" period start is after its end.`);
  }
  return Object.keys(period).length ? period : null;
}

async function summarizeSource({ key, source, metadata, sheet, columns, dateField, period }) {
  const warnings = [];
  const blockers = [];
  if (!dateField && period) {
    throw createHttpError(400, `Worksheet "${sheet.sheetName}" requires a date field when a date range is selected.`);
  }
  if (!dateField) {
    warnings.push({
      code: 'multi_source_date_field_missing',
      message: `The “${sheet.sheetName}” sheet has no date column selected, so its date range cannot be shown.`,
      section: key,
    });
  }

  let scannedRecords = 0;
  let reportedRecords = 0;
  let blankRecords = 0;
  let invalidDateRecords = 0;
  let firstDate = null;
  let lastDate = null;
  let truncated = false;

  for await (const row of iterateSheetRows(source.datasetId, sheet.sheetName)) {
    scannedRecords += 1;
    if (scannedRecords > MAX_SOURCE_ROWS) {
      truncated = true;
      break;
    }
    if (isBlankRow(row)) {
      blankRecords += 1;
      continue;
    }
    if (dateField && period && !rowInPeriod(row[dateField], period)) {
      if (row[dateField] !== null && row[dateField] !== undefined && String(row[dateField]).trim() !== '') {
        const day = toDateKey(row[dateField]);
        if (!day) invalidDateRecords += 1;
      }
      continue;
    }
    reportedRecords += 1;
    if (dateField) {
      const day = toDateKey(row[dateField]);
      if (!day) {
        invalidDateRecords += 1;
      } else {
        if (!firstDate || day < firstDate) firstDate = day;
        if (!lastDate || day > lastDate) lastDate = day;
      }
    }
  }

  if (truncated) {
    const validation = {
      status: 'needs_attention',
      generatedAt: new Date().toISOString(),
      sourceCount: 0,
      sources: [],
      sections: {},
      blockers: [
        {
          code: 'multi_source_row_limit_reached',
          message: `The “${sheet.sheetName}” sheet has more than ${MAX_SOURCE_ROWS.toLocaleString('en-US')} rows. The report was not created from partial data.`,
          section: key,
        },
      ],
      warnings,
    };
    throw createValidationError(
      422,
      `Worksheet "${sheet.sheetName}" exceeds the supported row-processing limit; reduce the source size and try again.`,
      validation,
    );
  }

  if (dateField && invalidDateRecords > 0) {
    warnings.push({
      code: 'multi_source_invalid_dates',
      message: `${invalidDateRecords} rows on the “${sheet.sheetName}” sheet have a missing or unreadable date.`,
      section: key,
    });
  }

  return {
    key,
    datasetId: source.datasetId,
    worksheet: sheet.sheetName,
    originalName: metadata.originalName,
    selectedFields: { date: dateField },
    columns,
    appliedDateRange: period,
    scannedRecords,
    reportedRecords,
    blankRecords,
    invalidDateRecords,
    dateRange: firstDate ? { from: firstDate, to: lastDate } : null,
    warnings,
    blockers,
  };
}

function normalizeRelationshipType(type) {
  const value = String(type || '').toLowerCase();
  if (['number', 'numeric', 'integer', 'decimal'].includes(value)) return 'number';
  if (['date', 'datetime', 'timestamp'].includes(value)) return 'date';
  if (['boolean', 'bool'].includes(value)) return 'boolean';
  if (['text', 'string'].includes(value)) return 'text';
  return value || 'other';
}

function summarizeRelationship(summaries) {
  if (!Array.isArray(summaries) || summaries.length < 2) {
    return null;
  }

  const maps = summaries.map((summary) => new Map((summary.columns || []).map((column) => [
    String(column.key || column.label || '').toLowerCase(),
    { label: column.label || column.key, type: normalizeRelationshipType(column.inferredType) },
  ])));

  const sharedKeys = [...maps[0].keys()].filter((key) => maps.every((map) => map.has(key)));
  const compatibleKeys = sharedKeys.filter((key) => {
    const types = maps.map((map) => map.get(key).type);
    return types.every((type) => type === types[0]);
  });
  const incompatibleKeys = sharedKeys.filter((key) => !compatibleKeys.includes(key));

  const note = compatibleKeys.length
    ? `Relationship check: ${compatibleKeys.length} identically named compatible column${compatibleKeys.length === 1 ? '' : 's'} shared across sources${incompatibleKeys.length ? `; ${incompatibleKeys.length} shared column${incompatibleKeys.length === 1 ? '' : 's'} with incompatible types` : ''}. Similar names are not treated as proof of a record-level relationship, and no join or append was applied.`
    : `Relationship check: no identically named compatible columns shared across sources${incompatibleKeys.length ? `; ${incompatibleKeys.length} shared name${incompatibleKeys.length === 1 ? '' : 's'} had incompatible types` : ''}. Similar names were not used to infer a join or append.`;

  return {
    method: 'name_and_inferred_type_overlap',
    sharedColumns: sharedKeys,
    compatibleColumns: compatibleKeys,
    incompatibleTypeColumns: incompatibleKeys,
    automaticJoinApplied: false,
    automaticAppendApplied: false,
    note,
  };
}

function rowInPeriod(value, period) {
  const day = toDateKey(value);
  if (!day) return false;
  if (period.from && day < period.from) return false;
  if (period.to && day > period.to) return false;
  return true;
}

function isBlankRow(row) {
  if (!row || typeof row !== 'object') return true;
  return Object.values(row).every((value) => value === null || value === undefined || String(value).trim() === '');
}

function toReportSource(summary) {
  const rest = { ...summary };
  delete rest.warnings;
  delete rest.blockers;
  return rest;
}

export function parseTitle(rawTitle) {
  if (rawTitle === undefined || rawTitle === null || rawTitle === '') {
    return DEFAULT_MULTI_SOURCE_TITLE;
  }
  if (typeof rawTitle !== 'string') {
    throw createHttpError(400, 'Report title must be a string.');
  }
  const title = rawTitle.trim();
  if (!title) return DEFAULT_MULTI_SOURCE_TITLE;
  if (title.length > MAX_TITLE_LENGTH) {
    throw createHttpError(400, `Report title must be at most ${MAX_TITLE_LENGTH} characters.`);
  }
  return title;
}

export function parseSections(rawSections, summaries) {
  const available = new Set([MULTI_SOURCE_OVERVIEW_SECTION, ...summaries.map((summary) => summary.key), 'comparison']);
  if (rawSections === undefined || rawSections === null) {
    return [MULTI_SOURCE_OVERVIEW_SECTION, ...summaries.map((summary) => summary.key)];
  }
  if (!Array.isArray(rawSections) || !rawSections.length) {
    throw createHttpError(400, 'At least one report section must be selected.');
  }
  const unique = [];
  for (const section of rawSections) {
    if (typeof section !== 'string' || !available.has(section)) {
      throw createHttpError(400, `Unknown report section "${String(section)}".`);
    }
    if (!unique.includes(section)) unique.push(section);
  }
  return unique;
}

function createValidationError(statusCode, message, validation) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = 'MULTI_SOURCE_REPORT_NOT_GENERATABLE';
  error.validation = validation;
  return error;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
