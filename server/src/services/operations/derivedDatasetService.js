import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Dataset from '../../models/Dataset.js';
import { assertCanAccessDataset } from '../datasets/datasetAccessService.js';
import { iterateSheetRows } from '../domains/sheetReader.js';
import { loadSourceContext, requireNonEmptyString, findSourceColumn, normalizeDatasetId } from './datasetSourceService.js';
import { classifyMatchKey, parseMatchRequest, previewMatch } from './matchPreviewService.js';
import { buildFingerprint as buildAppendFingerprint, iterateAppendRows, resolveAppendPlan } from './appendPreviewService.js';
import { countCsvRecords, writeCsvRows } from './csvWriter.js';
import { createAuditLog } from '../audit/auditLogService.js';
import { createNotification } from '../notifications/notificationService.js';
import { logger } from '../../utils/logger.js';
import { getDerivedDatasetDirectory as getConfiguredDerivedDatasetDirectory } from '../../config/storagePaths.js';

/**
 * Persistent derived datasets.
 *
 * A derived dataset is an ordinary Dataset whose storage file the server
 * generated (single UTF-8 CSV) plus lineage metadata in `origin`. Creation
 * always revalidates sources, configuration and fingerprints server-side;
 * client counts and schemas are never trusted. Files are written to a
 * temporary name and atomically renamed before the Dataset record is
 * created; any failure removes the file so no partial dataset is visible.
 */

const MAX_SOURCE_ROWS = 250_000;
const MAX_OUTPUT_ROWS = 250_000;
const MAX_DISPLAY_NAME_LENGTH = 120;
const SAMPLE_LIMIT = 20;
const SUPPORTED_GRAINS = new Set(['one_row_per_match', 'one_row_per_primary']);
const SUPPORTED_RETENTIONS = new Set(['retain_all', 'matched_only']);
const SUPPORTED_AGGREGATIONS = new Set(['count', 'first', 'last', 'min', 'max', 'sum', 'average']);

export function getDerivedDatasetDirectory() {
  return getConfiguredDerivedDatasetDirectory();
}

export async function createDerivedDataset({ body, userId, role, maxSourceRows = MAX_SOURCE_ROWS, maxOutputRows = MAX_OUTPUT_ROWS } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'A JSON request body is required.');
  }
  const displayName = parseDisplayName(body.displayName);
  await assertOwnsDerivedSources(body, userId);
  if (body.operation === 'match_combine') {
    return createFromMatch({ body, userId, role, displayName, maxSourceRows, maxOutputRows });
  }
  if (body.operation === 'append') {
    return createFromAppend({ body, userId, role, displayName, maxSourceRows, maxOutputRows });
  }
  throw createHttpError(400, 'operation must be "match_combine" or "append".');
}

/**
 * A derived dataset is a persistent copy owned by its creator, so a read-only
 * grant must not be usable to copy someone else's data out of their control.
 * This early check gives a grantee the non-disclosing 404 before any work;
 * writeAndPublish re-checks the ids the operation actually read.
 * Missing or non-string ids are left to the operation's own validation messages.
 */
async function assertOwnsDerivedSources(body, userId) {
  const ids = [body.match?.left?.datasetId, body.match?.right?.datasetId,
    ...(Array.isArray(body.append?.sources) ? body.append.sources.map((source) => source?.datasetId) : [])];
  for (const raw of ids) {
    // Same normalization as parseSourceIdentity, so a padded id cannot skip this owner check.
    const id = normalizeDatasetId(raw);
    if (typeof id === 'string' && id) {
      await assertCanAccessDataset(id, { userId }, { requireOwner: true });
    }
  }
}

async function assertOwnsAll(datasetIds, userId) {
  for (const id of datasetIds) {
    await assertCanAccessDataset(String(id), { userId }, { requireOwner: true });
  }
}

function parseDisplayName(raw) {
  const name = requireNonEmptyString(raw, 'displayName is required.');
  const trimmed = name.trim();
  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    throw createHttpError(400, `displayName must be at most ${MAX_DISPLAY_NAME_LENGTH} characters.`);
  }
  return trimmed;
}

function sanitizeOriginalName(displayName) {
  const base = displayName.replace(/[\\/]/g, '-').replace(/[^\P{C}\s]/gu, '').trim();
  const safe = base || 'derived-dataset';
  return `${safe.slice(0, MAX_DISPLAY_NAME_LENGTH)}.csv`;
}

