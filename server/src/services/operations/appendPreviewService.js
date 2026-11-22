import { createHash } from 'node:crypto';
import { iterateSheetRows } from '../domains/sheetReader.js';
import {
  findSourceColumn,
  loadSourceContext,
  parseSourceIdentity,
  requireNonEmptyString,
} from './datasetSourceService.js';

/**
 * Generic, read-only append (stack-rows) preview.
 *
 * Records from each selected source keep their source order and the reader's
 * deterministic row order. Explicit column mappings build one shared output
 * schema; unmapped source columns stay out unless mapped. Missing output
 * values are genuine missing values (null), never zero, "" or "null".
 * Duplicates are preserved. Nothing is written, combined or persisted here.
 *
 * Appending is not joining: no record is matched, merged, deduplicated or
 * reconciled by this operation.
 */

const MAX_SOURCE_ROWS = 250_000;
const MIN_SOURCES = 2;
const MAX_SOURCES = 8;
const SAMPLE_LIMIT = 20;
const MAX_COLUMN_NAME_LENGTH = 120;
const DEFAULT_PROVENANCE_COLUMN = 'Source';

export async function previewAppend({ body, userId, role, maxSourceRows = MAX_SOURCE_ROWS } = {}) {
  const plan = await resolveAppendPlan({ body, userId, role, maxSourceRows });
  return buildPreview({ ...plan, maxSourceRows });
}

export async function resolveAppendPlan({ body, userId, role, maxSourceRows = MAX_SOURCE_ROWS } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'A JSON request body is required.');
  }

  const rawSources = body.sources;
  if (!Array.isArray(rawSources) || rawSources.length < MIN_SOURCES) {
    throw createHttpError(400, `At least ${MIN_SOURCES} sources are required for an append preview.`);
  }
  if (rawSources.length > MAX_SOURCES) {
    throw createHttpError(400, `No more than ${MAX_SOURCES} sources can be appended in one preview.`);
  }

  const identities = rawSources.map((raw, index) => parseSourceIdentity(raw, `Source ${index + 1}`));
  const mappings = parseColumnMappings(body.columnMappings);
  const conversions = parseTypeConversions(body.typeConversions);
  const cleaning = parseCleaning(body.cleaning);
  const provenance = parseProvenance(body.provenance);
  const confirmUncertain = body.confirmUncertainMappings === true;
  if (body.confirmUncertainMappings !== undefined && body.confirmUncertainMappings !== null && typeof body.confirmUncertainMappings !== 'boolean') {
    throw createHttpError(400, 'confirmUncertainMappings must be a boolean.');
  }

  const access = { userId, role };
  const metadataCache = new Map();
  const contexts = [];
  for (let index = 0; index < identities.length; index += 1) {
    contexts.push(await loadSourceContext({
      datasetId: identities[index].datasetId,
      worksheet: identities[index].worksheet,
      access,
      metadataCache,
    }));
  }

  const sources = contexts.map((context, index) => ({
    sourceIndex: index,
    datasetId: identities[index].datasetId,
    worksheet: context.sheet.sheetName,
    originalName: context.metadata.originalName,
    columns: context.columns,
    datasetVersion: context.upload.version ?? null,
    sheetParserVersion: context.sheetRecord?.parserVersion || null,
    sheetRowCount: context.sheetRecord?.rowCount ?? null,
  }));

  const blockers = [];
  const warnings = [];
  const schema = buildOutputSchema({ sources, mappings, provenance, blockers, warnings, confirmUncertain });

  const scans = [];
  for (const source of sources) {
    scans.push(await scanSource({ source, schema, maxSourceRows, excludeBlankRecords: cleaning.excludeBlankRecords }));
  }

  resolveOutputTypes({ schema, scans, conversions, blockers, warnings });

  return { sources, schema, scans, conversions, cleaning, provenance, blockers, warnings };
}

