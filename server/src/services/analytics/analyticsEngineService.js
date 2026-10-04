import { createHash, randomUUID } from 'node:crypto';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import AnalyticsSheet from '../../models/AnalyticsSheet.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import { assertCanAccessDataset } from '../datasets/datasetAccessService.js';
import { ensureParsedDataset } from '../datasets/datasetPreviewService.js';
import { parseAllSpreadsheetSheets } from '../parsing/spreadsheetParser.js';
import { getDomainProfile, resolveDomainContext, resolveSheetDomainMode } from '../domains/domainRegistry.js';
import { SGM_SOURCE_ROLES } from '../domains/profiles/sgm/sgmDomainProfile.js';
import {
  CANONICAL_SECTIONS,
  DOMAIN_METRIC_DEFINITIONS,
  OPERATIONAL_THRESHOLDS,
  detectDatasetDomain,
  computeSgmOperationalSummary,
  buildSgmTelemetryRecommendations,
} from './domainMetrics.js';

const ANALYTICS_VERSION = '2.0.0';
const CHUNK_SIZE = 500;
const CHUNK_INSERT_BATCH_SIZE = 100;
const MAX_RESULT_ROWS = 100;
const MAX_CHART_POINTS = 500;
const MAX_GROUPS = 5000;
const MAX_EXACT_VALUES = 10000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const resultCache = new Map();
const materializationLocks = new Map();

const VISUAL_TYPES = new Set(['kpi', 'bar', 'column', 'line', 'area', 'pie', 'donut', 'scatter', 'histogram', 'table', 'heatmap']);
const AGGREGATIONS = new Set(['sum', 'average', 'median', 'minimum', 'maximum', 'count', 'distinctCount']);

export async function getAnalyticsMetadata(uploadId, access) {
  const { upload, parsedDataset } = await ensureParsedDataset(uploadId, access);
  const { sheets, excludedSheets } = await ensureAnalyticsData(upload);

  const context = resolveDomainContext({ sheets });
  const profile = getDomainProfile(context.profileId);
  const isSgm = context.profileId === 'sgm';
  const primarySheet = context.primarySheetDocument || sheets[0] || null;
  const telemetrySheet = context.sources[SGM_SOURCE_ROLES.TELEMETRY]?.primarySheetDocument || null;

  let operationalContext = { operationalSummary: null, hes: null, commandSummary: null, registrationSummary: null };
  if (isSgm) {
    try {
      operationalContext = await profile.buildOperationalContext({
        uploadId: upload._id,
        sources: context.sources,
        telemetrySheet,
      });
    } catch {
      // Graceful fallback: the dashboard still renders with sheet-level analytics.
    }
  }

  const { operationalSummary, hes, commandSummary, registrationSummary } = operationalContext;

  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    defaultSheet: primarySheet?.sheetName || null,
    sheets: sheets.map(serializeSheet),
    excludedSheets,
    domainMode: context.domainMode,
    domainProfile: { id: context.profileId, label: context.profileLabel, terminology: context.terminology },
    domainSources: serializeDomainSources(context.sources),
    sheetRoles: context.sheetRoles,
    // The section vocabulary is generic dashboard structure, so it always ships.
    sections: CANONICAL_SECTIONS,
    // Smart-meter operational rules are domain-specific. They are published only
    // for the SGM profile so generic datasets never inherit SGM rules.
    ...(isSgm ? {
      domainMetrics: DOMAIN_METRIC_DEFINITIONS,
      operationalThresholds: OPERATIONAL_THRESHOLDS,
    } : {}),
    operationalSummary,
    hesSummary: isSgm ? hes : null,
    commandSummary: isSgm ? commandSummary : null,
    registrationSummary: isSgm ? registrationSummary : null,
    profile: {
      qualityScore: parsedDataset.profile?.dataset?.overallQualityScore ?? null,
      completeness: parsedDataset.profile?.dataset?.completenessPercentage ?? null,
      missingValues: parsedDataset.profile?.dataset?.missingValues ?? null,
      duplicateRows: parsedDataset.profile?.dataset?.duplicateRows ?? null,
      freshnessFields: enrichFreshness(parsedDataset.profile?.dataset?.freshnessFields || []),
      totalOutliers: (parsedDataset.profile?.columns || []).reduce((sum, column) => sum + (column.profile?.outlierCount || 0), 0),
    },
    limits: { maxResultRows: MAX_RESULT_ROWS, maxChartPoints: MAX_CHART_POINTS, maxVisuals: 50 },
  };
}

function serializeDomainSources(sources) {
  return Object.fromEntries(
    Object.entries(sources || {}).map(([role, source]) => [
      role,
      {
        role,
        label: source.label,
        detectionConfidence: source.detectionConfidence,
        primarySheet: source.primarySheet,
        sheetNames: source.sheetNames,
        evidence: source.evidence,
      },
    ]),
  );
}

export async function recommendVisuals(uploadId, sheetName, access) {
  const metadata = await getAnalyticsMetadata(uploadId, access);
  const sheet = selectSheet(metadata.sheets, sheetName || metadata.defaultSheet);
  return buildRecommendations(sheet);
}

