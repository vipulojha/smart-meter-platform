/**
 * Server-owned domain constants.
 *
 * This module is a leaf by design: no imports, no side effects. Threshold and
 * section constants live here so the metric catalog, the flag evaluator, the
 * exports, and the drilldown endpoint all read the same values without creating
 * an import cycle.
 */

/**
 * Official Operational Thresholds verified from HES column headers:
 * - SRC-HES-COMM / Dashboard_Data
 * - SMART_METER_OPERATIONAL_ANALYTICS_SPEC.md S6
 *
 * Only thresholds whose source semantics are verified are published here.
 * A negative dBm RSSI threshold is deliberately absent: the telemetry
 * `NB-IoT RSSI` column is an unsigned raw reading (observed range 0-112), so a
 * dBm comparison cannot be evaluated against it. The HES workbook applies its
 * own signal scale in `low_nb_iot_signal_90_dbm`; that column is a separate
 * HES-scoped metric and must not be applied to telemetry values.
 */
export const OPERATIONAL_THRESHOLDS = Object.freeze({
  LOW_BATTERY_V: 3.55,
  CRITICAL_BATTERY_V: 3.30,
  ZERO_BATTERY_V: 0.00,
  UNMEASURED_SIGNAL_RSSI_RAW: 0,
  HIGH_TEMP_C: 40.0,
  LOW_ACCOUNT_BALANCE_INR: 100.00,
  E_BALANCE_ACTIVE_INR: 250.00,
  HIGH_INTERVAL_CONSUMPTION_M3: 0.01,
});

/**
 * Canonical section vocabulary shared by the domain metric catalog, the domain
 * recommendation builder, the generated dashboard, and the export layer.
 * The shared dashboard renderer recognizes exactly these labels.
 */
export const CANONICAL_SECTIONS = Object.freeze({
  OVERVIEW: 'Overview & Key Metrics',
  CONSUMPTION: 'Consumption & Usage Analysis',
  HEALTH: 'Health & Telemetry',
  EVENTS: 'Events & Status',
  OPERATIONS: 'Operations & Financial',
  DATA_QUALITY: 'Data Quality & Records',
});
