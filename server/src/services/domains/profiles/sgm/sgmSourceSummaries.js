import {
  describeDateFormat,
  iterateSheetRows,
  resolveSourceFields,
  toCount,
  toDateKey,
  toText,
  topCounts,
} from '../../sheetReader.js';

const HES_FLEET_FIELD_SPECS = {
  date: [/^date\s*\/?\s*parameter$/i, /^date$/i, /date/i, /parameter/i, /day/i, /month/i],
  installed: [/^installed$/i, /installed/i],
  communicating: [/^comm\.?$/i, /^communicating$/i, /^communicating meters$/i],
  nonCommunicating: [/^non\s*comm\.?$/i, /^non communicating$/i],
  rawCommunicationRate: [/^comm\.?\s*%$/i, /^communicating\s*%$/i, /^comm.*%/i],
};

const INSTALLATION_FIELD_SPECS = {
  meterId: [/^meter id$/i, /meter.*(id|number|no)/i],
  installedOn: [/instal/i, /commission/i],
  customerId: [/^customer id$/i, /customer/i],
};

const COMMAND_FIELD_SPECS = {
  meterId: [/^meter id$/i, /meter.*(id|number|no)/i],
  status: [/^status$/i, /status/i],
  eventName: [/^event name$/i, /event.*name/i, /command/i],
  keepRemove: [/^keep\s*remove$/i, /^keep remove/i],
  logDateTime: [/^log datetime$/i, /log date/i, /date/i],
};

/**
 * Installed fleet from the HES installation ledger.
 *
 * The count is the number of distinct meter identifiers in the ledger. It is an
 * HES-reported population and is never inferred from telemetry.
 */
export async function computeInstallationSummary(uploadId, sourceRef) {
  const sheet = sourceRef.primarySheetDocument;
  if (!sheet) return null;
  const fields = resolveSourceFields(sheet, INSTALLATION_FIELD_SPECS);
  if (!fields.meterId.key) return null;

  const meterIds = new Set();
  const customerIds = new Set();
  let totalRows = 0;
  let datedRows = 0;
  let earliest = null;
  let latest = null;
  let dateFormat = 'unknown';

  for await (const row of iterateSheetRows(uploadId, sheet.sheetName)) {
    const meterId = toText(row[fields.meterId.key]);
    if (!meterId) continue;
    totalRows += 1;
    meterIds.add(meterId);
    if (fields.customerId.key) {
      const customerId = toText(row[fields.customerId.key]);
      if (customerId) customerIds.add(customerId);
    }
    if (fields.installedOn.key) {
      const raw = row[fields.installedOn.key];
      if (dateFormat === 'unknown') dateFormat = describeDateFormat(raw);
      const key = toDateKey(raw);
      if (key) {
        datedRows += 1;
        if (!earliest || key < earliest) earliest = key;
        if (!latest || key > latest) latest = key;
      }
    }
  }

  return {
    source: 'HES installation ledger',
    sourceSheet: sheet.sheetName,
    role: 'hes_installation_ledger',
    installedMeters: meterIds.size,
    ledgerRows: totalRows,
    distinctCustomerCount: customerIds.size,
    datedRowCount: datedRows,
    installationDateRange: earliest || latest ? { from: earliest, to: latest } : null,
    installationDateFormat: dateFormat,
    population: 'hes_reported_installed_fleet',
    populationNote:
      'Installed fleet is the distinct meter count reported by the HES installation ledger, not a telemetry-derived value.',
  };
}

/**
 * Latest installed and communication status from the HES aggregate sheets.
 *
 * Every validated aggregate sheet contributes to one dated population and the
 * reported status is the row on the maximum date across that population.
 */
