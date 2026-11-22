import { getAnalyticsMetadata } from '../analytics/analyticsEngineService.js';
import { iterateSheetRows } from '../domains/sheetReader.js';
import {
  RECONCILIATION_SECTION_IDS,
  SECTION_STATUS,
  computeMeterReconciliation,
} from './meterReconciliationService.js';

/**
 * API-layer validation for meter reconciliation.
 *
 * The request references datasets, worksheets and explicit field keys; records
 * are obtained server-side through the existing analytics materialization and
 * chunk cursors, and dataset ownership is enforced by the shared metadata
 * access path. Same-meter identity between selected ID columns is a user
 * assertion (`confirmSameMeterIdentity`), never inferred from column names or
 * match rates; the computed overlap stays separate from that assertion.
 */

// shortcut: single in-memory pass per source, hard-capped; a 250k-row sheet is
// materialized as JS objects before the service runs. Upgrade to a streaming
// matcher if real workbooks approach this cap regularly.
const MAX_SOURCE_ROWS = 250_000;

const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const HES_LEVELS = new Set(['fleet_aggregate', 'meter_level']);
const STATUS_SEVERITY = Object.freeze({
  [SECTION_STATUS.UNAVAILABLE]: 0,
  [SECTION_STATUS.READY]: 1,
  [SECTION_STATUS.READY_WITH_LIMITATIONS]: 2,
  [SECTION_STATUS.NEEDS_ATTENTION]: 3,
});

const REQUIRED_ROLES = ['installation', 'telemetry'];
const OPTIONAL_ROLES = ['hes', 'registration'];

export async function validateMeterReconciliation({ body, userId, role } = {}) {
  const { validation } = await runMeterReconciliationValidation({ body, userId, role });
  return validation;
}

/**
 * Shared runner for validation and report generation. Returns the public
 * validation DTO plus the optional complete detail sets used by report
 * generation; the HTTP validate endpoint never receives those sets.
 */
export async function runMeterReconciliationValidation({ body, userId, role, includeDetailSets = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'A JSON request body is required.');
  }

  const installation = parseRequiredSource(body.installation, 'installation');
  const telemetry = parseRequiredSource(body.telemetry, 'telemetry');
  const hes = body.hes === undefined || body.hes === null ? null : parseOptionalSource(body.hes, 'hes');
  const registration =
    body.registration === undefined || body.registration === null ? null : parseOptionalSource(body.registration, 'registration');
  const confirmSameMeterIdentity = body.confirmSameMeterIdentity === true;

  const access = { userId, role };
  const metadataByDataset = new Map();
  for (const source of [installation, telemetry, hes, registration].filter(Boolean)) {
    if (metadataByDataset.has(source.datasetId)) continue;
    metadataByDataset.set(source.datasetId, await getAnalyticsMetadata(source.datasetId, access));
  }

  const apiWarnings = [];
  const loaded = {};
  for (const [name, source] of [
    ['installation', installation],
    ['telemetry', telemetry],
    ['hes', hes],
    ['registration', registration],
  ]) {
    if (!source) continue;
    const metadata = metadataByDataset.get(source.datasetId);
    const sheet = resolveSheet(metadata, source.worksheet);
    validateFieldKeys(sheet, source.fields, metadata);
    loaded[name] = { source, metadata, sheet, records: await loadRecords(source.datasetId, sheet.sheetName, apiWarnings) };
  }

  const serviceInput = {
    installation: {
      label: labelFor(loaded.installation),
      records: loaded.installation.records,
      fields: installation.fields,
    },
    telemetry: {
      label: labelFor(loaded.telemetry),
      records: loaded.telemetry.records,
      fields: telemetry.fields,
      ...(telemetry.period ? { period: telemetry.period } : {}),
    },
  };
  if (hes) {
    serviceInput.hes = {
      label: labelFor(loaded.hes),
      records: loaded.hes.records,
      fields: hes.fields,
      ...(hes.level ? { level: hes.level } : {}),
    };
  }
  if (registration) {
    serviceInput.registration = {
      label: labelFor(loaded.registration),
      records: loaded.registration.records,
      fields: registration.fields,
    };
  }

  const result = computeMeterReconciliation(serviceInput, { includeDetailSets });

  if (!confirmSameMeterIdentity && result.matching.status !== 'invalid') {
    apiWarnings.push({
      code: 'identity_mapping_not_confirmed',
      message:
        'Match counts were computed from the selected meter-ID columns, but same-meter identity between those columns has not been confirmed; treat the counts as informational until the mapping is confirmed.',
      section: 'reconciliation',
    });
  }

  const sources = {};
  for (const [name, entry] of Object.entries(loaded)) {
    sources[name] = {
      datasetId: entry.source.datasetId,
      worksheet: entry.sheet.sheetName,
      originalName: entry.metadata.originalName,
      selectedFields: entry.source.fields,
      rowCount: entry.records.length,
      ...(name === 'hes' && hes?.level ? { declaredLevel: hes.level } : {}),
      ...(name === 'telemetry' ? { selectedPeriod: telemetry.period ?? null } : {}),
      summary: result.sources[name] ?? null,
    };
  }

  const validation = {
    status: deriveOverallStatus(result.sections),
    generatedAt: new Date().toISOString(),
    mappingConfirmation: {
      confirmed: confirmSameMeterIdentity,
      selectedIdFields: {
        installation: installation.fields.meterId ?? null,
        telemetry: telemetry.fields.meterId ?? null,
      },
      explanation: confirmSameMeterIdentity
        ? 'The caller confirmed the selected columns represent the same meter identifier. This is a workflow assertion, not cryptographic or semantic proof of equivalence.'
        : 'Same-meter identity between the selected columns has not been confirmed; overlap counts are informational until the mapping is confirmed.',
    },
    matching: { ...result.matching, identityConfirmed: confirmSameMeterIdentity },
    sources,
    sections: result.sections,
    unobservedMeters: result.unobservedMeters,
    blockers: [...result.blockers],
    warnings: [...result.warnings, ...apiWarnings],
  };

  return { validation, detail: result.detail ?? null };
}