export async function queryAnalytics(uploadId, request, access) {
  const upload = await assertCanAccessDataset(uploadId, access);
  const sheet = await getSheet(upload, request.sheet);
  const query = validateQuery(request, sheet);
  const cacheKey = `${uploadId}:${sheet.sheetName}:${JSON.stringify(query)}`;
  const cached = resultCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < CACHE_TTL_MS) return cached.value;

  const result = await executeQuery(upload._id, sheet, query);
  if (resultCache.size >= 100) resultCache.delete(resultCache.keys().next().value);
  resultCache.set(cacheKey, { createdAt: Date.now(), value: result });
  return result;
}

export function validateVisualDefinitions(visuals, sheet) {
  if (!Array.isArray(visuals)) throw createHttpError(400, 'Visual definitions must be an array.');
  if (visuals.length > 50) throw createHttpError(400, 'A workspace can contain at most 50 visuals.');

  return visuals.map((visual, index) => {
    const query = validateQuery({ ...visual, sheet: sheet.sheetName }, sheet);
    return {
      id: typeof visual.id === 'string' && visual.id.length <= 80 ? visual.id : randomUUID(),
      section: typeof visual.section === 'string' && visual.section.length <= 50 ? visual.section : 'Overview',
      ...query,
      title: cleanTitle(visual.title || defaultTitle(query, sheet), index),
      description: typeof visual.description === 'string' && visual.description.length <= 300
        ? visual.description
        : describeRecommendedVisual(query, sheet.fields),
      options: {
        showLegend: visual.options?.showLegend !== false,
        showLabels: visual.options?.showLabels === true,
        stacked: visual.options?.stacked === true,
      },
    };
  });
}

export async function getAnalyticsSheet(uploadId, sheetName, access) {
  const metadata = await getAnalyticsMetadata(uploadId, access);
  return selectSheet(metadata.sheets, sheetName || metadata.defaultSheet);
}

async function ensureAnalyticsData(upload) {
  const existing = await AnalyticsSheet.find({ uploadId: upload._id, parserVersion: ANALYTICS_VERSION }).sort({ sheetIndex: 1 }).lean();
  if (existing.length) return { sheets: existing, excludedSheets: await readExcludedSheets(upload) };

  const lockKey = upload._id.toString();
  if (materializationLocks.has(lockKey)) return materializationLocks.get(lockKey);
  const materialization = materializeAnalyticsData(upload).finally(() => materializationLocks.delete(lockKey));
  materializationLocks.set(lockKey, materialization);
  return materialization;
}

async function readExcludedSheets(upload) {
  const parsed = await ParsedDataset.findOne({ uploadId: upload._id }).select('excludedSheets').lean();
  return Array.isArray(parsed?.excludedSheets) ? parsed.excludedSheets : [];
}

async function materializeAnalyticsData(upload) {
  const { sheets: parsedSheets, excludedSheets } = await parseAllSpreadsheetSheets(upload.storagePath);
  await Promise.all([
    AnalyticsChunk.deleteMany({ uploadId: upload._id }),
    AnalyticsSheet.deleteMany({ uploadId: upload._id }),
  ]);

  for (const parsedSheet of parsedSheets) {
    const fields = parsedSheet.columns.map((column) => classifyField(column, parsedSheet.rowCount));
    let chunks = [];
    for (let start = 0; start < parsedSheet.rows.length; start += CHUNK_SIZE) {
      chunks.push({
        uploadId: upload._id,
        sheetName: parsedSheet.sheetName,
        chunkIndex: start / CHUNK_SIZE,
        rows: parsedSheet.rows.slice(start, start + CHUNK_SIZE),
      });
      if (chunks.length === CHUNK_INSERT_BATCH_SIZE) {
        await AnalyticsChunk.insertMany(chunks, { ordered: true });
        chunks = [];
      }
    }
    if (chunks.length) await AnalyticsChunk.insertMany(chunks, { ordered: true });
    await AnalyticsSheet.create({
      uploadId: upload._id,
      sheetName: parsedSheet.sheetName,
      sheetIndex: parsedSheet.sheetIndex,
      headerRowIndex: parsedSheet.headerRowIndex ?? 0,
      rowCount: parsedSheet.rowCount,
      columnCount: parsedSheet.columnCount,
      fields,
      parserVersion: ANALYTICS_VERSION,
    });
  }

  await ParsedDataset.updateOne(
    { uploadId: upload._id },
    { $set: { excludedSheets } },
    { upsert: false },
  );

  const sheets = await AnalyticsSheet.find({ uploadId: upload._id }).sort({ sheetIndex: 1 }).lean();
  return { sheets, excludedSheets };
}

