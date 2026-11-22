// Presentation only: reuse the dashboard's selection and section vocabulary.
// No aggregations, population joins, thresholds, or conclusions are calculated here.
import {
  CANONICAL_SECTION_KEYS,
  curateDashboardVisuals,
  getAdaptiveSectionConfig,
  resolveVisualSection,
} from '../../../../client/src/utils/dashboardPrioritizer.js';

export function buildExportPresentation(report) {
  const all = report.visuals || [];
  const definitions = all.map((item) => item.definition);
  const isSgm = report.domainProfile?.id === 'sgm' || report.domainMode?.startsWith('sgm');
  const curated = curateDashboardVisuals(definitions, { isSgm, rowCount: report.dataset?.rowCount });
  // Omitted mode retains the existing full-export promise. The dashboard passes its actual choice.
  const selected = report.viewMode === 'curated' ? curated.curatedVisuals : definitions;
  const visuals = selected.map((definition) => all.find((item) => item.definition === definition));
  const config = getAdaptiveSectionConfig({
    isSgm,
    hasTemporal: Boolean(report.hasTemporal || report.dateRange),
    isConsumptionDomain: definitions.some((v) => /consum|volume|flow|usage|m3|kwh|meter/i.test(`${v.title || ''} ${v.yField || ''} ${v.xField || ''}`)),
    hasFinancialFields: definitions.some((v) => /tariff|balance|account|rate|cost|price|billing/i.test(`${v.title || ''} ${v.yField || ''} ${v.xField || ''}`)),
  });
  const op = report.operationalSummary;
  const takeaways = op?.takeaways || {};
  const sections = CANONICAL_SECTION_KEYS.map((key) => ({
    key,
    title: config[key].label,
    description: config[key].description,
    takeaway: takeaways[key] || null,
    visuals: visuals.filter(({ definition, result }) => definition.type !== 'kpi'
      && resolveVisualSection(definition, isSgm) === key && !result?.error && result?.data?.length),
  })).filter((section) => section.visuals.length);
  const kpis = visuals.filter(({ definition }) => definition.type === 'kpi').map(({ definition, result }) => ({
    title: definition.title,
    value: result?.error ? 'Unavailable' : result?.data?.[0]?.value ?? '—',
    description: definition.description || '',
    unit: definition.unit || result?.unit || '',
    tone: definition.tone || 'neutral',
  }));
  return {
    kpis: [...operationalCards(op), ...kpis],
    statusNote: op ? `${op.activeReportingMeters} / ${op.observedMeters} observed meters reported on ${op.reportingDate} (${op.activeReportingPercentage}%)` : null,
    takeaway: takeaways.overview || report.takeaway || null,
    sections,
    primaryVisualId: curated.primaryVisualId,
    sourceNotes: sourceNotes(report),
    issues: visuals.filter(({ result }) => result?.error || !result?.data?.length).map(({ definition }) => ({
      title: definition.title,
      message: 'Visual unavailable or returned no data; other visuals are preserved.',
    })),
  };
}

function operationalCards(op) {
  if (!op) return [];
  const t = op.thresholds || {};
  const threshold = (key, unit) => t[key] == null ? 'Server threshold unavailable' : `< ${t[key]} ${unit}`;
  // These are the existing web banner labels and values, not new domain rules.
  return [
    { title: 'Observed Meters', value: op.observedMeters, description: 'Distinct meters sending telemetry', tone: 'neutral' },
    { title: 'Active Reporting', value: op.activeReportingMeters, description: `${op.activeReportingPercentage}% on ${op.reportingDate}`, tone: 'success' },
    { title: 'Low Battery', value: op.lowBatteryCount, description: threshold('LOW_BATTERY_V', 'V'), tone: 'warning' },
    { title: 'Low Balance', value: op.lowBalanceCount, description: threshold('LOW_ACCOUNT_BALANCE_INR', 'Rs'), tone: 'warning' },
    { title: 'E-Balance', value: op.eBalanceCount, description: threshold('E_BALANCE_ACTIVE_INR', 'Rs'), tone: 'neutral' },
    { title: 'SOV Stuck', value: op.sovStuckCount, description: 'Valve stuck issues', tone: 'error' },
    { title: 'Tamper Indicators', value: op.tamperAlertMetersCount, description: 'Meters with a non-zero tamper counter on any record in the period', tone: 'warning' },
  ];
}

function sourceNotes(report) {
  const notes = [];
  const hes = report.hesSummary;
  if (hes?.fleet) {
    const fleet = hes.fleet;
    notes.push({ title: 'HES Fleet Communication', text: `Source sheet: ${fleet.latestRowSource} · latest date ${fleet.latestDate}. Installed (HES): ${hes.installedMeters ?? '—'}; Communicating (HES): ${fleet.communicatingMeters ?? '—'}; Non-communicating (HES): ${fleet.nonCommunicatingMeters ?? '—'}; Communication rate: ${fleet.communicationPercentage == null ? '—' : `${fleet.communicationPercentage}%`}. ${hes.populationNote || ''}` });
  }
  if (hes?.installation) {
    const ledger = hes.installation;
    notes.push({ title: 'HES Installation Ledger', text: `Source sheet: ${ledger.sourceSheet}. Installed meters (distinct): ${ledger.installedMeters}; Ledger rows: ${ledger.ledgerRows}.${ledger.installationDateRange ? ` Installation dates ${ledger.installationDateRange.from} to ${ledger.installationDateRange.to}.` : ''} ${ledger.populationNote || ''}` });
  }
  if (report.commandSummary) {
    const commands = report.commandSummary;
    notes.push({ title: 'HES Command Log', text: `Command records, not meters and not events. Total command rows: ${commands.totalCommandRows}. ${(commands.statusCounts || []).map((s) => `${s.value}: ${s.count}`).join('; ')}.${commands.logDateTimeFormat === 'serialized_runtime_date_text' ? ' Log timestamps are serialized runtime text in this source and are not interpreted as dates.' : ''}` });
  }
  if (report.registrationSummary) {
    const ledger = report.registrationSummary;
    notes.push({ title: 'SGM Registration Ledger', text: `Registration records, not linked to telemetry or HES meters. Registration rows: ${ledger.registrationRows}; Rows with replaced meter: ${ledger.rowsWithReplacedMeter}; Distinct meter numbers: ${ledger.distinctMeterNumberCount}.${ledger.replacementRatePct == null ? '' : ` Replacement rate: ${ledger.replacementRatePct}%.`} ${ledger.joinReason || ''}` });
  }
  if (report.operationalSummary) {
    const op = report.operationalSummary;
    notes.unshift({ title: 'Telemetry population', text: 'Observed meters sent at least one telemetry record in the observed period. Not the installed fleet. RSSI (raw) has no verified physical unit. Tamper indicators are non-zero counters, not verified event counts. The tamper KPI counts meters whose counter is non-zero on any record in the period; the exception table reports each meter\'s latest reading.' });
    if (op.exceptionCount != null) {
      notes.push({ title: 'Observed Meter Exceptions & Attention', text: `${op.exceptionCount} observed meters require review on ${op.reportingDate}, based on each meter's latest reading. Exceptions refer to the telemetry population only.` });
    }
  }
  return notes;
}
