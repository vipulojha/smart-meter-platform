import { OPERATIONAL_THRESHOLDS } from '../../../analytics/domainConstants.js';
import { TAMPER_COUNTER_FIELDS } from '../../telemetryFields.js';

const SOV_KNOWN_STATUSES = new Set(['SOV Open', 'SOV Close', 'SOV Stuck', 'SOV Not Present']);

/**
 * Stable machine-readable codes for meter-level operational flags.
 *
 * The human-readable label is preserved verbatim for the dashboard and exports,
 * while the code is what API filters and drilldown responses use so client-side
 * matching never depends on label text.
 */
export const METER_FLAG_CODES = Object.freeze({
  SOV_STUCK: 'sov_stuck',
  LOW_BATTERY: 'low_battery',
  ZERO_BATTERY: 'zero_battery',
  LOW_BALANCE: 'low_balance',
  E_BALANCE_ACTIVE: 'e_balance_active',
  HIGH_TEMP: 'high_temp',
  UNMEASURED_SIGNAL: 'unmeasured_signal',
  UNRECOGNIZED_SOV_STATUS: 'unrecognized_sov_status',
  TAMPER_INDICATOR: 'tamper_indicator',
  INACTIVE_ON_LATEST_DATE: 'inactive_on_latest_date',
});

export const METER_FLAG_CODE_VALUES = Object.freeze(Object.values(METER_FLAG_CODES));

/**
 * Single source of truth for meter exception flags.
 *
 * Every threshold comparison is taken from the server-owned
 * `OPERATIONAL_THRESHOLDS`, so metadata, exports, and the drilldown endpoint can
 * never disagree about what counts as an exception.
 *
 * @param {object} meter Latest-per-meter reading produced by the telemetry scan.
 * @param {string} latestDate Latest reporting date observed in the dataset.
 * @returns {{code: string, label: string, observed: number|null, threshold: number|null, thresholdLabel: string|null}[]}
 */
export function evaluateMeterFlags(meter, latestDate) {
  const thresholds = OPERATIONAL_THRESHOLDS;
  const flags = [];

  const push = (code, label, observed = null, threshold = null, thresholdLabel = null) => {
    flags.push({ code, label, observed, threshold, thresholdLabel });
  };

  if (meter.sovStatus === 'SOV Stuck') push(METER_FLAG_CODES.SOV_STUCK, 'SOV Stuck');

  if (meter.batteryVoltage > 0 && meter.batteryVoltage < thresholds.LOW_BATTERY_V) {
    push(
      METER_FLAG_CODES.LOW_BATTERY,
      `Low Battery (${meter.batteryVoltage.toFixed(2)}V)`,
      meter.batteryVoltage,
      thresholds.LOW_BATTERY_V,
      `battery voltage below ${thresholds.LOW_BATTERY_V} V`,
    );
  }

  if (meter.batteryVoltage === 0) {
    push(
      METER_FLAG_CODES.ZERO_BATTERY,
      'Zero Battery',
      meter.batteryVoltage,
      thresholds.ZERO_BATTERY_V,
      'battery voltage reading is zero',
    );
  }

  if (!Number.isNaN(meter.accountBalance) && meter.accountBalance < thresholds.LOW_ACCOUNT_BALANCE_INR) {
    push(
      METER_FLAG_CODES.LOW_BALANCE,
      `Low Balance (Rs ${meter.accountBalance.toFixed(2)} < Rs ${thresholds.LOW_ACCOUNT_BALANCE_INR})`,
      meter.accountBalance,
      thresholds.LOW_ACCOUNT_BALANCE_INR,
      `account balance below Rs ${thresholds.LOW_ACCOUNT_BALANCE_INR}`,
    );
  }

  if (!Number.isNaN(meter.eBalance) && meter.eBalance < thresholds.E_BALANCE_ACTIVE_INR) {
    push(
      METER_FLAG_CODES.E_BALANCE_ACTIVE,
      `E-Balance Active (Rs ${meter.eBalance.toFixed(2)} < Rs ${thresholds.E_BALANCE_ACTIVE_INR})`,
      meter.eBalance,
      thresholds.E_BALANCE_ACTIVE_INR,
      `E-Balance below Rs ${thresholds.E_BALANCE_ACTIVE_INR}`,
    );
  }

  if (meter.temperature > thresholds.HIGH_TEMP_C) {
    push(
      METER_FLAG_CODES.HIGH_TEMP,
      `High Temp (${meter.temperature}degC)`,
      meter.temperature,
      thresholds.HIGH_TEMP_C,
      `internal temperature above ${thresholds.HIGH_TEMP_C} degC`,
    );
  }

  // The RSSI column is an unsigned raw reading; only the zero placeholder is
  // detectable, so no dBm comparison is valid here.
  if (meter.rssi === thresholds.UNMEASURED_SIGNAL_RSSI_RAW) {
    push(
      METER_FLAG_CODES.UNMEASURED_SIGNAL,
      'Unmeasured Signal (RSSI raw 0)',
      meter.rssi,
      thresholds.UNMEASURED_SIGNAL_RSSI_RAW,
      'RSSI raw reading is the zero placeholder, meaning no measurement was recorded',
    );
  }

  if (meter.sovStatus && !SOV_KNOWN_STATUSES.has(meter.sovStatus)) {
    push(
      METER_FLAG_CODES.UNRECOGNIZED_SOV_STATUS,
      `Unrecognized SOV Status (${meter.sovStatus})`,
      null,
      null,
      'SOV status is outside the recognized set',
    );
  }

  // Tamper columns are cumulative counters, so a non-zero value reports that
  // the counter advanced, never a verified tamper event. Every resolved counter
  // is evaluated, so the exception list agrees with the tamper KPI.
  for (const counter of TAMPER_COUNTER_FIELDS) {
    const observed = Number(meter[counter.property]);
    if (!Number.isFinite(observed) || observed <= 0) continue;
    push(
      METER_FLAG_CODES.TAMPER_INDICATOR,
      counter.flagLabel,
      observed,
      null,
      `${counter.label.toLowerCase()} counter is non-zero`,
    );
  }

  if (meter.dateRx !== latestDate) {
    push(
      METER_FLAG_CODES.INACTIVE_ON_LATEST_DATE,
      `Inactive on Latest Date (Last: ${meter.dateRx || 'N/A'})`,
      null,
      null,
      `no telemetry on the latest observed date ${latestDate || 'N/A'}`,
    );
  }

  return flags;
}

export { SOV_KNOWN_STATUSES };
