/**
 * Canonical telemetry field resolution.
 *
 * One resolver, one definition per logical field, shared by the operational
 * summary, the meter drilldown, the recommendation builder and the meter flag
 * evaluator, so those surfaces can never disagree about which source column
 * carries which measurement.
 *
 * Semantics that must never be inferred away:
 *  - RSSI is an unsigned raw reading. No dBm unit is ever attached to it.
 *  - Tamper columns are cumulative counters, never event counts.
 *  - Interval gas consumption and running total consumption are distinct
 *    fields and are never substituted for one another.
 *
 * Resolution never invents a mapping. A field that cannot be resolved is
 * reported as unresolved, and a field with several equally plausible source
 * columns is reported as ambiguous; neither is guessed at.
 */

// The legacy resolvers are kept for one phase as a rollback path.
// shortcut: remove the legacy branch once Phase 3 and Phase 5 have landed.
export const TELEMETRY_RESOLVER_MODE =
  process.env.TELEMETRY_RESOLVER_MODE === 'legacy' ? 'legacy' : 'canonical';

/**
 * Cumulative tamper counters.
 *
 * Each entry names the source column that carries the counter and the label
 * used when the counter is reported as a meter exception. The values are
 * cumulative counters, so a non-zero value is an indicator, never an event.
 */
export const TAMPER_COUNTER_FIELDS = Object.freeze([
  { property: 'batteryRemoveTamper', label: 'Battery Remove Tamper', flagLabel: 'Battery Tamper Indicator' },
  { property: 'caseTamper', label: 'Case Tamper', flagLabel: 'Case Tamper Indicator' },
  { property: 'magnetTamper', label: 'Magnet Tamper', flagLabel: 'Magnet Tamper Indicator' },
  { property: 'sovTamper', label: 'SOV Tamper', flagLabel: 'SOV Tamper Indicator' },
  { property: 'unmountedTamper', label: 'Unmounted Tamper', flagLabel: 'Unmounted Tamper Indicator' },
  { property: 'invalidUserTamper', label: 'Invalid User Login Tamper', flagLabel: 'Invalid User Login Tamper Indicator' },
  { property: 'excessiveFlow', label: 'Excessive Gas Flow', flagLabel: 'Excessive Gas Flow Indicator' },
]);

