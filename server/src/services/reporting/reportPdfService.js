import { Buffer } from 'buffer';
import PDFDocument from 'pdfkit';
import { resolveVisualSection } from './reportExportService.js';

const COLORS = {
  primary: '#2563eb',
  primaryDark: '#1d4ed8',
  primaryLight: '#eff6ff',
  primaryBorder: '#bfdbfe',
  text: '#0f172a',
  textSecondary: '#475569',
  muted: '#64748b',
  border: '#e2e8f0',
  borderLight: '#f1f5f9',
  background: '#f8fafc',
  cardBg: '#ffffff',
  series: ['#2563eb', '#06b6d4', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#64748b', '#0ea5e9'],
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const MAX_CONTENT_Y = PAGE_HEIGHT - 45;
const MAX_TABLE_ROWS = 25;

export function createReportPdf(reportData) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    renderReport(doc, reportData);
    addPageNumbers(doc);
    doc.end();
  });
}

export function getPdfFilename(reportData) {
  const reportType = sanitizeFilePart(reportData.header.reportType || 'report');
  const datasetName = sanitizeFilePart(
    reportData.report.dataset?.originalName || reportData.report.leftUpload?.originalName || 'dashboard-summary',
  );
  return `${reportType}-${datasetName}.pdf`;
}

function renderReport(doc, reportData) {
  if (reportData.header?.reportType === 'analytics') {
    renderAnalyticsDashboard(doc, reportData.header, reportData.report);
    return;
  }

  renderHeader(doc, reportData.header);
  if (reportData.report.narrative) {
    renderTextSection(doc, 'Summary', reportData.report.narrative);
  }

  switch (reportData.header.reportType) {
    case 'profile':
      renderProfileReport(doc, reportData.report);
      break;
    case 'quality':
      renderQualityReport(doc, reportData.report);
      break;
    case 'schema-comparison':
      renderSchemaComparisonReport(doc, reportData.report);
      break;
    case 'dashboard':
      renderDashboardReport(doc, reportData.report);
      break;
    default:
      renderKeyValueSection(doc, 'Report Data', flattenObject(reportData.report));
  }

  if (reportData.report.methodology?.length) {
    renderTextSection(doc, 'Methodology', reportData.report.methodology.map((item) => `• ${item}`).join('\n'));
  }
}

// ---------------------------------------------------------------------------
// REAL VISUAL ANALYTICAL DASHBOARD
// ---------------------------------------------------------------------------

function renderAnalyticsDashboard(doc, header, report) {
  renderAnalyticsHeader(doc, header, report);

  const sectionOrder = ['overview', 'consumption', 'health', 'events', 'operations', 'data_quality'];
  const grouped = {};
  sectionOrder.forEach((k) => {
    grouped[k] = [];
  });

  (report.visuals || []).forEach((item) => {
    const sec = resolveVisualSection(item.definition);
    if (!grouped[sec]) grouped[sec] = [];
    grouped[sec].push(item);
  });

  // 1. OVERVIEW
  const kpis = (report.visuals || []).filter(({ definition }) => definition.type === 'kpi');
  if (kpis.length) {
    renderSectionHeader(doc, 'Overview & Key Metrics', 'Core summary metrics, active entities, and fleet totals.');
    renderKpiGrid(doc, kpis);
  }

  // 2. CONSUMPTION & USAGE
  const consumptionVisuals = (grouped.consumption || []).filter(({ definition }) => definition.type !== 'kpi');
  if (consumptionVisuals.length) {
    renderSectionHeader(doc, 'Consumption & Usage Analysis', 'Temporal consumption trends, volume distributions, and high-demand rankings.');
    consumptionVisuals.forEach(({ definition, result }) => {
      renderVisualChart(doc, definition, result);
    });
  }

  // 3. HEALTH & TELEMETRY
  const healthVisuals = (grouped.health || []).filter(({ definition }) => definition.type !== 'kpi');
  if (healthVisuals.length) {
    renderSectionHeader(doc, 'Health & Telemetry', 'Battery voltage, signal strength (RSSI), temperature, and device operational integrity.');
    healthVisuals.forEach(({ definition, result }) => {
      renderVisualChart(doc, definition, result);
    });
  }

  // 4. EVENTS & STATUS
  const eventsVisuals = (grouped.events || []).filter(({ definition }) => definition.type !== 'kpi');
  if (eventsVisuals.length) {
    renderSectionHeader(doc, 'Events & Status', 'Operational events, status indicators, alarms, and categoric states.');
    eventsVisuals.forEach(({ definition, result }) => {
      renderVisualChart(doc, definition, result);
    });
  }

  // 5. OPERATIONS & FINANCIAL
  const operationsVisuals = (grouped.operations || []).filter(({ definition }) => definition.type !== 'kpi');
  if (operationsVisuals.length) {
    renderSectionHeader(doc, 'Operations & Financial', 'Tariff classifications, account balance distributions, and operational categories.');
    operationsVisuals.forEach(({ definition, result }) => {
      renderVisualChart(doc, definition, result);
    });
  }

  // 6. DATA QUALITY / DETAILS
  const qualityVisuals = (grouped.data_quality || []).filter(({ definition }) => definition.type !== 'kpi');
  if (qualityVisuals.length) {
    renderSectionHeader(doc, 'Data Quality & Records', 'Field distributions, cardinality comparisons, and record integrity.');
    qualityVisuals.forEach(({ definition, result }) => {
      renderVisualChart(doc, definition, result);
    });
  }
}

