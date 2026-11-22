// @vitest-environment node
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import {
  TAMPER_COUNTER_FIELDS,
  normalizeTelemetryToken,
  resolveTelemetryFields,
} from './telemetryFields.js';
import { buildSgmTelemetryRecommendations, computeSgmOperationalSummary } from '../analytics/domainMetrics.js';

/**
 * The canonical SGM telemetry schema, using the real source headers. The keys
 * are the parser slugs and the labels are the source headers, so the resolver
 * is exercised against both forms.
 */
const SGM_SCHEMA = [
  { key: 'meter_id', label: 'Meter ID' },
  { key: 'date_rx', label: 'Date Rx' },
  { key: 'timerx', label: 'TimeRx' },
  { key: 'record_no', label: 'Record No' },
  { key: 'gas_consumption_m3', label: 'Gas Consumption (m3)' },
  { key: 'total_consumption_m3', label: 'Total Consumption (m3)' },
  { key: 'account_balance_rs', label: 'Account Balance (Rs)' },
  { key: 'e_balance_rs', label: 'E-Balance (Rs)' },
  { key: 'sov_status', label: 'SOV Status' },
  { key: 'battery_voltage_v', label: 'Battery Voltage (V)' },
  { key: 'nb_iot_rssi_raw', label: 'NB-IoT RSSI (raw)' },
  { key: 'meter_internal_temperature_c', label: 'Meter Internal Temperature (C)' },
  { key: 'tarrif_name', label: 'Tarrif Name' },
  { key: 'magnet_tamper', label: 'Magnet Tamper' },
  { key: 'case_tamper', label: 'Case Tamper' },
  { key: 'battery_remove_tamper', label: 'Battery Remove Tamper' },
  { key: 'sov_tamper', label: 'SOV Tamper' },
  { key: 'unmounted_tamper', label: 'Unmounted Tamper' },
  { key: 'invalid_user_login_tamper', label: 'Invalid User Login Tamper' },
  { key: 'excessive_gas_flow', label: 'Excessive Gas Flow' },
];

describe('telemetryFields - canonical telemetry field resolution', () => {
  describe('normalization', () => {
    it('treats a header and its parser slug as the same token', () => {
      expect(normalizeTelemetryToken('Gas Consumption (m3)')).toBe('gas consumption m3');
      expect(normalizeTelemetryToken('gas_consumption_m3')).toBe('gas consumption m3');
      expect(normalizeTelemetryToken('E-Balance (Rs)')).toBe('e balance rs');
      expect(normalizeTelemetryToken('Meter Internal Temperature (°C)')).toBe('meter internal temperature c');
    });

    it('resolves a decorated header through normalization', () => {
      const { keys } = resolveTelemetryFields({
        fields: [
          { key: 'time_rx_hh_mm_ss', label: 'Time (Rx)' },
          { key: 'nb_iot_rssi', label: 'NB-IoT RSSI (raw)' },
        ],
      });
      expect(keys.timeRx).toBe('time_rx_hh_mm_ss');
      expect(keys.rssi).toBe('nb_iot_rssi');
    });
  });

  describe('table-driven resolution against the canonical SGM schema', () => {
    const expected = {
      meterId: 'meter_id',
      dateRx: 'date_rx',
      timeRx: 'timerx',
      recordNo: 'record_no',
      gasConsumption: 'gas_consumption_m3',
      totalConsumption: 'total_consumption_m3',
      accountBalance: 'account_balance_rs',
      eBalance: 'e_balance_rs',
      sovStatus: 'sov_status',
      batteryVoltage: 'battery_voltage_v',
      rssi: 'nb_iot_rssi_raw',
      temperature: 'meter_internal_temperature_c',
      tariff: 'tarrif_name',
      magnetTamper: 'magnet_tamper',
      caseTamper: 'case_tamper',
      batteryRemoveTamper: 'battery_remove_tamper',
      sovTamper: 'sov_tamper',
      unmountedTamper: 'unmounted_tamper',
      invalidUserTamper: 'invalid_user_login_tamper',
      excessiveFlow: 'excessive_gas_flow',
    };

    it('maps every logical field onto its own source column', () => {
      const resolution = resolveTelemetryFields({ fields: SGM_SCHEMA });
      for (const [logical, key] of Object.entries(expected)) {
        expect(`${logical}=${resolution.keys[logical]}`).toBe(`${logical}=${key}`);
      }
      expect(resolution.unresolved).toEqual([]);
      expect(resolution.ambiguous).toEqual([]);
    });

    it('never resolves two logical fields onto the same source column', () => {
      const resolution = resolveTelemetryFields({ fields: SGM_SCHEMA });
      const used = Object.values(resolution.keys).filter(Boolean);
      expect(new Set(used).size).toBe(used.length);
    });
  });

  describe('negative cases', () => {
    it('never binds the reserve balance to an account balance column', () => {
      const { keys, ambiguous } = resolveTelemetryFields({
        fields: [
          { key: 'meter_account_balance', label: 'Meter Account Balance' },
          { key: 'e_balance', label: 'E-Balance' },
        ],
      });
      expect(keys.accountBalance).toBe('meter_account_balance');
      expect(keys.eBalance).toBe('e_balance');
      expect(keys.eBalance).not.toBe('meter_account_balance');
      expect(ambiguous).toEqual([]);
    });

    it('never substitutes total consumption for interval gas consumption', () => {
      const { keys, unresolved } = resolveTelemetryFields({
        fields: [{ key: 'total_consumption_m3', label: 'Total Consumption (m3)' }],
      });
      expect(keys.totalConsumption).toBe('total_consumption_m3');
      expect(keys.gasConsumption).toBeNull();
      expect(unresolved.map((entry) => entry.field)).toContain('gasConsumption');
    });

    it('never attaches a dBm unit to the RSSI reading', () => {
      const resolution = resolveTelemetryFields({ fields: SGM_SCHEMA });
      expect(resolution.resolutions.rssi.unit).toBe('raw');
      const units = Object.values(resolution.resolutions).map((entry) => entry.unit);
      expect(units.filter((unit) => unit && /dbm/i.test(unit))).toEqual([]);
    });

    it('never treats a tamper counter as anything other than a cumulative counter', () => {
      const resolution = resolveTelemetryFields({ fields: SGM_SCHEMA });
      for (const counter of TAMPER_COUNTER_FIELDS) {
        expect(resolution.resolutions[counter.property].kind).toBe('cumulative-counter');
      }
    });

    it('reports an ambiguous column instead of guessing', () => {
      const { keys, ambiguous } = resolveTelemetryFields({
        fields: [
          { key: 'magnet_tamper', label: 'Magnet Tamper' },
          { key: 'magnet_tamper_2', label: 'Magnet Tamper' },
        ],
      });
      expect(keys.magnetTamper).toBeNull();
      expect(ambiguous.map((entry) => entry.field)).toContain('magnetTamper');
    });

    it('reports an unresolved field instead of inventing a column', () => {
      const { keys, unresolved } = resolveTelemetryFields({
        fields: [{ key: 'meter_id', label: 'Meter ID' }],
      });
      expect(keys.meterId).toBe('meter_id');
      expect(keys.temperature).toBeNull();
      expect(keys.temperature).not.toBe('meter_internal_temperature_c');
      expect(unresolved.map((entry) => entry.field)).toContain('temperature');
    });

    it('uses the documented canonical key only when no schema is available', () => {
      const resolution = resolveTelemetryFields({});
      expect(resolution.schemaAvailable).toBe(false);
      expect(resolution.keys.meterId).toBe('meter_id');
      expect(resolution.resolutions.meterId.mode).toBe('canonical-fallback');
      expect(resolution.unresolved).toEqual([]);
    });
  });

  describe('consumer agreement', () => {
    it('builds recommendations only from resolved source columns', () => {
      const resolution = resolveTelemetryFields({ fields: SGM_SCHEMA });
      const visuals = buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, SGM_SCHEMA);
      const resolved = new Set(Object.values(resolution.keys).filter(Boolean));

      expect(visuals.length).toBeGreaterThan(0);
      for (const visual of visuals) {
        for (const slot of ['xField', 'yField', 'legendField', 'sizeField']) {
          if (visual[slot]) expect(resolved.has(visual[slot])).toBe(true);
        }
      }
    });

    it('charts every tamper counter the summary counts', () => {
      const visuals = buildSgmTelemetryRecommendations({ sheetName: 'Sheet' }, SGM_SCHEMA);
      const titles = visuals.map((visual) => visual.title).join(' | ');
      for (const counter of TAMPER_COUNTER_FIELDS) {
        expect(titles).toContain(counter.label.replace('Invalid User Login', 'Invalid User Login'));
      }
    });
  });
});