export function classifyField(column, rowCount) {
  const profile = column.profile || {};
  const cardinality = profile.uniqueCount || 0;
  const uniqueRatio = rowCount ? cardinality / rowCount : 0;
  let classification = 'other';

  if (column.inferredType === 'number') {
    const sample = (column.sampleValues || []).map(toNumber).filter((value) => value != null);
    const allIntegers = sample.length > 0 && sample.every(Number.isInteger);
    const range = toNumber(profile.maxValue) - toNumber(profile.minValue);
    const identifierHint = /(^|[\s_-])(id|identifier|code|number|no)([\s_-]|$)/i.test(column.label);
    const sequenceLike = Number.isFinite(range) && range >= rowCount * 0.8 && range <= rowCount * 2;
    classification = allIntegers && ((identifierHint && cardinality > 1) || (uniqueRatio >= 0.98 && rowCount >= 20 && sequenceLike))
      ? 'identifier'
      : 'numeric';
  } else if (column.inferredType === 'date') {
    classification = 'datetime';
  } else if (column.inferredType === 'boolean') {
    classification = 'boolean';
  } else if (column.inferredType === 'string') {
    classification = cardinality <= 50 || uniqueRatio <= 0.2 ? 'categorical' : uniqueRatio >= 0.98 ? 'identifier' : 'text';
  }

  return {
    key: column.key,
    label: column.label,
    inferredType: column.inferredType,
    classification,
    position: column.position,
    nullable: column.nullable,
    cardinality,
    nullPercentage: profile.nullPercentage || 0,
    minValue: profile.minValue ?? null,
    maxValue: profile.maxValue ?? null,
    typeConfidence: column.typeConfidence ?? null,
    percentiles: profile.percentiles ?? null,
    outlierCount: profile.outlierCount ?? null,
    timeSeriesSuitable: classification === 'datetime',
    categoricalSuitable: ['categorical', 'boolean'].includes(classification),
  };
}

function enrichFreshness(fields) {
  return fields.map((field) => ({
    ...field,
    ageDays: Math.floor((Date.now() - new Date(field.latestObservedAt).getTime()) / 86400000),
  }));
}

async function getSheet(upload, requestedSheet) {
  let sheets = await AnalyticsSheet.find({ uploadId: upload._id, parserVersion: ANALYTICS_VERSION }).sort({ sheetIndex: 1 }).lean();
  if (!sheets.length) {
    const parsedDataset = await ParsedDataset.findOne({ uploadId: upload._id }).lean();
    if (!parsedDataset) await ensureParsedDataset(upload._id.toString());
    ({ sheets } = await ensureAnalyticsData(upload));
  }
  return selectSheet(sheets, requestedSheet || sheets[0]?.sheetName);
}

function selectSheet(sheets, sheetName) {
  const sheet = sheets.find((entry) => entry.sheetName === sheetName);
  if (!sheet) throw createHttpError(404, 'Analytics sheet not found.');
  return sheet;
}

function validateQuery(request, sheet) {
  const type = VISUAL_TYPES.has(request.type) ? request.type : 'bar';
  const fieldKeys = new Set(sheet.fields.map((field) => field.key));
  const checkField = (value, name) => {
    if (value == null || value === '') return null;
    if (!fieldKeys.has(value)) throw createHttpError(400, `Unknown ${name} field.`);
    return value;
  };
  const aggregation = AGGREGATIONS.has(request.aggregation) ? request.aggregation : type === 'kpi' ? 'average' : 'count';
  const filters = Array.isArray(request.filters) ? request.filters.slice(0, 5).map((filter) => normalizeFilter(filter, fieldKeys)) : [];
  const topN = Math.min(50, Math.max(1, Number(request.topN) || 10));

  const query = {
    type,
    sheet: sheet.sheetName,
    xField: checkField(request.xField, 'X axis'),
    yField: checkField(request.yField, 'Y axis'),
    legendField: checkField(request.legendField, 'legend'),
    sizeField: checkField(request.sizeField, 'size'),
    aggregation,
    filters,
    sort: ['metricAsc', 'metricDesc', 'alphabeticalAsc', 'alphabeticalDesc'].includes(request.sort) ? request.sort : 'metricDesc',
    topN,
  };

  if (['line', 'area', 'bar', 'column', 'pie', 'donut', 'heatmap'].includes(type) && !query.xField) {
    throw createHttpError(400, 'This visual requires an X axis field.');
  }
  if (['scatter'].includes(type) && (!query.xField || !query.yField)) {
    throw createHttpError(400, 'Scatter plots require numeric X and Y fields.');
  }
  if (['histogram', 'kpi'].includes(type) && !query.yField) {
    throw createHttpError(400, 'This visual requires a value field.');
  }
  if (!query.yField && aggregation !== 'count' && !['table', 'heatmap'].includes(type)) {
    throw createHttpError(400, 'Selected aggregation requires a value field.');
  }
  return query;
}

function normalizeFilter(filter, fieldKeys) {
  if (!filter || !fieldKeys.has(filter.field)) throw createHttpError(400, 'Filter field is invalid.');
  const allowed = new Set(['equals', 'greaterThan', 'lessThan', 'between', 'contains', 'in', 'before', 'after']);
  if (!allowed.has(filter.operator)) throw createHttpError(400, 'Filter operator is invalid.');
  return { field: filter.field, operator: filter.operator, value: filter.value ?? '', valueTo: filter.valueTo ?? '' };
}

