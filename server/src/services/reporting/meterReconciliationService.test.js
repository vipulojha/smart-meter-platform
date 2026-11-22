// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  RECONCILIATION_SECTION_IDS,
  SECTION_STATUS,
  computeMeterReconciliation,
  normalizeMeterId,
} from './meterReconciliationService.js';

const ID = 'Meter ID';
const TS = 'Timestamp';
const INSTALL_DATE = 'Install Date';

function installationSource(records, fields = { meterId: ID, installedOn: INSTALL_DATE }) {
  return { label: 'Installation ledger', records, fields };
}

function telemetrySource(records, period = { from: '2026-07-07', to: '2026-07-14' }) {
  return { label: 'Telemetry', records, fields: { meterId: ID, timestamp: TS }, period };
}

function hesAggregateSource(records) {
  return {
    label: 'HES communication report',
    records,
    fields: { date: 'Date', installed: 'Installed', communicating: 'Comm.', nonCommunicating: 'Non-Comm.' },
  };
}

function installedRows(...ids) {
  return ids.map((id) => ({ [ID]: id, [INSTALL_DATE]: '2026-01-01' }));
}

function telemetryRows(...ids) {
  return ids.map((id) => ({ [ID]: id, [TS]: '2026-07-14T10:00:00Z' }));
}

const warningCodes = (result) => result.warnings.map((warning) => warning.code);
const blockerCodes = (result) => result.blockers.map((blocker) => blocker.code);

describe('meterReconciliationService - identifier normalization', () => {
  it('preserves string identifiers and trims surrounding whitespace', () => {
    expect(normalizeMeterId('00412')).toEqual({ status: 'valid', id: '00412', reason: null });
    expect(normalizeMeterId('  00412  ')).toEqual({ status: 'valid', id: '00412', reason: null });
    expect(normalizeMeterId('24000143')).toEqual({ status: 'valid', id: '24000143', reason: null });
  });

  it('rejects blank, null, undefined-like and artificial identifiers without truthiness tricks', () => {
    expect(normalizeMeterId(null).status).toBe('invalid');
    expect(normalizeMeterId(undefined).status).toBe('invalid');
    expect(normalizeMeterId('').status).toBe('invalid');
    expect(normalizeMeterId('   ').status).toBe('invalid');
    expect(normalizeMeterId('undefined').status).toBe('invalid');
    expect(normalizeMeterId('null').status).toBe('invalid');
    expect(normalizeMeterId('N/A').status).toBe('invalid');
    expect(normalizeMeterId({}).status).toBe('invalid');
    expect(normalizeMeterId([ID]).status).toBe('invalid');
    // The number 0 is not "missing": validity never goes through truthiness.
    expect(normalizeMeterId(0).status).toBe('suspect_numeric');
    expect(normalizeMeterId('0').status).toBe('valid');
  });

  it('flags numeric identifiers that may have lost leading zeros', () => {
    const numeric = normalizeMeterId(412);
    expect(numeric.status).toBe('suspect_numeric');
    expect(numeric.id).toBe('412');
    expect(numeric.reason).toBe('numeric_identifier_may_have_lost_leading_zeros');

    expect(normalizeMeterId(Number.NaN).status).toBe('invalid');
    expect(normalizeMeterId(Number.POSITIVE_INFINITY).status).toBe('invalid');
    expect(normalizeMeterId(41.2).status).toBe('invalid');
  });
});

