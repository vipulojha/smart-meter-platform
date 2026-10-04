// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { classifySheetStructure, EXCLUSION_REASONS } from './sheetStructure.js';

const fill = (grid) => grid.map((row) => row.map(() => null));

describe('sheetStructure - structural classification of raw sheets', () => {
  it('accepts a plain header row at index 0', () => {
    const result = classifySheetStructure([
      ['Date/ Parameter', 'Installed', 'Comm.', 'NonComm.'],
      ['2026-01-02', 32, 32, 0],
      ['2026-01-01', 32, 30, 2],
    ]);

    expect(result.tabular).toBe(true);
    expect(result.headerRowIndex).toBe(0);
    expect(result.dataStartRow).toBe(1);
    expect(result.tableWidth).toBe(4);
    expect(result.exclusionReason).toBeNull();
    expect(result.exclusionDetail).toBeNull();
  });

  it('finds the header below title rows instead of inventing column labels', () => {
    const result = classifySheetStructure([
      ['SGM-ATGL-200-2025', 'SGM Net'],
      ['Date/ Parameter', 'Installed', 'Comm.', 'NonComm.', 'Comm.%'],
      ['2026-01-02', 32, 30, 2, 0.9],
      ['2026-01-01', 32, 32, 0, 1],
    ]);

    expect(result.tabular).toBe(true);
    expect(result.headerRowIndex).toBe(1);
    expect(result.dataStartRow).toBe(2);
    expect(result.tableWidth).toBe(5);
  });

  it('does not treat a narrow title banner as a header', () => {
    const result = classifySheetStructure([
      ['SGM-ATGL-200-2025'],
      ['Daily report'],
      ['Prepared by HES'],
    ]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.TITLE_ONLY);
  });

  it('excludes a sparse KPI dashboard panel', () => {
    const grid = [
      [null, 'Command Monitoring summary'],
      [null, 'Delivered  & Executed', null, 274],
      ...fill(Array.from({ length: 14 }, () => [null, null, null, null])),
      [null, 'Aborted', null, 20],
    ];
    const result = classifySheetStructure(grid);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.PRESENTATION);
    expect(result.exclusionDetail).toMatch(/sparse|non-tabular/i);
  });

  it('excludes a pivot sheet with repeated row-label blocks', () => {
    const result = classifySheetStructure([
      ['Row Labels', 'Average of Comm.', null, 'Row Labels', 'Max of NonComm.'],
      ['2026-01-02', 32, null, '2026-01-02', 0],
      ['Grand Total', 32, null, 'Grand Total', 0],
    ]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.PRESENTATION);
    expect(result.exclusionDetail).toMatch(/pivot/i);
  });

  it('reports an empty sheet with a machine-readable reason', () => {
    for (const grid of [[], [[null, null], ['', null]]]) {
      const result = classifySheetStructure(grid);
      expect(result.tabular).toBe(false);
      expect(result.exclusionReason).toBe(EXCLUSION_REASONS.EMPTY);
      expect(result.headerRowIndex).toBe(-1);
      expect(result.dataStartRow).toBe(-1);
    }
  });

  it('reports a header row that has no data rows under it', () => {
    const result = classifySheetStructure([
      ['Date/ Parameter', 'Installed', 'Comm.', 'NonComm.'],
      [null, null, null, null],
    ]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.NO_DATA_ROWS);
    expect(result.headerRowIndex).toBe(0);
  });

  it('never reheaders a data-only sheet into positional column fields', () => {
    const result = classifySheetStructure([
      ['2026-01-02', 32, 30, 2],
      ['2026-01-01', 32, 32, 0],
      ['2025-12-31', 32, 29, 3],
    ]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.NO_HEADER);
  });

  it('sizes the table from the widest populated row', () => {
    const result = classifySheetStructure([
      ['Date', 'Installed', 'Comm.', 'NonComm.', 'Comm.%', 'Note'],
      ['2026-01-02', 32, 30, 2, 0.9, 'night audit'],
    ]);

    expect(result.tabular).toBe(true);
    expect(result.headerRowIndex).toBe(0);
    expect(result.tableWidth).toBe(6);
  });

  it('rejects a header that covers less than half of the widest data row', () => {
    const result = classifySheetStructure([
      ['Date', 'Installed', 'Comm.'],
      ['2026-01-02', 32, 30, 2, 0.9, 4, 'note', 'extra', 'trailing'],
    ]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.NO_HEADER);
    expect(result.tableWidth).toBe(9);
  });

  it('tolerates a non-array input instead of throwing', () => {
    expect(classifySheetStructure(null).tabular).toBe(false);
    expect(classifySheetStructure(undefined).exclusionReason).toBe(EXCLUSION_REASONS.EMPTY);
  });

  it('accepts a one-column CSV-style list with a header and typed values', () => {
    const result = classifySheetStructure([
      ['day'],
      ['2026-01-01'],
      ['2026-01-02'],
    ]);

    expect(result.tabular).toBe(true);
    expect(result.headerRowIndex).toBe(0);
    expect(result.tableWidth).toBe(1);
  });

  it('accepts a one-column numeric sheet from XLSX with typed data rows', () => {
    const result = classifySheetStructure([
      ['reading'],
      [12],
      [13.5],
      [0],
    ]);

    expect(result.tabular).toBe(true);
    expect(result.headerRowIndex).toBe(0);
    expect(result.tableWidth).toBe(1);
  });

  it('accepts a one-column XLSX date column with Date cells', () => {
    const result = classifySheetStructure([
      ['metered_on'],
      [new Date('2026-07-01T00:00:00Z')],
      [new Date('2026-07-02T00:00:00Z')],
    ]);

    expect(result.tabular).toBe(true);
    expect(result.tableWidth).toBe(1);
  });

  it('accepts a one-column textual list with enough data rows', () => {
    const result = classifySheetStructure([
      ['region'],
      ['North'],
      ['South'],
      ['East'],
    ]);

    expect(result.tabular).toBe(true);
    expect(result.tableWidth).toBe(1);
  });

  it('excludes a single-column header with no data rows', () => {
    const result = classifySheetStructure([['region']]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.NO_DATA_ROWS);
  });

  it('keeps excluding a one-value KPI tile as presentation content', () => {
    const result = classifySheetStructure([
      ['Total Meters'],
      [155],
    ]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.PRESENTATION);
  });

  it('still excludes a numeric-only single-column sheet with no header', () => {
    const result = classifySheetStructure([
      [32],
      [30],
      [28],
    ]);

    expect(result.tabular).toBe(false);
    expect(result.exclusionReason).toBe(EXCLUSION_REASONS.NO_HEADER);
  });
});