function requireFingerprint(body) {
  const fingerprint = requireNonEmptyString(body.previewFingerprint, 'previewFingerprint is required.');
  return fingerprint.trim();
}

// ---------------------------------------------------------------------------
// Match-and-combine creation
// ---------------------------------------------------------------------------

async function createFromMatch({ body, userId, role, displayName, maxSourceRows, maxOutputRows }) {
  const config = body.match;
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw createHttpError(400, 'match configuration is required.');
  }
  const { leftRef, rightRef, normalization } = parseMatchRequest(config);
  const grain = config.grain;
  if (!SUPPORTED_GRAINS.has(grain)) {
    throw createHttpError(400, 'match.grain must be "one_row_per_match" or "one_row_per_primary".');
  }
  const retention = config.retention === undefined || config.retention === null ? 'retain_all' : config.retention;
  if (!SUPPORTED_RETENTIONS.has(retention)) {
    throw createHttpError(400, 'match.retention must be "retain_all" or "matched_only".');
  }
  if (config.missingAggregates !== 'missing') {
    throw createHttpError(400, 'match.missingAggregates must be "missing": aggregate outputs stay missing when no secondary observation exists.');
  }
  const aggregations = parseAggregations(config.aggregations, grain);

  const access = { userId, role };
  const preview = await previewMatch({ body: { left: config.left, right: config.right, normalization: config.normalization }, userId, role, maxSourceRows });
  if (preview.status === 'blocked') {
    const error = new Error(`The matching configuration is blocked: ${preview.blockers.map((blocker) => blocker.message).join(' ')}`);
    error.statusCode = 422;
    error.code = 'DERIVED_MATCH_BLOCKED';
    error.validation = preview;
    throw error;
  }
  const fingerprint = requireFingerprint(body);
  if (fingerprint !== preview.validationFingerprint) {
    const error = new Error('The preview is stale: sources or configuration changed since the preview. Generate a new preview and try again.');
    error.statusCode = 409;
    error.code = 'DERIVED_STALE_PREVIEW';
    throw error;
  }

  const metadataCache = new Map();
  const [leftContext, rightContext] = await Promise.all([
    loadSourceContext({ datasetId: leftRef.datasetId, worksheet: leftRef.worksheet, access, metadataCache }),
    loadSourceContext({ datasetId: rightRef.datasetId, worksheet: rightRef.worksheet, access, metadataCache }),
  ]);
  const leftColumn = findSourceColumn(leftContext.columns, leftRef.matchColumn, { label: 'left worksheet', role: 'matching' });
  const rightColumn = findSourceColumn(rightContext.columns, rightRef.matchColumn, { label: 'right worksheet', role: 'matching' });

  const leftRows = await collectKeyedRows({ datasetId: leftRef.datasetId, sheetName: leftContext.sheet.sheetName, matchColumn: leftColumn.key, normalization, maxSourceRows, label: 'Left source' });
  const rightIndex = await indexRowsByKey({ datasetId: rightRef.datasetId, sheetName: rightContext.sheet.sheetName, matchColumn: rightColumn.key, normalization, maxSourceRows, label: 'Right source' });

  const plan = buildCombinePlan({ leftRows, rightIndex, grain, retention, aggregations, leftContext, rightContext, rightColumn });
  if (plan.estimate > maxOutputRows) {
    throw createHttpError(422, `The combined output would contain ${plan.estimate} records, exceeding the ${maxOutputRows.toLocaleString('en-US')} record limit. Narrow the sources or configuration and try again.`);
  }

  const columns = plan.columns.map((column) => column.name);
  const counts = { inputRecords: leftRows.total + rightIndex.total, excludedRecords: 0, unmatchedRecords: plan.unmatchedSecondary, outputRecords: plan.estimate };
  const dataset = await writeAndPublish({
    userId,
    displayName,
    columns,
    rowIterator: plan.rows(),
    expectedRecords: plan.estimate,
    origin: {
      kind: 'derived',
      operation: 'match_combine',
      createdAt: new Date(),
      sources: [
        { datasetId: leftContext.upload._id, worksheet: leftContext.sheet.sheetName, originalName: leftContext.metadata.originalName },
        { datasetId: rightContext.upload._id, worksheet: rightContext.sheet.sheetName, originalName: rightContext.metadata.originalName },
      ],
      matchConfig: {
        leftColumn: leftColumn.key,
        rightColumn: rightColumn.key,
        normalization,
        grain,
        retention,
        aggregations,
        missingAggregates: 'missing',
      },
      counts,
      validationFingerprint: fingerprint,
      orderingPolicy: 'Primary-source reader order; within a primary key, secondary observations follow secondary reader order.',
    },
  });

  return {
    datasetId: dataset._id.toString(),
    originalName: dataset.originalName,
    displayName,
    operation: 'match_combine',
    recordCount: counts.outputRecords,
    outputColumns: columns,
    sources: preview.left && preview.right ? [
      { datasetId: preview.left.datasetId, worksheet: preview.left.worksheet, originalName: preview.left.originalName },
      { datasetId: preview.right.datasetId, worksheet: preview.right.worksheet, originalName: preview.right.originalName },
    ] : [],
    unmatchedSecondaryRecords: plan.unmatchedSecondary,
    unmatchedSecondarySample: plan.unmatchedSecondarySample,
    lineage: { operation: 'match_combine', fingerprint, counts },
  };
}