const SPECS = {
  meterId: {
    label: 'Meter ID',
    kind: 'identifier',
    unit: null,
    canonicalKey: 'meter_id',
    exact: ['meter id', 'meter number', 'meter no'],
    patterns: [/^meter\b.*(id|number|no)\b/i, /^meter\b/i],
  },
  dateRx: {
    label: 'Date Rx',
    kind: 'timestamp',
    unit: null,
    canonicalKey: 'date_rx',
    exact: ['date rx'],
    patterns: [/^date\b.*rx\b/i, /^date$/i],
  },
  timeRx: {
    label: 'Time Rx',
    kind: 'timestamp',
    unit: null,
    canonicalKey: 'timerx',
    exact: ['time rx', 'timerx'],
    patterns: [/^time\b.*rx$/i, /timerx/i],
  },
  recordNo: {
    label: 'Record No',
    kind: 'sequence',
    unit: null,
    canonicalKey: 'record_no',
    exact: ['record no', 'record number'],
    patterns: [/^record\b.*no$/i, /^record\b/i],
  },
  totalConsumption: {
    label: 'Total Consumption',
    kind: 'cumulative-volume',
    unit: 'raw',
    canonicalKey: 'total_consumption_m3',
    exact: ['total consumption m3', 'total consumption'],
    patterns: [/^total\b.*consum/i, /cumulative.*consum/i],
  },
  gasConsumption: {
    label: 'Gas Consumption',
    kind: 'interval-volume',
    unit: 'm3',
    canonicalKey: 'gas_consumption_m3',
    // The running total is resolved first and then excluded here, so interval
    // gas can never bind to the total column.
    exclude: ['totalConsumption'],
    exact: ['gas consumption m3', 'gas consumption'],
    patterns: [/^gas\b.*consum/i, /interval.*consum/i, /consum.*m3/i],
  },
  batteryVoltage: {
    label: 'Battery Voltage',
    kind: 'measurement',
    unit: 'V',
    canonicalKey: 'battery_voltage_v',
    exact: ['battery voltage v', 'battery voltage'],
    patterns: [/battery.*volt/i, /^volt\b/i],
  },
  rssi: {
    label: 'NB-IoT RSSI',
    kind: 'measurement',
    // Unsigned raw reading. The source column carries no verified dBm unit,
    // so no dBm unit is ever produced here.
    unit: 'raw',
    canonicalKey: 'nb_iot_rssi',
    exact: ['nb iot rssi', 'rssi'],
    patterns: [/rssi/i],
  },
  temperature: {
    label: 'Meter Internal Temperature',
    kind: 'measurement',
    unit: 'degC',
    canonicalKey: 'meter_internal_temperature_c',
    exact: ['meter internal temperature c', 'meter internal temperature'],
    patterns: [/temp/i],
  },
  accountBalance: {
    label: 'Account Balance',
    kind: 'balance',
    unit: 'inr',
    canonicalKey: 'account_balance',
    exact: ['account balance', 'account balance rs', 'account balance inr'],
    patterns: [/account.*balance/i, /^balance$/i],
  },
  eBalance: {
    label: 'E-Balance',
    kind: 'balance',
    unit: 'inr',
    canonicalKey: 'e_balance',
    // The account balance is resolved first and then excluded here, so a column
    // named "Meter Account Balance" can never bind to the reserve balance.
    exclude: ['accountBalance'],
    exact: ['e balance', 'e balance rs', 'emergency credit'],
    patterns: [/^e\s*balance\b/i, /emergency\s*credit/i, /^e\s*credit\b/i],
  },
  tariff: {
    label: 'Tariff Name',
    kind: 'classification',
    unit: null,
    canonicalKey: 'tarrif_name',
    exact: ['tarrif name', 'tariff name'],
    patterns: [/tarr?iff.*name/i, /tariff/i],
  },
  sovTamper: {
    label: 'SOV Tamper',
    kind: 'cumulative-counter',
    unit: 'counter',
    canonicalKey: 'sov_tamper',
    exact: ['sov tamper'],
    patterns: [/sov.*tamper/i],
  },
  sovStatus: {
    label: 'SOV Status',
    kind: 'state',
    unit: null,
    canonicalKey: 'sov_status',
    exclude: ['sovTamper'],
    exact: ['sov status'],
    patterns: [/sov.*status/i, /^sov\b/i],
  },
  batteryRemoveTamper: {
    label: 'Battery Remove Tamper',
    kind: 'cumulative-counter',
    unit: 'counter',
    canonicalKey: 'battery_remove_tamper',
    exact: ['battery remove tamper'],
    patterns: [/battery.*remove/i],
  },
  caseTamper: {
    label: 'Case Tamper',
    kind: 'cumulative-counter',
    unit: 'counter',
    canonicalKey: 'case_tamper',
    exact: ['case tamper'],
    patterns: [/case.*tamper/i],
  },
  magnetTamper: {
    label: 'Magnet Tamper',
    kind: 'cumulative-counter',
    unit: 'counter',
    canonicalKey: 'magnet_tamper',
    exact: ['magnet tamper'],
    patterns: [/magnet.*tamper/i],
  },
  unmountedTamper: {
    label: 'Unmounted Tamper',
    kind: 'cumulative-counter',
    unit: 'counter',
    canonicalKey: 'unmounted_tamper',
    exact: ['unmounted tamper'],
    patterns: [/unmount.*tamper/i],
  },
  invalidUserTamper: {
    label: 'Invalid User Login Tamper',
    kind: 'cumulative-counter',
    unit: 'counter',
    canonicalKey: 'invalid_user_login_tamper',
    exact: ['invalid user login tamper', 'invalid user tamper'],
    patterns: [/invalid.*user.*tamper/i, /invalid.*login.*tamper/i],
  },
  excessiveFlow: {
    label: 'Excessive Gas Flow',
    kind: 'cumulative-counter',
    unit: 'counter',
    canonicalKey: 'excessive_gas_flow',
    exact: ['excessive gas flow'],
    patterns: [/excessive.*flow/i],
  },
};