describe('meterReconciliationService - installation analysis', () => {
  it('counts repeated telemetry observations once as a unique meter', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource([
        { [ID]: 'A', [TS]: '2026-07-07T08:00:00Z' },
        { [ID]: 'A', [TS]: '2026-07-10T09:00:00Z' },
        { [ID]: 'A', [TS]: '2026-07-14T20:00:00Z' },
      ]),
    });

    expect(result.sources.telemetry.uniqueObservedMeters).toBe(1);
    expect(result.sources.telemetry.usableRecords).toBe(3);
    expect(result.matching.uniqueTelemetryMeters).toBe(1);
    expect(result.matching.matchedInstalledMeters).toBe(1);
  });

  it('excludes blank and invalid identifiers from valid installed IDs', () => {
    const result = computeMeterReconciliation({
      installation: installationSource([
        { [ID]: 'A', [INSTALL_DATE]: '2026-01-01' },
        { [ID]: '', [INSTALL_DATE]: '2026-01-02' },
        { [ID]: null, [INSTALL_DATE]: '2026-01-03' },
        { [ID]: 'undefined', [INSTALL_DATE]: '2026-01-04' },
        { [ID]: '  ', [INSTALL_DATE]: '2026-01-05' },
        { [ID]: 'B', [INSTALL_DATE]: '2026-01-06' },
      ]),
      telemetry: telemetrySource(telemetryRows('A', 'B')),
    });

    expect(result.sources.installation.validIdRecords).toBe(2);
    expect(result.sources.installation.invalidIdRecords).toBe(4);
    expect(result.sources.installation.uniqueInstalledMeters).toBe(2);
  });

  it('distinguishes duplicate installation rows from conflicting installation records', () => {
    const identical = [
      { [ID]: 'M1', [INSTALL_DATE]: '2026-01-01' },
      { [ID]: 'M1', [INSTALL_DATE]: '2026-01-01' },
    ];
    const duplicates = computeMeterReconciliation({
      installation: installationSource(identical),
      telemetry: telemetrySource(telemetryRows('M1')),
    });

    expect(duplicates.sources.installation.uniqueInstalledMeters).toBe(1);
    expect(duplicates.sources.installation.repeatedInstallationIds).toBe(1);
    expect(duplicates.sources.installation.duplicateInstallationIds).toBe(1);
    expect(duplicates.sources.installation.duplicateExtraRows).toBe(1);
    expect(duplicates.sources.installation.conflictingInstallationIds).toBe(0);
    expect(duplicates.sources.installation.populationAmbiguous).toBe(false);
    expect(warningCodes(duplicates)).toContain('installation_duplicate_rows');
    expect(duplicates.sections.reconciliation.status).not.toBe(SECTION_STATUS.NEEDS_ATTENTION);

    const conflicting = computeMeterReconciliation({
      installation: installationSource([
        { [ID]: 'M1', [INSTALL_DATE]: '2026-01-01' },
        { [ID]: 'M1', [INSTALL_DATE]: '2026-03-15' },
      ]),
      telemetry: telemetrySource(telemetryRows('M1')),
    });

    expect(conflicting.sources.installation.duplicateInstallationIds).toBe(0);
    expect(conflicting.sources.installation.conflictingInstallationIds).toBe(1);
    expect(conflicting.sources.installation.conflictingSample).toEqual(['M1']);
    expect(conflicting.sources.installation.populationAmbiguous).toBe(true);
    expect(warningCodes(conflicting)).toContain('installation_conflicting_records');
    expect(conflicting.sections.reconciliation.status).toBe(SECTION_STATUS.NEEDS_ATTENTION);
    expect(conflicting.sections.exceptionDetails.status).toBe(SECTION_STATUS.NEEDS_ATTENTION);
  });

  it('reports installation-date availability and validity', () => {
    const result = computeMeterReconciliation({
      installation: installationSource([
        { [ID]: 'A', [INSTALL_DATE]: '2026-01-01' },
        { [ID]: 'B', [INSTALL_DATE]: '2026-02-10' },
        { [ID]: 'C', [INSTALL_DATE]: '' },
        { [ID]: 'D', [INSTALL_DATE]: 'sometime in March' },
      ]),
      telemetry: telemetrySource(telemetryRows('A', 'B', 'C', 'D')),
    });

    expect(result.sources.installation.installationDates).toEqual({
      valid: 2,
      missing: 1,
      invalid: 1,
      earliest: '2026-01-01',
      latest: '2026-02-10',
    });
    expect(warningCodes(result)).toContain('installation_invalid_dates');
  });
});

