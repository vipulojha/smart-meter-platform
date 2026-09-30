import { computeSgmOperationalSummary } from '../../../analytics/domainMetrics.js';
import { getSheetFieldSchema } from '../../domainDetection.js';
import { SGM_SOURCE_ROLES, detectSgmSourceRole } from './sgmSourceDetection.js';
import { computeCommandSummary, computeHesFleetSummary, computeInstallationSummary } from './sgmSourceSummaries.js';
import { computeRegistrationSummary } from './registrationSummary.js';

const ROLE_PRIORITY = [
  SGM_SOURCE_ROLES.TELEMETRY,
  SGM_SOURCE_ROLES.HES_FLEET_AGGREGATE,
  SGM_SOURCE_ROLES.HES_INSTALLATION_LEDGER,
  SGM_SOURCE_ROLES.HES_COMMAND_LOG,
  SGM_SOURCE_ROLES.REGISTRATION_LEDGER,
];

const ROLE_LABELS = Object.freeze({
  [SGM_SOURCE_ROLES.TELEMETRY]: 'SGM meter telemetry',
  [SGM_SOURCE_ROLES.HES_FLEET_AGGREGATE]: 'HES fleet communication aggregate',
  [SGM_SOURCE_ROLES.HES_INSTALLATION_LEDGER]: 'HES installation ledger',
  [SGM_SOURCE_ROLES.HES_COMMAND_LOG]: 'HES command log',
  [SGM_SOURCE_ROLES.REGISTRATION_LEDGER]: 'SGM registration ledger',
});

function orderForPrimary(sheets) {
  return [...sheets].sort((a, b) => (b.rowCount || 0) - (a.rowCount || 0) || a.sheetIndex - b.sheetIndex);
}

export const sgmDomainProfile = {
  id: 'sgm',
  label: 'Smart Gas Meter (SGM) Operations',
  terminology: {
    observedPopulation: 'Meters observed in telemetry',
    installedPopulation: 'Installed fleet reported by HES',
    communicationPopulation: 'Fleet communication reported by HES',
    commandPopulation: 'Command records',
    registrationPopulation: 'Registration records',
  },

  detectSources(sheets) {
    const sheetRoles = [];
    const byRole = new Map();

    for (const sheet of sheets) {
      const fields = getSheetFieldSchema(sheet);
      if (!fields.length) continue;
      const match = detectSgmSourceRole(fields);
      if (!match) continue;

      const entry = {
        sheetName: sheet.sheetName,
        sheetIndex: sheet.sheetIndex,
        rowCount: sheet.rowCount,
        columnCount: sheet.columnCount,
        headerRowIndex: sheet.headerRowIndex ?? 0,
        role: match.role,
        ruleId: match.ruleId,
        evidence: match.evidence,
        matchedFields: match.matchedFields,
        detectionConfidence: 'schema_validated',
        document: sheet,
      };
      sheetRoles.push(entry);
      if (!byRole.has(match.role)) byRole.set(match.role, []);
      byRole.get(match.role).push(entry);
    }

    if (!byRole.has(SGM_SOURCE_ROLES.TELEMETRY) && byRole.size === 0) {
      return { matched: false, sheetRoles: [], sources: {} };
    }

    const sources = {};
    for (const [role, entries] of byRole) {
      const ordered = orderForPrimary(entries);
      sources[role] = {
        role,
        label: ROLE_LABELS[role] || role,
        detectionConfidence: 'schema_validated',
        evidence: ordered.map((entry) => ({
          sheetName: entry.sheetName,
          ruleId: entry.ruleId,
          evidence: entry.evidence,
          matchedFields: entry.matchedFields,
          rowCount: entry.rowCount,
        })),
        sheetNames: ordered.map((entry) => entry.sheetName),
        primarySheet: ordered[0].sheetName,
        primarySheetDocument: ordered[0].document,
        sheetDocuments: ordered.map((entry) => entry.document),
      };
    }

    const primaryRole = ROLE_PRIORITY.find((role) => sources[role]) || null;

    return {
      matched: true,
      primaryRole,
      sources,
      sheetRoles: sheetRoles.map(({ document: _document, ...rest }) => rest),
    };
  },

  resolveDomainMode(sources) {
    // The mode names the population the workbook is authoritative for, so a
    // fleet workbook is never presented as telemetry and a registration ledger
    // is never presented as a fleet report.
    if (sources[SGM_SOURCE_ROLES.TELEMETRY]) return 'sgm_telemetry';
    if (sources[SGM_SOURCE_ROLES.HES_FLEET_AGGREGATE] || sources[SGM_SOURCE_ROLES.HES_INSTALLATION_LEDGER] || sources[SGM_SOURCE_ROLES.HES_COMMAND_LOG]) {
      return 'sgm_fleet';
    }
    return 'sgm_registration';
  },

  async buildOperationalContext({ uploadId, sources, telemetrySheet }) {
    const fleet = sources[SGM_SOURCE_ROLES.HES_FLEET_AGGREGATE]
      ? await computeHesFleetSummary(uploadId, sources[SGM_SOURCE_ROLES.HES_FLEET_AGGREGATE])
      : null;
    const installation = sources[SGM_SOURCE_ROLES.HES_INSTALLATION_LEDGER]
      ? await computeInstallationSummary(uploadId, sources[SGM_SOURCE_ROLES.HES_INSTALLATION_LEDGER])
      : null;
    const commands = sources[SGM_SOURCE_ROLES.HES_COMMAND_LOG]
      ? await computeCommandSummary(uploadId, sources[SGM_SOURCE_ROLES.HES_COMMAND_LOG])
      : null;
    const registration = sources[SGM_SOURCE_ROLES.REGISTRATION_LEDGER]
      ? await computeRegistrationSummary(uploadId, sources[SGM_SOURCE_ROLES.REGISTRATION_LEDGER])
      : null;

    let operationalSummary = null;
    if (telemetrySheet) {
      try {
        operationalSummary = await computeSgmOperationalSummary(uploadId, telemetrySheet);
      } catch {
        operationalSummary = null;
      }
    }

    const hes = fleet
      ? {
          fleet,
          installation,
          installedMeters: installation?.installedMeters ?? fleet.installedMeters,
          installedMetersBasis: installation
            ? 'distinct_meter_ids_in_hes_installation_ledger'
            : 'installed_column_on_latest_hes_aggregate_row',
          communicationBasis: fleet.communicationPercentageBasis,
          populationsAreSeparate: true,
          populationNote:
            'Installed, communication, telemetry, command, and registration figures are reported as separate populations. No record-level join is performed between them.',
        }
      : null;

    return {
      operationalSummary,
      hes,
      commandSummary: commands,
      registrationSummary: registration,
    };
  },
};

export { SGM_SOURCE_ROLES };