async function executeQuery(uploadId, sheet, query) {
  if (query.type === 'table') return executeTable(uploadId, sheet, query);
  if (query.type === 'scatter') return executeScatter(uploadId, sheet, query);
  if (query.type === 'histogram') return executeHistogram(uploadId, sheet, query);

  const groups = new Map();
  const xField = fieldByKey(sheet, query.xField);
  const timeBucket = xField?.classification === 'datetime' ? chooseTimeBucket(xField, query.topN) : null;
  let scannedRows = 0;
  let approximate = false;
  for await (const chunk of AnalyticsChunk.find({ uploadId, sheetName: sheet.sheetName }).sort({ chunkIndex: 1 }).lean().cursor()) {
    for (const row of chunk.rows) {
      scannedRows += 1;
      if (!matchesFilters(row, query.filters)) continue;
      const xValue = query.type === 'kpi' ? 'Value' : normalizeGroupValue(row[query.xField], xField, timeBucket);
      const legendValue = query.legendField ? normalizeGroupValue(row[query.legendField], fieldByKey(sheet, query.legendField)) : null;
      const key = `${serializeValue(xValue)}\u0000${serializeValue(legendValue)}`;
      if (!groups.has(key)) {
        if (groups.size >= MAX_GROUPS) { approximate = true; continue; }
        groups.set(key, createAccumulator(xValue, legendValue));
      }
      updateAccumulator(groups.get(key), row[query.yField], query.aggregation, Boolean(query.yField));
    }
  }

  let data = [...groups.values()].map((entry) => ({
    x: entry.x,
    legend: entry.legend,
    value: finishAccumulator(entry, query.aggregation),
  })).filter((entry) => entry.value != null);
  data = sortData(data, query.sort).slice(0, query.type === 'kpi' ? 1 : query.topN);
  return buildResult(sheet, query, data, scannedRows, approximate || [...groups.values()].some((entry) => entry.approximate), { timeBucket });
}

async function executeTable(uploadId, sheet, query) {
  const fields = [query.xField, query.yField, query.legendField, query.sizeField].filter(Boolean);
  const selectedFields = fields.length ? [...new Set(fields)] : sheet.fields.slice(0, 8).map((field) => field.key);
  const data = [];
  let scannedRows = 0;
  for await (const chunk of AnalyticsChunk.find({ uploadId, sheetName: sheet.sheetName }).sort({ chunkIndex: 1 }).lean().cursor()) {
    for (const row of chunk.rows) {
      scannedRows += 1;
      if (matchesFilters(row, query.filters)) data.push(Object.fromEntries(selectedFields.map((field) => [field, row[field] ?? null])));
      if (data.length >= Math.min(query.topN, MAX_RESULT_ROWS)) break;
    }
    if (data.length >= Math.min(query.topN, MAX_RESULT_ROWS)) break;
  }
  return buildResult(sheet, query, data, scannedRows, scannedRows < sheet.rowCount);
}

async function executeScatter(uploadId, sheet, query) {
  const data = [];
  let scannedRows = 0;
  for await (const chunk of AnalyticsChunk.find({ uploadId, sheetName: sheet.sheetName }).sort({ chunkIndex: 1 }).lean().cursor()) {
    for (const row of chunk.rows) {
      scannedRows += 1;
      if (!matchesFilters(row, query.filters)) continue;
      const x = toNumber(row[query.xField]);
      const y = toNumber(row[query.yField]);
      if (x == null || y == null) continue;
      if (data.length < MAX_CHART_POINTS) data.push({ x, y, size: toNumber(row[query.sizeField]), legend: row[query.legendField] ?? null });
    }
  }
  return buildResult(sheet, query, data, scannedRows, data.length >= MAX_CHART_POINTS);
}

async function executeHistogram(uploadId, sheet, query) {
  const field = fieldByKey(sheet, query.yField);
  const min = toNumber(field?.minValue);
  const max = toNumber(field?.maxValue);
  const binCount = Math.min(30, Math.max(5, query.topN || 10));
  if (min == null || max == null) return buildResult(sheet, query, [], 0, false);
  const width = max === min ? 1 : (max - min) / binCount;
  const bins = Array.from({ length: binCount }, (_, index) => ({ x: min + index * width, end: min + (index + 1) * width, value: 0 }));
  let scannedRows = 0;
  for await (const chunk of AnalyticsChunk.find({ uploadId, sheetName: sheet.sheetName }).sort({ chunkIndex: 1 }).lean().cursor()) {
    for (const row of chunk.rows) {
      scannedRows += 1;
      if (!matchesFilters(row, query.filters)) continue;
      const value = toNumber(row[query.yField]);
      if (value == null) continue;
      const index = Math.min(binCount - 1, Math.max(0, Math.floor((value - min) / width)));
      bins[index].value += 1;
    }
  }
  return buildResult(sheet, query, bins.map((bin) => ({ ...bin, label: `${formatCompact(bin.x)} – ${formatCompact(bin.end)}` })), scannedRows, false);
}