describe('meterReconciliationService - HES communication summary', () => {
  const rows = [
    { Date: '2026-01-29', Installed: '32', 'Comm.': '30', 'Non-Comm.': '2' },
    { Date: '2026-01-30', Installed: '32', 'Comm.': '32', 'Non-Comm.': '0' },
    { Date: '2026-01-15', Installed: '32', 'Comm.': '31', 'Non-Comm.': '1' },
  ];

  it('resolves the latest reporting date by maximum valid date, not row order', () => {
    const forward = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A')),
      hes: hesAggregateSource(rows),
    });

    expect(forward.sources.hes.latestDate).toBe('2026-01-30');
    expect(forward.sources.hes.counts).toEqual({
      installed: 32,
      communicating: 32,
      nonCommunicating: 0,
      basis: 'latest_valid_hes_aggregate_row',
    });
    // Last input row is 2026-01-15; it must not win.
    expect(forward.sources.hes.latestDate).not.toBe('2026-01-15');

    const reversed = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A')),
      hes: hesAggregateSource([...rows].reverse()),
    });

    expect(reversed.sources.hes.latestDate).toBe('2026-01-30');
    expect(reversed.sources.hes.counts).toEqual(forward.sources.hes.counts);
  });

  it('never turns a fleet aggregate into per-meter HES statuses', () => {
    const withoutHes = computeMeterReconciliation({
      installation: installationSource(installedRows('A', 'B')),
      telemetry: telemetrySource(telemetryRows('A', 'B')),
    });
    const withHes = computeMeterReconciliation({
      installation: installationSource(installedRows('A', 'B')),
      telemetry: telemetrySource(telemetryRows('A', 'B')),
      hes: hesAggregateSource(rows),
    });

    expect(withHes.sources.hes.level).toBe('fleet_aggregate');
    expect(withHes.sources.hes.canShowPerMeterStatus).toBe(false);
    expect(withHes.sources.hes.uniqueMeters).toBeNull();
    // Aggregate data must not shift any reconciliation count.
    expect(withHes.matching).toEqual(withoutHes.matching);
    expect(withHes.sections.hesSummary.notes.join(' ')).toContain('cannot show each meter’s individual status');
  });

  it('reports meter-level HES only when the supplied fields support it', () => {
    const meterLevel = computeMeterReconciliation({
      installation: installationSource(installedRows('A', 'B')),
      telemetry: telemetrySource(telemetryRows('A', 'B')),
      hes: {
        level: 'meter_level',
        records: [
          { [ID]: 'A', Status: 'Communicating' },
          { [ID]: 'B', Status: 'Not Communicating' },
        ],
        fields: { meterId: ID, status: 'Status' },
      },
    });

    expect(meterLevel.sources.hes.level).toBe('meter_level');
    expect(meterLevel.sources.hes.uniqueMeters).toBe(2);
    expect(meterLevel.sources.hes.canShowPerMeterStatus).toBe(true);
    expect(meterLevel.sources.hes.counts).toBeNull();

    const declaredButAggregate = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A')),
      hes: { level: 'meter_level', records: rows, fields: { date: 'Date', installed: 'Installed' } },
    });

    expect(declaredButAggregate.sources.hes.level).toBe('fleet_aggregate');
    expect(declaredButAggregate.sources.hes.canShowPerMeterStatus).toBe(false);
    expect(warningCodes(declaredButAggregate)).toContain('hes_meter_level_downgraded');
  });

  it('marks HES summary needs_attention when no valid reporting date exists', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A')),
      hes: hesAggregateSource([
        { Date: 'not a date', Installed: '32', 'Comm.': '30', 'Non-Comm.': '2' },
        { Date: '', Installed: '32', 'Comm.': '31', 'Non-Comm.': '1' },
      ]),
    });

    expect(result.sources.hes.latestDate).toBeNull();
    expect(result.sources.hes.counts).toBeNull();
    expect(result.sections.hesSummary.status).toBe(SECTION_STATUS.NEEDS_ATTENTION);
    expect(warningCodes(result)).toContain('hes_no_valid_reporting_date');
  });

  it('reports HES section unavailable when no HES source is supplied', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A')),
    });

    expect(result.sources.hes).toBeNull();
    expect(result.sections.hesSummary.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(result.sections.hesSummary.summary).toContain('No HES communication source');
  });
});

