import { matchPatterns, normalizeFieldTokens } from '../../domainDetection.js';

/**
 * SGM source roles. A role is only assigned when the sheet schema satisfies the
 * full rule, so pivot or dashboard sheets can never become a source simply by
 * containing words such as "installed" or "comm".
 */
export const SGM_SOURCE_ROLES = Object.freeze({
  TELEMETRY: 'telemetry',
  HES_FLEET_AGGREGATE: 'hes_fleet_aggregate',
  HES_INSTALLATION_LEDGER: 'hes_installation_ledger',
  HES_COMMAND_LOG: 'hes_command_log',
  REGISTRATION_LEDGER: 'registration_ledger',
});

function anyMatch(tokens, patterns) {
  return patterns.some((pattern) => tokens.some((token) => pattern.test(token)));
}

function allMatch(tokens, patterns) {
  return patterns.every((pattern) => tokens.some((token) => pattern.test(token)));
}

function evidenceFor(tokens, patterns) {
  const unique = [];
  const seen = new Set();
  for (const token of matchPatterns(tokens, patterns).map((match) => match.token)) {
    if (seen.has(token)) continue;
    seen.add(token);
    unique.push(token);
  }
  return unique.slice(0, 12);
}

const METER_ID_PATTERNS = [/meter.*(id|number|no)/i, /^meter$/i];
const CONSUMPTION_PATTERNS = [/consum/i, /gas/i];
const VOLTAGE_PATTERNS = [/volt/i, /battery/i];
const SOV_PATTERNS = [/sov/i];
const BALANCE_PATTERNS = [/balance/i];
const INSTALLED_PATTERNS = [/installed/i];
const COMM_PATTERNS = [/comm/i];
const PERIOD_PATTERNS = [/date/i, /parameter/i, /day/i, /month/i];
const INSTALL_DATE_PATTERNS = [/instal/i, /commission/i];
const STATUS_PATTERNS = [/status/i];
const COMMAND_EVENT_PATTERNS = [/event.*name/i, /command/i];
const CUSTOMER_PATTERNS = [/customer/i];
const REPLACED_PATTERNS = [/replaced/i];
const KEEP_REMOVE_PATTERNS = [/keep/i, /remove/i];

function describe(parts) {
  return parts.filter(Boolean).join(' + ');
}

/**
 * Detection rules for the SGM domain, evaluated against the field schema of one
 * structurally usable sheet. Each rule returns matched evidence for auditing.
 */