export async function computeHesFleetSummary(uploadId, sourceRef) {
  const documents = sourceRef.sheetDocuments || [];
  if (!documents.length) return null;

  let latest = null;
  let datedRows = 0;
  let rowsWithoutDate = 0;
  let earliest = null;
  const contributingSheets = [];
  const unresolvedDateRows = [];

  for (const sheet of documents) {
    const fields = resolveSourceFields(sheet, HES_FLEET_FIELD_SPECS);
    if (!fields.date.key || !fields.installed.key) {
      contributingSheets.push({
        sheetName: sheet.sheetName,
        usable: false,
        reason: 'Missing a resolvable date/parameter or installed column.',
        resolvedFields: fields,
      });
      continue;
    }

    contributingSheets.push({
      sheetName: sheet.sheetName,
      usable: true,
      rowCount: sheet.rowCount,
      resolvedFields: fields,
    });

    for await (const row of iterateSheetRows(uploadId, sheet.sheetName)) {
      const rawDate = toText(row[fields.date.key]);
      const dateKey = toDateKey(row[fields.date.key]);
      if (!dateKey) {
        // Spill rows carry multi-line detail without their own date. They are
        // counted and reported instead of being treated as dated aggregates.
        rowsWithoutDate += 1;
        if (rawDate && unresolvedDateRows.length < 5) {
          unresolvedDateRows.push({ sheetName: sheet.sheetName, value: rawDate.slice(0, 60) });
        }
        continue;
      }
      datedRows += 1;
      if (!earliest || dateKey < earliest) earliest = dateKey;
      if (latest && dateKey < latest.date) continue;

      const installed = toCount(row[fields.installed.key]);
      const communicating = fields.communicating.key ? toCount(row[fields.communicating.key]) : null;
      const nonCommunicating = fields.nonCommunicating.key ? toCount(row[fields.nonCommunicating.key]) : null;
      const rawCommunicationRate = fields.rawCommunicationRate.key ? toCount(row[fields.rawCommunicationRate.key]) : null;

      if (!latest || dateKey > latest.date) {
        latest = { date: dateKey, installed, communicating, nonCommunicating, rawCommunicationRate, sheetName: sheet.sheetName };
      } else if (dateKey === latest.date && latest.sheetName !== sheet.sheetName) {
        // Same calendar day across two sheets: prefer the row carrying a parsed
        // communicating count, then the first sheet in workbook order.
        const better = (latest.communicating === null && communicating !== null);
        if (better) {
          latest = { date: dateKey, installed, communicating, nonCommunicating, rawCommunicationRate, sheetName: sheet.sheetName };
        }
      }
    }
  }

  if (!latest) return null;

  const installed = latest.installed;
  const communicating = latest.communicating ?? (installed !== null && latest.nonCommunicating !== null ? installed - latest.nonCommunicating : null);
  const communicationPercentage =
    installed && installed > 0 && communicating !== null
      ? Number(((communicating / installed) * 100).toFixed(1))
      : null;

  return {
    source: 'HES communication report',
    role: 'hes_fleet_aggregate',
    latestDate: latest.date,
    latestRowSource: latest.sheetName,
    installedMeters: installed,
    communicatingMeters: communicating,
    nonCommunicatingMeters: latest.nonCommunicating,
    communicationPercentage,
    communicationPercentageBasis: 'communicating_meters_divided_by_installed_meters_on_latest_date',
    rawCommunicationValue: latest.rawCommunicationRate,
    rawCommunicationValueNote:
      'The source percentage column stores a mixed representation (0-1 fraction or percent text) and is preserved verbatim rather than interpreted.',
    dateRange: earliest ? { from: earliest, to: latest.date } : null,
    datedRowCount: datedRows,
    rowsWithoutDate,
    contributingSheets,
    unresolvedDateSample: unresolvedDateRows,
    population: 'hes_reported_fleet_aggregate',
    populationNote:
      'Installed and communication counts are HES-reported aggregate figures. They are not derived from meter telemetry and are not joined to telemetry records.',
  };
}

/**
 * Command records from the HES command log. Rows are commands, not meters and
 * not events.
 */
export async function computeCommandSummary(uploadId, sourceRef) {
  const documents = sourceRef.sheetDocuments || [];
  const statuses = new Map();
  const eventNames = new Map();
  const keepRemove = new Map();
  const meterIds = new Set();
  let totalRows = 0;
  let undatedRows = 0;
  let dateFormat = 'unknown';

  for (const sheet of documents) {
    const fields = resolveSourceFields(sheet, COMMAND_FIELD_SPECS);
    if (!fields.status.key) continue;

    for await (const row of iterateSheetRows(uploadId, sheet.sheetName)) {
      totalRows += 1;
      const status = toText(row[fields.status.key]);
      if (status) statuses.set(status, (statuses.get(status) || 0) + 1);
      if (fields.eventName.key) {
        const eventName = toText(row[fields.eventName.key]);
        if (eventName) eventNames.set(eventName, (eventNames.get(eventName) || 0) + 1);
      }
      if (fields.keepRemove.key) {
        const kr = toText(row[fields.keepRemove.key]);
        if (kr) keepRemove.set(kr, (keepRemove.get(kr) || 0) + 1);
      }
      if (fields.meterId.key) {
        const meterId = toText(row[fields.meterId.key]);
        if (meterId) meterIds.add(meterId);
      }
      if (fields.logDateTime.key) {
        const raw = row[fields.logDateTime.key];
        if (dateFormat === 'unknown') dateFormat = describeDateFormat(raw);
        if (!toDateKey(raw) && toText(raw)) undatedRows += 1;
      }
    }
  }

  if (!totalRows) return null;

  return {
    source: 'HES command log',
    role: 'hes_command_log',
    totalCommandRows: totalRows,
    statusCounts: topCounts(statuses, 25),
    eventNameCounts: topCounts(eventNames, 25),
    keepRemoveCounts: topCounts(keepRemove, 10),
    distinctMeterCountInCommands: meterIds.size,
    logDateTimeFormat: dateFormat,
    rowsWithUnparsedLogDateTime: undatedRows,
    population: 'command_records',
    populationNote:
      'Each row is one command record. Command counts are not meter counts and not validated events.',
  };
}
