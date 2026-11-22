import { createHash } from 'node:crypto';
import { iterateSheetRows } from '../domains/sheetReader.js';
import {
  findSourceColumn,
  loadSourceContext,
  parseSourceIdentity,
  requireNonEmptyString,
} from './datasetSourceService.js';

/**
 * Generic, read-only record-matching preview.
 *
 * Two dataset worksheets are compared on explicitly selected key columns. All
 * statistics are computed from the full validated inputs; bounded samples are
 * illustrative only. Nothing is written, combined or persisted here.
 *
 * Key rules (documented, deterministic):
 * - String keys are trimmed for comparison by default, stay case-sensitive by
 *   default, and keep leading zeros: "00123" never equals "123".
 * - Blank or whitespace-only keys never match.
 * - Finite numbers match equivalent finite numbers by numeric equality
 *   (canonicalized with String(value), -0 treated as 0). Strings are never
 *   coerced to numbers and numbers are never stringified for matching.
 * - Dates, booleans, non-finite numbers and other values are unusable keys.
 */

const MAX_SOURCE_ROWS = 250_000;
const SAMPLE_LIMIT = 20;

export function parseMatchRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'A JSON request body is required.');
  }
  if (!body.left || typeof body.left !== 'object' || Array.isArray(body.left)) {
    throw createHttpError(400, 'A left source selection is required.');
  }
  if (!body.right || typeof body.right !== 'object' || Array.isArray(body.right)) {
    throw createHttpError(400, 'A right source selection is required.');
  }
  return {
    leftRef: parseMatchSource(body.left, 'Left source'),
    rightRef: parseMatchSource(body.right, 'Right source'),
    normalization: parseNormalization(body.normalization),
  };
}

export async function previewMatch({ body, userId, role, maxSourceRows = MAX_SOURCE_ROWS } = {}) {
  const { leftRef, rightRef, normalization } = parseMatchRequest(body);

  const access = { userId, role };
  const metadataCache = new Map();
  const [leftContext, rightContext] = await Promise.all([
    loadSourceContext({ datasetId: leftRef.datasetId, worksheet: leftRef.worksheet, access, metadataCache, label: 'Left source' }),
    loadSourceContext({ datasetId: rightRef.datasetId, worksheet: rightRef.worksheet, access, metadataCache, label: 'Right source' }),
  ]);

  const leftColumn = findSourceColumn(leftContext.columns, leftRef.matchColumn, {
    label: `left worksheet "${leftContext.sheet.sheetName}"`,
    role: 'matching',
  });
  const rightColumn = findSourceColumn(rightContext.columns, rightRef.matchColumn, {
    label: `right worksheet "${rightContext.sheet.sheetName}"`,
    role: 'matching',
  });

  const [leftScan, rightScan] = await Promise.all([
    scanSourceKeys({
      datasetId: leftRef.datasetId,
      sheetName: leftContext.sheet.sheetName,
      matchColumn: leftColumn.key,
      normalization,
      maxSourceRows,
      label: 'Left source',
    }),
    scanSourceKeys({
      datasetId: rightRef.datasetId,
      sheetName: rightContext.sheet.sheetName,
      matchColumn: rightColumn.key,
      normalization,
      maxSourceRows,
      label: 'Right source',
    }),
  ]);

  return buildPreview({
    left: describeSide(leftRef, leftContext, leftColumn, leftScan),
    right: describeSide(rightRef, rightContext, rightColumn, rightScan),
    leftFrequencies: leftScan.frequencies,
    rightFrequencies: rightScan.frequencies,
    normalization,
  });
}

function parseMatchSource(raw, label) {
  const identity = parseSourceIdentity(raw, label);
  const matchColumn = requireNonEmptyString(raw.matchColumn, `${label} requires a matchColumn.`);
  return { ...identity, matchColumn: matchColumn.trim() };
}

function parseNormalization(raw) {
  if (raw === undefined || raw === null) {
    return { trim: true, caseSensitive: true };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw createHttpError(400, 'Normalization must be an object with optional "trim" and "caseSensitive" booleans.');
  }
  const normalization = { trim: true, caseSensitive: true };
  for (const key of ['trim', 'caseSensitive']) {
    if (raw[key] === undefined || raw[key] === null) continue;
    if (typeof raw[key] !== 'boolean') {
      throw createHttpError(400, `Normalization "${key}" must be a boolean.`);
    }
    normalization[key] = raw[key];
  }
  return normalization;
}