function renderAnalyticsHeader(doc, header, report) {
  const bannerH = 88;
  doc.rect(0, 0, PAGE_WIDTH, bannerH).fill(COLORS.background);

  doc.fillColor(COLORS.primary).fontSize(8.5).font('Helvetica-Bold').text('SMART METER ANALYTICS PLATFORM', MARGIN, 16);
  doc.fillColor(COLORS.text).fontSize(19).font('Helvetica-Bold').text('Analytical Dashboard', MARGIN, 28);

  const metaY = 56;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.textSecondary);
  doc.text('Dataset: ', MARGIN, metaY, { continued: true });
  doc.font('Helvetica').text(truncate(report.dataset.originalName || 'Dataset', 30), { continued: true });
  doc.font('Helvetica-Bold').text('   |   Sheet: ', { continued: true });
  doc.font('Helvetica').text(report.sheetName || 'Default', { continued: true });
  doc.font('Helvetica-Bold').text('   |   Rows: ', { continued: true });
  doc.font('Helvetica').text(formatNumber(report.dataset.rowCount), { continued: true });
  doc.font('Helvetica-Bold').text('   |   Cols: ', { continued: true });
  doc.font('Helvetica').text(formatNumber(report.dataset.columnCount), { continued: true });

  if (report.dateRange) {
    doc.font('Helvetica-Bold').text('   |   Period: ', { continued: true });
    doc.font('Helvetica').text(report.dateRange, { continued: true });
  }
  if (report.qualityScore != null) {
    doc.font('Helvetica-Bold').text('   |   Quality: ', { continued: true });
    doc.font('Helvetica').text(`${report.qualityScore}%`);
  } else {
    doc.text('');
  }

  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(`Exported ${formatDateTime(header.generatedAt)}`, MARGIN, 72);
  doc.strokeColor(COLORS.border).lineWidth(0.75).moveTo(0, bannerH).lineTo(PAGE_WIDTH, bannerH).stroke();

  doc.y = bannerH + 16;
}

function renderSectionHeader(doc, title, subtitle) {
  ensureSpace(doc, 42);
  const y = doc.y;

  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(11).text(title, MARGIN, y);
  if (subtitle) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5).text(subtitle, MARGIN, y + 14, { width: CONTENT_WIDTH });
  }
  doc.strokeColor(COLORS.border).lineWidth(0.75).moveTo(MARGIN, y + 25).lineTo(MARGIN + CONTENT_WIDTH, y + 25).stroke();
  doc.y = y + 32;
}

function renderKpiGrid(doc, kpiVisuals) {
  if (!kpiVisuals.length) return;
  const cardsPerRow = Math.min(4, Math.max(2, kpiVisuals.length));
  const gap = 8;
  const cardW = (CONTENT_WIDTH - (cardsPerRow - 1) * gap) / cardsPerRow;
  const cardH = 54;

  for (let i = 0; i < kpiVisuals.length; i += cardsPerRow) {
    ensureSpace(doc, cardH + 10);
    const rowCards = kpiVisuals.slice(i, i + cardsPerRow);
    const rowY = doc.y;

    rowCards.forEach(({ definition, result }, cIdx) => {
      const cx = MARGIN + cIdx * (cardW + gap);
      doc.roundedRect(cx, rowY, cardW, cardH, 4).fillAndStroke(COLORS.background, COLORS.border);

      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLORS.muted).text(truncate(definition.title, 24), cx + 8, rowY + 8, { width: cardW - 16 });

      const val = result?.data?.[0]?.value ?? '—';
      const formatted = typeof val === 'number' ? formatNumber(val) : String(val);
      doc.font('Helvetica-Bold').fontSize(15).fillColor(COLORS.text).text(truncate(formatted, 14), cx + 8, rowY + 20, { width: cardW - 16 });

      const sub = definition.aggregation ? `${definition.aggregation.toUpperCase()} • ${definition.yField || definition.xField || ''}` : 'Total Metric';
      doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted).text(truncate(sub, 28), cx + 8, rowY + 39, { width: cardW - 16 });
    });

    doc.y = rowY + cardH + 10;
  }
}

function renderVisualChart(doc, definition, result) {
  switch (definition.type) {
    case 'line':
      renderLineAreaChart(doc, definition, result, { isArea: false });
      break;
    case 'area':
      renderLineAreaChart(doc, definition, result, { isArea: true });
      break;
    case 'bar':
    case 'column':
      renderColumnBarChart(doc, definition, result);
      break;
    case 'pie':
    case 'donut':
      renderDonutPieChart(doc, definition, result);
      break;
    case 'histogram':
      renderHistogramChart(doc, definition, result);
      break;
    case 'scatter':
      renderScatterChart(doc, definition, result);
      break;
    case 'table':
      renderTableVisual(doc, definition, result);
      break;
    default:
      renderColumnBarChart(doc, definition, result);
  }
}