export function buildRecommendations(sheet) {
  const fields = sheet.fields || [];
  const sheetContext = resolveSheetDomainMode(sheet);
  if (sheetContext.domainMode === 'sgm_telemetry') {
    return buildSgmTelemetryRecommendations(sheet, fields);
  }

  const numeric = fields.filter((field) => field.classification === 'numeric');
  const dates = fields.filter((field) => field.classification === 'datetime');
  const identifiers = fields.filter((field) => field.classification === 'identifier' || /(^|[\s_.-])(id|identifier|meter|device|sensor|account|cust|user|serial|uuid|code|num|no)([\s_.-]|$)/i.test(field.label));
  const isTemporal = (f) => f.classification === 'datetime' || /(^|[\s_.-])(date|time|timestamp|year|yr|month|mo|quarter|qtr|day|hour)([\s_.-]|$)/i.test(f.label) || /(^|[\s_.-])(date|time|timestamp|year|yr|month|mo|quarter|qtr|day|hour)([\s_.-]|$)/i.test(f.key);
  const categories = fields.filter((field) => (['categorical', 'boolean'].includes(field.classification) || (field.cardinality >= 2 && field.cardinality <= 35 && field.classification !== 'identifier' && field.classification !== 'datetime')) && !isTemporal(field));

  const isEvent = (f) => /(status|event|tamper|alarm|error|alert|state|flag|sov|mode|condition|failure|fault)/i.test(f.label) || /(status|tamper|alarm|error|alert|sov|flag)/i.test(f.key);
  const isConsumption = (f) => !isEvent(f) && (/(consum|volume|usage|flow|reading|m3|kwh|liters?|quantity|qty|amount|load)/i.test(f.label) || /(consum|volume|usage|flow|reading|m3|kwh|qty)/i.test(f.key));
  const isHealth = (f) => !isEvent(f) && (/(volt|battery|rssi|signal|temp|temperature|pressure|snr|dbm|freq|frequency|level|humidity|speed|rpm)/i.test(f.label) || /(volt|battery|rssi|temp|snr)/i.test(f.key));
  const isFinancial = (f) => !isEvent(f) && (/(balance|tariff|tarrif|rate|price|cost|charge|revenue|fee|billing|currency|plan)/i.test(f.label) || /(balance|tariff|rate|price|cost)/i.test(f.key));
  const isOrdinalOrYear = (f) => isTemporal(f) || /(^|[\s_.-])(record|row|index|id|no|num|count|rank)([\s_.-]|$)/i.test(f.label) || /(^|[\s_.-])(record|row|index|id|no|num|count|rank)([\s_.-]|$)/i.test(f.key);

  const consumptionNumerics = numeric.filter(isConsumption);
  const healthNumerics = numeric.filter(isHealth);
  const financialNumerics = numeric.filter(isFinancial);
  const meaningfulNumerics = numeric.filter((f) => !isConsumption(f) && !isHealth(f) && !isFinancial(f) && !isOrdinalOrYear(f));
  const otherNumerics = meaningfulNumerics.length ? meaningfulNumerics : numeric.filter((f) => !isConsumption(f) && !isHealth(f) && !isFinancial(f));

  const primaryMetric = consumptionNumerics[0] || meaningfulNumerics[0] || numeric[0] || null;
  const secondaryMetric = consumptionNumerics[1] || meaningfulNumerics[1] || otherNumerics[0] || (numeric[1] !== primaryMetric ? numeric[1] : null);
  const primaryDate = dates[0] || fields.find((f) => isTemporal(f)) || null;
  const primaryId = identifiers[0] || null;

  const eventCategories = fields.filter((f) => isEvent(f) && (['categorical', 'boolean'].includes(f.classification) || f.cardinality <= 100));
  const generalCategories = categories.filter((c) => !isEvent(c));

  const visuals = [];
  const addedSignatures = new Set();

  const add = (visual) => {
    // Signature doubles as the deterministic visual id (same convention as the
    // SGM path): regenerating recommendations for the same dataset must yield
    // the same ids so persisted workspaces can deduplicate.
    const sig = [
      visual.type,
      visual.section,
      visual.title || '',
      visual.xField || '',
      visual.yField || '',
      visual.legendField || '',
      visual.sizeField || '',
      visual.aggregation || '',
    ].join('|');
    if (addedSignatures.has(sig)) return;
    addedSignatures.add(sig);
    visuals.push({
      id: `gen-${createHash('sha1').update(sig).digest('hex').slice(0, 16)}`,
      filters: [],
      sort: visual.sort || 'metricDesc',
      topN: visual.topN || 10,
      options: { showLegend: true, showLabels: false, stacked: false, ...visual.options },
      description: visual.description || describeRecommendedVisual(visual, fields),
      ...visual,
    });
  };

  // 1. OVERVIEW (KPIs: target 4–8)
  if (fields[0]) {
    add({ type: 'kpi', yField: fields[0].key, aggregation: 'count', title: 'Total Records', section: 'Overview' });
  }
  if (primaryId) {
    add({ type: 'kpi', yField: primaryId.key, aggregation: 'distinctCount', title: `Unique ${primaryId.label}s`, section: 'Overview' });
  } else if (generalCategories[0] || categories[0]) {
    const ent = generalCategories[0] || categories[0];
    add({ type: 'kpi', yField: ent.key, aggregation: 'distinctCount', title: `Unique ${ent.label}s`, section: 'Overview' });
  }
  if (primaryMetric) {
    add({ type: 'kpi', yField: primaryMetric.key, aggregation: 'sum', title: metricTitle('Total', primaryMetric.label), section: 'Overview' });
    add({ type: 'kpi', yField: primaryMetric.key, aggregation: 'average', title: metricTitle('Average', primaryMetric.label), section: 'Overview' });
  }
  if (secondaryMetric) {
    const isSum = isConsumption(secondaryMetric) || /count|flight|visit|order|sale/i.test(secondaryMetric.label);
    add({ type: 'kpi', yField: secondaryMetric.key, aggregation: isSum ? 'sum' : 'average', title: metricTitle(isSum ? 'Total' : 'Average', secondaryMetric.label), section: 'Overview' });
  }
  if (healthNumerics[0]) {
    add({ type: 'kpi', yField: healthNumerics[0].key, aggregation: 'average', title: `Average ${healthNumerics[0].label}`, section: 'Overview' });
  }
  if (healthNumerics[1]) {
    add({ type: 'kpi', yField: healthNumerics[1].key, aggregation: 'average', title: `Average ${healthNumerics[1].label}`, section: 'Overview' });
  }
  if (otherNumerics[0] && visuals.filter((v) => v.type === 'kpi').length < 6) {
    add({ type: 'kpi', yField: otherNumerics[0].key, aggregation: 'average', title: `Average ${otherNumerics[0].label}`, section: 'Overview' });
  }

  // 2. CONSUMPTION / METRICS & TRENDS
  const consumptionSection = consumptionNumerics.length ? 'Consumption' : 'Metrics & Trends';
  if (primaryDate && primaryMetric) {
    add({
      type: 'line',
      xField: primaryDate.key,
      yField: primaryMetric.key,
      aggregation: 'average',
      sort: 'alphabeticalAsc',
      topN: 30,
      title: `${primaryMetric.label} over time`,
      section: consumptionSection,
    });
  }
  const rankingEntity = primaryId || generalCategories[0] || categories[0] || null;
  if (rankingEntity && primaryMetric) {
    add({
      type: 'column',
      xField: rankingEntity.key,
      yField: primaryMetric.key,
      aggregation: 'sum',
      sort: 'metricDesc',
      topN: 10,
      title: `Top 10 ${rankingEntity.label}s by ${primaryMetric.label}`,
      section: consumptionSection,
    });
  }
  if (primaryMetric) {
    add({
      type: 'histogram',
      yField: primaryMetric.key,
      aggregation: 'count',
      topN: 15,
      title: `${primaryMetric.label} distribution`,
      section: consumptionSection,
    });
  }
  if (primaryDate && secondaryMetric) {
    add({
      type: 'line',
      xField: primaryDate.key,
      yField: secondaryMetric.key,
      aggregation: 'sum',
      sort: 'alphabeticalAsc',
      topN: 30,
      title: `${secondaryMetric.label} over time`,
      section: consumptionSection,
    });
  } else if (generalCategories[0] && primaryMetric && (!rankingEntity || generalCategories[0].key !== rankingEntity.key)) {
    add({
      type: 'column',
      xField: generalCategories[0].key,
      yField: primaryMetric.key,
      aggregation: 'average',
      sort: 'metricDesc',
      topN: 10,
      title: `Average ${primaryMetric.label} by ${generalCategories[0].label}`,
      section: consumptionSection,
    });
  }

  // 3. HEALTH & TELEMETRY
  if (healthNumerics.length > 0) {
    healthNumerics.slice(0, 3).forEach((healthField) => {
      add({
        type: 'histogram',
        yField: healthField.key,
        aggregation: 'count',
        topN: 12,
        title: `${healthField.label} distribution`,
        section: 'Health',
      });
    });
    if (primaryMetric && healthNumerics[0] && primaryMetric.key !== healthNumerics[0].key) {
      add({
        type: 'scatter',
        xField: healthNumerics[0].key,
        yField: primaryMetric.key,
        aggregation: 'average',
        topN: 50,
        title: `${primaryMetric.label} vs ${healthNumerics[0].label}`,
        section: 'Health',
      });
    }
  }

  // 4. EVENTS & STATUS
  if (eventCategories.length > 0) {
    eventCategories.slice(0, 4).forEach((categoryField) => {
      add({
        type: 'column',
        xField: categoryField.key,
        yField: primaryMetric ? primaryMetric.key : null,
        aggregation: 'count',
        sort: 'metricDesc',
        topN: 10,
        title: `${categoryField.label} breakdown`,
        section: 'Events & Status',
      });
    });
  }

  // 5. OPERATIONS & FINANCIAL
  if (financialNumerics.length > 0) {
    financialNumerics.slice(0, 3).forEach((finField) => {
      add({
        type: 'histogram',
        yField: finField.key,
        aggregation: 'count',
        topN: 12,
        title: `${finField.label} distribution`,
        section: 'Operations',
      });
    });
    const financialCategory = categories.find((c) => isFinancial(c) && ['categorical', 'text', 'string'].includes(c.classification)) ||
      categories.find((c) => isFinancial(c)) ||
      fields.find((f) => isFinancial(f) && f.cardinality <= 50);
    if (financialCategory) {
      add({
        type: 'bar',
        xField: financialCategory.key,
        yField: primaryMetric?.key || null,
        aggregation: primaryMetric ? 'average' : 'count',
        sort: 'metricDesc',
        topN: 10,
        title: primaryMetric ? `Average ${primaryMetric.label} by ${financialCategory.label}` : `${financialCategory.label} distribution`,
        section: 'Operations',
      });
    }
  } else {
    // For generic datasets without financial fields: provide dimensional / operational breakdowns
    const remainingCategories = categories.filter((c) => !isEvent(c) && (!rankingEntity || c.key !== rankingEntity.key)).slice(0, 3);
    remainingCategories.forEach((cat) => {
      add({
        type: 'column',
        xField: cat.key,
        yField: primaryMetric ? primaryMetric.key : null,
        aggregation: primaryMetric ? 'sum' : 'count',
        sort: 'metricDesc',
        topN: 10,
        title: `${cat.label} breakdown`,
        section: 'Operations',
      });
    });
    const remainingNumerics = otherNumerics.filter((n) => n.key !== primaryMetric?.key && n.key !== secondaryMetric?.key).slice(0, 2);
    remainingNumerics.forEach((num) => {
      add({
        type: 'histogram',
        yField: num.key,
        aggregation: 'count',
        topN: 12,
        title: `${num.label} distribution`,
        section: 'Operations',
      });
    });
  }

  // 6. DATA QUALITY / SAMPLE
  if (fields.length) {
    add({
      type: 'table',
      topN: 20,
      title: `${sheet.sheetName} sample records`,
      section: 'Data Quality',
    });
  }

  // Fallback safety
  if (visuals.length < 5) {
    if (numeric[0] && !visuals.some((v) => v.type === 'kpi')) {
      add({ type: 'kpi', yField: numeric[0].key, aggregation: 'average', title: `Average ${numeric[0].label}`, section: 'Overview' });
    }
    if (dates[0] && numeric[0] && !visuals.some((v) => v.type === 'line')) {
      add({ type: 'line', xField: dates[0].key, yField: numeric[0].key, aggregation: 'average', sort: 'alphabeticalAsc', topN: 30, title: `${numeric[0].label} over time`, section: 'Overview' });
    }
    if (categories[0] && !visuals.some((v) => v.type === 'column' || v.type === 'bar')) {
      add({ type: 'column', xField: categories[0].key, yField: numeric[0]?.key || null, aggregation: numeric[0] ? 'average' : 'count', title: `${categories[0].label} breakdown`, section: 'Overview' });
    }
    if (numeric[0] && !visuals.some((v) => v.type === 'histogram')) {
      add({ type: 'histogram', yField: numeric[0].key, aggregation: 'count', topN: 12, title: `${numeric[0].label} distribution`, section: 'Overview' });
    }
  }

  return visuals.slice(0, 25);
}

