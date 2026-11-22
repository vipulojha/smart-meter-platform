/**
 * Dashboard Visual Prioritization & Curation Engine
 *
 * Deterministically curates high-impact visuals (approx 5-10 items) from the
 * generated recommendation set based on dataset scale, temporal capabilities,
 * categorical dimensions, and domain profiles.
 *
 * Prevents "chart spam" while ensuring meaningful metrics and summaries are immediately visible.
 */

export const CANONICAL_SECTION_KEYS = [
  'overview',
  'consumption',
  'health',
  'events',
  'operations',
  'exceptions',
  'data_quality',
];

/**
 * Section label aliases mapping raw/server section names to canonical keys.
 */
const SECTION_ALIASES = {
  overview: 'overview',
  kpis: 'overview',
  kpi: 'overview',
  'overview & key metrics': 'overview',
  'key metrics': 'overview',
  consumption: 'consumption',
  'metrics & trends': 'consumption',
  'trends & chronology': 'consumption',
  'primary analysis': 'consumption',
  metrics: 'consumption',
  trends: 'consumption',
  usage: 'consumption',
  'consumption & usage analysis': 'consumption',
  health: 'health',
  telemetry: 'health',
  'meter health & telemetry': 'health',
  'health & telemetry': 'health',
  'distributions & measures': 'health',
  distribution: 'health',
  events: 'events',
  status: 'events',
  'events & status': 'events',
  'events, status & alarms': 'events',
  operations: 'operations',
  financial: 'operations',
  'operations & financial': 'operations',
  'operational breakdown': 'operations',
  'categorical breakdown': 'operations',
  breakdown: 'operations',
  'data quality': 'data_quality',
  data_quality: 'data_quality',
  quality: 'data_quality',
  records: 'data_quality',
  'data quality & records': 'data_quality',
  'detailed records': 'data_quality',
  exceptions: 'exceptions',
};

export function normalizeSectionKey(rawSection) {
  if (!rawSection || typeof rawSection !== 'string') return null;
  return SECTION_ALIASES[rawSection.trim().toLowerCase()] || null;
}

/**
 * Resolves which canonical section a visual belongs to.
 */
export function resolveVisualSection(visual, isSgm = false) {
  if (visual.type === 'kpi') return 'overview';
  const fromSection = normalizeSectionKey(visual.section);
  if (fromSection) return fromSection;

  if (isSgm) {
    const text = `${visual.title || ''} ${visual.xField || ''} ${visual.yField || ''}`.toLowerCase();
    if (/volt|batt|rssi|signal|temp|health|loss/i.test(text)) return 'health';
    if (/status|event|tamper|valve|alarm|error|code|state/i.test(text)) return 'events';
    if (/tariff|balance|account|rate|cost|charge|billing|amount|price|due/i.test(text)) return 'operations';
    if (/consum|volume|flow|usage|m3|cubic|kwh|demand/i.test(text)) return 'consumption';
    return 'data_quality';
  }

  // Generic dataset section mapping
  if (visual.type === 'line' || visual.type === 'area') return 'consumption';
  if (visual.type === 'histogram' || visual.type === 'scatter') return 'health';
  if (visual.type === 'column' || visual.type === 'bar' || visual.type === 'pie' || visual.type === 'donut') return 'operations';
  if (visual.type === 'table') return 'data_quality';

  return 'data_quality';
}

/**
 * Returns section configuration adapted to the dataset domain and characteristics.
 */