function renderLineAreaChart(doc, visual, result, { isArea = true } = {}) {
  const cardH = 155;
  ensureSpace(doc, cardH + 12);

  const cardX = MARGIN;
  const cardY = doc.y;
  const cardW = CONTENT_WIDTH;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);

  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24 });
  const desc = visual.description || 'Shows trends and values over the recorded timeframe.';
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(desc, cardX + 12, cardY + 21, { width: cardW - 24, lineBreak: false });

  const rawData = result?.data || [];
  if (!rawData.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No data points returned for this visualization.', cardX + 12, cardY + 65, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const plotX = cardX + 48;
  const plotY = cardY + 38;
  const plotW = cardW - 68;
  const plotH = 88;

  const values = rawData.map((d) => Number(d.value ?? d.y ?? 0)).filter((v) => !isNaN(v));
  if (!values.length) {
    doc.y = cardY + cardH + 10;
    return;
  }
  let minVal = Math.min(...values);
  let maxVal = Math.max(...values);
  if (minVal === maxVal) {
    minVal = Math.min(0, minVal - 1);
    maxVal = maxVal + 1;
  } else {
    const range = maxVal - minVal;
    minVal = Math.max(0, minVal - range * 0.05);
    maxVal = maxVal + range * 0.05;
  }

  // 3 Gridlines
  for (let i = 0; i <= 3; i++) {
    const frac = i / 3;
    const gy = plotY + plotH - frac * plotH;
    const gval = minVal + frac * (maxVal - minVal);
    doc.strokeColor(COLORS.borderLight).lineWidth(0.5).moveTo(plotX, gy).lineTo(plotX + plotW, gy).stroke();
    doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted).text(formatCompactNumber(gval), cardX + 6, gy - 3, { width: 38, align: 'right' });
  }

  doc.strokeColor(COLORS.border).lineWidth(0.75).moveTo(plotX, plotY + plotH).lineTo(plotX + plotW, plotY + plotH).stroke();

  const stepX = rawData.length > 1 ? plotW / (rawData.length - 1) : plotW / 2;
  const pts = rawData.map((d, i) => {
    const v = Number(d.value ?? d.y ?? 0);
    const px = rawData.length === 1 ? plotX + plotW / 2 : plotX + i * stepX;
    const py = plotY + plotH - ((v - minVal) / (maxVal - minVal)) * plotH;
    return { x: px, y: py, raw: d };
  });

  if (isArea && pts.length > 1) {
    doc.save();
    doc.moveTo(pts[0].x, plotY + plotH);
    pts.forEach((p) => doc.lineTo(p.x, p.y));
    doc.lineTo(pts[pts.length - 1].x, plotY + plotH);
    doc.closePath();
    doc.fillColor(COLORS.primaryLight).fill();
    doc.restore();
  }

  doc.save();
  doc.moveTo(pts[0].x, pts[0].y);
  pts.slice(1).forEach((p) => doc.lineTo(p.x, p.y));
  doc.strokeColor(COLORS.primary).lineWidth(1.75).stroke();
  doc.restore();

  if (pts.length <= 30) {
    pts.forEach((p) => {
      doc.circle(p.x, p.y, 2.2).fillAndStroke('#ffffff', COLORS.primary);
    });
  }

  // X labels & tick marks
  const numLabels = Math.min(7, pts.length);
  const stride = Math.max(1, Math.floor((pts.length - 1) / (numLabels - 1 || 1)));
  for (let i = 0; i < pts.length; i += stride) {
    const p = pts[i];
    doc.strokeColor(COLORS.border).lineWidth(0.5)
      .moveTo(p.x, plotY + plotH)
      .lineTo(p.x, plotY + plotH + 3)
      .stroke();
    const lbl = formatDateOrText(p.raw.x ?? p.raw.label ?? '');
    doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(
      truncate(lbl, 14),
      p.x - 25,
      plotY + plotH + 4,
      { width: 50, align: 'center', lineBreak: false }
    );
  }

  const metricLabel = visual.yField ? `${visual.aggregation ? `${visual.aggregation}(${visual.yField})` : visual.yField}` : '';
  if (metricLabel) {
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor(COLORS.muted).text(metricLabel, plotX, plotY - 8);
  }
  if (visual.xField) {
    doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(visual.xField, plotX + plotW - 60, plotY + plotH + 14, { width: 60, align: 'right' });
  }

  doc.y = cardY + cardH + 10;
}