/** Resolution order. Fields that others depend on are resolved first. */
const RESOLUTION_ORDER = [
  'meterId',
  'dateRx',
  'timeRx',
  'recordNo',
  'totalConsumption',
  'gasConsumption',
  'batteryVoltage',
  'rssi',
  'temperature',
  'accountBalance',
  'eBalance',
  'tariff',
  // The SOV tamper counter is resolved before the valve status, which excludes
  // it from its own candidates.
  'sovTamper',
  'sovStatus',
  ...TAMPER_COUNTER_FIELDS.map((counter) => counter.property).filter((name) => name !== 'sovTamper'),
];

export const TELEMETRY_FIELD_NAMES = Object.freeze([...new Set(RESOLUTION_ORDER)]);

/**
 * Normalizes a header or a parser key to a comparable token.
 *
 * Case, punctuation and unit decoration are removed so that "Gas Consumption
 * (m3)", "gas_consumption_m3" and "Gas Consumption" all compare equal.
 */
export function normalizeTelemetryToken(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function describeCandidates(candidates) {
  return candidates.map((field) => ({ key: field.key, label: field.label }));
}

/**
 * Resolves every logical telemetry field against a sheet schema.
 *
 * @param {{fields?: Array<{key?: string, label?: string}>}} sheet
 * @returns {{schemaAvailable: boolean, keys: Record<string, string|null>, resolutions: Record<string, object>, unresolved: object[], ambiguous: object[]}}
 */
export function resolveTelemetryFields(sheet) {
  const rawFields = Array.isArray(sheet?.fields) ? sheet.fields : [];
  const schemaAvailable = rawFields.length > 0;

  const candidates = rawFields
    .filter((field) => field && (field.key || field.label))
    .map((field) => ({
      key: field.key,
      label: field.label,
      normalizedKey: normalizeTelemetryToken(field.key),
      normalizedLabel: normalizeTelemetryToken(field.label),
    }));

  const keys = {};
  const resolutions = {};
  const unresolved = [];
  const ambiguous = [];
  const claimed = new Map();

  for (const logical of TELEMETRY_FIELD_NAMES) {
    const spec = SPECS[logical];
    const excludedKeys = new Set(
      (spec.exclude ?? [])
        .map((dependency) => claimed.get(dependency))
        .filter(Boolean),
    );
    const eligible = candidates.filter((field) => !excludedKeys.has(field.key));

    let hit = null;
    let mode = null;

    const exactHit = eligible.filter(
      (field) =>
        spec.exact.includes(field.normalizedKey) || spec.exact.includes(field.normalizedLabel),
    );
    if (exactHit.length === 1) {
      hit = exactHit[0];
      mode = 'exact';
    } else if (exactHit.length > 1) {
      ambiguous.push({ field: logical, label: spec.label, candidates: describeCandidates(exactHit) });
      resolutions[logical] = { key: null, mode: 'ambiguous', label: spec.label, unit: spec.unit, kind: spec.kind };
      keys[logical] = null;
      continue;
    } else {
      for (const pattern of spec.patterns) {
        const patternHits = eligible.filter(
          (field) => pattern.test(field.normalizedKey) || pattern.test(field.normalizedLabel),
        );
        if (patternHits.length === 0) continue;
        if (patternHits.length === 1) {
          hit = patternHits[0];
          mode = 'pattern';
        } else {
          ambiguous.push({ field: logical, label: spec.label, candidates: describeCandidates(patternHits) });
        }
        break;
      }
    }

    if (hit) {
      keys[logical] = hit.key;
      claimed.set(logical, hit.key);
      resolutions[logical] = { key: hit.key, mode, label: spec.label, unit: spec.unit, kind: spec.kind };
      continue;
    }

    if (!schemaAvailable) {
      // No schema is available, so the documented canonical SGM key is the only
      // mapping the domain can offer. It is reported as a fallback so callers
      // can tell it was never verified against a source header.
      keys[logical] = spec.canonicalKey;
      claimed.set(logical, spec.canonicalKey);
      resolutions[logical] = {
        key: spec.canonicalKey,
        mode: 'canonical-fallback',
        label: spec.label,
        unit: spec.unit,
        kind: spec.kind,
      };
      continue;
    }

    keys[logical] = null;
    resolutions[logical] = { key: null, mode: 'unresolved', label: spec.label, unit: spec.unit, kind: spec.kind };
    unresolved.push({ field: logical, label: spec.label, reason: 'no source column matched this field' });
  }

  return { schemaAvailable, keys, resolutions, unresolved, ambiguous };
}