describe('telemetryFields - operational summary and drilldown agreement', () => {
  beforeAll(async () => {
    await startInMemoryDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('counts a tamper meter in the KPI and lists it in the exception table', async () => {
    const uploadId = new mongoose.Types.ObjectId();
    const sheetName = 'Telemetry';
    const rows = [
      {
        meter_id: 'TAM001',
        date_rx: '2026-07-14',
        timerx: '10:00:00',
        record_no: 1,
        battery_voltage_v: 3.8,
        nb_iot_rssi_raw: 70,
        meter_internal_temperature_c: 30,
        sov_status: 'SOV Open',
        account_balance_rs: 900,
        e_balance_rs: 900,
        gas_consumption_m3: 0.01,
        case_tamper: 3,
      },
      {
        meter_id: 'TAM002',
        date_rx: '2026-07-14',
        timerx: '10:00:00',
        record_no: 2,
        battery_voltage_v: 3.8,
        nb_iot_rssi_raw: 70,
        meter_internal_temperature_c: 30,
        sov_status: 'SOV Open',
        account_balance_rs: 900,
        e_balance_rs: 900,
        gas_consumption_m3: 0.01,
        magnet_tamper: 2,
      },
    ];
    await AnalyticsChunk.create({ uploadId, sheetName, chunkIndex: 0, rows });

    const summary = await computeSgmOperationalSummary(uploadId, {
      sheetName,
      fields: SGM_SCHEMA,
    });

    expect(summary.tamperAlertMetersCount).toBe(2);
    expect(summary.tamperIndicatorRowCount).toBe(2);

    const flagged = summary.exceptions.filter((entry) =>
      entry.flags.some((flag) => /Tamper Indicator/.test(flag)),
    );
    expect(flagged).toHaveLength(summary.tamperAlertMetersCount);
    expect(flagged.map((entry) => entry.meterId).sort()).toEqual(['TAM001', 'TAM002']);
    expect(flagged.find((entry) => entry.meterId === 'TAM001').flags).toContain('Case Tamper Indicator');
    expect(flagged.find((entry) => entry.meterId === 'TAM002').flags).toContain('Magnet Tamper Indicator');

    // No exception is described as a tamper event.
    for (const entry of summary.exceptions) {
      for (const flag of entry.flags) expect(flag).not.toMatch(/tamper event/i);
    }

    expect(summary.fieldResolution.schemaAvailable).toBe(true);
    expect(summary.fieldResolution.unresolved).toEqual([]);
    expect(summary.fieldResolution.ambiguous).toEqual([]);
  });
});