export const SGM_SOURCE_RULES = [
  {
    id: 'sgm_telemetry',
    role: SGM_SOURCE_ROLES.TELEMETRY,
    label: 'SGM meter telemetry',
    detect(tokens) {
      if (!anyMatch(tokens, METER_ID_PATTERNS)) return null;
      if (!anyMatch(tokens, CONSUMPTION_PATTERNS)) return null;
      const strong = [VOLTAGE_PATTERNS, SOV_PATTERNS, BALANCE_PATTERNS].filter((group) => anyMatch(tokens, group));
      if (!strong.length) return null;
      return {
        role: SGM_SOURCE_ROLES.TELEMETRY,
        ruleId: 'sgm_telemetry',
        label: 'SGM meter telemetry',
        evidence: describe([
          'meter identity',
          'gas/consumption reading',
          strong.length === 1 ? 'telemetry health signal' : 'telemetry health signals',
        ]),
        matchedFields: evidenceFor(tokens, [
          ...METER_ID_PATTERNS,
          ...CONSUMPTION_PATTERNS,
          ...strong.flat(),
        ]),
      };
    },
  },
  {
    id: 'hes_fleet_aggregate',
    role: SGM_SOURCE_ROLES.HES_FLEET_AGGREGATE,
    label: 'HES fleet communication aggregate',
    detect(tokens) {
      if (!allMatch(tokens, [INSTALLED_PATTERNS[0], PERIOD_PATTERNS[0]])) return null;
      if (!anyMatch(tokens, [...COMM_PATTERNS, /non.*comm/i])) return null;
      if (anyMatch(tokens, METER_ID_PATTERNS)) return null;
      return {
        role: SGM_SOURCE_ROLES.HES_FLEET_AGGREGATE,
        ruleId: 'hes_fleet_aggregate',
        label: 'HES fleet communication aggregate',
        evidence: 'dated series with installed count plus communicating/non-communicating counts and no meter identity',
        matchedFields: evidenceFor(tokens, [...INSTALLED_PATTERNS, ...COMM_PATTERNS, ...PERIOD_PATTERNS]),
      };
    },
  },
  {
    id: 'hes_installation_ledger',
    role: SGM_SOURCE_ROLES.HES_INSTALLATION_LEDGER,
    label: 'HES installation ledger',
    detect(tokens) {
      if (!anyMatch(tokens, METER_ID_PATTERNS)) return null;
      if (!anyMatch(tokens, INSTALL_DATE_PATTERNS)) return null;
      return {
        role: SGM_SOURCE_ROLES.HES_INSTALLATION_LEDGER,
        ruleId: 'hes_installation_ledger',
        label: 'HES installation ledger',
        evidence: 'meter identity with an installation or commissioning date',
        matchedFields: evidenceFor(tokens, [...METER_ID_PATTERNS, ...INSTALL_DATE_PATTERNS]),
      };
    },
  },
  {
    id: 'hes_command_log',
    role: SGM_SOURCE_ROLES.HES_COMMAND_LOG,
    label: 'HES command log',
    detect(tokens) {
      if (!allMatch(tokens, [STATUS_PATTERNS[0]])) return null;
      if (!anyMatch(tokens, COMMAND_EVENT_PATTERNS)) return null;
      // The real HES command log (Sheet2) always carries meter identity plus a
      // Keep/Remove curation column. Requiring that domain context keeps generic
      // IT/job command-and-status logs from being classified as SGM.
      const sgmContext = anyMatch(tokens, METER_ID_PATTERNS) || anyMatch(tokens, KEEP_REMOVE_PATTERNS);
      if (!sgmContext) return null;
      return {
        role: SGM_SOURCE_ROLES.HES_COMMAND_LOG,
        ruleId: 'hes_command_log',
        label: 'HES command log',
        evidence: 'command or event name with a status column plus meter identity or log-curation column',
        matchedFields: evidenceFor(tokens, [...STATUS_PATTERNS, ...COMMAND_EVENT_PATTERNS, ...METER_ID_PATTERNS, ...KEEP_REMOVE_PATTERNS]),
      };
    },
  },
  {
    id: 'sgm_registration',
    role: SGM_SOURCE_ROLES.REGISTRATION_LEDGER,
    label: 'SGM registration ledger',
    detect(tokens) {
      if (!allMatch(tokens, [CUSTOMER_PATTERNS[0]])) return null;
      if (!anyMatch(tokens, [...REPLACED_PATTERNS, ...METER_ID_PATTERNS])) return null;
      return {
        role: SGM_SOURCE_ROLES.REGISTRATION_LEDGER,
        ruleId: 'sgm_registration',
        label: 'SGM registration ledger',
        evidence: 'customer identifier with a meter number or replaced meter column',
        matchedFields: evidenceFor(tokens, [...CUSTOMER_PATTERNS, ...REPLACED_PATTERNS, ...METER_ID_PATTERNS]),
      };
    },
  },
];

/**
 * Resolve the SGM source role of a single sheet.
 *
 * @param {Array<{key?: string, label?: string}>} fields Sheet field schema.
 * @returns {{role: string, ruleId: string, label: string, evidence: string, matchedFields: string[]}|null}
 */
export function detectSgmSourceRole(fields = []) {
  const tokens = normalizeFieldTokens(fields);
  if (!tokens.length) return null;
  for (const rule of SGM_SOURCE_RULES) {
    const match = rule.detect(tokens);
    if (match) return match;
  }
  return null;
}