function renderColumnBarChart(doc, visual, result) {
  const isHorizontal = visual.type === 'bar';
  const rawData = (result?.data || []).slice(0, 10);
  const cardH = isHorizontal ? Math.max(115, Math.min(195, 46 + rawData.length * 15)) : 155;
  ensureSpace(doc, cardH + 12);

  const cardX = MARGIN;
  const cardY = doc.y;
  const cardW = CONTENT_WIDTH;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24 });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Categorical breakdown and ranking.', cardX + 12, cardY + 21, { width: cardW - 24, lineBreak: false });

  if (!rawData.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No data points returned.', cardX + 12, cardY + 60, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const values = rawData.map((d) => Number(d.value ?? d.y ?? 0));
  const maxVal = Math.max(...values, 1);

  if (isHorizontal) {
    const startY = cardY + 36;
    const barAreaW = cardW - 175;
    rawData.forEach((item, idx) => {
      const by = startY + idx * 14.5;
      const cat = item.legend ? `${item.x ?? item.label ?? ''} (${item.legend})` : (item.x ?? item.label ?? `Item ${idx + 1}`);
      const val = Number(item.value ?? item.y ?? 0);
      const barLen = Math.max(2, (val / maxVal) * barAreaW);

      doc.font('Helvetica').fontSize(7).fillColor(COLORS.textSecondary).text(truncate(String(cat), 22), cardX + 12, by, { width: 105, align: 'right' });
      doc.roundedRect(cardX + 124, by, barLen, 8.5, 2).fill(COLORS.primary);
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor(COLORS.text).text(formatCompactNumber(val), cardX + 128 + barLen, by + 0.5);
    });
  } else {
    const plotX = cardX + 48;
    const plotY = cardY + 38;
    const plotW = cardW - 68;
    const plotH = 88;

    for (let i = 0; i <= 3; i++) {
      const gy = plotY + plotH - (i / 3) * plotH;
      const gval = (i / 3) * maxVal;
      doc.strokeColor(COLORS.borderLight).lineWidth(0.5).moveTo(plotX, gy).lineTo(plotX + plotW, gy).stroke();
      doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted).text(formatCompactNumber(gval), cardX + 6, gy - 3, { width: 38, align: 'right' });
    }
    doc.strokeColor(COLORS.border).lineWidth(0.75).moveTo(plotX, plotY + plotH).lineTo(plotX + plotW, plotY + plotH).stroke();

    const colSlot = plotW / rawData.length;
    const colW = Math.min(24, Math.max(8, colSlot * 0.65));
    const stride = rawData.length > 8 ? Math.ceil(rawData.length / 8) : 1;

    rawData.forEach((item, idx) => {
      const val = Number(item.value ?? item.y ?? 0);
      const colH = Math.max(2, (val / maxVal) * plotH);
      const cx = plotX + idx * colSlot + (colSlot - colW) / 2;
      const cy = plotY + plotH - colH;

      doc.roundedRect(cx, cy, colW, colH, 2).fill(COLORS.primary);
      if (rawData.length <= 10) {
        doc.font('Helvetica-Bold').fontSize(6).fillColor(COLORS.text).text(formatCompactNumber(val), cx - 10, cy - 8, { width: colW + 20, align: 'center' });
      }

      // X-axis tick
      doc.strokeColor(COLORS.border).lineWidth(0.5)
        .moveTo(cx + colW / 2, plotY + plotH)
        .lineTo(cx + colW / 2, plotY + plotH + 3)
        .stroke();

      if (idx % stride === 0 || idx === rawData.length - 1) {
        const cat = item.x ?? item.label ?? '';
        doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(
          truncate(String(cat), 14),
          cx + colW / 2 - 25,
          plotY + plotH + 4,
          { width: 50, align: 'center', lineBreak: false }
        );
      }
    });

    if (visual.xField) {
      doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(visual.xField, plotX + plotW - 60, plotY + plotH + 14, { width: 60, align: 'right' });
    }
  }

  doc.y = cardY + cardH + 10;
}

function renderDonutPieChart(doc, visual, result) {
  const cardH = 155;
  ensureSpace(doc, cardH + 12);

  const cardX = MARGIN;
  const cardY = doc.y;
  const cardW = CONTENT_WIDTH;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24 });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Distribution across categories.', cardX + 12, cardY + 21, { width: cardW - 24, lineBreak: false });

  const rawData = (result?.data || []).slice(0, 8);
  if (!rawData.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No categorical distribution returned.', cardX + 12, cardY + 65, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const values = rawData.map((d) => Math.max(0, Number(d.value ?? d.y ?? 0)));
  const total = values.reduce((sum, v) => sum + v, 0) || 1;

  const cx = cardX + 90;
  const cy = cardY + 92;
  const outerR = 44;
  const innerR = 22;

  let currentAngle = -Math.PI / 2;
  const colors = COLORS.series;

  rawData.forEach((item, idx) => {
    const val = values[idx];
    if (val <= 0) return;
    const sliceAngle = (val / total) * 2 * Math.PI;
    const endAngle = currentAngle + sliceAngle;
    const color = colors[idx % colors.length];

    const steps = Math.max(6, Math.ceil(sliceAngle * 16));
    const angleStep = sliceAngle / steps;

    doc.save();
    doc.fillColor(color);
    doc.moveTo(cx + Math.cos(currentAngle) * outerR, cy + Math.sin(currentAngle) * outerR);

    for (let s = 1; s <= steps; s++) {
      const a = currentAngle + s * angleStep;
      doc.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
    }
    for (let s = steps; s >= 0; s--) {
      const a = currentAngle + s * angleStep;
      doc.lineTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
    }
    doc.closePath();
    doc.fill();
    doc.restore();

    currentAngle = endAngle;
  });

  doc.font('Helvetica-Bold').fontSize(10).fillColor(COLORS.text).text(formatCompactNumber(total), cx - 25, cy - 7, { width: 50, align: 'center' });
  doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text('Total', cx - 25, cy + 5, { width: 50, align: 'center' });

  const legendX = cardX + 175;
  const legendY = cardY + 40;
  rawData.forEach((item, idx) => {
    const ly = legendY + idx * 12.5;
    if (ly > cardY + cardH - 12) return;
    const color = colors[idx % colors.length];
    const cat = item.x ?? item.label ?? `Category ${idx + 1}`;
    const val = values[idx];
    const pct = ((val / total) * 100).toFixed(1);

    doc.roundedRect(legendX, ly + 2, 7, 7, 1.5).fill(color);
    doc.font('Helvetica-Bold').fontSize(7).fillColor(COLORS.textSecondary).text(truncate(String(cat), 26), legendX + 12, ly, { width: 175, lineBreak: false });
    doc.font('Helvetica').fontSize(7).fillColor(COLORS.muted).text(`${formatNumber(val)} (${pct}%)`, legendX + 190, ly, { width: 110, align: 'right' });
  });

  doc.y = cardY + cardH + 10;
}