export function getAdaptiveSectionConfig({ isSgm = false, hasTemporal = false, isConsumptionDomain = false, hasFinancialFields = false }) {
  if (isSgm) {
    return {
      overview: {
        id: 'overview',
        label: 'Overview & Key Metrics',
        icon: 'dashboard',
        description: 'Core dataset totals, active entities, and summary metrics.',
      },
      consumption: {
        id: 'consumption',
        label: isConsumptionDomain ? 'Consumption & Usage' : 'Metrics & Trends',
        icon: isConsumptionDomain ? 'monitoring' : 'trending_up',
        description: isConsumptionDomain
          ? 'Temporal trends, volume distributions, and high-demand rankings.'
          : 'Temporal trends, volume distributions, and ranked entity metrics.',
      },
      health: {
        id: 'health',
        label: 'Health & Telemetry',
        icon: 'vital_signs',
        description: 'Battery voltage, raw RSSI readings, temperature, and device operational integrity.',
      },
      events: {
        id: 'events',
        label: 'Events & Status',
        icon: 'warning',
        description: 'Operational events, status indicators, alarms, and categoric states.',
      },
      operations: {
        id: 'operations',
        label: hasFinancialFields ? 'Operations & Financial' : 'Operational Breakdown',
        icon: hasFinancialFields ? 'account_balance' : 'hub',
        description: hasFinancialFields
          ? 'Tariff classifications, account balance distributions, and billing categories.'
          : 'Categorical dimensions, operational attributes, and subgroup distributions.',
      },
      exceptions: {
        id: 'exceptions',
        label: 'Observed Meter Exceptions & Attention',
        icon: 'priority_high',
        description: 'Observed meters carrying active operational flags such as SOV Stuck, low battery, low balance, E-Balance, temperature, or unmeasured signal.',
      },
      data_quality: {
        id: 'data_quality',
        label: 'Data checks',
        icon: 'query_stats',
        description: 'See how values are spread, how many different values columns contain, and whether rows are complete.',
      },
    };
  }

  // Honest, neutral generic section configuration (zero SGM leakage)
  return {
    overview: {
      id: 'overview',
      label: 'Key Metrics',
      icon: 'dashboard',
      description: 'High-level summary indicators, counts, and primary metric aggregates.',
    },
    consumption: {
      id: 'consumption',
      label: hasTemporal ? 'Trends & Chronology' : 'Primary Analysis',
      icon: hasTemporal ? 'trending_up' : 'analytics',
      description: hasTemporal
        ? 'Time-series progression, moving patterns, and chronological comparisons.'
        : 'Primary comparative rankings and core dimensional analysis.',
    },
    operations: {
      id: 'operations',
      label: 'Categorical Breakdown',
      icon: 'bar_chart',
      description: 'Distribution of measures across leading categories and segments.',
    },
    health: {
      id: 'health',
      label: 'Distributions & Measures',
      icon: 'scatter_plot',
      description: 'Statistical spread, value ranges, and measure relationships.',
    },
    events: {
      id: 'events',
      label: 'Status & Categoric States',
      icon: 'category',
      description: 'Breakdowns across discrete status codes and categoric attributes.',
    },
    exceptions: {
      id: 'exceptions',
      label: 'Attention Items & Exceptions',
      icon: 'priority_high',
      description: 'Records exhibiting notable variance, missing values, or rule exceptions.',
    },
    data_quality: {
      id: 'data_quality',
      label: 'Detailed Records',
      icon: 'table_chart',
      description: 'Bounded underlying record sample for verifying source data.',
    },
  };
}

/**
 * Curates visuals for dashboard presentation.
 * Returns { curatedVisuals, isCurated, primaryVisualId }
 */