describe('meterReconciliationService - telemetry period scoping', () => {
  const records = [
    { [ID]: 'A', [TS]: '2026-07-01T08:00:00Z' },
    { [ID]: 'A', [TS]: '2026-07-07T08:00:00Z' },
    { [ID]: 'A', [TS]: '2026-07-14T20:00:00Z' },
    { [ID]: 'B', [TS]: '2026-07-01T09:00:00Z' },
    { [ID]: 'C', [TS]: '2026-07-15T00:00:00Z' },
  ];

  it('applies the explicit observation period to presence, counts and observations', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A', 'B', 'C')),
      telemetry: telemetrySource(records),
    });

    const telemetry = result.sources.telemetry;
    expect(telemetry.period).toEqual({ from: '2026-07-07', to: '2026-07-14' });
    expect(telemetry.usableRecords).toBe(2);
    expect(telemetry.uniqueObservedMeters).toBe(1);
    expect(telemetry.dataCoverage).toEqual({ first: '2026-07-01', last: '2026-07-15' });
    expect(telemetry.periodWithinCoverage).toBe(true);

    // B is only seen outside the period: not observed, but absence is scoped.
    expect(result.matching.matchedInstalledMeters).toBe(1);
    expect(result.matching.installedNotObserved).toBe(2);
    expect(result.unobservedMeters.sample).toContain('B');
    expect(result.unobservedMeters.sample).toContain('C');
  });

  it('computes first and last observation timestamps from the selected period only', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource([
        { [ID]: 'A', [TS]: '2026-07-01T05:00:00Z' },
        { [ID]: 'A', [TS]: '2026-07-10T18:00:00Z' },
        { [ID]: 'A', [TS]: '2026-07-08T12:00:00Z' },
        { [ID]: 'A', [TS]: '2026-07-20T00:00:00Z' },
      ]),
    });

    expect(result.sources.telemetry.observationWindow).toEqual({
      first: '2026-07-08T12:00:00.000Z',
      last: '2026-07-10T18:00:00.000Z',
    });
    expect(result.sources.telemetry.perMeterSample[0]).toEqual({
      meterId: 'A',
      first: '2026-07-08T12:00:00.000Z',
      last: '2026-07-10T18:00:00.000Z',
    });
  });

  it('counts missing or invalid timestamps and identifiers as diagnostics', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource([
        { [ID]: 'A', [TS]: '2026-07-14T10:00:00Z' },
        { [ID]: 'A', [TS]: '' },
        { [ID]: '', [TS]: '2026-07-14T11:00:00Z' },
        { [ID]: 'A', [TS]: 'July 14, 2026' },
      ]),
    });

    expect(result.sources.telemetry.invalidTimestampRecords).toBe(2);
    expect(result.sources.telemetry.invalidIdRecords).toBe(1);
    expect(warningCodes(result)).toContain('telemetry_invalid_timestamps');
  });

  it('warns when no period is selected and limits the reconciliation section', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A'), null),
    });

    expect(result.sources.telemetry.periodSpecified).toBe(false);
    expect(result.sources.telemetry.period).toBeNull();
    expect(result.matching.matchQuality).toBe('adequate');
    expect(result.sections.reconciliation.status).toBe(SECTION_STATUS.READY_WITH_LIMITATIONS);
    expect(warningCodes(result)).toContain('telemetry_period_not_specified');
  });

  it('warns when the selected period reaches beyond the covered data range', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A'), { from: '2026-06-01', to: '2026-07-31' }),
    });

    expect(result.sources.telemetry.periodWithinCoverage).toBe(false);
    expect(warningCodes(result)).toContain('telemetry_period_exceeds_data_coverage');
    expect(result.sections.reconciliation.status).toBe(SECTION_STATUS.READY_WITH_LIMITATIONS);
  });

  it('handles invalid or inverted period bounds predictably', () => {
    const invalidBounds = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A'), { from: 'garbage' }),
    });
    expect(invalidBounds.sources.telemetry.period).toBeNull();
    expect(warningCodes(invalidBounds)).toContain('telemetry_period_invalid_bounds');

    const inverted = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A'), { from: '2026-07-14', to: '2026-07-07' }),
    });
    expect(inverted.sources.telemetry.period).toBeNull();
    expect(warningCodes(inverted)).toContain('telemetry_period_inverted');
  });
});