function renderHistogramChart(doc, visual, result) {
  const rawData = (result?.data || []).slice(0, 15);
  const cardH = 155;
  ensureSpace(doc, cardH + 12);

  const cardX = MARGIN;
  const cardY = doc.y;
  const cardW = CONTENT_WIDTH;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24 });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Frequency distribution across value bins.', cardX + 12, cardY + 21, { width: cardW - 24, lineBreak: false });

  if (!rawData.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No distribution data returned.', cardX + 12, cardY + 60, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const values = rawData.map((d) => Number(d.value || 0));
  const maxVal = Math.max(...values, 1);

  const plotX = cardX + 45;
  const plotY = cardY + 38;
  const plotW = cardW - 65;
  const plotH = 88;

  for (let i = 0; i <= 3; i++) {
    const gy = plotY + plotH - (i / 3) * plotH;
    const gval = (i / 3) * maxVal;
    doc.strokeColor(COLORS.borderLight).lineWidth(0.5).moveTo(plotX, gy).lineTo(plotX + plotW, gy).stroke();
    doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted).text(formatCompactNumber(gval), cardX + 6, gy - 3, { width: 35, align: 'right' });
  }
  doc.strokeColor(COLORS.border).lineWidth(0.75).moveTo(plotX, plotY + plotH).lineTo(plotX + plotW, plotY + plotH).stroke();

  const colSlot = plotW / rawData.length;
  const colW = Math.max(3, colSlot - 1.5);
  const stride = rawData.length > 7 ? Math.ceil(rawData.length / 6) : 1;

  rawData.forEach((bin, idx) => {
    const val = Number(bin.value || 0);
    const colH = Math.max(1, (val / maxVal) * plotH);
    const cx = plotX + idx * colSlot + 0.75;
    const cy = plotY + plotH - colH;

    doc.rect(cx, cy, colW, colH).fill('#0ea5e9');

    // X-axis tick
    doc.strokeColor(COLORS.border).lineWidth(0.5)
      .moveTo(cx + colW / 2, plotY + plotH)
      .lineTo(cx + colW / 2, plotY + plotH + 3)
      .stroke();

    if (idx % stride === 0 || idx === rawData.length - 1) {
      let lbl = bin.label;
      if (!lbl) {
        const xStart = typeof bin.x === 'number' ? (Number.isInteger(bin.x) ? bin.x : bin.x.toFixed(2)) : bin.x;
        const xEnd = typeof bin.end === 'number' ? (Number.isInteger(bin.end) ? bin.end : bin.end.toFixed(2)) : bin.end;
        lbl = xEnd != null ? `${xStart}–${xEnd}` : String(xStart);
      }
      doc.font('Helvetica').fontSize(5.5).fillColor(COLORS.muted).text(
        truncate(String(lbl), 15),
        cx + colW / 2 - 25,
        plotY + plotH + 4,
        { width: 50, align: 'center', lineBreak: false }
      );
    }
  });

  const xDimLabel = visual.xField ? `${visual.xField} (range)` : 'Values';
  doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(xDimLabel, plotX + plotW - 60, plotY + plotH + 14, { width: 60, align: 'right' });

  doc.y = cardY + cardH + 10;
}

function renderScatterChart(doc, visual, result) {
  const cardH = 155;
  ensureSpace(doc, cardH + 12);

  const cardX = MARGIN;
  const cardY = doc.y;
  const cardW = CONTENT_WIDTH;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24 });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Correlation between variables.', cardX + 12, cardY + 21, { width: cardW - 24, lineBreak: false });

  const rawData = (result?.data || []).slice(0, 150);
  if (!rawData.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No coordinate points returned.', cardX + 12, cardY + 60, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const xVals = rawData.map((d) => Number(d.x)).filter((v) => !isNaN(v));
  const yVals = rawData.map((d) => Number(d.y)).filter((v) => !isNaN(v));
  const minX = Math.min(...xVals), maxX = Math.max(...xVals) || 1;
  const minY = Math.min(...yVals), maxY = Math.max(...yVals) || 1;

  const plotX = cardX + 45;
  const plotY = cardY + 38;
  const plotW = cardW - 65;
  const plotH = 88;

  doc.strokeColor(COLORS.border).lineWidth(0.5).rect(plotX, plotY, plotW, plotH).stroke();

  doc.save();
  rawData.forEach((pt) => {
    const px = plotX + ((Number(pt.x) - minX) / (maxX - minX || 1)) * plotW;
    const py = plotY + plotH - ((Number(pt.y) - minY) / (maxY - minY || 1)) * plotH;
    doc.circle(px, py, 1.8).fillColor(COLORS.primary).fill();
  });
  doc.restore();

  // Multi-point X axis ticks
  const midX = minX + (maxX - minX) / 2;
  const q1X = minX + (maxX - minX) * 0.25;
  const q3X = minX + (maxX - minX) * 0.75;
  [minX, q1X, midX, q3X, maxX].forEach((tx) => {
    const px = plotX + ((tx - minX) / (maxX - minX || 1)) * plotW;
    doc.strokeColor(COLORS.border).lineWidth(0.5).moveTo(px, plotY + plotH).lineTo(px, plotY + plotH + 3).stroke();
    doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(
      formatCompactNumber(tx),
      px - 20,
      plotY + plotH + 4,
      { width: 40, align: 'center', lineBreak: false }
    );
  });

  doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted);
  doc.text(formatCompactNumber(maxY), cardX + 6, plotY - 2, { width: 35, align: 'right' });
  doc.text(formatCompactNumber(minY), cardX + 6, plotY + plotH - 6, { width: 35, align: 'right' });
  if (visual.xField) {
    doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(visual.xField, plotX + plotW - 60, plotY + plotH + 14, { width: 60, align: 'right' });
  }
  doc.text(formatCompactNumber(maxY), cardX + 6, plotY - 2, { width: 35, align: 'right' });
  doc.text(formatCompactNumber(minY), cardX + 6, plotY + plotH - 6, { width: 35, align: 'right' });

  doc.y = cardY + cardH + 10;
}