export function curateDashboardVisuals(allVisuals = [], { isSgm = false, rowCount = null } = {}) {
  if (!Array.isArray(allVisuals) || allVisuals.length === 0) {
    return { curatedVisuals: [], isCurated: false, primaryVisualId: null };
  }

  // SGM mode: preserve verified domain recommendations as curated set
  if (isSgm) {
    return {
      curatedVisuals: allVisuals,
      isCurated: false,
      primaryVisualId: allVisuals.find((v) => v.type === 'line' || v.type === 'area')?.id || allVisuals[0]?.id || null,
    };
  }

  const isSmall = typeof rowCount === 'number' && rowCount <= 10;
  const kpis = allVisuals.filter((v) => v.type === 'kpi');
  const timeSeries = allVisuals.filter((v) => v.type === 'line' || v.type === 'area');
  const categoricals = allVisuals.filter((v) => v.type === 'column' || v.type === 'bar' || v.type === 'pie' || v.type === 'donut');
  const distributions = allVisuals.filter((v) => v.type === 'histogram' || v.type === 'scatter');
  const tables = allVisuals.filter((v) => v.type === 'table');

  const selectedVisuals = [];
  const selectedIds = new Set();

  const addVisual = (visual) => {
    if (!visual || selectedIds.has(visual.id)) return;
    selectedIds.add(visual.id);
    selectedVisuals.push(visual);
  };

  // 1. SECTION A: KEY METRICS (3-4 KPIs, or 2-3 if small dataset)
  const maxKpis = isSmall ? 3 : 4;
  const kpiTotalRecords = kpis.find((v) => v.aggregation === 'count');
  const kpiUniqueEntities = kpis.find((v) => v.aggregation === 'distinctCount');
  const kpiPrimarySum = kpis.find((v) => v.aggregation === 'sum');
  const kpiPrimaryAvg = kpis.find((v) => v.aggregation === 'average');

  if (kpiTotalRecords) addVisual(kpiTotalRecords);
  if (kpiUniqueEntities && selectedVisuals.length < maxKpis) addVisual(kpiUniqueEntities);
  if (kpiPrimarySum && selectedVisuals.length < maxKpis) addVisual(kpiPrimarySum);
  if (kpiPrimaryAvg && selectedVisuals.length < maxKpis) addVisual(kpiPrimaryAvg);

  // Remaining distinct KPIs up to maxKpis
  for (const k of kpis) {
    if (selectedVisuals.length >= maxKpis) break;
    if (!selectedIds.has(k.id)) {
      addVisual(k);
    }
  }

  // 2. SECTION B: PRIMARY ANALYSIS / MAIN TREND (1 prominent visual)
  let primaryVisual = null;
  if (timeSeries.length > 0) {
    // Has date: pick the strongest time trend
    primaryVisual = timeSeries[0];
  } else if (categoricals.length > 0) {
    // No date: pick the top categorical ranking comparison
    primaryVisual = categoricals.find((c) => /top\s+\d+/i.test(c.title || '')) || categoricals[0];
  } else if (!isSmall && distributions.length > 0) {
    primaryVisual = distributions[0];
  }

  if (primaryVisual) {
    addVisual(primaryVisual);
  }

  // 3. SECTION C: IMPORTANT BREAKDOWNS (1-2 distinct categorical charts)
  const maxBreakdowns = isSmall ? 1 : 2;
  let breakdownCount = 0;
  const usedDimensionFields = new Set();
  if (primaryVisual?.xField) usedDimensionFields.add(primaryVisual.xField);

  for (const cat of categoricals) {
    if (breakdownCount >= maxBreakdowns) break;
    if (selectedIds.has(cat.id)) continue;

    // Prioritize diverse x-dimensions
    if (!usedDimensionFields.has(cat.xField) || breakdownCount === 0) {
      addVisual(cat);
      if (cat.xField) usedDimensionFields.add(cat.xField);
      breakdownCount++;
    }
  }

  // 4. SECTION D: DISTRIBUTION & COMPOSITION (1 visual, skipped if small dataset)
  if (!isSmall) {
    const hist = distributions.find((d) => d.type === 'histogram' && !selectedIds.has(d.id));
    if (hist) {
      addVisual(hist);
    } else {
      const scatter = distributions.find((d) => d.type === 'scatter' && !selectedIds.has(d.id));
      if (scatter) addVisual(scatter);
    }
  }

  // 5. SECTION F: DETAIL RECORDS
  if (tables.length > 0) {
    addVisual(tables[0]);
  }

  // Fallback safety: ensure at least something is shown if visuals exist
  if (selectedVisuals.length === 0 && allVisuals.length > 0) {
    allVisuals.slice(0, 8).forEach(addVisual);
  }

  return {
    curatedVisuals: selectedVisuals,
    isCurated: selectedVisuals.length < allVisuals.length,
    primaryVisualId: primaryVisual?.id || null,
  };
}
