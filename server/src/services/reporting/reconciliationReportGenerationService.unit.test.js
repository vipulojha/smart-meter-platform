// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./meterReconciliationValidationService.js', () => ({
  runMeterReconciliationValidation: vi.fn(),
}));

import { runMeterReconciliationValidation } from './meterReconciliationValidationService.js';
import {
  DEFAULT_RECONCILIATION_TITLE,
  generateReconciliationReport,
  parseSections,
  parseTitle,
  toReconciliationJsonResponse,
} from './reconciliationReportGenerationService.js';

function fakeRunnerResult(overrides = {}) {
  return {
    validation: {
      status: 'ready',
      warnings: [],
      blockers: [],
      mappingConfirmation: { confirmed: true, selectedIdFields: {}, explanation: '' },
      matching: {
        uniqueInstalledMeters: 2,
        uniqueTelemetryMeters: 2,
        matchedInstalledMeters: 2,
        installedNotObserved: 0,
        telemetryOnlyMeters: 0,
        matchPercentage: 100,
        matchPercentageDenominator: 'unique_installed_meters',
        matchQuality: 'high_overlap',
        status: 'ready',
        trusted: true,
        identityConfirmed: true,
      },
      sources: {
        installation: { datasetId: 'd1', worksheet: 'I', originalName: 'i.csv', selectedFields: {}, rowCount: 2, summary: {} },
        telemetry: { datasetId: 'd2', worksheet: 'T', originalName: 't.csv', selectedFields: {}, rowCount: 2, selectedPeriod: null, summary: {} },
      },
      unobservedMeters: { count: 0, sample: [], truncated: false },
      sections: {
        execSummary: { status: 'ready', summary: 'ok', notes: [] },
        reconciliation: { status: 'ready', summary: 'ok', notes: [] },
        hesSummary: { status: 'unavailable', summary: 'no hes', notes: [] },
        unobservedMeters: { status: 'ready', summary: 'ok', notes: [] },
        exceptionDetails: { status: 'ready', summary: 'ok', notes: [] },
        registrationAppendix: { status: 'unavailable', summary: 'no registration', notes: [] },
      },
    },
    detail: {
      unobservedMeterIds: ['M1'],
      telemetryOnlyMeterIds: ['M9'],
      exceptions: [
        { meterId: 'M1', classification: 'installed_not_observed', installedOn: '2026-01-01', installationRecordCount: 1, conflictingInstallationRecord: false, telemetryFirstSeen: null, telemetryLastSeen: null },
        { meterId: 'M9', classification: 'telemetry_only', installedOn: null, installationRecordCount: 0, conflictingInstallationRecord: false, telemetryFirstSeen: '2026-07-01T00:00:00Z', telemetryLastSeen: '2026-07-02T00:00:00Z' },
      ],
    },
    ...overrides,
  };
}

const SUPPORTED = ['execSummary', 'reconciliation', 'unobservedMeters', 'exceptionDetails'];

const validBody = { sections: SUPPORTED };

beforeEach(() => {
  vi.clearAllMocks();
  runMeterReconciliationValidation.mockResolvedValue(fakeRunnerResult());
});