function renderTableVisual(doc, visual, result) {
  const rows = (result?.data || []).slice(0, 10);
  const cardH = Math.min(210, 48 + rows.length * 14.5);
  ensureSpace(doc, cardH + 12);

  const cardX = MARGIN;
  const cardY = doc.y;
  const cardW = CONTENT_WIDTH;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24 });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Record details and sample rows.', cardX + 12, cardY + 21, { width: cardW - 24, lineBreak: false });

  if (!rows.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No rows returned.', cardX + 12, cardY + 60, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, 5);
  const colW = (cardW - 24) / columns.length;

  let ty = cardY + 36;
  doc.rect(cardX + 12, ty, cardW - 24, 13).fill(COLORS.borderLight);
  columns.forEach((col, idx) => {
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor(COLORS.textSecondary).text(truncate(col, 16), cardX + 14 + idx * colW, ty + 2.5, { width: colW - 4 });
  });

  ty += 13;
  rows.forEach((row, rIdx) => {
    if (rIdx % 2 === 1) {
      doc.rect(cardX + 12, ty, cardW - 24, 12).fill(COLORS.background);
    }
    columns.forEach((col, idx) => {
      doc.font('Helvetica').fontSize(6).fillColor(COLORS.textSecondary).text(truncate(String(row[col] ?? ''), 18), cardX + 14 + idx * colW, ty + 2, { width: colW - 4 });
    });
    doc.strokeColor(COLORS.borderLight).lineWidth(0.5).moveTo(cardX + 12, ty + 12).lineTo(cardX + cardW - 12, ty + 12).stroke();
    ty += 12;
  });

  doc.y = cardY + cardH + 10;
}

// ---------------------------------------------------------------------------
// LEGACY / NON-ANALYTICS REPORT SECTIONS
// ---------------------------------------------------------------------------

function renderHeader(doc, header) {
  doc.rect(0, 0, PAGE_WIDTH, 88).fill(COLORS.background);
  doc.fillColor(COLORS.primary).fontSize(12).font('Helvetica-Bold').text(header.appName, MARGIN, 28);
  doc.fillColor(COLORS.text).fontSize(20).text(header.reportTitle, MARGIN, 45, { width: CONTENT_WIDTH });
  doc.fillColor(COLORS.muted).fontSize(9).font('Helvetica').text(`Generated ${formatDateTime(header.generatedAt)}`, MARGIN, 70);
  doc.strokeColor(COLORS.border).lineWidth(0.5).moveTo(0, 88).lineTo(PAGE_WIDTH, 88).stroke();
  doc.y = 104;
}

function renderProfileReport(doc, report) {
  renderKeyValueSection(doc, 'Dataset Summary', {
    Dataset: report.dataset.originalName,
    Status: report.dataset.status,
    Rows: formatNumber(report.summary.totalRows),
    Columns: formatNumber(report.summary.totalColumns),
    'File Size': report.summary.fileSizeLabel,
    Parser: `${report.dataset.parserType} ${report.dataset.parserVersion}`,
    Uploaded: formatDateTime(report.dataset.uploadedAt),
    Parsed: formatDateTime(report.dataset.parsedAt),
  });

  renderKeyValueSection(doc, 'Profile Statistics', {
    'Quality Score': `${report.summary.overallQualityScore}%`,
    Completeness: `${report.summary.completenessPercentage}%`,
    Validity: `${report.summary.validityPercentage}%`,
    'Missing Values': formatNumber(report.summary.missingValues),
    'Duplicate Rows': formatNumber(report.summary.duplicateRows),
    'Empty Rows': formatNumber(report.summary.emptyRows),
    'Inconsistent Types': formatNumber(report.summary.inconsistentTypes),
  });

  renderTable(doc, 'Column / Type Information', ['Column', 'Type', 'Nullable', 'Completeness'], report.columns.slice(0, MAX_TABLE_ROWS).map((column) => [
    column.label,
    column.inferredType,
    column.nullable ? 'Yes' : 'No',
    `${column.completenessScore}%`,
  ]));
  renderTable(doc, 'Statistical Context', ['Column', 'Confidence', 'P10', 'P50', 'P90', 'Outliers'], report.columns.slice(0, MAX_TABLE_ROWS).map((column) => [
    column.label,
    column.typeConfidence == null ? 'N/A' : `${column.typeConfidence}%`,
    column.percentiles?.p10,
    column.percentiles?.p50,
    column.percentiles?.p90,
    column.outlierCount,
  ]));
  (report.freshnessFields || []).slice(0, 5).forEach((field) => renderKeyValueSection(doc, `Freshness — ${field.fieldLabel}`, {
    Earliest: formatDateTime(field.earliestObservedAt), Latest: formatDateTime(field.latestObservedAt), 'Age (days)': field.ageDays,
  }));
  renderPreviousComparison(doc, report.previousUploadComparison);
}