describe('meterReconciliationService - reconciliation logic', () => {
  it('keeps matched, unmatched-installed and telemetry-only counts consistent', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('I1', 'I2', 'I3', 'I4')),
      telemetry: telemetrySource(telemetryRows('I1', 'I2', 'Z1')),
    });

    const { matching } = result;
    expect(matching.uniqueInstalledMeters).toBe(4);
    expect(matching.uniqueTelemetryMeters).toBe(3);
    expect(matching.matchedInstalledMeters).toBe(2);
    expect(matching.installedNotObserved).toBe(2);
    expect(matching.telemetryOnlyMeters).toBe(1);
    expect(matching.matchedInstalledMeters + matching.installedNotObserved).toBe(matching.uniqueInstalledMeters);
    expect(matching.matchedInstalledMeters + matching.telemetryOnlyMeters).toBe(matching.uniqueTelemetryMeters);
    expect(matching.matchPercentage).toBe(50);
    expect(matching.matchPercentageDenominator).toBe('unique_installed_meters');
    expect(matching.matchQuality).toBe('adequate');
    expect(matching.status).toBe('valid');
    expect(matching.trusted).toBe(true);
    expect(result.unobservedMeters.count).toBe(2);
  });

  it('marks zero overlap as an investigation blocker, never as success', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('X', 'Y')),
      telemetry: telemetrySource(telemetryRows('P', 'Q')),
    });

    expect(result.matching.matchedInstalledMeters).toBe(0);
    expect(result.matching.matchQuality).toBe('zero');
    expect(blockerCodes(result)).toContain('zero_overlap_requires_confirmation');
    expect(result.sections.reconciliation.status).toBe(SECTION_STATUS.NEEDS_ATTENTION);
    expect(result.sections.execSummary.status).toBe(SECTION_STATUS.NEEDS_ATTENTION);
    expect(result.unobservedMeters.count).toBe(2);
  });

  it('treats an empty in-period telemetry set as insufficient data with a blocker', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('X', 'Y')),
      telemetry: telemetrySource([], { from: '2026-07-07', to: '2026-07-14' }),
    });

    expect(result.matching.uniqueTelemetryMeters).toBe(0);
    expect(result.matching.matchQuality).toBe('insufficient_data');
    expect(blockerCodes(result)).toContain('zero_overlap_requires_confirmation');
    expect(result.sections.reconciliation.status).toBe(SECTION_STATUS.NEEDS_ATTENTION);
    expect(warningCodes(result)).toContain('telemetry_no_records_in_period');
  });

  it('surfaces low overlap as a visible limitation', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('W', 'X', 'Y', 'Z')),
      telemetry: telemetrySource(telemetryRows('W')),
    });

    expect(result.matching.matchPercentage).toBe(25);
    expect(result.matching.matchQuality).toBe('low');
    expect(warningCodes(result)).toContain('low_match_overlap');
    expect(result.sections.reconciliation.status).toBe(SECTION_STATUS.READY_WITH_LIMITATIONS);
  });

  it('does not trust reconciliation when identifier mapping is ambiguous', () => {
    const result = computeMeterReconciliation({
      installation: {
        records: [{ [ID]: 412 }, { [ID]: 413 }],
        fields: { meterId: ID },
      },
      telemetry: telemetrySource(telemetryRows('412')),
    });

    expect(result.matching.status).toBe('ambiguous');
    expect(result.matching.trusted).toBe(false);
    expect(result.matching.reasons.length).toBeGreaterThan(0);
    expect(warningCodes(result)).toContain('installation_numeric_identifier_risk');
    expect(result.sections.reconciliation.status).toBe(SECTION_STATUS.NEEDS_ATTENTION);
    expect(result.sources.installation.suspectNumericIdRecords).toBe(2);
  });

  it('caps the unobserved-meter sample instead of returning full ID lists', () => {
    const installed = Array.from({ length: 25 }, (_, index) => `M${index + 1}`);
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows(...installed)),
      telemetry: telemetrySource(telemetryRows('M25')),
    });

    expect(result.unobservedMeters.count).toBe(24);
    expect(result.unobservedMeters.sample.length).toBe(20);
    expect(result.unobservedMeters.truncated).toBe(true);
  });
});

