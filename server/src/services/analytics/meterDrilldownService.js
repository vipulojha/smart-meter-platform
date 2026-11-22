import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import AnalyticsSheet from '../../models/AnalyticsSheet.js';
import { assertCanAccessDataset } from '../datasets/datasetAccessService.js';
import { getDomainProfile, resolveDomainContext } from '../domains/domainRegistry.js';
import { SGM_SOURCE_ROLES } from '../domains/profiles/sgm/sgmDomainProfile.js';
import { METER_FLAG_CODE_VALUES, evaluateMeterFlags } from '../domains/profiles/sgm/telemetryFlags.js';
import { TELEMETRY_RESOLVER_MODE, resolveTelemetryFields } from '../domains/telemetryFields.js';
import { OPERATIONAL_THRESHOLDS } from './domainConstants.js';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
const MAX_SEARCH_LENGTH = 64;
const MAX_FILTER_VALUES = 20;
const INDEX_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHED_INDEXES = 8;

const TELEMETRY_FIELD_SPECS = {
  meterId: [/^meter id$/i, /meter.*(id|number|no)/i, /^meter$/i],
  dateRx: [/^date.*rx$/i, /date.*rx/i, /^date$/i],
  timeRx: [/^time.*rx$/i, /time.*rx/i, /timerx/i],
  recordNo: [/^record.*no$/i, /^record/i],
  gasConsumption: [/gas.*consum/i, /consum.*m3/i, /consum/i],
  totalConsumption: [/total.*consum/i],
  batteryVoltage: [/battery.*volt/i, /volt/i],
  rssi: [/rssi/i],
  temperature: [/temp/i],
  accountBalance: [/account.*balance/i, /^balance$/i],
  eBalance: [/e.*balance/i],
  tariff: [/tarr?iff.*name/i, /tariff/i],
  sovStatus: [/sov.*status/i, /^sov/i],
  batteryRemoveTamper: [/battery.*remove/i],
  sovTamper: [/sov.*tamper/i],
  excessiveFlow: [/excessive.*flow/i],
  unmountedTamper: [/unmount.*tamper/i],
  caseTamper: [/case.*tamper/i],
  invalidUserTamper: [/invalid.*user/i],
  magnetTamper: [/magnet.*tamper/i],
};