function parseAggregations(raw, grain) {
  if (grain === 'one_row_per_match') {
    if (raw !== undefined && raw !== null && (!Array.isArray(raw) || raw.length > 0)) {
      throw createHttpError(400, 'match.aggregations are only supported with the "one_row_per_primary" grain.');
    }
    return [];
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    throw createHttpError(400, 'match.aggregations must be a non-empty array with the "one_row_per_primary" grain.');
  }
  const seen = new Set();
  return raw.map((entry, position) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw createHttpError(400, `match.aggregations[${position}] must be an object.`);
    }
    const outputColumn = requireNonEmptyString(entry.outputColumn, `match.aggregations[${position}].outputColumn is required.`);
    const sourceColumn = requireNonEmptyString(entry.sourceColumn, `match.aggregations[${position}].sourceColumn (secondary) is required.`);
    if (!SUPPORTED_AGGREGATIONS.has(entry.operation)) {
      throw createHttpError(400, `match.aggregations[${position}].operation must be one of ${[...SUPPORTED_AGGREGATIONS].join(', ')}.`);
    }
    if (seen.has(outputColumn.trim())) {
      throw createHttpError(400, `match.aggregations[${position}].outputColumn "${outputColumn.trim()}" is duplicated.`);
    }
    seen.add(outputColumn.trim());
    return { outputColumn: outputColumn.trim(), sourceColumn: sourceColumn.trim(), operation: entry.operation };
  });
}

async function collectKeyedRows({ datasetId, sheetName, matchColumn, normalization, maxSourceRows, label }) {
  const rows = [];
  let total = 0;
  for await (const row of iterateSheetRows(datasetId, sheetName)) {
    total += 1;
    if (total > maxSourceRows) {
      throw createHttpError(422, `${label} exceeds the supported row limit; creation was aborted before writing any output.`);
    }
    const classified = classifyMatchKey(row?.[matchColumn], normalization);
    rows.push({ row, key: classified.state === 'ok' ? classified.normalized : null });
  }
  return { rows, total };
}

async function indexRowsByKey({ datasetId, sheetName, matchColumn, normalization, maxSourceRows, label }) {
  const { rows, total } = await collectKeyedRows({ datasetId, sheetName, matchColumn, normalization, maxSourceRows, label });
  const index = new Map();
  for (const entry of rows) {
    if (!entry.key) continue;
    if (!index.has(entry.key)) index.set(entry.key, []);
    index.get(entry.key).push(entry.row);
  }
  return { index, total };
}