describe('meterReconciliationService - registration appendix', () => {
  const registration = {
    records: [
      { 'Meter Number': 'A1', 'Replaced Meter': 'A0' },
      { 'Meter Number': 'A2', 'Replaced Meter': '' },
      { 'Meter Number': '', 'Replaced Meter': '' },
    ],
    fields: { meterNumber: 'Meter Number', replacedMeter: 'Replaced Meter' },
  };

  it('stays supplementary and never changes reconciliation totals', () => {
    const without = computeMeterReconciliation({
      installation: installationSource(installedRows('A', 'B')),
      telemetry: telemetrySource(telemetryRows('A', 'B')),
    });
    const withRegistration = computeMeterReconciliation({
      installation: installationSource(installedRows('A', 'B')),
      telemetry: telemetrySource(telemetryRows('A', 'B')),
      registration,
    });

    expect(withRegistration.matching).toEqual(without.matching);
    expect(withRegistration.unobservedMeters).toEqual(without.unobservedMeters);
    expect(withRegistration.sources.installation.uniqueInstalledMeters).toBe(
      without.sources.installation.uniqueInstalledMeters,
    );
    expect(withRegistration.sources.telemetry.uniqueObservedMeters).toBe(
      without.sources.telemetry.uniqueObservedMeters,
    );

    expect(withRegistration.sources.registration.joinStatus).toBe('not_joined');
    expect(withRegistration.sources.registration.joinReason).toContain('no validated key relationship');
    expect(withRegistration.sources.registration.distinctMeterNumbers).toBe(2);
    expect(withRegistration.sources.registration.replacementRows).toBe(1);
    expect(withRegistration.sections.registrationAppendix.status).toBe(SECTION_STATUS.READY_WITH_LIMITATIONS);
  });

  it('reports registration appendix unavailable when not supplied', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A')),
    });

    expect(result.sources.registration).toBeNull();
    expect(result.sections.registrationAppendix.status).toBe(SECTION_STATUS.UNAVAILABLE);
  });
});

