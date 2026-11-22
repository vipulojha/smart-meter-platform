/**
 * Meter communication reconciliation core (Stage 1).
 *
 * Pure service: no HTTP, no React, no PDF/XLSX rendering, no database access.
 * Callers supply already-parsed records together with explicit field
 * selections; this module never guesses column names and never treats `id`,
 * `meter_id` and `device_id` as interchangeable.
 *
 * A fleet-level HES aggregate is never converted into individual meter-level
 * HES statuses. Registration stays supplementary and unlinked.
 *
 * Data-volume note: analysis is O(rows) time and O(distinct meters) memory.
 * Callers own bounding what they materialise into records (the platform
 * streams chunked rows from storage elsewhere); every diagnostic list in the
 * returned DTO is capped so a large input cannot produce an unbounded
 * response. If a caller ever passes multi-hundred-thousand-row arrays, the
 * mitigation is to pre-aggregate or page at the caller, not to add a
 * streaming framework here.
 */

export const RECONCILIATION_SECTION_IDS = Object.freeze([
  'execSummary',
  'hesSummary',
  'reconciliation',
  'unobservedMeters',
  'exceptionDetails',
  'registrationAppendix',
]);

export const SECTION_STATUS = Object.freeze({
  READY: 'ready',
  READY_WITH_LIMITATIONS: 'ready_with_limitations',
  NEEDS_ATTENTION: 'needs_attention',
  UNAVAILABLE: 'unavailable',
});

const LIMITS = Object.freeze({
  idSample: 10,
  perMeterSample: 5,
  unobservedSample: 20,
  statusValues: 50,
  messages: 50,
  sectionNotes: 5,
});

const LOW_OVERLAP_PCT = 50;

const ARTIFICIAL_IDENTIFIERS = new Set([
  'undefined',
  'null',
  'nan',
  'none',
  'n/a',
  '#n/a',
  '-',
  '--',
  '(blank)',
  'blank',
]);

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_PREFIX_PATTERN = /^\d{4}-\d{2}-\d{2}/;

/**
 * Normalize a raw meter identifier without destroying recoverable form.
 *
 * Never uses truthiness for validity (the number `0` is not "missing"), never
 * converts identifiers to numbers, never strips leading zeros. When the caller
 * supplies an actual number, the spreadsheet parser may already have destroyed
 * the original zeros; such values are reported as `suspect_numeric` with a
 * loss warning instead of being silently claimed as preserved strings.
 *
 * @param {*} value Raw identifier from a record.
 * @returns {{status: 'valid'|'invalid'|'suspect_numeric', id: string|null, reason: string|null}}
 */
export function normalizeMeterId(value) {
  if (value === null || value === undefined) {
    return { status: 'invalid', id: null, reason: 'missing' };
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { status: 'invalid', id: null, reason: 'not_a_finite_number' };
    }
    if (!Number.isInteger(value)) {
      return { status: 'invalid', id: null, reason: 'non_integer_number' };
    }
    return {
      status: 'suspect_numeric',
      id: String(value),
      reason: 'numeric_identifier_may_have_lost_leading_zeros',
    };
  }

  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') {
      return { status: 'invalid', id: null, reason: 'blank' };
    }
    if (ARTIFICIAL_IDENTIFIERS.has(text.toLowerCase())) {
      return { status: 'invalid', id: null, reason: 'artificial_identifier' };
    }
    return { status: 'valid', id: text, reason: null };
  }

  return { status: 'invalid', id: null, reason: 'unsupported_type' };
}

/**
 * Day-key semantics mirror the platform sheet reader (ISO prefix strings,
 * `Date`, epoch millis). Kept local so this service never imports the
 * DB-backed reader module.
 */
function dayKeyOf(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const fromEpoch = new Date(value);
    return Number.isNaN(fromEpoch.getTime()) ? null : fromEpoch.toISOString().slice(0, 10);
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    return DAY_PREFIX_PATTERN.test(text) ? text.slice(0, 10) : null;
  }
  return null;
}