function buildCombinePlan({ leftRows, rightIndex, grain, retention, aggregations, leftContext, rightContext, rightColumn }) {
  const leftFields = leftContext.columns;
  const rightFields = rightContext.columns.filter((field) => field.key !== rightColumn.key);
  const leftNames = new Set(leftFields.map((field) => field.label || field.key));

  for (const aggregation of aggregations) {
    if (leftNames.has(aggregation.outputColumn)) {
      const error = new Error(`Aggregation output column "${aggregation.outputColumn}" collides with a primary column; rename it.`);
      error.statusCode = 422;
      error.code = 'DERIVED_COLUMN_COLLISION';
      throw error;
    }
    if (!rightContext.columns.some((field) => field.key === aggregation.sourceColumn)) {
      const error = new Error(`Aggregation source column "${aggregation.sourceColumn}" does not exist on the right worksheet.`);
      error.statusCode = 422;
      error.code = 'DERIVED_UNKNOWN_COLUMN';
      throw error;
    }
  }

  let columns;
  if (grain === 'one_row_per_match') {
    const rightNames = new Map();
    for (const field of rightFields) {
      const name = field.label || field.key;
      rightNames.set(field.key, leftNames.has(name) ? `secondary_${name}` : name);
    }
    columns = [
      ...leftFields.map((field) => ({ name: field.label || field.key, from: 'left', key: field.key })),
      ...rightFields.map((field) => ({ name: rightNames.get(field.key), from: 'right', key: field.key })),
    ];
  } else {
    columns = [
      ...leftFields.map((field) => ({ name: field.label || field.key, from: 'left', key: field.key })),
      ...aggregations.map((aggregation) => ({ name: aggregation.outputColumn, from: 'aggregate', aggregation })),
    ];
  }

  let estimate = 0;
  let unmatchedSecondary = 0;
  const unmatchedSecondarySample = [];
  const matchedRightKeys = new Set();
  for (const { key } of leftRows.rows) {
    if (!key) {
      if (retention === 'retain_all') estimate += 1;
      continue;
    }
    const matches = rightIndex.index.get(key) || [];
    if (!matches.length) {
      if (retention === 'retain_all') estimate += 1;
      continue;
    }
    matchedRightKeys.add(key);
    estimate += grain === 'one_row_per_match' ? matches.length : 1;
  }
  for (const [key, rows] of rightIndex.index) {
    if (matchedRightKeys.has(key)) continue;
    unmatchedSecondary += rows.length;
    if (unmatchedSecondarySample.length < SAMPLE_LIMIT) {
      unmatchedSecondarySample.push({ key: key.slice(2), count: rows.length, example: rows[0] ?? null });
    }
  }

  if (grain === 'one_row_per_primary') {
    validateAggregationColumns({ aggregations, leftRows, rightIndex, retention, rightContext });
  }

  const secondaryTypes = new Map(rightContext.columns.map((field) => [field.key, field.inferredType || null]));

  return {
    columns,
    estimate,
    unmatchedSecondary,
    unmatchedSecondarySample,
    secondaryTypes,
    *rows() {
      for (const { row, key } of leftRows.rows) {
        const matches = key ? rightIndex.index.get(key) || [] : [];
        if (!matches.length) {
          if (retention === 'matched_only') continue;
          yield combineRow({ row, matches: [], columns, secondaryTypes });
          continue;
        }
        if (grain === 'one_row_per_match') {
          for (const match of matches) {
            yield combineRow({ row, matches: [match], columns, secondaryTypes });
          }
        } else {
          yield combineRow({ row, matches, columns, secondaryTypes });
        }
      }
    },
  };
}

function combineRow({ row, matches, columns, secondaryTypes }) {
  const output = {};
  for (const column of columns) {
    if (column.from === 'left') {
      output[column.name] = row?.[column.key] ?? null;
    } else if (column.from === 'right') {
      output[column.name] = matches[0]?.[column.key] ?? null;
    } else {
      output[column.name] = aggregateValue(matches, column.aggregation, secondaryTypes);
    }
  }
  return output;
}

/**
 * Coerce an aggregation input according to the secondary column's inferred
 * type. Numeric-inferred columns accept numeric strings (the normal shape of
 * CSV-parsed values); anything else that is not already a usable scalar is
 * reported, never silently converted.
 */
function coerceAggregationValue(value, inferredType) {
  if (value === null || value === undefined) return { missing: true };
  if (typeof value === 'string' && inferredType === 'number') {
    if (value.trim() === '') return { missing: true };
    const numeric = Number(value.trim());
    if (!Number.isFinite(numeric)) return { invalid: true };
    return { missing: false, value: numeric };
  }
  return { missing: false, value };
}

function aggregateValue(matches, aggregation, secondaryTypes) {
  if (!matches.length) return null;
  if (aggregation.operation === 'count') return matches.length;
  const inferredType = secondaryTypes?.get(aggregation.sourceColumn) || null;
  const values = [];
  for (const row of matches) {
    const coerced = coerceAggregationValue(row?.[aggregation.sourceColumn] ?? null, inferredType);
    if (coerced.missing) continue;
    if (coerced.invalid) return aggregationConflict(aggregation.outputColumn, ['unparseable']);
    values.push(coerced.value);
  }
  if (!values.length) return null;
  if (aggregation.operation === 'first') return values[0];
  if (aggregation.operation === 'last') return values[values.length - 1];
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (aggregation.operation === 'min') return sorted[0];
  if (aggregation.operation === 'max') return sorted[sorted.length - 1];
  const sum = values.reduce((total, value) => total + value, 0);
  return aggregation.operation === 'sum' ? sum : sum / values.length;
}