function metricTitle(prefix, label) {
  return new RegExp(`^${prefix}\\b`, 'i').test(label) ? label : `${prefix} ${label}`;
}

function describeRecommendedVisual(visual, fields = []) {
  const fieldLabel = (key) => fields.find((field) => field.key === key)?.label || key;
  const metric = fieldLabel(visual.yField || visual.xField) || 'available records';
  const group = fieldLabel(visual.xField) || 'the available data';
  const aggregation = {
    sum: 'total',
    average: 'average',
    distinctCount: 'unique-value count',
    count: 'record count',
    minimum: 'minimum',
    maximum: 'maximum',
    median: 'median',
  }[visual.aggregation] || 'summary';
  if (visual.type === 'kpi' && visual.aggregation === 'count') return 'Shows the total number of records in the selected data.';
  if (visual.type === 'kpi') return `Shows the ${aggregation} for ${metric} as a quick summary.`;
  if (visual.type === 'line' || visual.type === 'area') return `Shows how ${aggregation} ${metric} changes across ${group} so trends and peaks are easy to identify.`;
  if (visual.type === 'histogram') return `Shows how ${metric} is distributed and helps reveal common ranges and unusual values.`;
  if (visual.type === 'scatter') return `Compares ${fieldLabel(visual.xField) || 'one numeric field'} with ${fieldLabel(visual.yField) || 'another numeric field'} to reveal possible relationships and unusual points.`;
  if (visual.type === 'table') return 'Shows a bounded record sample for checking the detail behind the dashboard summaries.';
  if (visual.aggregation === 'count') return `Compares the number of records across ${group} so common groups and differences are easy to identify.`;
  return `Compares ${aggregation} ${metric} across ${group} so leading groups and differences are easy to identify.`;
}

