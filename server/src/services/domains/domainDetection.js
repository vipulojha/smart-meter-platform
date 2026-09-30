/**
 * Shared evidence helpers for domain detection.
 *
 * Detection never trusts a file name or a sheet name. It scores the schema of
 * every structurally usable sheet and records why each rule matched, so the
 * resolution can be audited.
 */

export function normalizeFieldTokens(fields = []) {
  return fields
    .flatMap((field) => (typeof field === 'string' ? [field] : [field?.key, field?.label]))
    .map((text) => String(text ?? '').toLowerCase().replace(/[()[\]{}/\\]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Field schema of a sheet document.
 *
 * Analytics documents expose `fields` and raw parser output exposes `columns`.
 * Both carry the same `key`/`label` shape, so detection accepts either instead
 * of silently falling back to the generic profile when handed parser output.
 *
 * @param {{fields?: Array<object>, columns?: Array<object>}} sheet
 * @returns {Array<{key?: string, label?: string}>}
 */
export function getSheetFieldSchema(sheet) {
  if (Array.isArray(sheet?.fields) && sheet.fields.length) return sheet.fields;
  if (Array.isArray(sheet?.columns) && sheet.columns.length) return sheet.columns;
  return [];
}

export function matchPatterns(tokens, patterns) {
  const matches = [];
  tokens.forEach((token, index) => {
    const key = patterns.find((pattern) => pattern.test(token));
    if (key) matches.push({ tokenIndex: index, token, pattern: String(key) });
  });
  return matches;
}

/**
 * Evaluate one detection rule against a sheet's field tokens.
 *
 * @param {string[]} tokens Normalized field tokens.
 * @param {{ id: string, role: string, label: string, all?: RegExp[], any?: RegExp[], minFields?: number, detail?: string }} rule
 */
export function evaluateRule(tokens, rule) {
  const all = rule.all || [];
  const any = rule.any || [];
  const matchedAll = matchPatterns(tokens, all);
  const matchedAny = matchPatterns(tokens, any);

  const allSatisfied = all.length === 0 || matchedAll.length === all.length;
  const anySatisfied = any.length === 0 ? true : matchedAny.length > 0;
  const wideEnough = tokens.length >= (rule.minFields || 1);

  if (!allSatisfied || !anySatisfied || !wideEnough) return null;

  return {
    ruleId: rule.id,
    role: rule.role,
    label: rule.label,
    matchedFields: [...new Set([...matchedAll, ...matchedAny].map((match) => match.token))],
    evidence:
      rule.detail ||
      `matched ${all.length ? all.map(String).join(' + ') : ''}${all.length && any.length ? ' and ' : ''}${any.length ? any.map(String).join(' or ') : ''}`,
  };
}

export function fieldMatches(tokens, pattern) {
  return tokens.some((token) => pattern.test(token));
}