function normalizeToken(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[()[\]{}/\\%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Legacy resolver, retained as the rollback path for the canonical resolver.
 * The canonical resolver in `domains/telemetryFields.js` replaces it.
 */
function resolveLegacyKeys(sheet) {
  const fields = Array.isArray(sheet?.fields) ? sheet.fields : [];
  const keys = {};
  for (const [logical, patterns] of Object.entries(TELEMETRY_FIELD_SPECS)) {
    let hit = null;
    for (const pattern of patterns) {
      hit = fields.find((field) => pattern.test(normalizeToken(field?.key)) || pattern.test(normalizeToken(field?.label)));
      if (hit) break;
    }
    keys[logical] = hit?.key || null;
  }
  return keys;
}

function resolveTelemetryResolution(sheet) {
  if (TELEMETRY_RESOLVER_MODE === 'legacy') {
    return {
      schemaAvailable: Array.isArray(sheet?.fields) && sheet.fields.length > 0,
      keys: resolveLegacyKeys(sheet),
      unresolved: [],
      ambiguous: [],
    };
  }
  return resolveTelemetryFields(sheet);
}

const indexCache = new Map();

function cacheKey(uploadId, sheetName) {
  return `${uploadId}:${sheetName}`;
}

function readCachedIndex(key) {
  const entry = indexCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    indexCache.delete(key);
    return null;
  }
  return entry;
}

function writeCachedIndex(key, value) {
  if (indexCache.size >= MAX_CACHED_INDEXES) {
    const oldest = indexCache.keys().next().value;
    if (oldest !== undefined) indexCache.delete(oldest);
  }
  indexCache.set(key, { ...value, expiresAt: Date.now() + INDEX_CACHE_TTL_MS });
}

export function clearMeterDrilldownCache() {
  indexCache.clear();
}

/**
 * Build (or reuse) the latest-per-meter index for a telemetry sheet.
 *
 * The scan is the same streaming pattern the operational summary uses, so memory
 * stays bounded by the number of distinct observed meters rather than by the
 * number of telemetry rows.
 */
async function buildMeterIndex(uploadId, sheet) {
  const resolution = resolveTelemetryResolution(sheet);
  const keys = resolution.keys;
  if (!keys.meterId) return null;

  const latestPerMeter = new Map();
  const dateCounts = new Map();
  let totalRecords = 0;
  let tamperIndicatorRows = 0;

  for await (const chunk of AnalyticsChunk.find({ uploadId, sheetName: sheet.sheetName })
    .sort({ chunkIndex: 1 })
    .lean()
    .cursor()) {
    for (const row of chunk.rows) {
      totalRecords += 1;

      const meterId = String(row[keys.meterId] || '').trim();
      if (!meterId) continue;

      let dateRx = '';
      if (row[keys.dateRx] instanceof Date) dateRx = row[keys.dateRx].toISOString().slice(0, 10);
      else if (typeof row[keys.dateRx] === 'string') dateRx = row[keys.dateRx].slice(0, 10);

      if (dateRx) dateCounts.set(dateRx, (dateCounts.get(dateRx) || 0) + 1);

      const tamperColumns = [
        keys.batteryRemoveTamper,
        keys.caseTamper,
        keys.sovTamper,
        keys.excessiveFlow,
        keys.unmountedTamper,
        keys.invalidUserTamper,
        keys.magnetTamper,
      ].filter(Boolean);
      if (tamperColumns.some((column) => Number(row[column]) > 0)) tamperIndicatorRows += 1;

      const timeRx = String(row[keys.timeRx] || '');
      const recordNo = Number(row[keys.recordNo]) || 0;
      const sortKey = `${dateRx}T${timeRx}#${String(recordNo).padStart(6, '0')}`;

      const existing = latestPerMeter.get(meterId);
      if (existing && existing.sortKey >= sortKey) continue;

      latestPerMeter.set(meterId, {
        sortKey,
        meterId,
        dateRx,
        timeRx,
        recordNo,
        gasConsumption: Number(row[keys.gasConsumption]) || 0,
        totalConsumption: Number(row[keys.totalConsumption]) || 0,
        accountBalance: Number(row[keys.accountBalance]),
        eBalance: Number(row[keys.eBalance]),
        sovStatus: String(row[keys.sovStatus] || 'Unknown').trim(),
        batteryVoltage: Number(row[keys.batteryVoltage]),
        rssi: Number(row[keys.rssi]),
        temperature: Number(row[keys.temperature]),
        tariff: String(row[keys.tariff] || 'Standard').trim(),
        batteryRemoveTamper: Number(row[keys.batteryRemoveTamper]) || 0,
        sovTamper: Number(row[keys.sovTamper]) || 0,
        excessiveGasFlow: Number(row[keys.excessiveFlow]) || 0,
        unmountedTamper: Number(row[keys.unmountedTamper]) || 0,
        caseTamper: Number(row[keys.caseTamper]) || 0,
        invalidUserTamper: Number(row[keys.invalidUserTamper]) || 0,
        magnetTamper: Number(row[keys.magnetTamper]) || 0,
      });
    }
  }

  const latestDate = [...dateCounts.keys()].sort().pop() || '';
  const meters = [...latestPerMeter.values()]
    .sort((a, b) => a.meterId.localeCompare(b.meterId))
    .map((meter) => {
      const flags = evaluateMeterFlags(meter, latestDate);
      return {
        meterId: meter.meterId,
        lastSeen: meter.dateRx || null,
        lastSeenTime: meter.timeRx || null,
        reportingOnLatestDate: meter.dateRx === latestDate,
        sovStatus: meter.sovStatus,
        batteryVoltageV: Number.isNaN(meter.batteryVoltage) ? null : meter.batteryVoltage,
        accountBalanceInr: Number.isNaN(meter.accountBalance) ? null : meter.accountBalance,
        eBalanceInr: Number.isNaN(meter.eBalance) ? null : meter.eBalance,
        temperatureC: Number.isNaN(meter.temperature) ? null : meter.temperature,
        rssiRaw: Number.isNaN(meter.rssi) ? null : meter.rssi,
        gasConsumptionM3: meter.gasConsumption,
        totalConsumptionM3: meter.totalConsumption,
        tariff: meter.tariff,
        tamperIndicators: {
          batteryRemove: meter.batteryRemoveTamper,
          sov: meter.sovTamper,
          excessiveFlow: meter.excessiveGasFlow,
          unmounted: meter.unmountedTamper,
          case: meter.caseTamper,
          invalidUser: meter.invalidUserTamper,
          magnet: meter.magnetTamper,
        },
        flags: flags.map((flag) => flag.label),
        flagCodes: flags.map((flag) => flag.code),
        flagDetails: flags,
        exceptionCount: flags.length,
      };
    });

  return {
    sheetName: sheet.sheetName,
    latestDate,
    totalRecords,
    tamperIndicatorRows,
    meters,
    fieldResolution: {
      schemaAvailable: resolution.schemaAvailable,
      unresolved: resolution.unresolved,
      ambiguous: resolution.ambiguous,
    },
  };
}

function parseList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  return value.split(',').map((entry) => entry.trim()).filter(Boolean);
}

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

/**
 * Owner-scoped, bounded meter-level investigation.
 *
 * Only meter-level telemetry supports drilldown. Aggregate HES sheets, command
 * logs, and registration ledgers are rejected explicitly instead of returning an
 * empty result that would read as "no problems".
 */