function matchesFilters(row, filters) {
  return filters.every((filter) => {
    const raw = row[filter.field];
    const left = comparable(raw);
    const right = comparable(filter.value);
    const rightTo = comparable(filter.valueTo);
    if (filter.operator === 'equals') return matchesEquals(raw, filter.value);
    if (filter.operator === 'contains') return filterText(raw).toLowerCase().includes(String(filter.value ?? '').toLowerCase());
    if (filter.operator === 'in') return String(filter.value ?? '').split(',').map((value) => value.trim().toLowerCase()).includes(filterText(raw).toLowerCase());
    if (filter.operator === 'greaterThan' || filter.operator === 'after') return left > right;
    if (filter.operator === 'lessThan' || filter.operator === 'before') return left < right;
    if (filter.operator === 'between') return left >= right && left <= rightTo;
    return true;
  });
}

const DATE_PREFIX_PATTERN = /^\d{4}-\d{2}-\d{2}/;

// Datetime cells (Date objects or ISO strings with a time part) must still
// match an `equals` filter given as a plain calendar day; exact string
// equality alone silently drops every row for XLSX date columns.
function matchesEquals(raw, filterValue) {
  const want = String(filterValue ?? '').trim();
  if (raw instanceof Date) {
    const localDay = `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(raw.getDate()).padStart(2, '0')}`;
    return localDay === want.slice(0, 10).toLowerCase();
  }
  const text = String(raw ?? '');
  if (text.toLowerCase() === want.toLowerCase()) return true;
  if (DATE_PREFIX_PATTERN.test(text) && DATE_PREFIX_PATTERN.test(want)) {
    return text.slice(0, 10) === want.slice(0, 10);
  }
  return false;
}

function filterText(value) {
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  return String(value ?? '');
}