function renderQualityReport(doc, report) {
  renderKeyValueSection(doc, 'Quality Overview', {
    Dataset: report.dataset.originalName,
    'Quality Score': `${report.quality.overallQualityScore}%`,
    Completeness: `${report.quality.completenessPercentage}%`,
    Validity: `${report.quality.validityPercentage}%`,
    'Missing Values': formatNumber(report.quality.missingValues),
    'Duplicate Rows': formatNumber(report.quality.duplicateRows),
    'Empty Rows': formatNumber(report.quality.emptyRows),
    'Inconsistent Types': formatNumber(report.quality.inconsistentTypes),
  });

  renderTable(doc, 'Missing-Value Summary', ['Column', 'Missing', 'Missing %'], report.missingByColumn.slice(0, MAX_TABLE_ROWS).map((row) => [
    row.columnName,
    formatNumber(row.nullCount),
    `${row.nullPercentage}%`,
  ]));

  renderTable(doc, 'Duplicate Summary', ['Column', 'Duplicates', 'Unique'], report.duplicatesByColumn.slice(0, MAX_TABLE_ROWS).map((row) => [
    row.columnName,
    formatNumber(row.duplicateCount),
    formatNumber(row.uniqueCount),
  ]));

  renderTable(doc, 'Lowest Completeness Columns', ['Column', 'Completeness', 'Missing'], report.completenessByColumn.slice(0, MAX_TABLE_ROWS).map((row) => [
    row.columnName,
    `${row.completenessScore}%`,
    formatNumber(row.nullCount),
  ]));
  renderTable(doc, 'Statistical Context', ['Column', 'Confidence', 'P10', 'P50', 'P90', 'Outliers'], (report.statisticalColumns || []).slice(0, MAX_TABLE_ROWS).map((column) => [
    column.label,
    column.typeConfidence == null ? 'N/A' : `${column.typeConfidence}%`,
    column.percentiles?.p10,
    column.percentiles?.p50,
    column.percentiles?.p90,
    column.outlierCount,
  ]));
  (report.freshnessFields || []).slice(0, 5).forEach((field) => renderKeyValueSection(doc, `Freshness — ${field.fieldLabel}`, {
    Earliest: formatDateTime(field.earliestObservedAt), Latest: formatDateTime(field.latestObservedAt), 'Age (days)': field.ageDays,
  }));
  renderPreviousComparison(doc, report.previousUploadComparison);
}

function renderPreviousComparison(doc, comparison) {
  if (!comparison?.metrics) return;
  const rows = Object.fromEntries(Object.entries(comparison.metrics).filter(([, metric]) => metric).map(([key, metric]) => [
    key,
    `${formatValue(metric.previous)} to ${formatValue(metric.current)} (${metric.absolute >= 0 ? '+' : ''}${metric.absolute}${metric.percentage == null ? '' : `, ${metric.percentage >= 0 ? '+' : ''}${metric.percentage}%`})`,
  ]));
  renderKeyValueSection(doc, `Previous Upload (v${comparison.previousUpload.version})`, rows);
}

function renderSchemaComparisonReport(doc, report) {
  renderKeyValueSection(doc, 'Compared Datasets', {
    'Left Dataset': report.leftUpload.originalName,
    'Right Dataset': report.rightUpload.originalName,
    'Left Columns': formatNumber(report.leftUpload.columnCount),
    'Right Columns': formatNumber(report.rightUpload.columnCount),
    'Left Rows': formatNumber(report.leftUpload.rowCount),
    'Right Rows': formatNumber(report.rightUpload.rowCount),
  });

  renderKeyValueSection(doc, 'Schema Changes', {
    'Added Columns': formatNumber(report.summary.addedColumns),
    'Removed Columns': formatNumber(report.summary.removedColumns),
    'Type Changes': formatNumber(report.summary.datatypeChanges),
    'Reordered Columns': formatNumber(report.summary.reorderedColumns),
    'Renamed Columns': formatNumber(report.summary.renamedColumns),
    'Confidence Changes': formatNumber(report.summary.confidenceChanges),
  });

  renderTable(doc, 'Added Columns', ['Column', 'Position', 'Type'], report.addedColumns.map((row) => [row.columnName, row.position, row.dataType]));
  renderTable(doc, 'Removed Columns', ['Column', 'Position', 'Type'], report.removedColumns.map((row) => [row.columnName, row.position, row.dataType]));
  renderTable(doc, 'Datatype Changes', ['Column', 'From', 'To'], report.datatypeChanges.map((row) => [row.columnName, row.fromType, row.toType]));
  renderTable(doc, 'Reordered Columns', ['Column', 'From', 'To'], report.reorderedColumns.map((row) => [row.columnName, row.fromPosition, row.toPosition]));
  renderTable(doc, 'Confidence Changes', ['Column', 'From %', 'To %', 'Change'], (report.confidenceChanges || []).map((row) => [row.columnName, row.fromConfidence, row.toConfidence, row.change]));
}

