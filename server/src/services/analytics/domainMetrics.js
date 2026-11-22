import { createHash } from 'node:crypto';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import { evaluateMeterFlags } from '../domains/profiles/sgm/telemetryFlags.js';
import {
  TAMPER_COUNTER_FIELDS,
  TELEMETRY_RESOLVER_MODE,
  resolveTelemetryFields,
} from '../domains/telemetryFields.js';
import { CANONICAL_SECTIONS, OPERATIONAL_THRESHOLDS } from './domainConstants.js';

/** Re-exported for backward compatibility with existing importers. */
export { CANONICAL_SECTIONS, OPERATIONAL_THRESHOLDS };

/** Verified display semantics for fields on an SGM telemetry sheet only. */
export function getSgmFieldPresentation(field) {
  const identity = `${field?.key || ''} ${field?.label || ''}`;
  if (/total[\s_-]*consum/i.test(identity)) {
    return { displayLabel: 'Total Consumption (raw)' };
  }
  if (/gas[\s_-]*consum|consum[\s_-]*m3/i.test(identity)) {
    return { displayLabel: 'Gas Consumption', unit: 'm³' };
  }
  if (/battery[\s_-]*volt|battery_voltage/i.test(identity)) {
    return { displayLabel: 'Battery Voltage', unit: 'V' };
  }
  if (/internal[\s_-]*temperature|meter.*temp|temperature/i.test(identity)) {
    const displayLabel = String(field.label || 'Temperature').replace(/\s*\((?:°?c|degc)\)\s*/i, '').trim();
    return { displayLabel, unit: '°C' };
  }
  if (/rssi/i.test(identity)) {
    const label = field.label || 'RSSI';
    return { displayLabel: /\(raw\)/i.test(label) ? label : `${label} (raw)` };
  }
  return null;
}

/**
 * SOV status values verified in the telemetry source. Anything outside this set
 * is reported as unknown rather than silently dropped.
 */
const SOV_KNOWN_STATUSES = new Set(['SOV Open', 'SOV Close', 'SOV Stuck', 'SOV Not Present']);

/**
 * Formal Domain Metric Catalog
 * As specified in Section 5 of SMART_METER_OPERATIONAL_ANALYTICS_SPEC.md
 */