function comparable(value) {
  if (value instanceof Date) return value.getTime();
  const numeric = toNumber(value);
  if (numeric != null) return numeric;
  const date = Date.parse(value);
  return Number.isNaN(date) ? String(value ?? '').toLowerCase() : date;
}

function normalizeGroupValue(value, field, timeBucket) {
  if (field?.classification !== 'datetime') return value ?? 'Unavailable';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  if (timeBucket === 'month') return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  if (timeBucket === 'week') {
    const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return start.toISOString().slice(0, 10);
  }
  if (timeBucket === 'day') return date.toISOString().slice(0, 10);
  if (timeBucket === 'hour') return `${date.toISOString().slice(0, 10)} ${String(date.getUTCHours()).padStart(2, '0')}:00`;
  return date.toISOString().slice(0, 16);
}

export function chooseTimeBucket(field, requestedPoints = 30) {
  const range = Date.parse(field?.maxValue) - Date.parse(field?.minValue);
  if (!Number.isFinite(range) || range < 0) return null;
  const target = Math.min(MAX_CHART_POINTS, Math.max(1, Number(requestedPoints) || 30));
  const units = [
    ['minute', 60 * 1000],
    ['hour', 60 * 60 * 1000],
    ['day', 24 * 60 * 60 * 1000],
    ['week', 7 * 24 * 60 * 60 * 1000],
    ['month', 30.4375 * 24 * 60 * 60 * 1000],
  ];
  return units.find(([, duration]) => Math.ceil(range / duration) <= target)?.[0] || 'month';
}

function createAccumulator(x, legend) {
  return { x, legend, count: 0, numericCount: 0, sum: 0, min: null, max: null, values: [], distinct: new Set(), approximate: false };
}

function updateAccumulator(accumulator, raw, aggregation, hasValueField) {
  if (aggregation === 'count') {
    if (!hasValueField || (raw !== null && raw !== undefined && String(raw).trim() !== '')) accumulator.count += 1;
    return;
  }
  accumulator.count += 1;
  if (aggregation === 'distinctCount') {
    if (accumulator.distinct.size < MAX_EXACT_VALUES) accumulator.distinct.add(serializeValue(raw));
    else accumulator.approximate = true;
    return;
  }
  const value = toNumber(raw);
  if (value == null) return;
  accumulator.numericCount += 1;
  accumulator.sum += value;
  accumulator.min = accumulator.min == null ? value : Math.min(accumulator.min, value);
  accumulator.max = accumulator.max == null ? value : Math.max(accumulator.max, value);
  if (aggregation === 'median') {
    if (accumulator.values.length < MAX_EXACT_VALUES) accumulator.values.push(value);
    else accumulator.approximate = true;
  }
}

function finishAccumulator(accumulator, aggregation) {
  if (aggregation === 'count') return accumulator.count;
  if (aggregation === 'distinctCount') return accumulator.distinct.size;
  if (aggregation === 'sum') return accumulator.numericCount ? accumulator.sum : null;
  if (aggregation === 'minimum') return accumulator.min;
  if (aggregation === 'maximum') return accumulator.max;
  if (aggregation === 'average') return accumulator.numericCount ? accumulator.sum / accumulator.numericCount : null;
  if (aggregation === 'median') {
    if (!accumulator.values.length) return null;
    const values = accumulator.values.sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  }
  return null;
}

function sortData(data, sort) {
  return data.sort((left, right) => {
    if (sort === 'alphabeticalAsc') return String(left.x).localeCompare(String(right.x));
    if (sort === 'alphabeticalDesc') return String(right.x).localeCompare(String(left.x));
    return sort === 'metricAsc' ? left.value - right.value : right.value - left.value;
  });
}

function fieldByKey(sheet, key) {
  return sheet.fields.find((field) => field.key === key);
}

function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function serializeValue(value) {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? '');
}

function buildResult(sheet, query, data, scannedRows, approximate, extraMeta = {}) {
  return { sheet: sheet.sheetName, query, data, meta: { scannedRows, returnedRows: data.length, approximate, ...extraMeta } };
}

function serializeSheet(sheet) {
  return {
    sheetName: sheet.sheetName,
    sheetIndex: sheet.sheetIndex,
    headerRowIndex: sheet.headerRowIndex ?? 0,
    rowCount: sheet.rowCount,
    columnCount: sheet.columnCount,
    fields: sheet.fields,
  };
}

function defaultTitle(query, sheet) {
  const x = fieldByKey(sheet, query.xField)?.label;
  const y = fieldByKey(sheet, query.yField)?.label;
  if (query.type === 'histogram') return `${y} distribution`;
  if (query.type === 'kpi') {
    if (query.aggregation === 'distinctCount') return `Unique ${y}`;
    if (query.aggregation === 'count') return 'Total Records';
    return `${query.aggregation === 'average' ? 'Average' : 'Total'} ${y}`;
  }
  return [query.aggregation, y, x ? `by ${x}` : null].filter(Boolean).join(' ');
}

function cleanTitle(value, index) {
  const title = String(value || '').trim().slice(0, 120);
  return title || `Visual ${index + 1}`;
}

function formatCompact(value) {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export const detectDomainMode = detectDatasetDomain;

export {
  DOMAIN_METRIC_DEFINITIONS,
  OPERATIONAL_THRESHOLDS,
  computeSgmOperationalSummary,
  buildSgmTelemetryRecommendations,
};