function renderDashboardReport(doc, report) {
  renderKeyValueSection(doc, 'Selected Dataset', {
    Dataset: report.dataset.originalName,
    Uploaded: formatDateTime(report.dataset.uploadedAt),
    'Workspace Modified': formatDateTime(report.workspaceModifiedAt),
    Sheet: report.sheetName || 'N/A',
  });
  renderKeyValueSection(doc, 'Dashboard KPIs', {
    'Total Datasets': formatNumber(report.kpis.totalDatasets),
    'Parsed Datasets': formatNumber(report.kpis.parsedDatasets),
    'Failed Uploads': formatNumber(report.kpis.failedUploads),
    'Total Rows': formatNumber(report.kpis.totalRows),
    'Total Columns': formatNumber(report.kpis.totalColumns),
    'Total Volume': report.kpis.totalVolumeLabel,
    'Average Quality': `${report.kpis.averageQualityScore}%`,
    'Average Completeness': `${report.kpis.averageCompleteness}%`,
  });

  renderTable(doc, 'Recent Dataset KPIs', ['Dataset', 'Rows', 'Columns', 'Quality'], report.recentDatasets.map((dataset) => [
    dataset.originalName,
    formatNumber(dataset.rowCount),
    formatNumber(dataset.columnCount),
    `${dataset.overallQualityScore}%`,
  ]));
}

function renderTextSection(doc, title, text) {
  ensureSpace(doc, 80);
  renderSectionTitle(doc, title);
  doc.fillColor(COLORS.text).font('Helvetica').fontSize(9).text(text, MARGIN, doc.y, { width: CONTENT_WIDTH, lineGap: 3 });
  doc.moveDown(1.2);
}

function renderKeyValueSection(doc, title, rows) {
  ensureSpace(doc, 110);
  renderSectionTitle(doc, title);

  Object.entries(rows).forEach(([label, value]) => {
    ensureSpace(doc, 22);
    const y = doc.y;
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(9).text(label, MARGIN, y, { width: 170 });
    doc.fillColor(COLORS.text).font('Helvetica').fontSize(9).text(formatValue(value), MARGIN + 180, y, { width: CONTENT_WIDTH - 180 });
    doc.moveDown(0.55);
  });

  doc.moveDown(0.7);
}

function renderTable(doc, title, columns, rows) {
  ensureSpace(doc, 95);
  renderSectionTitle(doc, title);

  if (!rows.length) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(9).text('No reportable items.', MARGIN, doc.y);
    doc.moveDown(1.2);
    return;
  }

  const columnWidth = CONTENT_WIDTH / columns.length;
  renderTableRow(doc, columns, columnWidth, true);
  rows.slice(0, MAX_TABLE_ROWS).forEach((row) => renderTableRow(doc, row, columnWidth));

  if (rows.length > MAX_TABLE_ROWS) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(`Showing first ${MAX_TABLE_ROWS} rows.`, MARGIN, doc.y + 4);
    doc.moveDown();
  }

  doc.moveDown(0.8);
}

function renderTableRow(doc, cells, columnWidth, isHeader = false) {
  ensureSpace(doc, 28);
  const y = doc.y;
  const rowHeight = 24;

  if (isHeader) {
    doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight).fill(COLORS.background);
  }

  cells.forEach((cell, index) => {
    doc.fillColor(isHeader ? COLORS.text : COLORS.muted)
      .font(isHeader ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(8)
      .text(truncate(formatValue(cell), 42), MARGIN + 4 + index * columnWidth, y + 7, { width: columnWidth - 8, lineBreak: false });
  });

  doc.strokeColor(COLORS.border).lineWidth(0.5).moveTo(MARGIN, y + rowHeight).lineTo(MARGIN + CONTENT_WIDTH, y + rowHeight).stroke();
  doc.y = y + rowHeight;
}

function renderSectionTitle(doc, title) {
  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(12).text(title, MARGIN, doc.y);
  doc.strokeColor(COLORS.primary).lineWidth(1).moveTo(MARGIN, doc.y + 4).lineTo(MARGIN + CONTENT_WIDTH, doc.y + 4).stroke();
  doc.moveDown(0.8);
}

function ensureSpace(doc, height) {
  if (doc.y + height > MAX_CONTENT_Y) {
    doc.addPage();
    doc.y = MARGIN;
  }
}

function addPageNumbers(doc) {
  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    doc.page.margins.bottom = 0;
    doc.fillColor(COLORS.muted).fontSize(7.5).font('Helvetica').text(
      `Page ${index + 1} of ${range.count}`,
      MARGIN,
      PAGE_HEIGHT - 28,
      { width: CONTENT_WIDTH, align: 'right', lineBreak: false }
    );
  }
}

function flattenObject(value, prefix = '') {
  return Object.entries(value || {}).reduce((result, [key, entry]) => {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      return { ...result, ...flattenObject(entry, prefix ? `${prefix}.${key}` : key) };
    }
    return { ...result, [prefix ? `${prefix}.${key}` : key]: Array.isArray(entry) ? `${entry.length} items` : entry };
  }, {});
}

function formatCompactNumber(value) {
  if (value == null || isNaN(value)) return '0';
  const num = Number(value);
  if (Math.abs(num) >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (Math.abs(num) >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  if (Math.abs(num) < 0.01 && num !== 0) return num.toExponential(1);
  return Number.isInteger(num) ? num.toLocaleString('en-US') : num.toFixed(2);
}

function formatDateOrText(value) {
  if (!value) return '';
  const str = String(value);
  const parsed = Date.parse(str);
  if (!isNaN(parsed) && str.length >= 8 && /[-/:]/.test(str)) {
    const d = new Date(parsed);
    return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  }
  return str;
}

function formatDateTime(value) {
  if (!value) {
    return 'N/A';
  }
  return new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-US');
}

function formatValue(value) {
  if (value === null || value === undefined || value === '') {
    return 'N/A';
  }
  return String(value);
}

function truncate(value, maxLength) {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

function sanitizeFilePart(value) {
  return String(value || 'report')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'report';
}
