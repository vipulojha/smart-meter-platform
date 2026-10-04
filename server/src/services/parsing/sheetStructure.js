/**
 * Structural classification for raw spreadsheet sheets.
 *
 * A sheet is usable as an analytics table only when its content is genuinely
 * tabular: a real header row of labels, followed by a data block that fills the
 * same column span. Presentation layouts (KPI dashboards, pivot tables, chart
 * staging areas) are excluded with a machine-readable reason so they can never
 * be reheadered into invented `column_N` fields or detected as false-positive
 * domain sources.
 */

export const EXCLUSION_REASONS = Object.freeze({
  EMPTY: 'empty_sheet',
  TITLE_ONLY: 'non_tabular_title_only',
  PRESENTATION: 'non_tabular_presentation',
  NO_HEADER: 'non_tabular_no_header',
  NO_DATA_ROWS: 'non_tabular_no_data_rows',
});

/** How many leading rows may be scanned for a header (title banners live here). */
const MAX_HEADER_SEARCH_ROWS = 10;
/** Minimum populated columns for a row to be considered a header. */
const MIN_HEADER_COLUMNS = 2;
/**
 * All-textual single-column sheets this short are title banners or KPI tiles,
 * not lists. Typed columns (numbers/dates) need only one data row.
 */
const MIN_SINGLE_COLUMN_TEXTUAL_DATA_ROWS = 3;
/** A header must fill at least this share of the detected table width. */
const MIN_HEADER_WIDTH_RATIO = 0.5;
/** A header must be at least this share textual (labels, not data). */
const MIN_HEADER_TEXT_RATIO = 0.8;
/** Populated data rows required below the header. */
const MIN_DATA_ROWS = 1;
/** Sparse narrow layouts with this width or below are treated as KPI tiles. */
const KPI_MAX_WIDTH = 3;
/** Populated-row share below which a narrow sheet is treated as presentation. */
const KPI_MIN_DENSITY = 0.2;

const PIVOT_HEADER_PATTERNS = [
  /^row labels?$/i,
  /^column labels?$/i,
  /^grand total$/i,
  /^values$/i,
  /^(count|sum|average|avg|max|min) of\b/i,
];

function isFilled(value) {
  return value !== null && value !== undefined && String(value).trim() !== '';
}

function countFilled(row) {
  if (!Array.isArray(row)) return 0;
  let count = 0;
  for (const value of row) if (isFilled(value)) count += 1;
  return count;
}

function isTextual(value) {
  return typeof value === 'string' || typeof value === 'boolean';
}

function pivotTokenCount(row) {
  if (!Array.isArray(row)) return 0;
  let count = 0;
  for (const value of row) {
    if (!isFilled(value)) continue;
    const text = String(value).trim();
    if (PIVOT_HEADER_PATTERNS.some((pattern) => pattern.test(text))) count += 1;
  }
  return count;
}

function countPivotHeaderRows(rows) {
  let count = 0;
  for (const row of rows) {
    if (pivotTokenCount(row) >= 2) count += 1;
  }
  return count;
}

function findHeaderCandidate(rows, tableWidth) {
  const minimumWidth = Math.max(MIN_HEADER_COLUMNS, Math.ceil(tableWidth * MIN_HEADER_WIDTH_RATIO));
  const limit = Math.min(rows.length, MAX_HEADER_SEARCH_ROWS);

  for (let index = 0; index < limit; index += 1) {
    const row = rows[index];
    const filled = countFilled(row);
    if (filled < minimumWidth) continue;

    const filledCells = row.filter(isFilled);
    const textual = filledCells.filter(isTextual).length;
    if (textual / filledCells.length < MIN_HEADER_TEXT_RATIO) continue;

    return { index, filled, pivotTokens: pivotTokenCount(row) };
  }
  return null;
}

const TYPED_VALUE_PATTERN = /^\d{4}-\d{2}-\d{2}/;

function isTypedValue(value) {
  if (typeof value === 'number' || typeof value === 'boolean') return true;
  if (value instanceof Date) return true;
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (!text) return false;
  return TYPED_VALUE_PATTERN.test(text) || Number.isFinite(Number(text));
}

/**
 * Single-column grids get their own classifier: the multi-column header rules
 * cannot apply (a lone label always "fills" the width), and presentation
 * content such as title banners or one-value KPI tiles must stay excluded.
 */
function classifySingleColumnSheet(grid, populatedRowCount) {
  const limit = Math.min(grid.length, MAX_HEADER_SEARCH_ROWS);
  let headerIndex = -1;
  for (let index = 0; index < limit; index += 1) {
    const value = grid[index].find(isFilled);
    if (isTextual(value)) {
      headerIndex = index;
      break;
    }
  }

  if (headerIndex === -1) {
    return excluded(grid, populatedRowCount, EXCLUSION_REASONS.NO_HEADER, 'No textual column label could be identified within the leading rows.');
  }

  const dataRows = grid
    .slice(headerIndex + 1)
    .filter((row) => countFilled(row) > 0);

  if (dataRows.length === 0) {
    return excluded(grid, populatedRowCount, EXCLUSION_REASONS.NO_DATA_ROWS, 'Header row found but no populated data rows follow it.');
  }

  if (dataRows.length < 2) {
    return excluded(
      grid,
      populatedRowCount,
      EXCLUSION_REASONS.PRESENTATION,
      'Single-column layout with a single value under the label; read as a KPI tile, not a table.',
    );
  }

  const typedDataRows = dataRows.filter((row) => isTypedValue(row.find(isFilled))).length;
  if (typedDataRows === 0 && dataRows.length < MIN_SINGLE_COLUMN_TEXTUAL_DATA_ROWS) {
    return excluded(
      grid,
      populatedRowCount,
      EXCLUSION_REASONS.TITLE_ONLY,
      `Single-column layout with only ${dataRows.length} label-like value${dataRows.length === 1 ? '' : 's'}; read as a title or KPI tile, not a table.`,
    );
  }

  return {
    tabular: true,
    headerRowIndex: headerIndex,
    dataStartRow: headerIndex + 1,
    tableWidth: 1,
    populatedRowCount,
    exclusionReason: null,
    exclusionDetail: null,
  };
}

