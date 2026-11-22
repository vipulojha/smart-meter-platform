// @vitest-environment node
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import {
  CANONICAL_SECTIONS,
  DOMAIN_METRIC_DEFINITIONS,
  OPERATIONAL_THRESHOLDS,
  detectDatasetDomain,
  computeSgmOperationalSummary,
  buildSgmTelemetryRecommendations,
  getSgmFieldPresentation,
} from './domainMetrics.js';

describe('domainMetrics - Domain Metric Layer & Operational Specification', () => {
  beforeAll(async () => {
    await startInMemoryDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('exposes only verified units and keeps raw consumption and RSSI unit-neutral', () => {
    expect(getSgmFieldPresentation({ key: 'gas_consumption_m3', label: 'Gas Consumption (m3)' })).toEqual({
      displayLabel: 'Gas Consumption', unit: 'm³',
    });
    expect(getSgmFieldPresentation({ key: 'battery_voltage_v', label: 'Battery Voltage' })).toEqual({
      displayLabel: 'Battery Voltage', unit: 'V',
    });
    expect(getSgmFieldPresentation({ key: 'meter_internal_temperature_c', label: 'Meter Internal Temperature' })).toEqual({
      displayLabel: 'Meter Internal Temperature', unit: '°C',
    });
    expect(getSgmFieldPresentation({ key: 'meter_internal_temperature_c', label: 'Meter Internal Temperature (°C)' })).toEqual({
      displayLabel: 'Meter Internal Temperature', unit: '°C',
    });
    expect(getSgmFieldPresentation({ key: 'nb_iot_rssi', label: 'NB-IoT RSSI' })).toEqual({
      displayLabel: 'NB-IoT RSSI (raw)',
    });
    expect(getSgmFieldPresentation({ key: 'total_consumption_raw', label: 'Total Consumption' })).toEqual({
      displayLabel: 'Total Consumption (raw)',
    });
  });

  it('exposes comprehensive, well-formed domain metric definitions', () => {
    expect(DOMAIN_METRIC_DEFINITIONS.length).toBeGreaterThanOrEqual(20);

    // One canonical section vocabulary shared with the dashboard renderer.
    const expectedSections = new Set(Object.values(CANONICAL_SECTIONS));

    for (const metric of DOMAIN_METRIC_DEFINITIONS) {
      expect(metric.id).toBeTruthy();
      expect(metric.displayName).toBeTruthy();
      expect(metric.section).toBeTruthy();
      expect(expectedSections.has(metric.section)).toBe(true);
      expect(Array.isArray(metric.sourceFields)).toBe(true);
      expect(metric.sourceFields.length).toBeGreaterThan(0);
      expect(metric.aggregation).toBeTruthy();
      expect(metric.entityLevel).toMatch(/^(fleet|meter|event)$/);
      expect(metric.timeBasis).toBeTruthy();
      expect(metric.directOrDerived).toMatch(/^(direct|derived)$/);
      expect(metric.rule).toBeTruthy();
      expect(metric.unit).toBeTruthy();
      expect(metric.description).toBeTruthy();
      expect(metric.applicabilityConditions).toBeDefined();
    }
  });

  it('enforces verified official operational thresholds from HES specification', () => {
    expect(OPERATIONAL_THRESHOLDS.LOW_BATTERY_V).toBe(3.55);
    expect(OPERATIONAL_THRESHOLDS.CRITICAL_BATTERY_V).toBe(3.30);
    expect(OPERATIONAL_THRESHOLDS.ZERO_BATTERY_V).toBe(0.00);
    // No dBm threshold exists: the source RSSI column is unsigned raw data.
    expect(OPERATIONAL_THRESHOLDS.LOW_SIGNAL_RSSI_DBM).toBeUndefined();
    expect(OPERATIONAL_THRESHOLDS.UNMEASURED_SIGNAL_RSSI_RAW).toBe(0);
    expect(OPERATIONAL_THRESHOLDS.HIGH_TEMP_C).toBe(40.0);
    expect(OPERATIONAL_THRESHOLDS.LOW_ACCOUNT_BALANCE_INR).toBe(100.00);
    expect(OPERATIONAL_THRESHOLDS.E_BALANCE_ACTIVE_INR).toBe(250.00);
    expect(OPERATIONAL_THRESHOLDS.HIGH_INTERVAL_CONSUMPTION_M3).toBe(0.01);
  });

  describe('detectDatasetDomain', () => {
    it('detects SGM telemetry dataset when core telemetry fields are present', () => {
      const sgmFields = [
        { key: 'meter_id', label: 'Meter ID' },
        { key: 'date_rx', label: 'Date Rx' },
        { key: 'gas_consumption_m3', label: 'Gas Consumption (m3)' },
        { key: 'battery_voltage_v', label: 'Battery Voltage (V)' },
        { key: 'sov_status', label: 'SOV Status' },
        { key: 'account_balance', label: 'Account Balance (₹)' },
      ];
      expect(detectDatasetDomain(sgmFields)).toBe('sgm_telemetry');
    });

    it('detects HES communication report when installed and communication fields are present', () => {
      const hesFields = [
        { key: 'date', label: 'Date' },
        { key: 'installed', label: 'Installed' },
        { key: 'comm', label: 'Comm.' },
        { key: 'noncomm', label: 'NonComm.' },
      ];
      expect(detectDatasetDomain(hesFields)).toBe('hes_communication');
    });

    it('detects HES command log when event name and status are present', () => {
      const cmdFields = [
        { key: 'meter_id', label: 'Meter ID' },
        { key: 'event_name', label: 'Event Name' },
        { key: 'status', label: 'Status' },
        { key: 'created_date', label: 'Created Date' },
      ];
      expect(detectDatasetDomain(cmdFields)).toBe('hes_command');
    });

    it('detects SGM registration ledger when customer and replaced meter fields are present', () => {
      const regFields = [
        { key: 'customer_id', label: 'CustomerID' },
        { key: 'meter_number', label: 'Meter Number' },
        { key: 'replaced_meter', label: 'Replaced Meter' },
      ];
      expect(detectDatasetDomain(regFields)).toBe('sgm_registration');
    });

    it('falls back to generic mode for structurally different datasets', () => {
      const airlineFields = [
        { key: 'flight_number', label: 'Flight Number' },
        { key: 'passenger_count', label: 'Passenger Count' },
        { key: 'departure_city', label: 'Departure City' },
        { key: 'ticket_revenue', label: 'Ticket Revenue' },
      ];
      expect(detectDatasetDomain(airlineFields)).toBe('generic');
      expect(detectDatasetDomain([])).toBe('generic');
      expect(detectDatasetDomain(null)).toBe('generic');
    });
  });

  describe('computeSgmOperationalSummary', () => {
    it('computes accurate operational summary, latest-per-meter resolution, and exception lists', async () => {
      const testUploadId = new mongoose.Types.ObjectId();
      const testSheetName = 'Sheet';

      const mockRows = [
        // MTR001 - earlier record
        {
          meter_id: 'MTR001',
          date_rx: '2026-07-13',
          timerx: '10:00:00',
          record_no: 1,
          battery_voltage_v: 3.60,
          nb_iot_rssi: 88,
          meter_internal_temperature_c: 30,
          sov_status: 'SOV Open',
          account_balance: 500,
          e_balance: 1000,
          gas_consumption_m3: 0.005,
          battery_remove_tamper: 0,
        },
        // MTR001 - latest record on 2026-07-14 (Low Battery 3.50V, unmeasured RSSI 0, High Temp 42C, Low Balance 80, E-Balance 200)
        {
          meter_id: 'MTR001',
          date_rx: '2026-07-14',
          timerx: '12:00:00',
          record_no: 2,
          battery_voltage_v: 3.50,
          nb_iot_rssi: 0,
          meter_internal_temperature_c: 42,
          sov_status: 'SOV Open',
          account_balance: 80,
          e_balance: 200,
          gas_consumption_m3: 0.008,
          battery_remove_tamper: 0,
        },
        // MTR002 - latest record on 2026-07-14 (SOV Stuck, Tamper event: Battery Removal)
        {
          meter_id: 'MTR002',
          date_rx: '2026-07-14',
          timerx: '11:30:00',
          record_no: 3,
          battery_voltage_v: 3.65,
          nb_iot_rssi: 91,
          meter_internal_temperature_c: 32,
          sov_status: 'SOV Stuck',
          account_balance: 1500,
          e_balance: 1000,
          gas_consumption_m3: 0.002,
          battery_remove_tamper: 1,
        },
        // MTR003 - record 4 on 2026-07-13 (Zero Battery 0V, No Signal 0, Low Balance 50, Battery Removal Tamper)
        {
          meter_id: 'MTR003',
          date_rx: '2026-07-13',
          timerx: '09:00:00',
          record_no: 4,
          battery_voltage_v: 0.00,
          nb_iot_rssi: 0,
          meter_internal_temperature_c: 28,
          sov_status: 'SOV Close',
          account_balance: 50,
          e_balance: 0,
          gas_consumption_m3: 0.000,
          battery_remove_tamper: 1,
        },
        // MTR003 - record 5 later on 2026-07-13 (Another Tamper: SOV Tamper, same meter!)
        {
          meter_id: 'MTR003',
          date_rx: '2026-07-13',
          timerx: '14:00:00',
          record_no: 5,
          battery_voltage_v: 0.00,
          nb_iot_rssi: 0,
          meter_internal_temperature_c: 28,
          sov_status: 'SOV Close',
          account_balance: 50,
          e_balance: 0,
          gas_consumption_m3: 0.000,
          sov_tamper: 1,
        },
      ];

      await AnalyticsChunk.create({
        uploadId: testUploadId,
        sheetName: testSheetName,
        chunkIndex: 0,
        rows: mockRows,
      });

      const summary = await computeSgmOperationalSummary(testUploadId, { sheetName: testSheetName });

      expect(summary).toBeDefined();
      expect(summary.domain).toBe('sgm_telemetry');

      // Observed population checks. There is no installed-fleet claim: the
      // installed fleet needs a verified installation source, which is not
      // integrated yet.
      expect(summary.observedMeters).toBe(3);
      expect(summary.installedMeters).toBeUndefined();
      expect(summary.fleet.observedFleet).toBe(3);
      expect(summary.fleet.totalRecords).toBe(5);
      expect(summary.reportingDate).toBe('2026-07-14');
      expect(summary.activeReportingMeters).toBe(2); // MTR001 and MTR002
      expect(summary.nonReportingMeters).toBe(1); // MTR003
      expect(summary.activeReportingPercentage).toBe(66.7);

      // Health diagnostics checks (latest-per-meter)
      expect(summary.lowBatteryCount).toBe(1); // MTR001 (3.50V)
      expect(summary.zeroBatteryCount).toBe(1); // MTR003 (0.00V)
      expect(summary.highTempCount).toBe(1); // MTR001 (42°C)
      // Only the zero placeholder is detectable. RSSI 88 and 91 are healthy
      // unsigned readings and must not be counted as unmeasured.
      expect(summary.unmeasuredSignalCount).toBe(2); // MTR001 (0) and MTR003 (0)
      expect(summary.noSignalCount).toBeUndefined();
      expect(summary.health.unmeasuredSignalCount).toBe(2);

      // Commercial checks
      expect(summary.lowBalanceCount).toBe(2); // MTR001 (80) and MTR003 (50)
      expect(summary.eBalanceCount).toBe(2); // MTR001 (200) and MTR003 (0)

      // SOV checks
      expect(summary.sovOpenCount).toBe(1); // MTR001
      expect(summary.sovStuckCount).toBe(1); // MTR002
      expect(summary.sovClosedCount).toBe(1); // MTR003

      // Security / tamper checks. The source columns are cumulative counters,
      // so the reported figure counts indicator rows, not verified events.
      expect(summary.tamperIndicatorRowCount).toBe(3); // Record 3 + Record 4 + Record 5
      expect(summary.totalTamperEvents).toBeUndefined();
      expect(summary.security.tamperIndicatorRowCount).toBe(3);
      expect(summary.tamperAlertMetersCount).toBe(2); // MTR002 and MTR003

      // Exception list checks
      expect(summary.exceptions.length).toBe(3);
      const mtr001Ex = summary.exceptions.find((e) => e.meterId === 'MTR001');
      expect(mtr001Ex).toBeDefined();
      expect(mtr001Ex.flags).toContain('Low Battery (3.50V)');
      expect(mtr001Ex.flags).toContain('Low Balance (Rs 80.00 < Rs 100)');
      expect(mtr001Ex.flags).toContain('E-Balance Active (Rs 200.00 < Rs 250)');
      expect(mtr001Ex.flags).toContain('High Temp (42degC)');

      const mtr002Ex = summary.exceptions.find((e) => e.meterId === 'MTR002');
      expect(mtr002Ex).toBeDefined();
      expect(mtr002Ex.flags).toContain('SOV Stuck');
      expect(mtr002Ex.flags).toContain('Battery Tamper Indicator');
      expect(mtr001Ex.flags).toContain('Unmeasured Signal (RSSI raw 0)');

      const mtr003Ex = summary.exceptions.find((e) => e.meterId === 'MTR003');
      expect(mtr003Ex).toBeDefined();
      expect(mtr003Ex.flags).toContain('Zero Battery');
      expect(mtr003Ex.flags).toContain('Inactive on Latest Date (Last: 2026-07-13)');

      // Takeaways validation: No "Today", truthful data statements
      expect(summary.takeaways.overview).toContain('2 of 3 observed meters (66.7%) reported telemetry on latest available date (2026-07-14)');
      expect(summary.takeaways.overview).not.toContain('today');
      expect(summary.takeaways.overview).not.toMatch(/installed fleet/i);
      expect(summary.takeaways.health).toContain('below 3.55V');
      expect(summary.takeaways.health).toContain('unmeasured RSSI reading');
      expect(summary.takeaways.events).not.toMatch(/total event records/i);
      expect(summary.takeaways.events).toContain('not a verified event count');

      // Server publishes its own thresholds so the client never hardcodes rules.
      expect(summary.thresholds).toEqual(OPERATIONAL_THRESHOLDS);
      expect(summary.exceptionCount).toBe(3);
      expect(summary.exceptionsTruncated).toBe(false);
    });
  });

  describe('buildSgmTelemetryRecommendations', () => {
    it('generates domain recommendations with plain-English descriptive summaries', () => {
      const mockFields = [
        { key: 'meter_id', label: 'Meter ID', classification: 'identifier' },
        { key: 'date_rx', label: 'Date Rx', classification: 'datetime' },
        { key: 'gas_consumption_m3', label: 'Gas Consumption (m3)', classification: 'numeric' },
        { key: 'total_consumption_m3', label: 'Total Consumption (m3)', classification: 'numeric' },
        { key: 'battery_voltage_v', label: 'Battery Voltage (V)', classification: 'numeric' },
        { key: 'nb_iot_rssi', label: 'NB-IoT RSSI', classification: 'numeric' },
        { key: 'meter_internal_temperature_c', label: 'Meter Internal Temperature (°C)', classification: 'numeric' },
        { key: 'account_balance', label: 'Account Balance (₹)', classification: 'numeric' },
        { key: 'e_balance', label: 'E-Balance (₹)', classification: 'numeric' },
        { key: 'sov_status', label: 'SOV Status', classification: 'categorical' },
        { key: 'tarrif_name', label: 'Tarrif Name', classification: 'categorical' },
        { key: 'battery_remove_tamper', label: 'Battery Remove Tamper', classification: 'numeric' },
        { key: 'sov_tamper', label: 'SOV Tamper', classification: 'numeric' },
        { key: 'excessive_gas_flow', label: 'Excessive Gas Flow', classification: 'numeric' },
        { key: 'checksum', label: 'Checksum', classification: 'categorical' },
      ];

      const visuals = buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, mockFields);
      expect(visuals.length).toBeGreaterThan(15);

      for (const visual of visuals) {
        expect(visual.id).toBeTruthy();
        expect(visual.title).toBeTruthy();
        expect(visual.section).toBeTruthy();
        expect(visual.description).toBeTruthy();
        // Plain English check: no generic placeholders
        expect(visual.description.toLowerCase()).not.toContain('displays a visualization');
        expect(visual.description.length).toBeGreaterThan(15);
      }

      // Check key sections exist and come from the canonical vocabulary
      const sections = new Set(visuals.map((v) => v.section));
      const canonical = new Set(Object.values(CANONICAL_SECTIONS));
      for (const section of sections) {
        expect(canonical.has(section)).toBe(true);
      }
      expect(sections.has(CANONICAL_SECTIONS.OVERVIEW)).toBe(true);
      expect(sections.has(CANONICAL_SECTIONS.HEALTH)).toBe(true);
      expect(sections.has(CANONICAL_SECTIONS.CONSUMPTION)).toBe(true);
      expect(sections.has(CANONICAL_SECTIONS.OPERATIONS)).toBe(true);
      expect(sections.has(CANONICAL_SECTIONS.EVENTS)).toBe(true);
      expect(sections.has(CANONICAL_SECTIONS.DATA_QUALITY)).toBe(true);

      // No KPI may be titled as an installed fleet derived from telemetry.
      const installedClaim = visuals.find((v) => /installed fleet/i.test(v.title));
      expect(installedClaim).toBeUndefined();
      const observedKpi = visuals.find((v) => v.title === 'Observed Meters (Unique)');
      expect(observedKpi).toBeDefined();
      expect(observedKpi.description).toMatch(/not the installed fleet/i);

      // RSSI wording must stay unit-neutral: no numeric dBm value and no
      // negative dBm threshold claim.
      const rssiText = visuals
        .filter((v) => v.yField === 'nb_iot_rssi')
        .map((v) => `${v.title} ${v.description}`)
        .join(' ');
      expect(rssiText.length).toBeGreaterThan(0);
      expect(rssiText).not.toMatch(/-?\d+(\.\d+)?\s*dBm/i);
      expect(rssiText).toMatch(/raw/i);
      expect(rssiText).not.toMatch(/low signal/i);

      expect(visuals.some((visual) => visual.title === 'Gas Consumption (m³) over time')).toBe(true);
      expect(visuals.some((visual) => visual.title === 'Meter Internal Temperature (°C) distribution')).toBe(true);
      expect(visuals.filter((visual) => visual.yField === 'total_consumption_m3').every((visual) => !/\(m3\)|\(m³\)/i.test(visual.title))).toBe(true);
      expect(visuals.some((visual) => /Total Consumption \(raw\) by Date/.test(visual.title))).toBe(true);

      // Tamper visuals must carry an explicit counter-semantics disclaimer and
      // must not assert an event count.
      const tamperVisuals = visuals.filter((v) => /tamper/i.test(v.title));
      expect(tamperVisuals.length).toBeGreaterThan(0);
      for (const visual of tamperVisuals) {
        expect(visual.description).toMatch(/cumulative/i);
        expect(visual.description).toMatch(/not an event count|not a verified event count/i);
        expect(visual.description).not.toMatch(/\d+\s*events?\b/i);
      }
    });

    it('generates deterministic ids so repeated analyses deduplicate', () => {
      const mockFields = [
        { key: 'meter_id', label: 'Meter ID', classification: 'identifier' },
        { key: 'date_rx', label: 'Date Rx', classification: 'datetime' },
        { key: 'gas_consumption_m3', label: 'Gas Consumption (m3)', classification: 'numeric' },
      ];

      const first = buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, mockFields);
      const second = buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, mockFields);

      expect(first.length).toBeGreaterThan(0);
      expect(first.map((v) => v.id)).toEqual(second.map((v) => v.id));
      expect(new Set(first.map((v) => v.id)).size).toBe(first.length);
    });

    it('omits visuals whose fields are absent instead of inventing columns', () => {
      const sparseFields = [
        { key: 'meter_id', label: 'Meter ID', classification: 'identifier' },
        { key: 'gas_consumption_m3', label: 'Gas Consumption (m3)', classification: 'numeric' },
      ];

      const visuals = buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, sparseFields);

      expect(visuals.length).toBeGreaterThan(0);
      const available = new Set(sparseFields.map((f) => f.key));
      for (const visual of visuals) {
        for (const key of [visual.xField, visual.yField, visual.legendField, visual.sizeField]) {
          if (key) expect(available.has(key)).toBe(true);
        }
      }

      // Fields that were never present must not be referenced.
      const referenced = new Set(visuals.flatMap((v) => [v.xField, v.yField, v.legendField, v.sizeField]).filter(Boolean));
      expect(referenced.has('nb_iot_rssi')).toBe(false);
      expect(referenced.has('sov_status')).toBe(false);
      expect(referenced.has('battery_voltage_v')).toBe(false);
    });

    it('returns no visuals for an empty or null field list', () => {
      expect(buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, [])).toEqual([]);
      expect(buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, null)).toEqual([]);
    });
  });
});