export const DOMAIN_METRIC_DEFINITIONS = Object.freeze([
  {
    id: 'observed_meters',
    displayName: 'Observed Meters',
    section: CANONICAL_SECTIONS.OVERVIEW,
    sourceFields: ['meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'observed period',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) observed in telemetry for the uploaded period. This is the observed reporting population, NOT the installed fleet.',
    unit: 'meters',
    description: 'Distinct meters that sent at least one telemetry record in the observed period. Installed fleet size requires a verified installation source and is not derived here.',
    applicabilityConditions: { requiredFields: ['meter_id'] },
  },
  {
    id: 'active_reporting_meters',
    displayName: 'Active Reporting Meters',
    section: CANONICAL_SECTIONS.OVERVIEW,
    sourceFields: ['meter_id', 'date_rx'],
    aggregation: 'distinctCount',
    grouping: 'date_rx',
    entityLevel: 'fleet',
    timeBasis: 'latest available date',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where Date Rx = Latest Available Date',
    unit: 'meters',
    description: 'Distinct meters sending valid telemetry on the latest available reporting date. Reporting is not the same as carrier communication.',
    applicabilityConditions: { requiredFields: ['meter_id', 'date_rx'] },
  },
  {
    id: 'non_reporting_meters',
    displayName: 'Non-Reporting Observed Meters',
    section: CANONICAL_SECTIONS.OVERVIEW,
    sourceFields: ['meter_id', 'date_rx'],
    aggregation: 'derived',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'latest available date',
    directOrDerived: 'derived',
    rule: 'Observed Meters - Active Reporting Meters on latest available date',
    unit: 'meters',
    description: 'Previously observed meters with no telemetry packet on the latest available date.',
    applicabilityConditions: { requiredFields: ['meter_id', 'date_rx'] },
  },
  {
    id: 'active_reporting_percentage',
    displayName: 'Observed Reporting Rate',
    section: CANONICAL_SECTIONS.OVERVIEW,
    sourceFields: ['meter_id', 'date_rx'],
    aggregation: 'derived',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'latest available date',
    directOrDerived: 'derived',
    rule: '(Active Reporting Meters / Observed Meters) * 100',
    unit: '%',
    description: 'Share of the observed population that reported telemetry on the latest available date.',
    applicabilityConditions: { requiredFields: ['meter_id', 'date_rx'] },
  },
  {
    id: 'communicating_meters',
    displayName: 'Communicating Meters',
    section: CANONICAL_SECTIONS.OVERVIEW,
    sourceFields: ['comm'],
    aggregation: 'latest',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'selected reporting date',
    directOrDerived: 'direct',
    rule: 'Value of Comm. column from HES carrier communication log',
    unit: 'meters',
    description: 'Meters confirmed communicating with HES carrier network.',
    applicabilityConditions: { requiredFields: ['comm'] },
  },
  {
    id: 'non_communicating_meters',
    displayName: 'Non-Communicating Meters',
    section: CANONICAL_SECTIONS.OVERVIEW,
    sourceFields: ['noncomm'],
    aggregation: 'latest',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'selected reporting date',
    directOrDerived: 'direct',
    rule: 'Value of NonComm. column from HES carrier communication log',
    unit: 'meters',
    description: 'Meters failing HES carrier communication exchange on reporting date.',
    applicabilityConditions: { requiredFields: ['noncomm'] },
  },
  {
    id: 'low_battery_meters',
    displayName: 'Low Battery Meters (<3.55V)',
    section: CANONICAL_SECTIONS.HEALTH,
    sourceFields: ['battery_voltage_v', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest 0 < Battery Voltage (V) < 3.55',
    unit: 'meters',
    description: 'Meters whose latest battery reading falls below the 3.55V operational threshold.',
    applicabilityConditions: { requiredFields: ['battery_voltage_v', 'meter_id'] },
  },
  {
    id: 'zero_battery_meters',
    displayName: 'Battery Disconnected / Zero (0.00V)',
    section: CANONICAL_SECTIONS.HEALTH,
    sourceFields: ['battery_voltage_v', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest Battery Voltage (V) == 0.00',
    unit: 'meters',
    description: 'Meters reporting zero cell voltage indicating physical disconnect or total depletion.',
    applicabilityConditions: { requiredFields: ['battery_voltage_v', 'meter_id'] },
  },
  {
    id: 'unmeasured_signal_meters',
    displayName: 'Unmeasured Signal Meters (RSSI raw = 0)',
    section: CANONICAL_SECTIONS.HEALTH,
    sourceFields: ['nb_iot_rssi', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest NB-IoT RSSI raw value == 0. The raw column is unsigned (observed 0-112) and carries no verified dBm unit, so no dBm comparison is applied.',
    unit: 'meters',
    description: 'Meters whose latest RSSI reading is a zero placeholder, meaning no signal measurement was recorded. This is a data-availability condition, not a verified signal-strength grade.',
    applicabilityConditions: { requiredFields: ['nb_iot_rssi', 'meter_id'] },
  },
  {
    id: 'high_temperature_meters',
    displayName: 'High Temperature Meters (>40degC)',
    section: CANONICAL_SECTIONS.HEALTH,
    sourceFields: ['meter_internal_temperature_c', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest Internal Temperature > 40degC',
    unit: 'meters',
    description: 'Meters whose latest internal enclosure temperature exceeds 40degC.',
    applicabilityConditions: { requiredFields: ['meter_internal_temperature_c', 'meter_id'] },
  },
  {
    id: 'total_gas_consumption',
    displayName: 'Total Gas Consumption',
    section: CANONICAL_SECTIONS.CONSUMPTION,
    sourceFields: ['gas_consumption_m3'],
    aggregation: 'sum',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'observed period',
    directOrDerived: 'direct',
    rule: 'SUM(Gas Consumption (m3)) across observed records',
    unit: 'm3',
    description: 'Cumulative volume of gas consumed across all meters over observed period.',
    applicabilityConditions: { requiredFields: ['gas_consumption_m3'] },
  },
  {
    id: 'low_account_balance_meters',
    displayName: 'Low Account Balance (<Rs 100)',
    section: CANONICAL_SECTIONS.OPERATIONS,
    sourceFields: ['account_balance', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest Account Balance < 100.00',
    unit: 'meters',
    description: 'Customer accounts requiring recharge notification (<Rs 100 threshold).',
    applicabilityConditions: { requiredFields: ['account_balance', 'meter_id'] },
  },
  {
    id: 'e_balance_active_meters',
    displayName: 'Meters on E-Balance (<Rs 250)',
    section: CANONICAL_SECTIONS.OPERATIONS,
    sourceFields: ['e_balance', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest E-Balance < 250.00',
    unit: 'meters',
    description: 'Meters actively utilizing emergency reserve credit balance.',
    applicabilityConditions: { requiredFields: ['e_balance', 'meter_id'] },
  },
  {
    id: 'sov_stuck_meters',
    displayName: 'SOV Stuck Failure',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['sov_status', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest SOV Status == "SOV Stuck"',
    unit: 'meters',
    description: 'Meters with internal motorized shut-off valve reported mechanically stuck.',
    applicabilityConditions: { requiredFields: ['sov_status', 'meter_id'] },
  },
  {
    id: 'sov_not_present_meters',
    displayName: 'SOV Not Present / Bypass',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['sov_status', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest SOV Status == "SOV Not Present"',
    unit: 'meters',
    description: 'Meters configured without an integrated valve or operating in bypass mode.',
    applicabilityConditions: { requiredFields: ['sov_status', 'meter_id'] },
  },
  {
    id: 'sov_open_meters',
    displayName: 'SOV Open',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['sov_status', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest SOV Status == "SOV Open"',
    unit: 'meters',
    description: 'Meters with shut-off valve open and permitting normal gas delivery.',
    applicabilityConditions: { requiredFields: ['sov_status', 'meter_id'] },
  },
  {
    id: 'sov_closed_meters',
    displayName: 'SOV Closed',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['sov_status', 'meter_id'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'latest available record per meter',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) where latest SOV Status == "SOV Close"',
    unit: 'meters',
    description: 'Meters with shut-off valve closed halting gas delivery.',
    applicabilityConditions: { requiredFields: ['sov_status', 'meter_id'] },
  },
  {
    id: 'tamper_indicator_rows',
    displayName: 'Tamper Indicator Rows',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['battery_remove_tamper', 'case_tamper', 'magnet_tamper', 'sov_tamper', 'excessive_gas_flow', 'unmounted_tamper', 'invalid_user_login_tamper'],
    aggregation: 'distinctRowCount',
    grouping: null,
    entityLevel: 'event',
    timeBasis: 'observed period',
    directOrDerived: 'derived',
    rule: 'COUNT of telemetry rows where at least one tamper column is greater than 0. Tamper columns are cumulative counters, not binary flags (observed sums: case 97187, unmounted 172365), so this counts indicator ROWS and is deliberately not labelled as event count.',
    unit: 'rows',
    description: 'Telemetry records carrying at least one non-zero tamper indicator. This is a record count, not a verified event count; counter semantics remain UNRESOLVED.',
    applicabilityConditions: { requiredFields: ['meter_id'] },
  },
  {
    id: 'tamper_affected_meters',
    displayName: 'Tamper-Affected Meters',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['meter_id', 'battery_remove_tamper', 'case_tamper', 'magnet_tamper', 'sov_tamper', 'excessive_gas_flow', 'unmounted_tamper', 'invalid_user_login_tamper'],
    aggregation: 'distinctCount',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'observed period',
    directOrDerived: 'derived',
    rule: 'COUNT(DISTINCT Meter ID) with >= 1 positive tamper indicator',
    unit: 'meters',
    description: 'Unique meters that have recorded at least one non-zero tamper indicator.',
    applicabilityConditions: { requiredFields: ['meter_id'] },
  },
  {
    id: 'command_count',
    displayName: 'Commands Issued',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['event_name', 'status'],
    aggregation: 'count',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'observed log',
    directOrDerived: 'direct',
    rule: 'Total command rows logged in HES command ledger',
    unit: 'commands',
    description: 'Total remote commands dispatched to meters by the Head-End System.',
    applicabilityConditions: { requiredFields: ['event_name', 'status'] },
  },
  {
    id: 'command_executed_count',
    displayName: 'Commands Delivered & Executed',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['status'],
    aggregation: 'count',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'observed log',
    directOrDerived: 'direct',
    rule: 'Count of rows where status == "Delivered & Executed"',
    unit: 'commands',
    description: 'Remote commands confirmed received and executed by field smart meters.',
    applicabilityConditions: { requiredFields: ['status'] },
  },
  {
    id: 'command_completed_count',
    displayName: 'Commands Completed',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['status'],
    aggregation: 'count',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'observed log',
    directOrDerived: 'direct',
    rule: 'Count of rows where status == "Completed"',
    unit: 'commands',
    description: 'Remote commands verified successfully completed.',
    applicabilityConditions: { requiredFields: ['status'] },
  },
  {
    id: 'command_aborted_count',
    displayName: 'Commands Aborted / Failed',
    section: CANONICAL_SECTIONS.EVENTS,
    sourceFields: ['status'],
    aggregation: 'count',
    grouping: null,
    entityLevel: 'fleet',
    timeBasis: 'observed log',
    directOrDerived: 'direct',
    rule: 'Count of rows where status == "Aborted"',
    unit: 'commands',
    description: 'Remote commands aborted due to timeout or transmission failure.',
    applicabilityConditions: { requiredFields: ['status'] },
  },
  {
    id: 'replaced_meter_count',
    displayName: 'Replaced Meters',
    section: CANONICAL_SECTIONS.OVERVIEW,
    sourceFields: ['replaced_meter'],
    aggregation: 'count',
    grouping: null,
    entityLevel: 'meter',
    timeBasis: 'registry',
    directOrDerived: 'direct',
    rule: 'Count of rows where Replaced Meter is non-empty',
    unit: 'meters',
    description: 'Count of meters recorded as field replacements in physical registration ledger.',
    applicabilityConditions: { requiredFields: ['replaced_meter'] },
  },
]);

/**
 * Robust, evidence-based domain detector without filename reliance.
 * Examines schema columns and semantic fields.
 */
export function detectDatasetDomain(fields = []) {
  if (!Array.isArray(fields)) return 'generic';
  const has = (regex) => fields.some((f) => regex.test(f.key) || regex.test(f.label));

  const hasMeterId = has(/meter.*(id|number|no)/i) || has(/^meter$/i);
  const hasConsumption = has(/consum/i) || has(/gas/i);
  const hasVoltage = has(/volt/i) || has(/battery/i);
  const hasSov = has(/sov/i);
  const hasBalance = has(/balance/i);

  // SGM Telemetry: Meter ID + Consumption + at least one of (Voltage, SOV, Balance)
  if (hasMeterId && hasConsumption && (hasVoltage || hasSov || hasBalance)) {
    return 'sgm_telemetry';
  }

  // HES Fleet Communication: Installed + Comm + NonComm
  const hasInstalled = has(/installed/i);
  const hasComm = has(/comm/i);
  const hasNonComm = has(/non.*comm/i);
  if (hasInstalled && (hasComm || hasNonComm)) {
    return 'hes_communication';
  }

  // HES Command Log: Event Name + Status + Meter ID
  const hasStatus = has(/status/i);
  const hasCommandEvent = has(/event.*name/i) || has(/command/i);
  if (hasStatus && hasCommandEvent) {
    return 'hes_command';
  }

  // SGM Registration: Customer + (Meter Number OR Replaced Meter)
  const hasCustomer = has(/customer/i);
  const hasReplaced = has(/replaced/i);
  if (hasCustomer && (hasMeterId || hasReplaced)) {
    return 'sgm_registration';
  }

  return 'generic';
}

/**
 * Legacy resolver, retained as the rollback path for the canonical resolver.
 * The canonical resolver in `domains/telemetryFields.js` replaces it.
 */
function resolveLegacyTelemetryKeys(sheet) {
  const fields = Array.isArray(sheet?.fields) ? sheet.fields : [];
  const byPattern = (...patterns) => {
    for (const pattern of patterns) {
      const hit = fields.find((f) => pattern.test(f?.key || '') || pattern.test(f?.label || ''));
      if (hit?.key) return hit.key;
    }
    return null;
  };

  return {
    meterId: byPattern(/meter.*(id|number|no)/i, /^meter$/i) || 'meter_id',
    dateRx: byPattern(/date.*rx/i, /^date$/i) || 'date_rx',
    timeRx: byPattern(/^time.*rx$/i, /^timerx$/i, /timerx/i) || 'timerx',
    recordNo: byPattern(/record.*no/i, /^record/i) || 'record_no',
    gasConsumption: byPattern(/gas.*consum/i, /consum.*m3/i, /consum/i) || 'gas_consumption_m3',
    totalConsumption: byPattern(/total.*consum/i) || 'total_consumption_m3',
    batteryVoltage: byPattern(/battery.*volt/i, /volt/i) || 'battery_voltage_v',
    rssi: byPattern(/rssi/i) || 'nb_iot_rssi',
    temperature: byPattern(/temp/i) || 'meter_internal_temperature_c',
    accountBalance: byPattern(/account.*balance/i, /^balance$/i) || 'account_balance',
    eBalance: byPattern(/e.*balance/i) || 'e_balance',
    tariff: byPattern(/tarr?iff.*name/i, /tariff/i) || 'tarrif_name',
    sovStatus: byPattern(/sov.*status/i, /^sov/i) || 'sov_status',
    batteryRemoveTamper: byPattern(/battery.*remove/i) || 'battery_remove_tamper',
    sovTamper: byPattern(/sov.*tamper/i) || 'sov_tamper',
    unmountedTamper: byPattern(/unmount.*tamper/i) || 'unmounted_tamper',
    caseTamper: byPattern(/case.*tamper/i) || 'case_tamper',
    invalidUserTamper: byPattern(/invalid.*user/i) || 'invalid_user_login_tamper',
    excessiveFlow: byPattern(/excessive.*flow/i) || 'excessive_gas_flow',
  };
}

/**
 * Resolves the physical row keys used by the summary from the sheet schema
 * instead of assuming slugified header names. Source headers vary
 * (`Gas Consumption (m3)` vs `Gas Consumption (m3)`), and a hardcoded key would
 * silently report 0 for a present column.
 *
 * The canonical resolver is shared with the drilldown, the recommendation
 * builder and the meter flag evaluator, so every surface resolves the same
 * source column for the same measurement.
 */
function resolveTelemetryResolution(sheet) {
  if (TELEMETRY_RESOLVER_MODE === 'legacy') {
    return {
      schemaAvailable: Array.isArray(sheet?.fields) && sheet.fields.length > 0,
      keys: resolveLegacyTelemetryKeys(sheet),
      resolutions: {},
      unresolved: [],
      ambiguous: [],
    };
  }
  return resolveTelemetryFields(sheet);
}

/**
 * Computes SGM Operational Summary across raw telemetry chunks.
 * Streamed via cursor, bounded memory, strictly ordered by (Date Rx DESC, TimeRx DESC, Record No DESC).
 */
export async function computeSgmOperationalSummary(uploadId, sheet) {
  if (!sheet) return null;
  const resolution = resolveTelemetryResolution(sheet);
  const keys = resolution.keys;
  const latestPerMeter = new Map();
  let totalRecords = 0;
  let totalGas = 0;
  const dateCounts = new Map();
  const tamperMeters = new Set();
  let totalTamperIndicatorRows = 0;
  const tamperColumns = TAMPER_COUNTER_FIELDS.map((counter) => keys[counter.property]).filter(Boolean);

  for await (const chunk of AnalyticsChunk.find({ uploadId, sheetName: sheet.sheetName }).sort({ chunkIndex: 1 }).lean().cursor()) {
    for (const row of chunk.rows) {
      totalRecords += 1;
      const gas = Number(row[keys.gasConsumption]) || 0;
      totalGas += gas;

      const mid = String(row[keys.meterId] || '').trim();
      if (!mid) continue;

      let dtRx = '';
      if (row[keys.dateRx] instanceof Date) {
        dtRx = row[keys.dateRx].toISOString().slice(0, 10);
      } else if (typeof row[keys.dateRx] === 'string') {
        dtRx = row[keys.dateRx].slice(0, 10);
      }
      const tmRx = String(row[keys.timeRx] || '');
      const recNo = Number(row[keys.recordNo]) || 0;

      if (dtRx) {
        dateCounts.set(dtRx, (dateCounts.get(dtRx) || 0) + 1);
      }

      // Tamper columns are cumulative counters, so a non-zero value is an
      // indicator, never a verified event count.
      const hasTamper = tamperColumns.some((column) => Number(row[column]) > 0);

      if (hasTamper) {
        tamperMeters.add(mid);
        totalTamperIndicatorRows += 1;
      }

      const sortKey = `${dtRx}T${tmRx}#${String(recNo).padStart(6, '0')}`;
      const existing = latestPerMeter.get(mid);
      if (!existing || sortKey > existing.key) {
        latestPerMeter.set(mid, {
          key: sortKey,
          meterId: mid,
          dateRx: dtRx,
          timeRx: tmRx,
          recordNo: recNo,
          gasConsumption: gas,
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
  }

  const allMeters = [...latestPerMeter.values()];
  const sortedDates = [...dateCounts.keys()].sort();
  const latestDate = sortedDates[sortedDates.length - 1] || '';
  const activeOnLatestDate = allMeters.filter((m) => m.dateRx === latestDate).length;
  const observedFleet = allMeters.length;
  const reportingPct = observedFleet > 0 ? Number(((activeOnLatestDate / observedFleet) * 100).toFixed(1)) : 0;

  // Threshold evaluations strictly based on official constants
  const lowBattery = allMeters.filter((m) => m.batteryVoltage > 0 && m.batteryVoltage < OPERATIONAL_THRESHOLDS.LOW_BATTERY_V);
  const zeroBattery = allMeters.filter((m) => m.batteryVoltage === OPERATIONAL_THRESHOLDS.ZERO_BATTERY_V);
  const lowBalance = allMeters.filter((m) => !isNaN(m.accountBalance) && m.accountBalance < OPERATIONAL_THRESHOLDS.LOW_ACCOUNT_BALANCE_INR);
  const eBalanceActive = allMeters.filter((m) => !isNaN(m.eBalance) && m.eBalance < OPERATIONAL_THRESHOLDS.E_BALANCE_ACTIVE_INR);
  const sovOpen = allMeters.filter((m) => m.sovStatus === 'SOV Open');
  const sovClosed = allMeters.filter((m) => m.sovStatus === 'SOV Close');
  const sovStuck = allMeters.filter((m) => m.sovStatus === 'SOV Stuck');
  const sovNotPresent = allMeters.filter((m) => m.sovStatus === 'SOV Not Present');
  const sovUnknown = allMeters.filter((m) => !SOV_KNOWN_STATUSES.has(m.sovStatus));
  const highTemp = allMeters.filter((m) => m.temperature > OPERATIONAL_THRESHOLDS.HIGH_TEMP_C);
  // The telemetry RSSI column is an unsigned raw reading (observed range 0-112).
  // Only the zero placeholder is detectable; no dBm comparison is valid here.
  const unmeasuredSignal = allMeters.filter((m) => m.rssi === OPERATIONAL_THRESHOLDS.UNMEASURED_SIGNAL_RSSI_RAW);

  // Exception list construction. Flag evaluation is delegated to the shared
  // SGM flag evaluator so the summary, exports, and the drilldown endpoint can
  // never disagree about what counts as an exception.
  const exceptions = [];
  for (const m of allMeters) {
    const evaluated = evaluateMeterFlags(m, latestDate);
    const issues = evaluated.map((flag) => flag.label);

    if (issues.length > 0) {
      exceptions.push({
        meterId: m.meterId,
        dateRx: m.dateRx,
        timeRx: m.timeRx,
        latestDateTime: `${m.dateRx} ${m.timeRx}`.trim(),
        sovStatus: m.sovStatus,
        batteryVoltage: m.batteryVoltage,
        accountBalance: m.accountBalance,
        eBalance: m.eBalance,
        temperature: m.temperature,
        rssi: m.rssi,
        gasConsumption: m.gasConsumption,
        totalConsumption: m.totalConsumption,
        tariff: m.tariff,
        flags: issues,
        flagCodes: evaluated.map((flag) => flag.code),
        issues,
      });
    }
  }

  const EXCEPTION_LIMIT = 200;
  const totalExceptions = exceptions.length;
  const boundedExceptions = exceptions.slice(0, EXCEPTION_LIMIT);

  return {
    domain: 'sgm_telemetry',
    // Distinct meters observed in telemetry. This is NOT the installed fleet;
    // installed fleet requires a verified installation source and stays
    // unresolved until that source is integrated.
    observedMeters: observedFleet,
    activeReportingMeters: activeOnLatestDate,
    nonReportingMeters: observedFleet - activeOnLatestDate,
    activeReportingPercentage: reportingPct,
    reportingDate: latestDate,
    totalGasConsumptionM3: Number(totalGas.toFixed(3)),
    lowBatteryCount: lowBattery.length,
    zeroBatteryCount: zeroBattery.length,
    highTempCount: highTemp.length,
    unmeasuredSignalCount: unmeasuredSignal.length,
    sovOpenCount: sovOpen.length,
    sovClosedCount: sovClosed.length,
    sovStuckCount: sovStuck.length,
    sovNotPresentCount: sovNotPresent.length,
    sovUnknownCount: sovUnknown.length,
    lowBalanceCount: lowBalance.length,
    eBalanceCount: eBalanceActive.length,
    tamperIndicatorRowCount: totalTamperIndicatorRows,
    tamperAlertMetersCount: tamperMeters.size,
    inactiveLatestCount: observedFleet - activeOnLatestDate,
    fleet: {
      totalRecords,
      observedFleet,
      activeReportingMeters: activeOnLatestDate,
      nonReportingMeters: observedFleet - activeOnLatestDate,
      reportingPercentage: reportingPct,
      latestReportingDate: latestDate,
      totalGasConsumptionM3: Number(totalGas.toFixed(3)),
    },
    health: {
      lowBatteryCount: lowBattery.length,
      zeroBatteryCount: zeroBattery.length,
      highTempCount: highTemp.length,
      unmeasuredSignalCount: unmeasuredSignal.length,
      sovOpenCount: sovOpen.length,
      sovClosedCount: sovClosed.length,
      sovStuckCount: sovStuck.length,
      sovNotPresentCount: sovNotPresent.length,
      sovUnknownCount: sovUnknown.length,
    },
    commercial: {
      lowBalanceCount: lowBalance.length,
      eBalanceActiveCount: eBalanceActive.length,
    },
    security: {
      tamperIndicatorRowCount: totalTamperIndicatorRows,
      tamperAffectedMetersCount: tamperMeters.size,
    },
    exceptions: boundedExceptions,
    exceptionCount: totalExceptions,
    exceptionsTruncated: totalExceptions > boundedExceptions.length,
    thresholds: OPERATIONAL_THRESHOLDS,
    // How each logical field was mapped onto a source column. Unresolved and
    // ambiguous mappings are published rather than guessed at, so a reader can
    // see which figures are backed by a verified source column.
    fieldResolution: {
      schemaAvailable: resolution.schemaAvailable,
      unresolved: resolution.unresolved,
      ambiguous: resolution.ambiguous,
    },
    takeaways: {
      overview: `${activeOnLatestDate} of ${observedFleet} observed meters (${reportingPct}%) reported telemetry on latest available date (${latestDate}).`,
      health: `${lowBattery.length} meters have cell voltage below ${OPERATIONAL_THRESHOLDS.LOW_BATTERY_V}V; ${sovStuck.length} meters have SOV Stuck failure; ${unmeasuredSignal.length} meters have an unmeasured RSSI reading.`,
      consumption: `Gas Consumption: Total observed volume is ${Number(totalGas.toFixed(2))} m3 across ${observedFleet} observed meters.`,
      operations: `Commercial Credit: ${lowBalance.length} accounts have balance below Rs ${OPERATIONAL_THRESHOLDS.LOW_ACCOUNT_BALANCE_INR}; ${eBalanceActive.length} meters are actively running on E-Balance (<Rs ${OPERATIONAL_THRESHOLDS.E_BALANCE_ACTIVE_INR}).`,
      events: `Security: ${tamperMeters.size} unique meters carry at least one non-zero tamper indicator across ${totalTamperIndicatorRows} indicator rows. Tamper columns are cumulative counters, so indicator rows are not a verified event count.`,
      exceptions: `${totalExceptions} meters require operational review across valve, battery, credit, and connectivity flags.`,
    },
  };
}

/**
 * Builds SGM Telemetry Visual Recommendations partitioned into the 10 domain sections.
 * Each visual includes:
 * - Domain title
 * - Explicit one-sentence plain-English description
 * - Proper visual type and aggregation
 */
/**
 * Field slots each chart type cannot render without. Mirrors the query engine's
 * own requirements so a generated definition is always executable.
 */
const REQUIRED_FIELDS_BY_TYPE = Object.freeze({
  kpi: ['yField'],
  histogram: ['yField'],
  table: ['xField', 'yField'],
  scatter: ['xField', 'yField'],
  heatmap: ['xField', 'yField'],
  line: ['xField', 'yField'],
  area: ['xField', 'yField'],
  bar: ['xField', 'yField'],
  column: ['xField', 'yField'],
  pie: ['xField', 'yField'],
  donut: ['xField', 'yField'],
});

/**
 * Deterministic visual identifier derived from the visual's own definition.
 * Regenerating recommendations for the same dataset must yield the same ids so
 * persisted workspaces can deduplicate instead of accumulating copies.
 */
function buildVisualId(visual) {
  const signature = [
    visual.type,
    visual.section,
    visual.title,
    visual.xField || '',
    visual.yField || '',
    visual.legendField || '',
    visual.sizeField || '',
    visual.aggregation || '',
  ].join('|');
  return `sgm-${createHash('sha1').update(signature).digest('hex').slice(0, 16)}`;
}

export function buildSgmTelemetryRecommendations(_sheet, fields) {
  const visuals = [];
  const schema = Array.isArray(fields) ? fields : [];
  const available = new Set();
  for (const f of schema) {
    if (f?.key) available.add(f.key);
    if (f?.label) available.add(f.label);
  }
  const fieldKey = (pattern) => schema.find((f) => pattern.test(f.key) || pattern.test(f.label))?.key || null;

  // The canonical resolver is shared with the operational summary and the
  // drilldown, so a recommendation can never chart a different source column
  // than the summary reports on.
  const legacy = TELEMETRY_RESOLVER_MODE === 'legacy';
  const resolved = legacy ? {} : resolveTelemetryFields({ fields: schema }).keys;
  const key = (logical, ...legacyPatterns) =>
    (legacy ? legacyPatterns.reduce((hit, pattern) => hit || fieldKey(pattern), null) : resolved[logical]) || null;

  const meterIdKey = key('meterId', /meter.*(id|number|no)/i, /^meter$/i);
  const dateRxKey = key('dateRx', /date.*rx/i, /^date$/i);
  const gasConsKey = key('gasConsumption', /gas.*consum/i, /consum.*m3/i);
  const totalConsKey = key('totalConsumption', /total.*consum/i);
  const batteryVoltKey = key('batteryVoltage', /battery.*volt/i, /volt/i);
  const rssiKey = key('rssi', /rssi/i);
  const tempKey = key('temperature', /temp/i);
  const balanceKey = key('accountBalance', /account.*balance/i, /^balance$/i);
  const eBalanceKey = key('eBalance', /e.*balance/i);
  const tariffKey = key('tariff', /tarr?iff.*name/i, /tariff/i);
  const sovStatusKey = key('sovStatus', /sov.*status/i, /^sov/i);
  const battTamperKey = key('batteryRemoveTamper', /battery.*remove/i);
  const sovTamperKey = key('sovTamper', /sov.*tamper/i);
  const flowTamperKey = key('excessiveFlow', /excessive.*flow/i);
  const caseTamperKey = key('caseTamper', /case.*tamper/i);
  const magnetTamperKey = key('magnetTamper', /magnet.*tamper/i);
  const unmountedTamperKey = key('unmountedTamper', /unmount.*tamper/i);
  const invalidUserTamperKey = key('invalidUserTamper', /invalid.*user/i);
  const checksumKey = fieldKey(/checksum/i);

  /**
   * Registers a visual only when every field it references actually exists in
   * the sheet schema, and only when the fields its chart type requires are
   * present. Absent fields are never invented and never substituted, so the
   * query engine cannot receive an unsatisfiable definition.
   */
  const add = (visual) => {
    const required = REQUIRED_FIELDS_BY_TYPE[visual.type] || ['yField'];
    const missing = required.filter((slot) => {
      const key = visual[slot];
      return !key || !available.has(key);
    });
    if (missing.length) return;

    const referenced = [visual.xField, visual.yField, visual.legendField, visual.sizeField].filter(Boolean);
    if (referenced.some((key) => !available.has(key))) return;

    const built = {
      id: buildVisualId(visual),
      filters: [],
      sort: visual.sort || 'metricDesc',
      topN: visual.topN || 10,
      options: { showLegend: true, showLabels: false, stacked: false, ...visual.options },
      ...visual,
    };
    visuals.push(built);
  };

  // Section 1: Fleet & Communication
  add({ type: 'kpi', yField: meterIdKey, aggregation: 'count', title: 'Total Telemetry Records', section: CANONICAL_SECTIONS.OVERVIEW, description: 'Total telemetry records received across the observed period.' });
  add({ type: 'kpi', yField: meterIdKey, aggregation: 'distinctCount', title: 'Observed Meters (Unique)', section: CANONICAL_SECTIONS.OVERVIEW, description: 'Distinct meters that sent at least one telemetry record in the observed period. This is the observed population, not the installed fleet.' });
  add({ type: 'kpi', yField: gasConsKey, aggregation: 'sum', title: 'Total Gas Consumption (m³)', section: CANONICAL_SECTIONS.OVERVIEW, description: 'Cumulative gas volume delivered across observed reporting period.' });
  add({ type: 'kpi', yField: gasConsKey, aggregation: 'average', title: 'Average Gas Consumption (m³)', section: CANONICAL_SECTIONS.OVERVIEW, description: 'Average volume delivered per reading interval.' });

  // Section 2: Health & Connectivity
  add({ type: 'kpi', yField: batteryVoltKey, aggregation: 'average', title: 'Average Battery Voltage (V)', section: CANONICAL_SECTIONS.HEALTH, description: 'Fleet average primary cell voltage.' });
  add({ type: 'kpi', yField: rssiKey, aggregation: 'average', title: 'Average NB-IoT RSSI (raw)', section: CANONICAL_SECTIONS.HEALTH, description: 'Average of the raw NB-IoT RSSI reading. The source column is unsigned and carries no verified dBm unit.' });
  add({ type: 'histogram', yField: batteryVoltKey, aggregation: 'count', topN: 12, title: 'Battery Voltage (V) distribution', section: CANONICAL_SECTIONS.HEALTH, description: 'Shows cell voltage spread and highlights meters approaching the low voltage threshold.' });
  add({ type: 'histogram', yField: rssiKey, aggregation: 'count', topN: 10, title: 'NB-IoT RSSI (raw) distribution', section: CANONICAL_SECTIONS.HEALTH, description: 'Shows the spread of raw RSSI readings, including the zero placeholder used when no measurement was recorded.' });
  add({ type: 'histogram', yField: tempKey, aggregation: 'count', topN: 10, title: 'Meter Internal Temperature (°C) distribution', section: CANONICAL_SECTIONS.HEALTH, description: 'Shows temperature spread and highlights readings above the verified high temperature threshold.' });

  // Section 3: Consumption & Usage
  add({ type: 'line', xField: dateRxKey, yField: gasConsKey, aggregation: 'average', sort: 'alphabeticalAsc', topN: 30, title: 'Gas Consumption (m³) over time', section: CANONICAL_SECTIONS.CONSUMPTION, description: 'Tracks daily average gas consumption trends across the fleet.' });
  add({ type: 'line', xField: dateRxKey, yField: totalConsKey, aggregation: 'sum', sort: 'alphabeticalAsc', topN: 30, title: 'Total Consumption (raw) by Date', section: CANONICAL_SECTIONS.CONSUMPTION, description: 'Shows the sum of source Total Consumption values by reporting date. This raw field is not treated as interval gas consumption.' });
  add({ type: 'column', xField: meterIdKey, yField: gasConsKey, aggregation: 'sum', sort: 'metricDesc', topN: 10, title: 'Gas Consumption (m³) by Meter', section: CANONICAL_SECTIONS.CONSUMPTION, description: 'Compares the observed gas volume across meters in this dataset.' });
  add({ type: 'histogram', yField: gasConsKey, aggregation: 'count', topN: 15, title: 'Gas Consumption (m³) distribution', section: CANONICAL_SECTIONS.CONSUMPTION, description: 'Reveals the spread of interval gas readings, including zero-usage frequency and high-volume intervals.' });

  // Section 4: Balance & Commercial
  add({ type: 'histogram', yField: balanceKey, aggregation: 'count', topN: 12, title: 'Account Balance (Rs) distribution', section: CANONICAL_SECTIONS.OPERATIONS, description: 'Exposes customer account balance spread and low balance frequency (<Rs 100).' });
  add({ type: 'histogram', yField: eBalanceKey, aggregation: 'count', topN: 10, title: 'E-Balance (Rs) distribution', section: CANONICAL_SECTIONS.OPERATIONS, description: 'Exposes reserve credit levels and active E-balance utilization (<Rs 250).' });
  add({ type: 'column', xField: tariffKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Tariff Classification breakdown', section: CANONICAL_SECTIONS.OPERATIONS, description: 'Shows proportion of meters on Standard tariff vs Undefined rate plans.' });
  add({ type: 'column', xField: tariffKey, yField: gasConsKey, aggregation: 'average', sort: 'metricDesc', topN: 5, title: 'Average Gas Consumption (m³) by Tariff', section: CANONICAL_SECTIONS.OPERATIONS, description: 'Compares average interval gas volume across tariff categories.' });

  // Section 5: SOV / Valve & Section 6: Tamper & Security
  add({ type: 'column', xField: sovStatusKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 10, title: 'SOV Status breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Quantifies meters in Open, Closed, Not Present, and Stuck states.' });
  add({ type: 'scatter', xField: batteryVoltKey, yField: gasConsKey, title: 'Gas Consumption (m³) vs Battery Voltage (V)', section: CANONICAL_SECTIONS.EVENTS, description: 'Compares observed interval gas readings with battery voltage. The comparison does not establish a cause-and-effect relationship.' });
  add({ type: 'column', xField: battTamperKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Battery Remove Tamper indicator breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Groups meters by the cumulative Battery Remove Tamper counter value. The counter accumulates over time, so group size is not an event count.' });
  add({ type: 'column', xField: sovTamperKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'SOV Tamper indicator breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Groups meters by the cumulative SOV Tamper counter value. Group size is not an event count.' });
  add({ type: 'column', xField: flowTamperKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Excessive Gas Flow indicator breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Groups meters by the cumulative Excessive Gas Flow counter value. Group size is not an event count.' });
  add({ type: 'column', xField: caseTamperKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Case Tamper indicator breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Groups meters by the cumulative Case Tamper counter value. Group size is not an event count.' });
  add({ type: 'column', xField: magnetTamperKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Magnet Tamper indicator breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Groups meters by the cumulative Magnet Tamper counter value. Group size is not an event count.' });
  add({ type: 'column', xField: unmountedTamperKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Unmounted Tamper indicator breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Groups meters by the cumulative Unmounted Tamper counter value. Group size is not an event count.' });
  add({ type: 'column', xField: invalidUserTamperKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Invalid User Login Tamper indicator breakdown', section: CANONICAL_SECTIONS.EVENTS, description: 'Groups meters by the cumulative Invalid User Login Tamper counter value. Group size is not an event count.' });

  // Section: Data Coverage / Quality
  add({ type: 'column', xField: checksumKey, yField: meterIdKey, aggregation: 'count', sort: 'metricDesc', topN: 5, title: 'Checksum breakdown', section: CANONICAL_SECTIONS.DATA_QUALITY, description: 'Groups observed records by their checksum value so transmission integrity can be reviewed against the source.' });
  add({ type: 'table', xField: meterIdKey, yField: gasConsKey, legendField: batteryVoltKey, sizeField: sovStatusKey, topN: 15, title: 'Sample telemetry rows', section: CANONICAL_SECTIONS.DATA_QUALITY, description: 'Shows a small sample of rows so you can review the source data.' });

  return visuals;
}