function parseColumnMappings(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw createHttpError(400, 'columnMappings must be a non-empty array of explicit source-to-output column mappings.');
  }
  return raw.map((entry, position) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw createHttpError(400, `columnMappings[${position}] must be an object.`);
    }
    if (!Number.isInteger(entry.sourceIndex)) {
      throw createHttpError(400, `columnMappings[${position}].sourceIndex must be an integer source position.`);
    }
    const sourceColumn = requireNonEmptyString(entry.sourceColumn, `columnMappings[${position}].sourceColumn must be a non-empty string.`);
    const outputColumn = requireNonEmptyString(entry.outputColumn, `columnMappings[${position}].outputColumn must be a non-empty string.`);
    const name = outputColumn.trim();
    if (name.length > MAX_COLUMN_NAME_LENGTH) {
      throw createHttpError(400, `columnMappings[${position}].outputColumn must be at most ${MAX_COLUMN_NAME_LENGTH} characters.`);
    }
    if (hasControlCharacter(name)) {
      throw createHttpError(400, `columnMappings[${position}].outputColumn contains control characters and cannot be represented safely.`);
    }
    return { sourceIndex: entry.sourceIndex, sourceColumn: sourceColumn.trim(), outputColumn: name };
  });
}

function hasControlCharacter(text) {
  for (const character of text) {
    const code = character.codePointAt(0);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function parseTypeConversions(raw) {
  if (raw === undefined || raw === null) {
    return { numbersToText: false };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw createHttpError(400, 'typeConversions must be an object with an optional "numbersToText" boolean.');
  }
  if (raw.numbersToText !== undefined && typeof raw.numbersToText !== 'boolean') {
    throw createHttpError(400, 'typeConversions.numbersToText must be a boolean.');
  }
  return { numbersToText: raw.numbersToText === true };
}

function parseCleaning(raw) {
  if (raw === undefined || raw === null) {
    return { excludeBlankRecords: true };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw createHttpError(400, 'cleaning must be an object with an optional "excludeBlankRecords" boolean.');
  }
  if (raw.excludeBlankRecords !== undefined && typeof raw.excludeBlankRecords !== 'boolean') {
    throw createHttpError(400, 'cleaning.excludeBlankRecords must be a boolean.');
  }
  return { excludeBlankRecords: raw.excludeBlankRecords !== false };
}

function parseProvenance(raw) {
  if (raw === undefined || raw === null) {
    return { include: false, columnName: null };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw createHttpError(400, 'provenance must be an object with optional "include" and "columnName".');
  }
  const include = raw.include === true;
  if (raw.include !== undefined && typeof raw.include !== 'boolean') {
    throw createHttpError(400, 'provenance.include must be a boolean.');
  }
  let columnName = DEFAULT_PROVENANCE_COLUMN;
  if (raw.columnName !== undefined && raw.columnName !== null) {
    columnName = requireNonEmptyString(raw.columnName, 'provenance.columnName must be a non-empty string.');
    columnName = columnName.trim();
  }
  return { include, columnName: include ? columnName : null };
}

function buildOutputSchema({ sources, mappings, provenance, blockers, warnings, confirmUncertain }) {
  for (const mapping of mappings) {
    if (mapping.sourceIndex < 0 || mapping.sourceIndex >= sources.length) {
      throw createHttpError(400, `columnMappings references unknown sourceIndex ${mapping.sourceIndex}.`);
    }
  }

  const seenSourceColumn = new Set();
  for (const mapping of mappings) {
    const key = `${mapping.sourceIndex}::${mapping.sourceColumn}`;
    if (seenSourceColumn.has(key)) {
      blockers.push({
        code: 'append_ambiguous_source_mapping',
        message: `Source ${mapping.sourceIndex + 1} column "${mapping.sourceColumn}" is mapped more than once; one source column feeds exactly one output column.`,
        sourceIndex: mapping.sourceIndex,
        sourceColumn: mapping.sourceColumn,
        resolvableByUser: true,
      });
    }
    seenSourceColumn.add(key);
  }

  const byOutput = new Map();
  for (const mapping of mappings) {
    if (!byOutput.has(mapping.outputColumn)) {
      byOutput.set(mapping.outputColumn, []);
    }
    byOutput.get(mapping.outputColumn).push(mapping);
  }

  const columns = [];
  for (const [outputColumn, contributors] of byOutput) {
    const perSource = new Map();
    for (const mapping of contributors) {
      if (perSource.has(mapping.sourceIndex)) {
        blockers.push({
          code: 'append_output_collision',
          message: `Two columns from source ${mapping.sourceIndex + 1} map to output column "${outputColumn}"; values would overwrite each other.`,
          sourceIndex: mapping.sourceIndex,
          outputColumn,
          resolvableByUser: true,
        });
      }
      perSource.set(mapping.sourceIndex, mapping.sourceColumn);
    }
    if (provenance.include && outputColumn === provenance.columnName) {
      blockers.push({
        code: 'append_provenance_collision',
        message: `Output column "${outputColumn}" collides with the provenance column; rename one of them.`,
        outputColumn,
        resolvableByUser: true,
      });
    }
    columns.push({ name: outputColumn, contributors, outputType: null, conversion: null });
  }

  const resolvedColumns = [];
  for (const column of columns) {
    const types = new Set();
    for (const mapping of column.contributors) {
      const source = sources[mapping.sourceIndex];
      const field = findSourceColumn(source.columns, mapping.sourceColumn, {
        label: `source ${mapping.sourceIndex + 1} worksheet "${source.worksheet}"`,
        role: 'append',
      });
      if (field.inferredType) {
        types.add(field.inferredType);
      }
    }
    if (types.size > 1 && !confirmUncertain) {
      blockers.push({
        code: 'append_uncertain_mapping_unconfirmed',
        message: `Output column "${column.name}" merges columns with different inferred types (${[...types].join(', ')}). Confirm the mapping explicitly to proceed.`,
        outputColumn: column.name,
        inferredTypes: [...types],
        resolvableByUser: true,
      });
    } else if (types.size > 1) {
      warnings.push({
        code: 'append_uncertain_mapping_confirmed',
        message: `Output column "${column.name}" merges columns with different inferred types (${[...types].join(', ')}); values were checked row by row instead of trusting the headers.`,
        outputColumn: column.name,
        inferredTypes: [...types],
      });
    }
    resolvedColumns.push(column);
  }

  return { columns: resolvedColumns, dateRepresentation: 'iso-8601' };
}

async function scanSource({ source, schema, maxSourceRows, excludeBlankRecords }) {
  validateMappedColumns(source, schema);
  const valueKinds = new Map();
  for (const column of schema.columns) {
    valueKinds.set(column.name, new Set());
  }
  let unrepresentableValues = 0;

  let inputRecords = 0;
  let blankRecords = 0;
  for await (const row of iterateSheetRows(source.datasetId, source.worksheet)) {
    inputRecords += 1;
    if (inputRecords > maxSourceRows) {
      throw createHttpError(
        422,
        `Source ${source.sourceIndex + 1} worksheet "${source.worksheet}" exceeds the ${maxSourceRows.toLocaleString('en-US')} row preview limit; ` +
          'the preview was not computed from partial data. Reduce the source size and try again.',
      );
    }
    if (isBlankRow(row)) {
      blankRecords += 1;
      continue;
    }
    for (const column of schema.columns) {
      const mapping = column.contributors.find((entry) => entry.sourceIndex === source.sourceIndex);
      if (!mapping) continue;
      const kind = classifyAppendValue(row?.[mapping.sourceColumn]);
      if (kind === 'unrepresentable') {
        unrepresentableValues += 1;
        continue;
      }
      if (kind !== 'missing') {
        valueKinds.get(column.name).add(kind);
      }
    }
  }

  const excluded = excludeBlankRecords ? blankRecords : 0;
  return {
    inputRecords,
    blankRecords,
    excludedBlankRecords: excluded,
    retainedRecords: inputRecords - excluded,
    valueKinds,
    unrepresentableValues,
  };
}

function validateMappedColumns(source, schema) {
  for (const column of schema.columns) {
    for (const mapping of column.contributors) {
      if (mapping.sourceIndex !== source.sourceIndex) continue;
      findSourceColumn(source.columns, mapping.sourceColumn, {
        label: `source ${mapping.sourceIndex + 1} worksheet "${source.worksheet}"`,
        role: 'append',
      });
    }
  }
}

function isBlankRow(row) {
  if (!row || typeof row !== 'object') return true;
  return Object.values(row).every((value) => value === null || value === undefined || String(value).trim() === '');
}

function classifyAppendValue(value) {
  if (value === null || value === undefined) return 'missing';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'unrepresentable';
    return Number.isInteger(value) ? 'integer' : 'number';
  }
  if (typeof value === 'boolean') return 'boolean';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'unrepresentable' : 'date';
  if (typeof value === 'string') return 'string';
  return 'unrepresentable';
}

function resolveOutputTypes({ schema, scans, conversions, blockers, warnings }) {
  for (const column of schema.columns) {
    const kinds = new Set();
    for (const scan of scans) {
      for (const kind of scan.valueKinds.get(column.name) || []) {
        kinds.add(kind);
      }
    }
    const unrepresentable = scans.reduce((sum, scan) => sum + scan.unrepresentableValues, 0);
    if (unrepresentable > 0) {
      blockers.push({
        code: 'append_unrepresentable_values',
        message: `Output column "${column.name}" contains ${unrepresentable} value(s) that cannot be represented safely (non-finite numbers, invalid dates or non-scalar values).`,
        outputColumn: column.name,
        affectedValues: unrepresentable,
        resolvableByUser: true,
      });
      continue;
    }
    if (kinds.size === 0) {
      column.outputType = 'unknown';
      warnings.push({
        code: 'append_empty_output_column',
        message: `Output column "${column.name}" has no values in any source; it will contain only missing values.`,
        outputColumn: column.name,
      });
      continue;
    }
    if (kinds.size === 1) {
      const [kind] = kinds;
      column.outputType = kind === 'string' ? 'text' : kind;
      continue;
    }
    if (kinds.has('integer') && kinds.has('number') && kinds.size === 2) {
      column.outputType = 'number';
      continue;
    }
    if (kinds.has('string') && (kinds.has('integer') || kinds.has('number')) && kinds.size <= 2 && conversions.numbersToText) {
      column.outputType = 'text';
      column.conversion = 'numbers_to_text';
      warnings.push({
        code: 'append_numbers_converted_to_text',
        message: `Output column "${column.name}" mixes text and numeric values; numbers were converted to their canonical text form under the explicitly selected conversion.`,
        outputColumn: column.name,
      });
      continue;
    }
    column.outputType = null;
    blockers.push({
      code: 'append_type_conflict_unresolved',
      message: `Output column "${column.name}" mixes incompatible value kinds (${[...kinds].join(', ')}). Select a supported conversion or remap the columns.`,
      outputColumn: column.name,
      valueKinds: [...kinds],
      resolvableByUser: true,
    });
  }
}

async function buildPreview({ sources, scans, schema, conversions, cleaning, provenance, blockers, warnings, maxSourceRows }) {
  const blocked = blockers.length > 0;
  const sourceSummaries = sources.map((source, index) => ({
    sourceIndex: index,
    datasetId: source.datasetId,
    worksheet: source.worksheet,
    displayName: `${source.originalName} › ${source.worksheet}`,
    inputRecords: scans[index].inputRecords,
    blankRecordsExcluded: scans[index].excludedBlankRecords,
    retainedRecords: scans[index].retainedRecords,
    columns: source.columns,
  }));

  const totalInputRecords = scans.reduce((sum, scan) => sum + scan.inputRecords, 0);
  const totalBlankRecordsExcluded = scans.reduce((sum, scan) => sum + scan.excludedBlankRecords, 0);
  const proposedOutputRecords = blocked ? null : scans.reduce((sum, scan) => sum + scan.retainedRecords, 0);

  return {
    status: blocked ? 'blocked' : warnings.length ? 'needs_attention' : 'ready',
    generatedAt: new Date().toISOString(),
    sources: sourceSummaries,
    outputSchema: {
      columns: schema.columns.map((column) => ({
        name: column.name,
        outputType: column.outputType,
        contributors: column.contributors.map((mapping) => ({
          sourceIndex: mapping.sourceIndex,
          sourceColumn: mapping.sourceColumn,
        })),
        missingBehavior: 'missing',
        conversion: column.conversion,
      })),
      provenance: provenance.include
        ? { columnName: provenance.columnName, position: 'last', generated: true }
        : null,
      dateRepresentation: schema.dateRepresentation,
    },
    suggestedMappings: suggestMappings(sources),
    statistics: {
      totalInputRecords,
      retainedRecordsBySource: scans.map((scan) => scan.retainedRecords),
      totalBlankRecordsExcluded,
      proposedOutputRecords,
      typeConflictValues: scans.reduce((sum, scan) => sum + scan.unrepresentableValues, 0),
      mappingConflicts: blockers.filter((blocker) => blocker.code !== 'append_type_conflict_unresolved' && blocker.code !== 'append_unrepresentable_values').length,
    },
    samples: blocked
      ? { complete: false, count: 0, rows: [] }
      : await collectSamples({ sources, schema, provenance, cleaning, maxSourceRows }),
    configuration: {
      typeConversions: conversions,
      cleaning,
      provenance,
    },
    validationFingerprint: buildFingerprint({ sources, schema, conversions, cleaning, provenance }),
    blockers,
    warnings,
  };
}

function suggestMappings(sources) {
  const byKey = new Map();
  sources.forEach((source, sourceIndex) => {
    for (const column of source.columns) {
      if (!byKey.has(column.key)) {
        byKey.set(column.key, []);
      }
      byKey.get(column.key).push({ sourceIndex, sourceColumn: column.key, inferredType: column.inferredType || null });
    }
  });
  return [...byKey.entries()]
    .filter(([, entries]) => entries.length > 1)
    .map(([key, entries]) => ({ outputColumn: key, contributors: entries, basis: 'exact_column_name_match' }));
}

async function collectSamples({ sources, schema, provenance, cleaning, maxSourceRows }) {
  const rows = [];
  for await (const row of iterateAppendRows({ sources, schema, provenance, cleaning, maxSourceRows })) {
    if (rows.length >= SAMPLE_LIMIT) break;
    rows.push(row);
  }
  return { complete: false, count: rows.length, rows };
}

export async function* iterateAppendRows({ sources, schema, provenance, cleaning, maxSourceRows = MAX_SOURCE_ROWS }) {
  for (const source of sources) {
    let seen = 0;
    for await (const row of iterateSheetRows(source.datasetId, source.worksheet)) {
      seen += 1;
      if (seen > maxSourceRows) {
        throw createHttpError(422, `Source ${source.sourceIndex + 1} exceeds the supported preview limit.`);
      }
      if (isBlankRow(row) && cleaning.excludeBlankRecords) continue;
      yield toSampleRow(row, source, schema, provenance);
    }
  }
}

function toSampleRow(row, source, schema, provenance) {
  const output = {};
  for (const column of schema.columns) {
    const mapping = column.contributors.find((entry) => entry.sourceIndex === source.sourceIndex);
    if (!mapping) {
      output[column.name] = null;
      continue;
    }
    output[column.name] = toSampleValue(row?.[mapping.sourceColumn], column.conversion);
  }
  if (provenance.include) {
    output[provenance.columnName] = `${source.originalName} › ${source.worksheet}`;
  }
  return output;
}

function toSampleValue(value, conversion) {
  if (value === null || value === undefined) return null;
  if (conversion === 'numbers_to_text' && typeof value === 'number') {
    return String(value === 0 ? 0 : value);
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
    return Number.isFinite(value) || typeof value !== 'number' ? value : null;
  }
  return null;
}

export function buildFingerprint({ sources, schema, conversions, cleaning, provenance }) {
  const canonical = {
    sources: sources.map((source) => ({
      datasetId: source.datasetId,
      worksheet: source.worksheet,
      datasetVersion: source.datasetVersion,
      sheetParserVersion: source.sheetParserVersion,
      sheetRowCount: source.sheetRowCount,
    })),
    columnMappings: schema.columns.flatMap((column) => column.contributors.map((mapping) => ({
      sourceIndex: mapping.sourceIndex,
      sourceColumn: mapping.sourceColumn,
      outputColumn: column.name,
    }))),
    typeConversions: conversions,
    cleaning,
    provenance,
  };
  return `sha256:${createHash('sha256').update(JSON.stringify(canonical)).digest('hex')}`;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
