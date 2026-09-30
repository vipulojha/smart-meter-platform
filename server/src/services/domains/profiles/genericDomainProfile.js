/**
 * Generic fallback profile. It has no domain rules, no domain metrics, and no
 * domain terminology, so datasets outside the recognized domains keep the
 * generic dashboard structure and never inherit SGM rules or thresholds.
 */
import { getSheetFieldSchema } from '../domainDetection.js';

export const genericDomainProfile = {
  id: 'generic',
  label: 'Generic dataset',
  terminology: null,

  detectSources(sheets) {
    return {
      matched: true,
      primaryRole: null,
      sources: {},
      sheetRoles: (Array.isArray(sheets) ? sheets : [])
        .filter((sheet) => getSheetFieldSchema(sheet).length)
        .map((sheet) => ({
          sheetName: sheet.sheetName,
          sheetIndex: sheet.sheetIndex,
          rowCount: sheet.rowCount,
          columnCount: sheet.columnCount,
          headerRowIndex: sheet.headerRowIndex ?? 0,
          role: null,
          ruleId: null,
          evidence: 'No domain source rule matched this sheet schema.',
          matchedFields: [],
          detectionConfidence: 'none',
        })),
    };
  },

  resolveDomainMode() {
    return 'generic';
  },

  async buildOperationalContext() {
    return { operationalSummary: null, hes: null, commandSummary: null, registrationSummary: null };
  },
};
