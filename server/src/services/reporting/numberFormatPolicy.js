/**
 * One numeric precision policy for every export format.
 *
 * The rules below are shared by the PDF renderer, the JavaScript XLSX writer and
 * the optional Python chart exporter, so a figure can never read differently
 * depending on which file a reader opens.
 *
 * Stored value
 *   The exact number. A spreadsheet cell holds the raw value, never a rounded
 *   display string, so the data can be recomputed from the file.
 *
 * Displayed value
 *   Rounded for reading only, and never so far that a non-zero measurement
 *   appears as zero.
 *
 *   | value                    | number format      | displayed as |
 *   |--------------------------|--------------------|--------------|
 *   | integer                  | `#,##0`            | 155          |
 *   | magnitude >= 1           | `#,##0.##`         | 151.03       |
 *   | magnitude < 1            | `#,##0.######`     | 0.005724     |
 *   | magnitude < 1e-6         | `0.000E+00`        | 1.000E-09    |
 *
 * CSV keeps the full stored precision, because a CSV is the machine-readable
 * layer of an export rather than a rendered view.
 */

/** Decimals shown for a value whose magnitude is at least one. */
export const LARGE_VALUE_DECIMALS = 2;
/** Decimals shown for a value whose magnitude is below one. */
export const SMALL_VALUE_DECIMALS = 6;
/** Below this magnitude a value is shown in scientific notation. */
export const SCIENTIFIC_BELOW = 1e-6;

const LARGE_FORMAT = `#,##0.${'#'.repeat(LARGE_VALUE_DECIMALS)}`;
const SMALL_FORMAT = `#,##0.${'#'.repeat(SMALL_VALUE_DECIMALS)}`;

/** True when the value can be stored as a spreadsheet number. */
export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * The spreadsheet number format for a value, or undefined when the value is
 * not a number and must be written as text.
 */
export function xlsxNumberFormat(value) {
  if (!isFiniteNumber(value)) return undefined;
  if (Number.isInteger(value)) return '#,##0';
  const magnitude = Math.abs(value);
  if (magnitude < SCIENTIFIC_BELOW) return '0.000E+00';
  if (magnitude >= 1) return LARGE_FORMAT;
  return SMALL_FORMAT;
}

/**
 * The displayed form of a number, matching what Excel renders for the format
 * returned by `xlsxNumberFormat`.
 */
export function formatNumberForDisplay(value) {
  if (!isFiniteNumber(value)) return String(value ?? '');
  if (Number.isInteger(value)) return groupDigits(value);
  const magnitude = Math.abs(value);
  if (magnitude < SCIENTIFIC_BELOW) return toExcelScientific(value);
  const decimals = magnitude >= 1 ? LARGE_VALUE_DECIMALS : SMALL_VALUE_DECIMALS;
  return groupDigits(Number(value.toFixed(decimals)));
}

/** Excel renders scientific values with a two digit exponent. */
export function toExcelScientific(value) {
  const [mantissa, exponent] = value.toExponential(3).split('e');
  const sign = exponent[0];
  const digits = exponent.slice(1).padStart(2, '0');
  return `${mantissa}E${sign}${digits}`;
}

function groupDigits(value) {
  return value.toLocaleString('en-US', { maximumFractionDigits: 20 });
}

/**
 * The value stored in a CSV field. Numbers keep their full precision because a
 * CSV is the data layer of an export.
 */
export function toCsvValue(value) {
  if (isFiniteNumber(value)) return value;
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value;
  return String(value);
}

/**
 * The value stored in a spreadsheet cell. Non-finite numbers are written as
 * text, because a numeric cell cannot hold them and a numeric cell holding
 * the text "NaN" makes Excel offer to repair the workbook.
 */
export function toCellValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  return String(value);
}

/**
 * True when a displayed value still represents the stored value. The display
 * may round to the documented precision, but never further, and a non-zero
 * stored value must never display as zero.
 */
export function isDisplayLossless(stored, displayed) {
  if (!isFiniteNumber(stored)) return false;
  const parsed = Number(String(displayed).replace(/,/g, ''));
  if (!Number.isFinite(parsed)) return false;
  if (stored !== 0 && parsed === 0) return false;
  const decimals = Math.abs(stored) >= 1 ? LARGE_VALUE_DECIMALS : SMALL_VALUE_DECIMALS;
  const tolerance = 0.5 * 10 ** -decimals + Number.EPSILON * Math.abs(stored);
  return Math.abs(parsed - stored) <= tolerance;
}

/**
 * The policy description handed to the optional Python chart exporter so the
 * two implementations cannot drift apart.
 */
export function numberPolicyDescriptor() {
  return {
    largeValueDecimals: LARGE_VALUE_DECIMALS,
    smallValueDecimals: SMALL_VALUE_DECIMALS,
    scientificBelow: SCIENTIFIC_BELOW,
  };
}