function timestampOf(value) {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : time;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function parseCount(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/,/g, '').trim();
  if (text === '') return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function selectField(fields, name) {
  const value = fields?.[name];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function isBlank(value) {
  if (value === null || value === undefined) return true;
  return String(value).trim() === '';
}

function labelOf(source, fallback) {
  return typeof source.label === 'string' && source.label.trim() !== '' ? source.label : fallback;
}

function createFindings() {
  const blockers = [];
  const warnings = [];

  const add = (list, code, message, section) => {
    if (list.length >= LIMITS.messages) return;
    list.push({ code, message, section });
  };

  return {
    blockers,
    warnings,
    warn: (code, message, section) => add(warnings, code, message, section),
    block: (code, message, section) => add(blockers, code, message, section),
  };
}

function makeSection(status, summary, notes = []) {
  return { status, summary, notes: notes.slice(0, LIMITS.sectionNotes) };
}

function assertSourceShape(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('computeMeterReconciliation requires an input object.');
  }

  for (const name of ['installation', 'hes', 'telemetry', 'registration']) {
    const source = input[name];
    if (source === undefined || source === null) continue;
    if (typeof source !== 'object' || Array.isArray(source)) {
      throw new Error(`Reconciliation source "${name}" must be an object.`);
    }
    if (!Array.isArray(source.records)) {
      throw new Error(`Reconciliation source "${name}" requires a records array.`);
    }
    if (
      source.fields !== undefined &&
      source.fields !== null &&
      (typeof source.fields !== 'object' || Array.isArray(source.fields))
    ) {
      throw new Error(`Reconciliation source "${name}" fields must be an object.`);
    }
  }
}

function analyzeInstallation(source, findings) {
  if (!source) return null;

  const fields = source.fields || {};
  const meterIdField = selectField(fields, 'meterId');
  const installedOnField = selectField(fields, 'installedOn');

  const summary = {
    supplied: true,
    label: labelOf(source, 'Installation records'),
    role: 'installation',
    fields: { meterId: meterIdField, installedOn: installedOnField },
    idFieldSelected: Boolean(meterIdField),
    installedOnFieldSelected: Boolean(installedOnField),
    totalRecords: source.records.length,
    validIdRecords: null,
    invalidIdRecords: null,
    suspectNumericIdRecords: null,
    uniqueInstalledMeters: null,
    repeatedInstallationIds: null,
    duplicateInstallationIds: null,
    duplicateExtraRows: null,
    duplicateSample: [],
    duplicateSampleTruncated: false,
    conflictingInstallationIds: null,
    conflictingSample: [],
    conflictingSampleTruncated: false,
    populationAmbiguous: false,
    installationDates: null,
  };

  if (!meterIdField) {
    findings.warn(
      'installation_field_selection_missing',
      'No Meter ID column was selected for the installation data, so installed-meter totals are unavailable.',
      'reconciliation',
    );
    return { summary, idSet: new Set(), groups: new Map() };
  }

  let validIdRecords = 0;
  let invalidIdRecords = 0;
  let suspectNumericIdRecords = 0;
  let dateValid = 0;
  let dateMissing = 0;
  let dateInvalid = 0;
  let earliest = null;
  let latest = null;
  const groups = new Map();

  for (const row of source.records) {
    const norm = normalizeMeterId(row?.[meterIdField]);

    if (norm.status === 'invalid') {
      invalidIdRecords += 1;
      continue;
    }

    validIdRecords += 1;
    if (norm.status === 'suspect_numeric') suspectNumericIdRecords += 1;

    const signature = JSON.stringify(row ?? null);
    const group = groups.get(norm.id);
    if (!group) {
      groups.set(norm.id, { count: 1, signature, conflicting: false });
    } else {
      group.count += 1;
      if (!group.conflicting && signature !== group.signature) group.conflicting = true;
    }

    if (installedOnField) {
      const rawDate = row?.[installedOnField];
      if (isBlank(rawDate)) {
        dateMissing += 1;
      } else {
        const day = dayKeyOf(rawDate);
        if (day) {
          dateValid += 1;
          if (earliest === null || day < earliest) earliest = day;
          if (latest === null || day > latest) latest = day;
          const groupForDate = groups.get(norm.id);
          if (groupForDate && groupForDate.installedOn === undefined) groupForDate.installedOn = day;
        } else {
          dateInvalid += 1;
        }
      }
    }
  }

  let repeated = 0;
  let duplicateCount = 0;
  let duplicateExtraRows = 0;
  let conflictingCount = 0;
  const duplicateSample = [];
  const conflictingSample = [];

  for (const [meterId, group] of groups) {
    if (group.count <= 1) continue;
    repeated += 1;
    if (group.conflicting) {
      conflictingCount += 1;
      if (conflictingSample.length < LIMITS.idSample) conflictingSample.push(meterId);
    } else {
      duplicateCount += 1;
      duplicateExtraRows += group.count - 1;
      if (duplicateSample.length < LIMITS.idSample) duplicateSample.push(meterId);
    }
  }

  if (duplicateCount > 0) {
    findings.warn(
      'installation_duplicate_rows',
      `${duplicateCount} installation IDs appear in identical repeated rows (${duplicateExtraRows} extra rows); each meter was counted once.`,
      'exceptionDetails',
    );
  }

  if (conflictingCount > 0) {
    findings.warn(
      'installation_conflicting_records',
      `${conflictingCount} installation IDs appear with different details; it is unclear which installation information is correct, so these meters need review.`,
      'reconciliation',
    );
  }

  if (suspectNumericIdRecords > 0) {
    findings.warn(
      'installation_numeric_identifier_risk',
      `${suspectNumericIdRecords} installation IDs were read as numbers and may have lost leading zeros.`,
      'reconciliation',
    );
  }

  if (installedOnField && dateInvalid > 0) {
    findings.warn(
      'installation_invalid_dates',
      `${dateInvalid} installation dates could not be read as calendar dates.`,
      'exceptionDetails',
    );
  }

  Object.assign(summary, {
    validIdRecords,
    invalidIdRecords,
    suspectNumericIdRecords,
    uniqueInstalledMeters: groups.size,
    repeatedInstallationIds: repeated,
    duplicateInstallationIds: duplicateCount,
    duplicateExtraRows,
    duplicateSample,
    duplicateSampleTruncated: duplicateCount > duplicateSample.length,
    conflictingInstallationIds: conflictingCount,
    conflictingSample,
    conflictingSampleTruncated: conflictingCount > conflictingSample.length,
    populationAmbiguous: conflictingCount > 0,
    installationDates: installedOnField
      ? { valid: dateValid, missing: dateMissing, invalid: dateInvalid, earliest, latest }
      : null,
  });

  return { summary, idSet: new Set(groups.keys()), groups };
}

function analyzeHes(source, findings) {
  if (!source) return null;

  const fields = source.fields || {};
  const dateField = selectField(fields, 'date');
  const installedField = selectField(fields, 'installed');
  const communicatingField = selectField(fields, 'communicating');
  const nonCommunicatingField = selectField(fields, 'nonCommunicating');
  const meterIdField = selectField(fields, 'meterId');
  const statusField = selectField(fields, 'status');
  const declaredLevel = source.level === 'fleet_aggregate' || source.level === 'meter_level' ? source.level : null;
  const hasCountField = Boolean(installedField || communicatingField || nonCommunicatingField);

  const summary = {
    supplied: true,
    label: labelOf(source, 'HES communication records'),
    role: 'hes_communication',
    declaredLevel,
    level: 'unknown',
    fields: {
      date: dateField,
      installed: installedField,
      communicating: communicatingField,
      nonCommunicating: nonCommunicatingField,
      meterId: meterIdField,
      status: statusField,
    },
    rowsAnalyzed: source.records.length,
    canShowPerMeterStatus: false,
    dateFieldSelected: Boolean(dateField),
    latestDate: null,
    invalidDateRows: 0,
    counts: null,
    countsPlausible: null,
    idFieldSelected: Boolean(meterIdField),
    uniqueMeters: null,
    validIdRecords: null,
    invalidIdRecords: null,
    suspectNumericIdRecords: null,
    statusFieldSelected: Boolean(statusField),
    distinctStatusValues: null,
    statusValuesTruncated: false,
  };

  if (!dateField && !hasCountField && !meterIdField) {
    findings.warn(
      'hes_field_selection_missing',
      'The HES data has no selected date, meter count, or Meter ID column, so a communication summary cannot be created.',
      'hesSummary',
    );
    return { summary };
  }

  let latestDay = null;
  let latestRow = null;
  let latestRowHasCounts = false;
  let invalidDateRows = 0;
  const meterIds = new Set();
  let validIdRecords = 0;
  let invalidIdRecords = 0;
  let suspectNumericIdRecords = 0;
  let statusValueCount = 0;
  const statusValues = new Set();

  const rowHasParsedCount = (row) =>
    [installedField, communicatingField, nonCommunicatingField]
      .filter(Boolean)
      .some((key) => parseCount(row?.[key]) !== null);

  for (const row of source.records) {
    if (dateField) {
      const day = dayKeyOf(row?.[dateField]);
      if (day) {
        if (latestDay === null || day > latestDay) {
          latestDay = day;
          latestRow = row;
          latestRowHasCounts = rowHasParsedCount(row);
        } else if (day === latestDay && !latestRowHasCounts && rowHasParsedCount(row)) {
          latestRow = row;
          latestRowHasCounts = true;
        }
      } else if (!isBlank(row?.[dateField])) {
        invalidDateRows += 1;
      }
    }

    if (meterIdField) {
      const norm = normalizeMeterId(row?.[meterIdField]);
      if (norm.status === 'invalid') {
        invalidIdRecords += 1;
      } else {
        validIdRecords += 1;
        if (norm.status === 'suspect_numeric') suspectNumericIdRecords += 1;
        meterIds.add(norm.id);
      }
    }

    if (statusField && !isBlank(row?.[statusField])) {
      statusValueCount += 1;
      if (statusValues.size < LIMITS.statusValues) statusValues.add(String(row[statusField]).trim());
    }
  }

  const hasMeterIds = Boolean(meterIdField) && meterIds.size > 0;
  let level;
  if (declaredLevel === 'meter_level') {
    if (hasMeterIds) {
      level = 'meter_level';
    } else {
      level = 'fleet_aggregate';
      findings.warn(
        'hes_meter_level_downgraded',
        'HES data was set to show status for each meter, but no usable Meter ID column was selected. It will be shown as daily totals for all meters.',
        'hesSummary',
      );
    }
  } else if (declaredLevel === 'fleet_aggregate') {
    level = 'fleet_aggregate';
  } else {
    level = hasMeterIds ? 'meter_level' : 'fleet_aggregate';
  }

  if (dateField && latestDay === null) {
    findings.warn(
      'hes_no_valid_reporting_date',
      'No HES row has a readable reporting date.',
      'hesSummary',
    );
  } else if (!dateField && (hasCountField || level === 'fleet_aggregate')) {
    findings.warn(
      'hes_date_field_missing',
      'No reporting date column is selected, so the latest date and its totals are unavailable.',
      'hesSummary',
    );
  }

  if (invalidDateRows > 0) {
    findings.warn(
      'hes_invalid_date_rows',
      `${invalidDateRows} HES rows have a reporting date that could not be read as a calendar date.`,
      'hesSummary',
    );
  }

  let counts = null;
  let countsPlausible = null;

  if (level === 'fleet_aggregate' && hasCountField && latestRow) {
    const installed = installedField ? parseCount(latestRow?.[installedField]) : null;
    let communicating = communicatingField ? parseCount(latestRow?.[communicatingField]) : null;
    let nonCommunicating = nonCommunicatingField ? parseCount(latestRow?.[nonCommunicatingField]) : null;

    if (communicating === null && installed !== null && nonCommunicating !== null) {
      communicating = installed - nonCommunicating;
    }
    if (nonCommunicating === null && installed !== null && communicating !== null) {
      nonCommunicating = installed - communicating;
    }

    const present = [installed, communicating, nonCommunicating].filter((value) => value !== null);
    if (present.length > 0) {
      counts = { installed, communicating, nonCommunicating, basis: 'latest_valid_hes_aggregate_row' };
      const nonNegative = present.every((value) => value >= 0);
      const commWithinInstalled = !(installed !== null && communicating !== null && communicating > installed);
      const nonCommWithinInstalled = !(installed !== null && nonCommunicating !== null && nonCommunicating > installed);
      countsPlausible = nonNegative && commWithinInstalled && nonCommWithinInstalled;
      if (!countsPlausible) {
        findings.warn(
          'hes_counts_implausible',
          'HES totals for the latest date do not add up: some values are negative or exceed the installed total.',
          'hesSummary',
        );
      }
    }
  }

  if (level === 'fleet_aggregate' && hasCountField && !counts && latestRow) {
    findings.warn(
      'hes_counts_missing',
      'No HES totals are available for the latest reporting date.',
      'hesSummary',
    );
  }

  const canShowPerMeterStatus = level === 'meter_level' && Boolean(statusField) && statusValueCount > 0;

  Object.assign(summary, {
    level,
    latestDate: latestDay,
    invalidDateRows,
    counts,
    countsPlausible,
    uniqueMeters: level === 'meter_level' ? meterIds.size : null,
    validIdRecords: meterIdField ? validIdRecords : null,
    invalidIdRecords: meterIdField ? invalidIdRecords : null,
    suspectNumericIdRecords: meterIdField ? suspectNumericIdRecords : null,
    distinctStatusValues: statusField ? statusValues.size : null,
    statusValuesTruncated: Boolean(statusField) && statusValues.size >= LIMITS.statusValues,
    canShowPerMeterStatus,
  });

  return { summary };
}

function analyzeTelemetry(source, findings) {
  if (!source) return null;

  const fields = source.fields || {};
  const meterIdField = selectField(fields, 'meterId');
  const timestampField = selectField(fields, 'timestamp');

  let periodRequested = false;
  let from = null;
  let to = null;

  if (source.period && typeof source.period === 'object') {
    periodRequested = true;
    const rawFrom = source.period.from;
    const rawTo = source.period.to;

    if (rawFrom !== undefined && rawFrom !== null) {
      if (typeof rawFrom === 'string' && DAY_PATTERN.test(rawFrom.trim())) {
        from = rawFrom.trim();
      } else {
        findings.warn(
          'telemetry_period_invalid_bounds',
          'The observation period start date could not be read, so it was ignored.',
          'reconciliation',
        );
      }
    }
    if (rawTo !== undefined && rawTo !== null) {
      if (typeof rawTo === 'string' && DAY_PATTERN.test(rawTo.trim())) {
        to = rawTo.trim();
      } else {
        findings.warn(
          'telemetry_period_invalid_bounds',
          'The observation period end date could not be read, so it was ignored.',
          'reconciliation',
        );
      }
    }
    if (from !== null && to !== null && from > to) {
      findings.warn(
        'telemetry_period_inverted',
        'The observation period start date is after its end date, so the period was ignored.',
        'reconciliation',
      );
      from = null;
      to = null;
    }
  }

  const periodActive = periodRequested && (from !== null || to !== null);

  if (!periodRequested) {
    findings.warn(
      'telemetry_period_not_specified',
      'No observation period was selected. Missing telemetry can only be described for the dates included in the supplied data.',
      'reconciliation',
    );
  }

  if (!meterIdField) {
    findings.warn(
      'telemetry_field_selection_missing',
      'No Meter ID column was selected for the telemetry data, so observed-meter totals are unavailable.',
      'reconciliation',
    );
  }
  if (!timestampField) {
    findings.warn(
      'telemetry_timestamp_field_missing',
      'No date or time column was selected for the telemetry data, so period totals and observation dates are unavailable.',
      'reconciliation',
    );
  }

  const summary = {
    supplied: true,
    label: labelOf(source, 'Telemetry records'),
    role: 'telemetry',
    fields: { meterId: meterIdField, timestamp: timestampField },
    idFieldSelected: Boolean(meterIdField),
    timestampFieldSelected: Boolean(timestampField),
    totalRecords: source.records.length,
    validIdRecords: null,
    invalidIdRecords: null,
    suspectNumericIdRecords: null,
    invalidTimestampRecords: null,
    periodSpecified: periodRequested,
    period: periodActive ? { from, to } : null,
    usableRecords: null,
    uniqueObservedMeters: null,
    dataCoverage: null,
    periodWithinCoverage: null,
    observationWindow: null,
    perMeterSample: [],
  };

  if (!meterIdField || !timestampField) {
    if (meterIdField) {
      let valid = 0;
      let invalid = 0;
      let suspect = 0;
      for (const row of source.records) {
        const norm = normalizeMeterId(row?.[meterIdField]);
        if (norm.status === 'invalid') invalid += 1;
        else {
          valid += 1;
          if (norm.status === 'suspect_numeric') suspect += 1;
        }
      }
      summary.validIdRecords = valid;
      summary.invalidIdRecords = invalid;
      summary.suspectNumericIdRecords = suspect;
    }
    if (timestampField) {
      let invalidTimestamps = 0;
      for (const row of source.records) {
        if (dayKeyOf(row?.[timestampField]) === null) invalidTimestamps += 1;
      }
      summary.invalidTimestampRecords = invalidTimestamps;
    }
    return { summary, idSet: new Set(), perMeter: new Map() };
  }

  let validIdRecords = 0;
  let invalidIdRecords = 0;
  let suspectNumericIdRecords = 0;
  let invalidTimestampRecords = 0;
  let usableRecords = 0;
  let coverageFirst = null;
  let coverageLast = null;
  const perMeter = new Map();

  for (const row of source.records) {
    const norm = normalizeMeterId(row?.[meterIdField]);
    if (norm.status === 'invalid') {
      invalidIdRecords += 1;
    } else {
      validIdRecords += 1;
      if (norm.status === 'suspect_numeric') suspectNumericIdRecords += 1;
    }

    // A record only counts when it carries a platform-resolvable day (ISO
    // text, Date or epoch); anything else cannot be placed in the period.
    const day = dayKeyOf(row?.[timestampField]);
    const timestamp = timestampOf(row?.[timestampField]);
    if (day === null || timestamp === null) {
      invalidTimestampRecords += 1;
      continue;
    }

    if (coverageFirst === null || day < coverageFirst) coverageFirst = day;
    if (coverageLast === null || day > coverageLast) coverageLast = day;

    if (periodActive) {
      if (from !== null && day < from) continue;
      if (to !== null && day > to) continue;
    }

    if (norm.status === 'invalid') continue;
    usableRecords += 1;

    const existing = perMeter.get(norm.id);
    if (!existing) {
      perMeter.set(norm.id, { first: timestamp, last: timestamp });
    } else {
      if (timestamp < existing.first) existing.first = timestamp;
      if (timestamp > existing.last) existing.last = timestamp;
    }
  }

  let periodWithinCoverage = null;
  if (periodActive && coverageFirst !== null) {
    const beyondStart = from !== null && from < coverageFirst;
    const beyondEnd = to !== null && (coverageLast === null || to > coverageLast);
    periodWithinCoverage = !(beyondStart || beyondEnd);
    if (!periodWithinCoverage) {
      findings.warn(
        'telemetry_period_exceeds_data_coverage',
        'The selected period includes dates not covered by the supplied data. Meters cannot be marked as unobserved outside the dates in the file.',
        'reconciliation',
      );
    }
  }

  if (periodActive && usableRecords === 0) {
    findings.warn(
      'telemetry_no_records_in_period',
      'No telemetry rows with a valid Meter ID and date or time fall inside the selected period.',
      'reconciliation',
    );
  }

  if (suspectNumericIdRecords > 0) {
    findings.warn(
      'telemetry_numeric_identifier_risk',
      `${suspectNumericIdRecords} telemetry IDs were read as numbers and may have lost leading zeros.`,
      'reconciliation',
    );
  }

  if (invalidTimestampRecords > 0) {
    findings.warn(
      'telemetry_invalid_timestamps',
      `${invalidTimestampRecords} telemetry rows have a missing or unreadable date or time.`,
      'reconciliation',
    );
  }

  let observationWindow = null;
  const perMeterSample = [];
  if (perMeter.size > 0) {
    let first = null;
    let last = null;
    for (const [, value] of perMeter) {
      if (first === null || value.first < first) first = value.first;
      if (last === null || value.last > last) last = value.last;
    }
    observationWindow = { first: new Date(first).toISOString(), last: new Date(last).toISOString() };

    for (const [meterId, value] of perMeter) {
      if (perMeterSample.length >= LIMITS.perMeterSample) break;
      perMeterSample.push({
        meterId,
        first: new Date(value.first).toISOString(),
        last: new Date(value.last).toISOString(),
      });
    }
  }

  Object.assign(summary, {
    validIdRecords,
    invalidIdRecords,
    suspectNumericIdRecords,
    invalidTimestampRecords,
    usableRecords,
    uniqueObservedMeters: perMeter.size,
    dataCoverage: coverageFirst !== null ? { first: coverageFirst, last: coverageLast } : null,
    periodWithinCoverage,
    observationWindow,
    perMeterSample,
  });

  return { summary, idSet: new Set(perMeter.keys()), perMeter };
}

function analyzeRegistration(source, findings) {
  if (!source) return null;

  const fields = source.fields || {};
  const meterNumberField = selectField(fields, 'meterNumber');
  const replacedMeterField = selectField(fields, 'replacedMeter');

  const joinReason =
    'Registration has no validated key relationship to installation, HES or telemetry records, so its rows are never merged into any reconciliation population.';

  const summary = {
    supplied: true,
    label: labelOf(source, 'Registration records'),
    role: 'registration',
    fields: { meterNumber: meterNumberField, replacedMeter: replacedMeterField },
    idFieldSelected: Boolean(meterNumberField),
    totalRecords: source.records.length,
    validIdRecords: null,
    invalidIdRecords: null,
    distinctMeterNumbers: null,
    replacementRows: null,
    distinctReplacedMeters: null,
    joinStatus: 'not_joined',
    joinReason,
  };

  if (!meterNumberField) {
    findings.warn(
      'registration_field_selection_missing',
      'Registration source supplied without a selected meter number field; registration diagnostics are unavailable.',
      'registrationAppendix',
    );
    return { summary };
  }

  let valid = 0;
  let invalid = 0;
  const meterNumbers = new Set();
  const replacedMeters = new Set();
  let replacementRows = null;
  if (replacedMeterField) replacementRows = 0;

  for (const row of source.records) {
    const norm = normalizeMeterId(row?.[meterNumberField]);
    if (norm.status === 'invalid') invalid += 1;
    else {
      valid += 1;
      if (norm.status === 'valid') meterNumbers.add(norm.id);
    }

    if (replacedMeterField) {
      const rawReplaced = row?.[replacedMeterField];
      if (!isBlank(rawReplaced)) {
        replacementRows += 1;
        const replacedNorm = normalizeMeterId(rawReplaced);
        if (replacedNorm.status === 'valid') replacedMeters.add(replacedNorm.id);
      }
    }
  }

  Object.assign(summary, {
    validIdRecords: valid,
    invalidIdRecords: invalid,
    distinctMeterNumbers: meterNumbers.size,
    replacementRows,
    distinctReplacedMeters: replacedMeterField ? replacedMeters.size : null,
  });

  return { summary };
}

function buildMatchingAndUnobserved({ installation, telemetry, includeDetailSets = false }, findings) {
  const reasons = [];
  let status = 'valid';

  if (!installation || !telemetry) {
    status = 'invalid';
    reasons.push('Installation and telemetry sources are both required.');
    findings.block(
      'reconciliation_sources_missing',
      'Reconciliation requires both an installation source and a telemetry source; one or both were not supplied.',
      'reconciliation',
    );
  } else if (!installation.summary.idFieldSelected || !telemetry.summary.idFieldSelected) {
    const missing = [
      !installation.summary.idFieldSelected ? 'installation' : null,
      !telemetry.summary.idFieldSelected ? 'telemetry' : null,
    ].filter(Boolean);
    status = 'invalid';
    reasons.push('Meter ID field selection is missing on at least one source.');
    findings.block(
      'identifier_field_not_selected',
      `Meter ID field not selected for: ${missing.join(', ')}. Identifier mapping cannot be established.`,
      'reconciliation',
    );
  } else if (!telemetry.summary.timestampFieldSelected) {
    status = 'invalid';
    reasons.push('Telemetry cannot be scoped to an observation period.');
    findings.block(
      'telemetry_scope_field_missing',
      'Telemetry timestamp field not selected, so the observation period cannot be applied to reconciliation.',
      'reconciliation',
    );
  } else if (installation.summary.uniqueInstalledMeters === 0) {
    status = 'invalid';
    reasons.push('Installation source has no valid identifiers.');
    findings.block(
      'no_valid_identifiers_on_source',
      'Installation source produced no valid meter identifiers after normalization.',
      'reconciliation',
    );
  } else if (telemetry.summary.uniqueObservedMeters === null) {
    status = 'invalid';
    reasons.push('Telemetry source has no usable observed-meter summary.');
    findings.block(
      'no_valid_identifiers_on_source',
      'Telemetry source produced no usable observed-meter summary.',
      'reconciliation',
    );
  }

  const invalid = status === 'invalid';
  let matchedInstalledMeters = 0;
  let installedNotObserved = 0;
  let telemetryOnlyMeters = 0;
  let matchPercentage = null;
  let matchQuality = null;
  const unobservedSample = [];
  const unobservedIds = [];

  if (!invalid) {
    const installedIds = installation.idSet;
    const telemetryIds = telemetry.idSet;

    // Comparison runs only after both identifier fields were explicitly
    // selected and normalized. Identifier equivalence itself is asserted by
    // the caller through those selections; similarity of raw values is never
    // treated as proof of equivalence here.
    for (const meterId of installedIds) {
      if (telemetryIds.has(meterId)) {
        matchedInstalledMeters += 1;
      } else {
        installedNotObserved += 1;
        if (unobservedSample.length < LIMITS.unobservedSample) unobservedSample.push(meterId);
        if (includeDetailSets) unobservedIds.push(meterId);
      }
    }
    telemetryOnlyMeters = telemetryIds.size - matchedInstalledMeters;

    const uniqueInstalled = installation.summary.uniqueInstalledMeters;
    matchPercentage = uniqueInstalled > 0 ? Number(((matchedInstalledMeters / uniqueInstalled) * 100).toFixed(1)) : null;

    if (telemetry.summary.uniqueObservedMeters === 0) {
      matchQuality = 'insufficient_data';
    } else if (matchedInstalledMeters === 0) {
      matchQuality = 'zero';
    } else if (matchPercentage !== null && matchPercentage < LOW_OVERLAP_PCT) {
      matchQuality = 'low';
    } else {
      matchQuality = 'adequate';
    }

    if (matchedInstalledMeters === 0) {
      findings.block(
        'zero_overlap_requires_confirmation',
        telemetry.summary.uniqueObservedMeters === 0
          ? 'No telemetry meters were observed in the selected period, so no installed meter matched. This is not a successful reconciliation and requires confirmation before the report can proceed.'
          : 'No installed meter matched any telemetry-observed meter. Zero overlap requires investigation and confirmation before the report can proceed.',
        'reconciliation',
      );
    } else if (matchQuality === 'low') {
      findings.warn(
        'low_match_overlap',
        `Only ${matchPercentage}% of installed meters were observed in telemetry during the selected period (below ${LOW_OVERLAP_PCT}%); low overlap must not be read as a successful reconciliation.`,
        'reconciliation',
      );
    }
  }

  const suspectTotal =
    (installation?.summary.suspectNumericIdRecords || 0) + (telemetry?.summary.suspectNumericIdRecords || 0);
  if (!invalid && suspectTotal > 0) {
    status = 'ambiguous';
    reasons.push(
      `${suspectTotal} identifier(s) arrived as numeric values whose original leading zeros may already be lost, so string equality across the two sources is not fully trustworthy.`,
    );
  }

  const unobservedMeters = invalid
    ? null
    : {
        count: installedNotObserved,
        sample: unobservedSample,
        truncated: installedNotObserved > unobservedSample.length,
      };

  const matching = {
    status,
    trusted: status === 'valid',
    reasons,
    basis: 'caller_declared_field_equivalence',
    uniqueInstalledMeters: invalid ? null : installation.summary.uniqueInstalledMeters,
    uniqueTelemetryMeters: invalid ? null : telemetry.summary.uniqueObservedMeters,
    matchedInstalledMeters: invalid ? null : matchedInstalledMeters,
    installedNotObserved: invalid ? null : installedNotObserved,
    telemetryOnlyMeters: invalid ? null : telemetryOnlyMeters,
    matchPercentage: invalid ? null : matchPercentage,
    matchPercentageDenominator: 'unique_installed_meters',
    matchQuality: invalid ? null : matchQuality,
  };

  let detail = null;
  if (includeDetailSets && !invalid) {
    const installedIdSet = installation.idSet;
    const telemetryIdSet = telemetry.idSet;
    const telemetryOnlyIds = [];
    for (const meterId of telemetryIdSet) {
      if (!installedIdSet.has(meterId)) telemetryOnlyIds.push(meterId);
    }
    unobservedIds.sort();
    telemetryOnlyIds.sort();
    detail = { unobservedMeterIds: unobservedIds, telemetryOnlyMeterIds: telemetryOnlyIds };
  }

  return { matching, unobservedMeters, detail };
}

function buildSections({ installation, hes, telemetry, registration, matching, unobservedMeters, findings }) {
  const sections = {};

  const telemetryPeriodLimited = Boolean(
    telemetry &&
      (!telemetry.summary.periodSpecified || telemetry.summary.period === null || telemetry.summary.periodWithinCoverage === false),
  );

  let reconciliationStatus;
  let reconciliationSummary;
  const reconciliationNotes = [];

  if (matching.status === 'invalid') {
    reconciliationStatus = SECTION_STATUS.UNAVAILABLE;
    reconciliationSummary = 'Reconciliation could not be established from the supplied sources.';
    reconciliationNotes.push(matching.reasons[0] || 'Required source inputs are missing.');
  } else {
    const needsAttention =
      matching.status === 'ambiguous' ||
      matching.matchQuality === 'zero' ||
      matching.matchQuality === 'insufficient_data' ||
      Boolean(installation?.summary.populationAmbiguous);

    if (needsAttention) {
      reconciliationStatus = SECTION_STATUS.NEEDS_ATTENTION;
    } else if (matching.matchQuality === 'low' || telemetryPeriodLimited) {
      reconciliationStatus = SECTION_STATUS.READY_WITH_LIMITATIONS;
    } else {
      reconciliationStatus = SECTION_STATUS.READY;
    }

    reconciliationSummary =
      `${matching.matchedInstalledMeters} of ${matching.uniqueInstalledMeters} installed meter(s) ` +
      `(${matching.matchPercentage ?? 0}%) were observed in telemetry during the selected period.`;

    if (matching.status === 'ambiguous') {
      reconciliationNotes.push('Identifier mapping is ambiguous; match counts are not fully trusted.');
    }
    if (installation?.summary.populationAmbiguous) {
      reconciliationNotes.push('Conflicting installation records make the installed population ambiguous for the affected meters.');
    }
    if (telemetryPeriodLimited) {
      reconciliationNotes.push('Telemetry period selection limits what can be stated about unobserved meters.');
    }
  }

  sections.reconciliation = makeSection(reconciliationStatus, reconciliationSummary, reconciliationNotes);

  sections.unobservedMeters = makeSection(
    reconciliationStatus,
    unobservedMeters
      ? `${unobservedMeters.count} installed meters were not observed in telemetry during the selected period.`
      : 'Unobserved installed meters cannot be listed until reconciliation is established.',
    [...reconciliationNotes],
  );

  let hesStatus;
  let hesSummary;
  const hesNotes = [];

  if (!hes) {
    hesStatus = SECTION_STATUS.UNAVAILABLE;
    hesSummary = 'No HES communication source was supplied.';
  } else if (hes.summary.level === 'unknown') {
    hesStatus = SECTION_STATUS.UNAVAILABLE;
    hesSummary = 'The selected HES data does not include a usable date, meter count, or Meter ID column.';
    hesNotes.push('Choose a date, meter count, or Meter ID column from the HES data.');
  } else if (hes.summary.level === 'fleet_aggregate') {
    if (hes.summary.latestDate === null) {
      hesStatus = SECTION_STATUS.NEEDS_ATTENTION;
      hesSummary = 'Daily HES totals for all meters have no readable reporting date.';
      hesNotes.push('The latest date is taken from the dates in the data, not the row order.');
    } else if (hes.summary.counts === null || hes.summary.countsPlausible === false) {
      hesStatus = SECTION_STATUS.READY_WITH_LIMITATIONS;
      hesSummary = `Daily HES totals for all meters on ${hes.summary.latestDate} could not be confirmed.`;
    } else {
      hesStatus = SECTION_STATUS.READY;
      hesSummary =
        `Daily HES totals for all meters on ${hes.summary.latestDate}: ` +
        `${hes.summary.counts.communicating ?? 'n/a'} communicating, ` +
        `${hes.summary.counts.nonCommunicating ?? 'n/a'} not communicating, out of ${hes.summary.counts.installed ?? 'n/a'} installed.`;
    }
    hesNotes.push('This HES summary covers all meters together and cannot show each meter’s individual status.');
  } else {
    if (hes.summary.uniqueMeters === 0) {
      hesStatus = SECTION_STATUS.NEEDS_ATTENTION;
      hesSummary = 'HES data for individual meters has no valid Meter IDs.';
    } else if (!hes.summary.canShowPerMeterStatus) {
      hesStatus = SECTION_STATUS.READY_WITH_LIMITATIONS;
      hesSummary = `HES data covers ${hes.summary.uniqueMeters} meters, but the selected columns do not show each meter’s status.`;
    } else if (hes.summary.invalidDateRows > 0) {
      hesStatus = SECTION_STATUS.READY_WITH_LIMITATIONS;
      hesSummary = `HES data includes status for ${hes.summary.uniqueMeters} individual meters.`;
    } else {
      hesStatus = SECTION_STATUS.READY;
      hesSummary = `HES data includes status for ${hes.summary.uniqueMeters} individual meters.`;
    }
  }

  sections.hesSummary = makeSection(hesStatus, hesSummary, hesNotes);

  let exceptionStatus;
  let exceptionSummary;
  const exceptionNotes = [];

  const anySourceSupplied = Boolean(installation || hes || telemetry || registration);
  const invalidIdTotal =
    (installation?.summary.invalidIdRecords || 0) +
    (hes?.summary.invalidIdRecords || 0) +
    (telemetry?.summary.invalidIdRecords || 0) +
    (registration?.summary.invalidIdRecords || 0);
  const suspectTotal =
    (installation?.summary.suspectNumericIdRecords || 0) +
    (hes?.summary.suspectNumericIdRecords || 0) +
    (telemetry?.summary.suspectNumericIdRecords || 0);

  if (!anySourceSupplied) {
    exceptionStatus = SECTION_STATUS.UNAVAILABLE;
    exceptionSummary = 'No data was selected, so exception details are unavailable.';
  } else if (installation?.summary.populationAmbiguous) {
    exceptionStatus = SECTION_STATUS.NEEDS_ATTENTION;
    exceptionSummary = `${installation.summary.conflictingInstallationIds} installation IDs have different details and need review.`;
  } else if (
    invalidIdTotal > 0 ||
    suspectTotal > 0 ||
    hes?.summary.level === 'fleet_aggregate' ||
    installation?.summary.duplicateInstallationIds > 0
  ) {
    exceptionStatus = SECTION_STATUS.READY_WITH_LIMITATIONS;
    exceptionSummary = 'Exception details are available, with some limits in the selected data.';
    if (hes?.summary.level === 'fleet_aggregate') {
      exceptionNotes.push('Daily HES totals for all meters cannot show exceptions for individual meters.');
    }
    if (invalidIdTotal > 0) exceptionNotes.push(`${invalidIdTotal} rows have a blank or invalid Meter ID.`);
    if (suspectTotal > 0) exceptionNotes.push(`${suspectTotal} Meter IDs may have lost leading zeros.`);
  } else {
    exceptionStatus = SECTION_STATUS.READY;
    exceptionSummary = 'No Meter ID issues were found in the selected data.';
  }

  sections.exceptionDetails = makeSection(exceptionStatus, exceptionSummary, exceptionNotes);

  let registrationStatus;
  let registrationSummary;

  if (!registration) {
    registrationStatus = SECTION_STATUS.UNAVAILABLE;
    registrationSummary = 'No registration source was supplied.';
  } else if (!registration.summary.idFieldSelected) {
    registrationStatus = SECTION_STATUS.UNAVAILABLE;
    registrationSummary = 'No meter number column was selected from the registration data.';
  } else {
    registrationStatus = SECTION_STATUS.READY_WITH_LIMITATIONS;
    registrationSummary =
      `${registration.summary.distinctMeterNumbers} different meter numbers appear in ` +
      `${registration.summary.validIdRecords} rows with a valid Meter ID. Registration data stays separate.`;
  }
  sections.registrationAppendix = makeSection(registrationStatus, registrationSummary, [
    'Registration data does not change installed, HES, or telemetry totals.',
  ]);

  let execStatus;
  if (matching.status === 'invalid') {
    execStatus = SECTION_STATUS.UNAVAILABLE;
  } else if (
    findings.blockers.length > 0 ||
    [sections.reconciliation, sections.unobservedMeters, sections.hesSummary, sections.exceptionDetails].some(
      (section) => section.status === SECTION_STATUS.NEEDS_ATTENTION,
    )
  ) {
    execStatus = SECTION_STATUS.NEEDS_ATTENTION;
  } else if (
    [sections.reconciliation, sections.unobservedMeters, sections.hesSummary, sections.exceptionDetails].some(
      (section) => section.status === SECTION_STATUS.READY_WITH_LIMITATIONS || section.status === SECTION_STATUS.UNAVAILABLE,
    )
  ) {
    execStatus = SECTION_STATUS.READY_WITH_LIMITATIONS;
  } else {
    execStatus = SECTION_STATUS.READY;
  }

  const execSummary =
    execStatus === SECTION_STATUS.UNAVAILABLE
      ? 'Reconciliation summary is unavailable because the required sources could not be reconciled.'
      : `Reconciliation of ${matching.uniqueInstalledMeters ?? 0} installed meter(s) against ` +
        `${matching.uniqueTelemetryMeters ?? 0} telemetry-observed meter(s): ` +
        `${matching.matchedInstalledMeters ?? 0} matched, ` +
        `${matching.installedNotObserved ?? 0} installed not observed, ` +
        `${matching.telemetryOnlyMeters ?? 0} telemetry-only.`;

  sections.execSummary = makeSection(execStatus, execSummary, [
    `Blockers: ${findings.blockers.length}. Warnings: ${findings.warnings.length}.`,
  ]);

  return sections;
}

/**
 * Build the full reconciliation DTO for the report wizard (Stage 1 core).
 *
 * @param {object} input Caller-supplied sources with explicit field selections.
 * @param {object} [input.installation] `{ label?, records, fields: { meterId, installedOn? } }`
 * @param {object} [input.hes] `{ label?, level?, records, fields: { date?, installed?, communicating?, nonCommunicating?, meterId?, status? } }`
 * @param {object} [input.telemetry] `{ label?, records, fields: { meterId?, timestamp? }, period?: { from?, to? } }`
 * @param {object} [input.registration] `{ label?, records, fields: { meterNumber?, replacedMeter? } }`
 * @returns {object} JSON-serializable DTO: `{ sources, matching, sections, unobservedMeters, blockers, warnings }`.
 * @throws {Error} When the input shape is structurally invalid (non-array records, non-object fields).
 */
export function computeMeterReconciliation(input, options = {}) {
  const includeDetailSets = options.includeDetailSets === true;
  assertSourceShape(input);

  const findings = createFindings();
  const installation = analyzeInstallation(input.installation, findings);
  const hes = analyzeHes(input.hes, findings);
  const telemetry = analyzeTelemetry(input.telemetry, findings);
  const registration = analyzeRegistration(input.registration, findings);

  const { matching, unobservedMeters, detail } = buildMatchingAndUnobserved(
    { installation, telemetry, includeDetailSets },
    findings,
  );

  const sections = buildSections({ installation, hes, telemetry, registration, matching, unobservedMeters, findings });

  return {
    sources: {
      installation: installation ? installation.summary : null,
      hes: hes ? hes.summary : null,
      telemetry: telemetry ? telemetry.summary : null,
      registration: registration ? registration.summary : null,
    },
    matching,
    sections,
    unobservedMeters,
    blockers: findings.blockers,
    warnings: findings.warnings,
    ...(detail
      ? {
          detail: {
            unobservedMeterIds: detail.unobservedMeterIds,
            telemetryOnlyMeterIds: detail.telemetryOnlyMeterIds,
            exceptions: buildExceptionRows(detail, installation, telemetry),
          },
        }
      : {}),
  };
}

function buildExceptionRows(detail, installation, telemetry) {
  const rows = [];
  for (const meterId of detail.unobservedMeterIds) {
    const group = installation?.groups?.get(meterId);
    rows.push({
      meterId,
      classification: 'installed_not_observed',
      installedOn: group?.installedOn ?? null,
      installationRecordCount: group?.count ?? null,
      conflictingInstallationRecord: group?.conflicting === true,
      telemetryFirstSeen: null,
      telemetryLastSeen: null,
    });
  }
  for (const meterId of detail.telemetryOnlyMeterIds) {
    const perMeter = telemetry?.perMeter?.get(meterId);
    rows.push({
      meterId,
      classification: 'telemetry_only',
      installedOn: null,
      installationRecordCount: 0,
      conflictingInstallationRecord: false,
      telemetryFirstSeen: perMeter ? new Date(perMeter.first).toISOString() : null,
      telemetryLastSeen: perMeter ? new Date(perMeter.last).toISOString() : null,
    });
  }
  rows.sort((a, b) => (a.meterId < b.meterId ? -1 : a.meterId > b.meterId ? 1 : 0));
  return rows;
}
