import AnalyticsChunk from '../../models/AnalyticsChunk.js';

/**
 * Read-side helpers shared by the domain source summaries.
 *
 * Rows are streamed from AnalyticsChunk with the same cursor pattern the
 * telemetry summary already uses, so a source scan stays bounded in memory.
 */

export async function* iterateSheetRows(uploadId, sheetName) {
  for await (const chunk of AnalyticsChunk.find({ uploadId, sheetName })
    .sort({ chunkIndex: 1 })
    .lean()
    .cursor()) {
    for (const row of chunk.rows) yield row;
  }
}

function normalizeToken(value) {
  // `%` is preserved: it distinguishes a percentage column such as `Comm.%`
  // from a plain count column such as `Comm.`. Parentheses, brackets, and
  // separators are dropped so unit suffixes cannot affect matching.
  return String(value ?? '')
    .toLowerCase()
    .replace(/[()[\]{}/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolve a source field by ordered pattern preference.
 *
 * @param {{fields?: Array<{key?: string, label?: string}>}} sheet
 * @param {Record<string, RegExp[]>} specs Ordered pattern lists per logical field.
 * @returns {Record<string, { key: string|null, label: string|null, matched: boolean }>}
 */
export function resolveSourceFields(sheet, specs) {
  const fields = Array.isArray(sheet?.fields) ? sheet.fields : [];
  const resolved = {};

  for (const [logical, patterns] of Object.entries(specs)) {
    let hit = null;
    for (const pattern of patterns) {
      hit = fields.find((field) => {
        const key = normalizeToken(field?.key);
        const label = normalizeToken(field?.label);
        return key !== '' && pattern.test(key) ? true : label !== '' && pattern.test(label);
      });
      if (hit) break;
    }
    resolved[logical] = {
      key: hit?.key || null,
      label: hit?.label || null,
      matched: Boolean(hit),
    };
  }

  return resolved;
}

/**
 * Normalize a source date to an ISO calendar day.
 *
 * Only unambiguous inputs are accepted. Serialized runtime dates such as
 * `/Date(1767856817273)/` and locale strings are reported as unparsed instead of
 * being coerced into a guessed date.
 */
export function toDateKey(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const fromEpoch = new Date(value);
    return Number.isNaN(fromEpoch.getTime()) ? null : fromEpoch.toISOString().slice(0, 10);
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return text.slice(0, 10);
    return null;
  }
  return null;
}

export function describeDateFormat(value) {
  if (value instanceof Date) return 'excel_date';
  if (typeof value === 'number') return 'epoch_millis';
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\/Date\(\d+\)\/$/.test(text)) return 'serialized_runtime_date_text';
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return 'iso_text';
    if (text) return 'unparsed_text';
  }
  return 'unknown';
}

export function toCount(value) {
  const number = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(number) ? number : null;
}

export function toText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function countBy(rows, keyOf) {
  const counts = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function topCounts(counts, limit = 20) {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }));
}