async function scanSourceKeys({ datasetId, sheetName, matchColumn, normalization, maxSourceRows, label }) {
  const frequencies = new Map();
  let totalRecords = 0;
  let missingKeyRecords = 0;
  let invalidKeyRecords = 0;

  for await (const row of iterateSheetRows(datasetId, sheetName)) {
    totalRecords += 1;
    if (totalRecords > maxSourceRows) {
      throw createHttpError(
        422,
        `${label} worksheet "${sheetName}" exceeds the ${maxSourceRows.toLocaleString('en-US')} row preview limit; ` +
          'the preview was not computed from partial data. Reduce the source size and try again.',
      );
    }
    const classified = classifyMatchKey(row?.[matchColumn], normalization);
    if (classified.state === 'missing') {
      missingKeyRecords += 1;
      continue;
    }
    if (classified.state === 'invalid') {
      invalidKeyRecords += 1;
      continue;
    }
    let entry = frequencies.get(classified.normalized);
    if (!entry) {
      entry = { count: 0, examples: [] };
      frequencies.set(classified.normalized, entry);
    }
    entry.count += 1;
    if (entry.examples.length < SAMPLE_LIMIT) {
      entry.examples.push(row?.[matchColumn] ?? null);
    }
  }

  return { frequencies, totalRecords, missingKeyRecords, invalidKeyRecords };
}

export function classifyMatchKey(value, { trim, caseSensitive } = {}) {
  if (value === null || value === undefined) {
    return { state: 'missing' };
  }
  if (typeof value === 'string') {
    if (value.trim() === '') {
      return { state: 'missing' };
    }
    const text = trim ? value.trim() : value;
    const folded = caseSensitive ? text : text.toLowerCase();
    return { state: 'ok', kind: 'string', normalized: `s:${folded}` };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { state: 'invalid' };
    }
    const canonical = value === 0 ? 0 : value;
    return { state: 'ok', kind: 'number', normalized: `n:${String(canonical)}` };
  }
  return { state: 'invalid' };
}

function describeSide(reference, context, column, scan) {
  const usableRecords = scan.totalRecords - scan.missingKeyRecords - scan.invalidKeyRecords;
  return {
    datasetId: reference.datasetId,
    worksheet: context.sheet.sheetName,
    originalName: context.metadata.originalName,
    matchColumn: column.key,
    matchColumnLabel: column.label,
    matchColumnType: column.inferredType || null,
    totalRecords: scan.totalRecords,
    missingKeyRecords: scan.missingKeyRecords,
    invalidKeyRecords: scan.invalidKeyRecords,
    usableRecords,
    distinctUsableKeys: scan.frequencies.size,
    datasetVersion: context.upload.version ?? null,
    sheetParserVersion: context.sheetRecord?.parserVersion || null,
    sheetRowCount: context.sheetRecord?.rowCount ?? null,
  };
}