function parseRequiredSource(raw, role) {
  if (raw === undefined || raw === null) {
    throw createHttpError(400, `A ${role} source is required.`);
  }
  const source = parseSourceShape(raw, role);
  if (REQUIRED_ROLES.includes(role) && !source.fields.meterId) {
    throw createHttpError(400, `The ${role} source requires a meter-ID field selection.`);
  }
  return source;
}

function parseOptionalSource(raw, role) {
  if (!OPTIONAL_ROLES.includes(role)) {
    throw createHttpError(400, `Unsupported reconciliation source role "${role}".`);
  }
  return parseSourceShape(raw, role);
}

function parseSourceShape(raw, role) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw createHttpError(400, `The ${role} source must be an object.`);
  }
  const datasetId = requireString(raw.datasetId, `The ${role} source requires a datasetId.`);
  const worksheet = requireString(raw.worksheet, `The ${role} source requires a worksheet name.`);
  if (!raw.fields || typeof raw.fields !== 'object' || Array.isArray(raw.fields)) {
    throw createHttpError(400, `The ${role} source requires a fields object.`);
  }

  const fields = {};
  for (const [logical, value] of Object.entries(raw.fields)) {
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string' || !value.trim()) {
      throw createHttpError(400, `Field selections on the ${role} source must be non-empty strings.`);
    }
    fields[logical] = value.trim();
  }

  const source = { datasetId: datasetId.trim(), worksheet: worksheet.trim(), fields };

  if (role === 'hes' && raw.level !== undefined && raw.level !== null) {
    if (!HES_LEVELS.has(raw.level)) {
      throw createHttpError(400, 'HES source level must be "fleet_aggregate" or "meter_level".');
    }
    source.level = raw.level;
  }

  if (role === 'telemetry' && raw.period !== undefined && raw.period !== null) {
    if (typeof raw.period !== 'object' || Array.isArray(raw.period)) {
      throw createHttpError(400, 'Telemetry period must be an object with optional "from" and "to" dates.');
    }
    const period = {};
    for (const bound of ['from', 'to']) {
      const value = raw.period[bound];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'string' || !DAY_FORMAT.test(value)) {
        throw createHttpError(400, `Telemetry period ${bound} must be a calendar date in YYYY-MM-DD format.`);
      }
      period[bound] = value;
    }
    if (Object.keys(period).length) source.period = period;
  }

  return source;
}

function requireString(value, message) {
  if (typeof value !== 'string' || !value.trim()) {
    throw createHttpError(400, message);
  }
  return value;
}

function resolveSheet(metadata, worksheet) {
  const sheet = (metadata.sheets || []).find((candidate) => candidate.sheetName === worksheet);
  if (!sheet) {
    const available = (metadata.sheets || []).map((candidate) => candidate.sheetName).filter(Boolean);
    throw createHttpError(
      400,
      `Worksheet "${worksheet}" does not exist in dataset "${metadata.originalName}". ` +
        `Available worksheets: ${available.slice(0, 10).join(', ') || 'none'}.`,
    );
  }
  return sheet;
}

function validateFieldKeys(sheet, fields, metadata) {
  const known = new Set((sheet.fields || []).map((field) => field.key));
  for (const [logical, key] of Object.entries(fields)) {
    if (!known.has(key)) {
      throw createHttpError(
        400,
        `Unknown field "${key}" (selected for ${logical}) on worksheet "${sheet.sheetName}" of dataset "${metadata.originalName}".`,
      );
    }
  }
}

async function loadRecords(uploadId, worksheet, apiWarnings) {
  const records = [];
  for await (const row of iterateSheetRows(uploadId, worksheet)) {
    if (records.length >= MAX_SOURCE_ROWS) {
      apiWarnings.push({
        code: 'source_row_limit_reached',
        message:
          `Worksheet "${worksheet}" exceeds the ${MAX_SOURCE_ROWS.toLocaleString('en-US')} row validation limit; ` +
          'only the first rows were validated, so all counts are partial and the population comparison is incomplete.',
        section: 'reconciliation',
      });
      break;
    }
    records.push(row);
  }
  return records;
}

function labelFor(entry) {
  return `${entry.metadata.originalName} › ${entry.sheet.sheetName}`;
}

function deriveOverallStatus(sections) {
  let worst = null;
  for (const sectionId of RECONCILIATION_SECTION_IDS) {
    const status = sections?.[sectionId]?.status;
    if (!status) continue;
    if (worst === null || (STATUS_SEVERITY[status] ?? 0) > (STATUS_SEVERITY[worst] ?? 0)) worst = status;
  }
  return worst ?? SECTION_STATUS.UNAVAILABLE;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