function validateAggregationColumns({ aggregations, leftRows, rightIndex, retention, rightContext }) {
  const secondaryTypes = new Map((rightContext?.columns || []).map((field) => [field.key, field.inferredType || null]));
  const kinds = new Map(aggregations.map((aggregation) => [aggregation.outputColumn, new Set()]));
  for (const { key } of leftRows.rows) {
    const matches = key ? rightIndex.index.get(key) || [] : [];
    if (!matches.length && retention === 'matched_only') continue;
    for (const aggregation of aggregations) {
      if (aggregation.operation === 'count') continue;
      const inferredType = secondaryTypes.get(aggregation.sourceColumn) || null;
      for (const row of matches) {
        const coerced = coerceAggregationValue(row?.[aggregation.sourceColumn] ?? null, inferredType);
        if (coerced.missing) continue;
        if (coerced.invalid) {
          aggregationConflict(aggregation.outputColumn, ['unparseable']);
        }
        kinds.get(aggregation.outputColumn).add(appendKindOf(coerced.value));
      }
    }
  }
  for (const aggregation of aggregations) {
    if (aggregation.operation === 'count') continue;
    const seen = kinds.get(aggregation.outputColumn);
    if (aggregation.operation === 'first' || aggregation.operation === 'last') continue;
    if (aggregation.operation === 'min' || aggregation.operation === 'max') {
      const comparable = [...seen].every((kind) => kind === 'number' || kind === 'integer' || kind === 'string');
      if (!comparable || seen.size === 0 || (seen.has('string') && (seen.has('number') || seen.has('integer')))) {
        aggregationConflict(aggregation.outputColumn, seen);
      }
      continue;
    }
    const numeric = [...seen].every((kind) => kind === 'number' || kind === 'integer');
    if (!numeric) {
      aggregationConflict(aggregation.outputColumn, seen);
    }
  }
}

function appendKindOf(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (value instanceof Date) return 'date';
  return typeof value;
}

function aggregationConflict(outputColumn, kindsSeen) {
  const error = new Error(`Aggregation output column "${outputColumn}" mixes incompatible value kinds (${[...kindsSeen].join(', ') || 'none'}).`);
  error.statusCode = 422;
  error.code = 'DERIVED_AGGREGATION_CONFLICT';
  throw error;
}

// ---------------------------------------------------------------------------
// Append creation
// ---------------------------------------------------------------------------

async function createFromAppend({ body, userId, role, displayName, maxSourceRows, maxOutputRows }) {
  const config = body.append;
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw createHttpError(400, 'append configuration is required.');
  }
  const plan = await resolveAppendPlan({
    body: {
      sources: config.sources,
      columnMappings: config.columnMappings,
      typeConversions: config.typeConversions,
      cleaning: config.cleaning,
      provenance: config.provenance,
      confirmUncertainMappings: config.confirmUncertainMappings,
    },
    userId,
    role,
    maxSourceRows,
  });
  if (plan.blockers.length) {
    const error = new Error(`The append configuration is blocked: ${plan.blockers.map((blocker) => blocker.message).join(' ')}`);
    error.statusCode = 422;
    error.code = 'DERIVED_APPEND_BLOCKED';
    throw error;
  }
  const fingerprint = requireFingerprint(body);
  const fresh = buildAppendFingerprint({
    sources: plan.sources,
    schema: plan.schema,
    conversions: plan.conversions,
    cleaning: plan.cleaning,
    provenance: plan.provenance,
  });
  if (fingerprint !== fresh) {
    const error = new Error('The preview is stale: sources or configuration changed since the preview. Generate a new preview and try again.');
    error.statusCode = 409;
    error.code = 'DERIVED_STALE_PREVIEW';
    throw error;
  }

  const outputColumns = plan.schema.columns.map((column) => column.name);
  const columns = plan.provenance.include ? [...outputColumns, plan.provenance.columnName] : outputColumns;
  const expectedRecords = plan.scans.reduce((sum, scan) => sum + scan.retainedRecords, 0);
  if (expectedRecords > maxOutputRows) {
    throw createHttpError(422, `The appended output would contain ${expectedRecords} records, exceeding the ${maxOutputRows.toLocaleString('en-US')} record limit.`);
  }

  const counts = {
    inputRecords: plan.scans.reduce((sum, scan) => sum + scan.inputRecords, 0),
    excludedRecords: plan.scans.reduce((sum, scan) => sum + scan.excludedBlankRecords, 0),
    unmatchedRecords: 0,
    outputRecords: expectedRecords,
  };
  const dataset = await writeAndPublish({
    userId,
    displayName,
    columns,
    rowIterator: iterateAppendRows({
      sources: plan.sources,
      schema: plan.schema,
      provenance: plan.provenance,
      cleaning: plan.cleaning,
      maxSourceRows,
    }),
    expectedRecords,
    origin: {
      kind: 'derived',
      operation: 'append',
      createdAt: new Date(),
      sources: plan.sources.map((source) => ({
        datasetId: source.datasetId,
        worksheet: source.worksheet,
        originalName: source.originalName,
      })),
      appendConfig: {
        mappings: plan.schema.columns.flatMap((column) => column.contributors.map((mapping) => ({
          sourceIndex: mapping.sourceIndex,
          sourceColumn: mapping.sourceColumn,
          outputColumn: column.name,
        }))),
        typeConversions: plan.conversions,
        cleaning: plan.cleaning,
        provenance: plan.provenance,
      },
      counts,
      validationFingerprint: fingerprint,
      orderingPolicy: 'User-selected source order; within each source, reader row order. Duplicates preserved.',
    },
  });

  return {
    datasetId: dataset._id.toString(),
    originalName: dataset.originalName,
    displayName,
    operation: 'append',
    recordCount: counts.outputRecords,
    outputColumns: columns,
    sources: plan.sources.map((source) => ({
      datasetId: source.datasetId,
      worksheet: source.worksheet,
      originalName: source.originalName,
    })),
    lineage: { operation: 'append', fingerprint, counts },
  };
}