function buildPreview({ left, right, leftFrequencies, rightFrequencies, normalization }) {
  const blockers = [];
  const warnings = [];

  const leftKinds = keyKinds(leftFrequencies);
  const rightKinds = keyKinds(rightFrequencies);

  if (left.totalRecords === 0 || right.totalRecords === 0) {
    blockers.push({
      code: 'match_source_empty',
      message: 'Both sources must contain at least one record before keys can be compared.',
      leftRecords: left.totalRecords,
      rightRecords: right.totalRecords,
    });
  }
  if (left.distinctUsableKeys === 0 || right.distinctUsableKeys === 0) {
    blockers.push({
      code: 'match_no_usable_keys',
      message: 'Both matching columns must contain at least one usable key. Missing and invalid keys never match.',
      leftUsableKeys: left.distinctUsableKeys,
      rightUsableKeys: right.distinctUsableKeys,
    });
  }
  const leftKind = [...leftKinds][0];
  const rightKind = [...rightKinds][0];
  if (leftKinds.size > 1 || rightKinds.size > 1) {
    blockers.push({
      code: 'match_mixed_key_types',
      message: 'A matching column mixes string and numeric keys; resolve the column to one identifier type before matching.',
      leftKeyTypes: [...leftKinds],
      rightKeyTypes: [...rightKinds],
    });
  } else if (leftKind && rightKind && leftKind !== rightKind) {
    blockers.push({
      code: 'match_incompatible_key_types',
      message: `The matching columns use incompatible identifier types (${leftKind} on the left, ${rightKind} on the right). Strings are never coerced to numbers.`,
      leftKeyType: leftKind,
      rightKeyType: rightKind,
    });
  }

  if (left.matchColumnType === 'number' || right.matchColumnType === 'number') {
    warnings.push({
      code: 'numeric_identifier_precision_risk',
      message: 'At least one matching column was parsed as numeric. Any leading zeros lost upstream cannot be recovered, and string identifiers with leading zeros will not match these values.',
      section: 'matching',
    });
  }
  if (left.missingKeyRecords > 0 || left.invalidKeyRecords > 0 || right.missingKeyRecords > 0 || right.invalidKeyRecords > 0) {
    warnings.push({
      code: 'match_unusable_keys_excluded',
      message: 'Missing keys never match and invalid keys were excluded from every statistic; their counts are reported, not concealed.',
      leftMissing: left.missingKeyRecords,
      leftInvalid: left.invalidKeyRecords,
      rightMissing: right.missingKeyRecords,
      rightInvalid: right.invalidKeyRecords,
    });
  }

  const matchedKeys = [...leftFrequencies.keys()].filter((key) => rightFrequencies.has(key));
  const leftOnlyKeys = [...leftFrequencies.keys()].filter((key) => !rightFrequencies.has(key));
  const rightOnlyKeys = [...rightFrequencies.keys()].filter((key) => !leftFrequencies.has(key));
  const unionKeys = new Set([...leftFrequencies.keys(), ...rightFrequencies.keys()]);

  const leftMatchedRecords = sumCounts(leftFrequencies, matchedKeys);
  const rightMatchedRecords = sumCounts(rightFrequencies, matchedKeys);
  const leftDuplicates = duplicateStats(leftFrequencies);
  const rightDuplicates = duplicateStats(rightFrequencies);
  const overlappingDuplicates = matchedKeys.filter(
    (key) => (leftFrequencies.get(key)?.count || 0) > 1 && (rightFrequencies.get(key)?.count || 0) > 1,
  );
  const overlappingLeftDuplicates = matchedKeys.filter((key) => (leftFrequencies.get(key)?.count || 0) > 1);
  const overlappingRightDuplicates = matchedKeys.filter((key) => (rightFrequencies.get(key)?.count || 0) > 1);

  let cardinality = 'one_to_one';
  let cardinalityExplanation = 'Each shared value appears once in each dataset.';
  if (matchedKeys.length === 0) {
    cardinality = 'no_overlap';
    cardinalityExplanation = 'No matching value appears in both datasets.';
    blockers.push({
      code: 'match_no_overlapping_keys',
      message: 'No matching value appears in both datasets, so this setup would create an empty dataset.',
      leftDistinctUsableKeys: left.distinctUsableKeys,
      rightDistinctUsableKeys: right.distinctUsableKeys,
    });
  } else if (overlappingDuplicates.length > 0) {
    cardinality = 'many_to_many';
    cardinalityExplanation = `${overlappingDuplicates.length} shared value(s) appear more than once in both datasets; combining them directly would multiply rows.`;
    blockers.push({
      code: 'match_overlapping_duplicate_keys',
      message: 'Overlapping keys repeat on both sides. Resolve or aggregate them before any dataset creation; automatic many-to-many combination is blocked.',
      overlappingDuplicateKeys: overlappingDuplicates.length,
    });
  } else if (overlappingLeftDuplicates.length > 0) {
    cardinality = 'many_to_one';
    cardinalityExplanation = 'Some rows in the first dataset share a value that appears once in the second dataset. Several first-dataset rows would match one second-dataset row.';
    warnings.push({
      code: 'match_requires_output_grain',
      message: 'The relationship is many-to-one. A future combination must declare whether output keeps one row per left record or aggregates first.',
      overlappingDuplicateKeys: overlappingLeftDuplicates.length,
    });
  } else if (overlappingRightDuplicates.length > 0) {
    cardinality = 'one_to_many';
    cardinalityExplanation = 'Some rows in the second dataset share a value that appears once in the first dataset. One first-dataset row would match several second-dataset rows.';
    warnings.push({
      code: 'match_requires_output_grain',
      message: 'The relationship is one-to-many. A future combination must declare whether output keeps one row per left record or one row per matched observation.',
      overlappingDuplicateKeys: overlappingRightDuplicates.length,
    });
  }

  const nonOverlappingDuplicates =
    leftDuplicates.distinctKeysOutside(matchedKeys) + rightDuplicates.distinctKeysOutside(matchedKeys);
  if (nonOverlappingDuplicates > 0) {
    warnings.push({
      code: 'match_duplicate_keys_outside_overlap',
      message: 'Duplicate keys exist that do not overlap the other side; they do not change this classification but must be resolved before dataset creation.',
      duplicateKeys: nonOverlappingDuplicates,
    });
  }

  const status = blockers.length ? 'blocked' : warnings.length ? 'needs_attention' : 'ready';

  return {
    status,
    generatedAt: new Date().toISOString(),
    normalization,
    left,
    right,
    matching: {
      matchedDistinctKeys: matchedKeys.length,
      leftOnlyDistinctKeys: leftOnlyKeys.length,
      rightOnlyDistinctKeys: rightOnlyKeys.length,
      leftMatchedRecords,
      rightMatchedRecords,
      leftUsableRecords: left.usableRecords,
      rightUsableRecords: right.usableRecords,
      leftDuplicateDistinctKeys: leftDuplicates.distinctKeys,
      leftDuplicateExtraRecords: leftDuplicates.extraRecords,
      rightDuplicateDistinctKeys: rightDuplicates.distinctKeys,
      rightDuplicateExtraRecords: rightDuplicates.extraRecords,
      overlappingDuplicateKeys: overlappingDuplicates.length,
      cardinality,
      cardinalityExplanation,
      leftUsableRecordMatchRate: rate(leftMatchedRecords, left.usableRecords),
      rightUsableRecordMatchRate: rate(rightMatchedRecords, right.usableRecords),
      distinctKeyOverlapRate: unionKeys.size ? matchedKeys.length / unionKeys.size : null,
    },
    samples: {
      matchedKeys: matchedKeys.slice(0, SAMPLE_LIMIT).map((key) => ({
        key: displayKey(key),
        keyType: key.startsWith('n:') ? 'number' : 'string',
        leftCount: leftFrequencies.get(key)?.count || 0,
        rightCount: rightFrequencies.get(key)?.count || 0,
        leftExample: leftFrequencies.get(key)?.examples[0] ?? null,
        rightExample: rightFrequencies.get(key)?.examples[0] ?? null,
      })),
      leftOnlyKeys: leftOnlyKeys.slice(0, SAMPLE_LIMIT).map((key) => toKeySample(key, leftFrequencies)),
      rightOnlyKeys: rightOnlyKeys.slice(0, SAMPLE_LIMIT).map((key) => toKeySample(key, rightFrequencies)),
      duplicates: [
        ...duplicateSamples('left', leftFrequencies, matchedKeys),
        ...duplicateSamples('right', rightFrequencies, matchedKeys),
      ].slice(0, SAMPLE_LIMIT),
    },
    validationFingerprint: buildFingerprint({ left, right, normalization }),
    blockers,
    warnings,
  };
}

