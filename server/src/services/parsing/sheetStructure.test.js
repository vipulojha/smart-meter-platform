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
});