// ---------------------------------------------------------------------------
// File publication and Dataset record
// ---------------------------------------------------------------------------

async function writeAndPublish({ userId, displayName, columns, rowIterator, expectedRecords, origin }) {
  // Authoritative check on the exact sources read: a read-only grant never authorizes a persistent copy.
  await assertOwnsAll(origin.sources.map((source) => source.datasetId), userId);
  const directory = getDerivedDatasetDirectory();
  await fs.mkdir(directory, { recursive: true });
  const storageFilename = `derived-${Date.now()}-${crypto.randomUUID()}.csv`;
  const tempFilename = `tmp-${Date.now()}-${crypto.randomUUID()}.csv`;
  const tempPath = path.join(directory, tempFilename);
  const finalPath = path.join(directory, storageFilename);

  const handle = await fs.open(tempPath, 'w');
  let writeError = null;
  try {
    await writeCsvRows(handle, columns, rowIterator);
  } catch (error) {
    writeError = error;
  } finally {
    await handle.close().catch(() => {});
  }
  if (writeError) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw writeError;
  }

  const writtenRecords = await countCsvRecords(tempPath);
  if (writtenRecords !== expectedRecords) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw createHttpError(500, 'The generated file did not contain the expected record count; creation was aborted.');
  }

  await fs.rename(tempPath, finalPath);

  const originalName = sanitizeOriginalName(displayName);
  const stats = await fs.stat(finalPath);
  let dataset;
  try {
    const version = await Dataset.countDocuments({ originalName, uploadedBy: userId });
    dataset = await Dataset.create({
      filename: storageFilename,
      originalName,
      uploadDate: new Date(),
      size: stats.size,
      mimeType: 'text/csv',
      uploadedBy: userId,
      status: 'UPLOADED',
      version: version + 1,
      storagePath: finalPath,
      uploadRequestId: null,
      origin,
    });
  } catch (error) {
    await fs.rm(finalPath, { force: true }).catch(() => {});
    throw error;
  }

  await createAuditLog({
    actorId: userId,
    action: 'DATASET_DERIVED',
    entityType: 'DATASET',
    entityId: dataset._id.toString(),
    status: 'SUCCESS',
    metadata: { originalName, operation: origin.operation, outputRecords: origin.counts?.outputRecords ?? null },
  }).catch((error) => logger.error('Unable to create derived dataset audit log', { error }));
  await createNotification({
    userId,
    type: 'UPLOAD_STATUS',
    title: 'Derived dataset created',
    message: `${originalName} was created successfully.`,
    severity: 'success',
    source: 'derived-dataset',
    sourceId: dataset._id.toString(),
    relatedUploadId: dataset._id,
    metadata: { originalName, operation: origin.operation },
  }).catch((error) => logger.error('Unable to create derived dataset notification', { error }));

  return dataset;
}

export async function removeGeneratedFile(filePath) {
  if (!filePath) return;
  await fs.rm(filePath, { force: true }).catch(() => {});
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