function keyKinds(frequencies) {
  const kinds = new Set();
  for (const key of frequencies.keys()) {
    kinds.add(key.startsWith('n:') ? 'number' : 'string');
  }
  return kinds;
}

function sumCounts(frequencies, keys) {
  return keys.reduce((sum, key) => sum + (frequencies.get(key)?.count || 0), 0);
}

function duplicateStats(frequencies) {
  let distinctKeys = 0;
  let extraRecords = 0;
  const duplicated = new Set();
  for (const [key, entry] of frequencies) {
    if (entry.count > 1) {
      distinctKeys += 1;
      extraRecords += entry.count - 1;
      duplicated.add(key);
    }
  }
  return {
    distinctKeys,
    extraRecords,
    distinctKeysOutside: (matchedKeys) => [...duplicated].filter((key) => !matchedKeys.includes(key)).length,
  };
}

function duplicateSamples(side, frequencies, matchedKeys) {
  const samples = [];
  for (const [key, entry] of frequencies) {
    if (entry.count > 1) {
      samples.push({
        side,
        key: displayKey(key),
        keyType: key.startsWith('n:') ? 'number' : 'string',
        count: entry.count,
        overlapsOtherSide: matchedKeys.includes(key),
        examples: entry.examples.slice(0, 5),
      });
    }
    if (samples.length >= SAMPLE_LIMIT) break;
  }
  return samples;
}

function toKeySample(key, frequencies) {
  return {
    key: displayKey(key),
    keyType: key.startsWith('n:') ? 'number' : 'string',
    count: frequencies.get(key)?.count || 0,
    example: frequencies.get(key)?.examples[0] ?? null,
  };
}

function displayKey(normalized) {
  return normalized.slice(2);
}

function rate(numerator, denominator) {
  if (!denominator) return null;
  return Math.round((numerator / denominator) * 10000) / 100;
}

function buildFingerprint({ left, right, normalization }) {
  const canonical = {
    left: {
      datasetId: left.datasetId,
      worksheet: left.worksheet,
      matchColumn: left.matchColumn,
      datasetVersion: left.datasetVersion,
      sheetParserVersion: left.sheetParserVersion,
      sheetRowCount: left.sheetRowCount,
    },
    right: {
      datasetId: right.datasetId,
      worksheet: right.worksheet,
      matchColumn: right.matchColumn,
      datasetVersion: right.datasetVersion,
      sheetParserVersion: right.sheetParserVersion,
      sheetRowCount: right.sheetRowCount,
    },
    normalization,
  };
  return `sha256:${createHash('sha256').update(JSON.stringify(canonical)).digest('hex')}`;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