export async function getMeterDrilldown(uploadId, query = {}, access) {
  const upload = await assertCanAccessDataset(uploadId, access);
  const sheets = await AnalyticsSheet.find({ uploadId: upload._id }).sort({ sheetIndex: 1 }).lean();
  const context = resolveDomainContext({ sheets });
  const telemetrySource = context.sources[SGM_SOURCE_ROLES.TELEMETRY];

  if (context.profileId !== 'sgm') {
    throw createHttpError(
      422,
      'Meter-level drilldown is available for the SGM telemetry domain only.',
      'DRILLDOWN_DOMAIN_UNAVAILABLE',
    );
  }

  if (!telemetrySource) {
    const roles = Object.keys(context.sources).join(', ') || 'none';
    throw createHttpError(
      422,
      `This dataset has no meter-level telemetry source (detected SGM sources: ${roles}). Aggregate, command, and registration sources are reported at population level only.`,
      'DRILLDOWN_SOURCE_UNAVAILABLE',
    );
  }

  const requestedSheet = typeof query.sheet === 'string' && query.sheet.trim() ? query.sheet.trim() : null;
  if (requestedSheet && requestedSheet !== telemetrySource.primarySheet) {
    throw createHttpError(
      400,
      `Sheet "${requestedSheet}" is not the telemetry source. Use the metadata default sheet "${telemetrySource.primarySheet}".`,
      'DRILLDOWN_SHEET_NOT_TELEMETRY',
    );
  }

  const sheet = sheets.find((entry) => entry.sheetName === telemetrySource.primarySheet);
  const key = cacheKey(upload._id.toString(), telemetrySource.primarySheet);
  let index = readCachedIndex(key);
  if (!index) {
    index = await buildMeterIndex(upload._id, sheet);
    if (!index) {
      throw createHttpError(422, 'The telemetry source has no resolvable meter identifier column.', 'DRILLDOWN_NO_METER_KEY');
    }
    writeCachedIndex(key, index);
  }

  const search = typeof query.search === 'string' ? query.search.trim().slice(0, MAX_SEARCH_LENGTH).toLowerCase() : '';
  const flagFilter = parseList(query.flags).slice(0, MAX_FILTER_VALUES);
  const sovFilter = parseList(query.sovStatus).slice(0, MAX_FILTER_VALUES);
  const lastSeenFrom = typeof query.lastSeenFrom === 'string' ? query.lastSeenFrom.slice(0, 10) : '';
  const lastSeenTo = typeof query.lastSeenTo === 'string' ? query.lastSeenTo.slice(0, 10) : '';
  const onlyExceptions = ['1', 'true', 'yes'].includes(String(query.onlyExceptions || '').toLowerCase());

  for (const code of flagFilter) {
    if (!METER_FLAG_CODE_VALUES.includes(code)) {
      throw createHttpError(400, `Unknown flag code "${code}".`, 'DRILLDOWN_INVALID_FLAG');
    }
  }

  let filtered = index.meters;
  if (search) filtered = filtered.filter((meter) => meter.meterId.toLowerCase().includes(search));
  if (flagFilter.length) {
    filtered = filtered.filter((meter) => flagFilter.every((code) => meter.flagCodes.includes(code)));
  }
  if (sovFilter.length) {
    filtered = filtered.filter((meter) => sovFilter.includes(meter.sovStatus));
  }
  if (lastSeenFrom) filtered = filtered.filter((meter) => meter.lastSeen && meter.lastSeen >= lastSeenFrom);
  if (lastSeenTo) filtered = filtered.filter((meter) => meter.lastSeen && meter.lastSeen <= lastSeenTo);
  if (onlyExceptions) filtered = filtered.filter((meter) => meter.exceptionCount > 0);

  const pageSize = clampInteger(query.pageSize, DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
  const page = clampInteger(query.page, 1, 1, 100000);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const offset = (page - 1) * pageSize;
  const items = filtered.slice(offset, offset + pageSize);

  const profile = getDomainProfile(context.profileId);

  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    domainMode: context.domainMode,
    domainProfile: { id: profile.id, label: profile.label },
    source: {
      role: telemetrySource.role,
      label: telemetrySource.label,
      sheetName: telemetrySource.primarySheet,
      detectionConfidence: telemetrySource.detectionConfidence,
    },
    population: {
      observedMeters: index.meters.length,
      latestReportingDate: index.latestDate,
      totalTelemetryRecords: index.totalRecords,
      tamperIndicatorRowCount: index.tamperIndicatorRows,
      note: 'Observed meters come from telemetry. They are not the HES installed fleet.',
    },
    filters: {
      search,
      flags: flagFilter,
      sovStatus: sovFilter,
      lastSeenFrom: lastSeenFrom || null,
      lastSeenTo: lastSeenTo || null,
      onlyExceptions,
    },
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      hasMore: offset + items.length < total,
      maxPageSize: MAX_PAGE_SIZE,
    },
    availableFlags: METER_FLAG_CODE_VALUES,
    thresholds: OPERATIONAL_THRESHOLDS,
    fieldResolution: index.fieldResolution,
    items,
  };
}

function clampInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}