describe('generateReconciliationReport', () => {
  test('re-validates via the shared runner with complete detail sets and returns the report object', async () => {
    const reportData = await generateReconciliationReport({ body: validBody, userId: 'u1', role: 'ANALYST' });

    expect(runMeterReconciliationValidation).toHaveBeenCalledWith({
      body: validBody,
      userId: 'u1',
      role: 'ANALYST',
      includeDetailSets: true,
    });
    expect(reportData.header.reportType).toBe('reconciliation');
    expect(reportData.header.reportTitle).toBe(DEFAULT_RECONCILIATION_TITLE);
    expect(reportData.report.selectedSections).toEqual(SUPPORTED);
    expect(reportData.report.unobservedMeterIds).toEqual(['M1']);
    expect(reportData.report.telemetryOnlyMeterIds).toEqual(['M9']);
    expect(reportData.report.exceptions).toHaveLength(2);
    expect(reportData.report.detailCounts).toEqual({ unobservedMeters: 1, telemetryOnlyMeters: 1, exceptions: 2 });
  });

  test('rejects body-less requests and invalid titles/sections before re-validating', async () => {
    await expect(generateReconciliationReport({ body: null })).rejects.toThrow(/JSON request body/);
    await expect(generateReconciliationReport({ body: { sections: [] } })).rejects.toThrow(/at least one report section/i);
    await expect(generateReconciliationReport({ body: { sections: ['nope'] } })).rejects.toThrow(/Unknown report section/);
    await expect(generateReconciliationReport({ body: { ...validBody, title: 'x'.repeat(121) } })).rejects.toThrow(/at most 120/);
    expect(runMeterReconciliationValidation).not.toHaveBeenCalled();
  });

  test('fails with 422 when the row-processing limit truncated any source', async () => {
    runMeterReconciliationValidation.mockResolvedValue(fakeRunnerResult({
      validation: {
        ...fakeRunnerResult().validation,
        warnings: [{ code: 'source_row_limit_reached', message: 'Source truncated.', section: 'installation' }],
      },
    }));

    const error = await generateReconciliationReport({ body: validBody }).catch((caught) => caught);
    expect(error.statusCode).toBe(422);
    expect(error.code).toBe('RECONCILIATION_REPORT_NOT_GENERATABLE');
    expect(error.message).toMatch(/row-processing limit/);
    expect(error.validation.warnings.some((w) => w.code === 'source_row_limit_reached')).toBe(true);
  });

  test('fails with 422 when blockers exist, listing their count', async () => {
    runMeterReconciliationValidation.mockResolvedValue(fakeRunnerResult({
      validation: {
        ...fakeRunnerResult().validation,
        blockers: [{ code: 'no_overlap', message: 'No meters matched.' }],
      },
    }));

    const error = await generateReconciliationReport({ body: validBody }).catch((caught) => caught);
    expect(error.statusCode).toBe(422);
    expect(error.message).toContain('1 blocking issue');
    expect(error.message).toContain('No meters matched.');
  });

  test('fails with 422 when a selected section is not supported, naming each one', async () => {
    const error = await generateReconciliationReport({
      body: { sections: [...SUPPORTED, 'hesSummary'] },
    }).catch((caught) => caught);

    expect(error.statusCode).toBe(422);
    expect(error.message).toContain('hesSummary (unavailable)');
    expect(error.validation.sections.hesSummary.status).toBe('unavailable');
  });

  test('trims titles, defaults empty titles, and canonicalizes section order with duplicates removed', async () => {
    const reportData = await generateReconciliationReport({
      body: { ...validBody, title: '  Quarterly Comms Audit  ', sections: ['unobservedMeters', 'execSummary', 'unobservedMeters'] },
    });

    expect(reportData.report.title).toBe('Quarterly Comms Audit');
    expect(reportData.report.selectedSections).toEqual(['execSummary', 'unobservedMeters']);

    expect(parseTitle(undefined)).toBe(DEFAULT_RECONCILIATION_TITLE);
    expect(parseTitle('')).toBe(DEFAULT_RECONCILIATION_TITLE);
    expect(parseSections(['hesSummary'])).toEqual(['hesSummary']);
  });
});

describe('toReconciliationJsonResponse', () => {
  test('replaces complete tables with bounded samples and explicit truncation flags', async () => {
    const many = Array.from({ length: 25 }, (_, index) => `M${String(index + 1).padStart(3, '0')}`);
    runMeterReconciliationValidation.mockResolvedValue(fakeRunnerResult({
      detail: {
        unobservedMeterIds: many,
        telemetryOnlyMeterIds: [],
        exceptions: many.map((meterId) => ({ meterId, classification: 'installed_not_observed' })),
      },
    }));

    const reportData = await generateReconciliationReport({ body: validBody });
    const payload = toReconciliationJsonResponse(reportData);

    expect(payload.report.unobservedMeterIds).toBeUndefined();
    expect(payload.report.exceptions).toBeUndefined();
    expect(payload.report.detailSamples.unobservedMeterIds).toHaveLength(20);
    expect(payload.report.exceptionSample).toHaveLength(20);
    expect(payload.report.detailTruncated).toEqual({
      unobservedMeterIds: true,
      telemetryOnlyMeterIds: false,
      exceptions: true,
    });
    expect(payload.report.detailCounts.unobservedMeters).toBe(25);
    expect(payload.report.matching.matchPercentage).toBe(100);
  });
});