describe('meterReconciliationService - output contract', () => {
  function fullResult() {
    return computeMeterReconciliation({
      installation: installationSource(installedRows('A', 'B', 'C')),
      telemetry: telemetrySource(telemetryRows('A', 'B')),
      hes: hesAggregateSource([
        { Date: '2026-01-30', Installed: '3', 'Comm.': '2', 'Non-Comm.': '1' },
      ]),
      registration: {
        records: [{ 'Meter Number': 'R1', 'Replaced Meter': '' }],
        fields: { meterNumber: 'Meter Number', replacedMeter: 'Replaced Meter' },
      },
    });
  }

  it('returns every required section with a valid status', () => {
    const result = fullResult();
    expect(Object.keys(result.sections).sort()).toEqual([...RECONCILIATION_SECTION_IDS].sort());
    const validStatuses = Object.values(SECTION_STATUS);
    for (const sectionId of RECONCILIATION_SECTION_IDS) {
      expect(validStatuses).toContain(result.sections[sectionId].status);
      expect(typeof result.sections[sectionId].summary).toBe('string');
      expect(Array.isArray(result.sections[sectionId].notes)).toBe(true);
    }
  });

  it('keeps blockers and warnings coherent with their sections', () => {
    const failed = computeMeterReconciliation({
      installation: { records: installedRows('A'), fields: { meterId: null } },
      telemetry: telemetrySource(telemetryRows('A')),
    });

    expect(failed.matching.status).toBe('invalid');
    expect(failed.matching.trusted).toBe(false);
    expect(failed.sections.reconciliation.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(failed.sections.unobservedMeters.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(failed.sections.execSummary.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(blockerCodes(failed)).toContain('identifier_field_not_selected');

    const allFindings = [...failed.blockers, ...failed.warnings, ...fullResult().warnings];
    for (const finding of allFindings) {
      expect(typeof finding.code).toBe('string');
      expect(finding.code.length).toBeGreaterThan(0);
      expect(typeof finding.message).toBe('string');
      expect(finding.message.length).toBeGreaterThan(0);
      expect(RECONCILIATION_SECTION_IDS).toContain(finding.section);
    }
  });

  it('produces JSON-serializable output with top-level keys intact', () => {
    const result = fullResult();
    const serialized = JSON.stringify(result);
    expect(serialized).toBeDefined();
    expect(JSON.parse(serialized)).toEqual(result);

    for (const key of ['sources', 'matching', 'sections', 'unobservedMeters', 'blockers', 'warnings']) {
      expect(result).toHaveProperty(key);
    }
    expect(Object.keys(result.sources).sort()).toEqual(['hes', 'installation', 'registration', 'telemetry']);
  });

  it('handles missing sources and invalid field selections predictably', () => {
    const empty = computeMeterReconciliation({});
    expect(empty.matching.status).toBe('invalid');
    expect(blockerCodes(empty)).toContain('reconciliation_sources_missing');
    expect(empty.sections.execSummary.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(empty.sections.hesSummary.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(empty.sections.registrationAppendix.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(empty.sections.exceptionDetails.status).toBe(SECTION_STATUS.UNAVAILABLE);

    const missingTimestampField = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: { records: telemetryRows('A'), fields: { meterId: ID, timestamp: null } },
    });
    expect(missingTimestampField.matching.status).toBe('invalid');
    expect(blockerCodes(missingTimestampField)).toContain('telemetry_scope_field_missing');
    expect(missingTimestampField.sections.reconciliation.status).toBe(SECTION_STATUS.UNAVAILABLE);

    expect(() => computeMeterReconciliation(null)).toThrow('input object');
    expect(() => computeMeterReconciliation({ installation: { records: 'nope' } })).toThrow('records array');
    expect(() =>
      computeMeterReconciliation({ installation: { records: [], fields: 'not-an-object' } }),
    ).toThrow('fields must be an object');
  });

  it('reports HES source without usable fields as unavailable', () => {
    const result = computeMeterReconciliation({
      installation: installationSource(installedRows('A')),
      telemetry: telemetrySource(telemetryRows('A')),
      hes: { records: rowsWithoutUsableFields(), fields: {} },
    });

    expect(result.sources.hes.level).toBe('unknown');
    expect(result.sections.hesSummary.status).toBe(SECTION_STATUS.UNAVAILABLE);
    expect(warningCodes(result)).toContain('hes_field_selection_missing');
  });

  function rowsWithoutUsableFields() {
    return [{ Whatever: 1 }];
  }
});
