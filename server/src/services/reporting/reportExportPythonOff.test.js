// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

// Any attempt to run an interpreter fails the test: packaged mode must never
// execute a Python found on the supervisor's PATH.
const execFileSync = vi.hoisted(() => vi.fn(() => {
  throw new Error('Python must not be executed when SMART_METER_PYTHON=off');
}));
vi.mock('node:child_process', () => ({ execFileSync }));

const { createReportXlsx, isNativeChartExportAvailable } = await import('./reportExportService.js');
const { applyPackagedRuntimeDefaults } = await import('../../config/env.js');

const report = {
  header: { reportType: 'analytics', appName: 'Smart Meter Platform', generatedAt: '2026-07-14T12:00:00Z' },
  report: {
    dataset: { originalName: 'Synthetic dataset.csv', rowCount: 2, columnCount: 2 },
    domainMode: 'generic',
    visuals: [{
      definition: { id: 'trend', type: 'line', title: 'Trend', description: 'Synthetic trend.' },
      result: { data: [{ x: 'Day 1', value: 10 }, { x: 'Day 2', value: 20 }] },
    }],
  },
};

afterEach(() => {
  vi.unstubAllEnvs();
  execFileSync.mockClear();
});

describe('packaged mode disables native-chart Python', () => {
  it('packaged runtime defaults force SMART_METER_PYTHON=off; development is untouched', () => {
    const target = {};
    applyPackagedRuntimeDefaults({ packaged: false }, target);
    expect(target).toEqual({});
    applyPackagedRuntimeDefaults({ packaged: true }, target);
    expect(target.SMART_METER_PYTHON).toBe('off');
  });

  it('a native-chart export still returns a workbook without probing or running Python', async () => {
    vi.stubEnv('SMART_METER_PYTHON', 'off');
    expect(isNativeChartExportAvailable()).toBe(false);

    const buffer = await createReportXlsx(report, { nativeCharts: true });
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
    expect(execFileSync).not.toHaveBeenCalled();
  });
});