function excluded(grid, populatedRowCount, reason, detail) {
  return {
    tabular: false,
    headerRowIndex: -1,
    dataStartRow: -1,
    tableWidth: 1,
    populatedRowCount,
    exclusionReason: reason,
    exclusionDetail: detail,
  };
}

/**
 * Classify a raw sheet grid.
 *
 * @param {unknown[][]} rows Raw rows exactly as produced by the workbook reader.
 * @returns {{
 *   tabular: boolean,
 *   headerRowIndex: number,
 *   dataStartRow: number,
 *   tableWidth: number,
 *   populatedRowCount: number,
 *   exclusionReason: string | null,
 *   exclusionDetail: string | null,
 * }}
 */
export function classifySheetStructure(rows) {
  const grid = Array.isArray(rows) ? rows : [];
  const filledCounts = grid.map(countFilled);
  const totalRows = grid.length;
  const populatedRows = filledCounts.filter((count) => count > 0);

  if (totalRows === 0 || populatedRows.length === 0) {
    return {
      tabular: false,
      headerRowIndex: -1,
      dataStartRow: -1,
      tableWidth: 0,
      populatedRowCount: 0,
      exclusionReason: EXCLUSION_REASONS.EMPTY,
      exclusionDetail: 'Sheet contains no populated cells.',
    };
  }

  const tableWidth = Math.max(...filledCounts);

  if (tableWidth === 1) {
    return classifySingleColumnSheet(grid, populatedRows.length);
  }

  const bodyRows = filledCounts.filter((count) => count >= MIN_HEADER_COLUMNS).length;
  if (bodyRows === 0) {
    return {
      tabular: false,
      headerRowIndex: -1,
      dataStartRow: -1,
      tableWidth: 0,
      populatedRowCount: populatedRows.length,
      exclusionReason: EXCLUSION_REASONS.TITLE_ONLY,
      exclusionDetail: 'Sheet holds free-text labels or title banners, not a multi-column table.',
    };
  }

  const candidate = findHeaderCandidate(grid, tableWidth);
  if (!candidate) {
    const density = populatedRows.length / totalRows;
    const isSparse = density < KPI_MIN_DENSITY;
    return {
      tabular: false,
      headerRowIndex: -1,
      dataStartRow: -1,
      tableWidth,
      populatedRowCount: populatedRows.length,
      exclusionReason: isSparse ? EXCLUSION_REASONS.PRESENTATION : EXCLUSION_REASONS.NO_HEADER,
      exclusionDetail: isSparse
        ? `Populated rows occupy only ${Math.round(density * 100)}% of the sheet; layout is sparse and non-tabular.`
        : 'No row of column labels could be identified within the leading rows.',
    };
  }

  if (candidate.pivotTokens >= 2 || countPivotHeaderRows(grid) >= 2) {
    return {
      tabular: false,
      headerRowIndex: candidate.index,
      dataStartRow: candidate.index + 1,
      tableWidth,
      populatedRowCount: populatedRows.length,
      exclusionReason: EXCLUSION_REASONS.PRESENTATION,
      exclusionDetail: 'Pivot-table layout detected: repeated "Row Labels" blocks and aggregate columns are not a source table.',
    };
  }

  const dataRows = grid.slice(candidate.index + 1);
  const populatedDataRows = dataRows.filter((row) => countFilled(row) > 0).length;

  if (populatedDataRows < MIN_DATA_ROWS) {
    return {
      tabular: false,
      headerRowIndex: candidate.index,
      dataStartRow: candidate.index + 1,
      tableWidth,
      populatedRowCount: populatedRows.length,
      exclusionReason: EXCLUSION_REASONS.NO_DATA_ROWS,
      exclusionDetail: 'Header row found but no populated data rows follow it.',
    };
  }

  const density = populatedRows.length / totalRows;
  if (tableWidth <= KPI_MAX_WIDTH && density < KPI_MIN_DENSITY) {
    return {
      tabular: false,
      headerRowIndex: candidate.index,
      dataStartRow: candidate.index + 1,
      tableWidth,
      populatedRowCount: populatedRows.length,
      exclusionReason: EXCLUSION_REASONS.PRESENTATION,
      exclusionDetail: `Narrow ${tableWidth}-column layout with only ${Math.round(density * 100)}% populated rows; read as a KPI/dashboard panel, not a table.`,
    };
  }

  return {
    tabular: true,
    headerRowIndex: candidate.index,
    dataStartRow: candidate.index + 1,
    tableWidth,
    populatedRowCount: populatedRows.length,
    exclusionReason: null,
    exclusionDetail: null,
  };
}
