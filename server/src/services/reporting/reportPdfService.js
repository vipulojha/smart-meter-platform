import { Buffer } from 'buffer';
import PDFDocument from 'pdfkit';
import { buildExportPresentation } from './exportPresentation.js';
import { formatNumberForDisplay, isFiniteNumber } from './numberFormatPolicy.js';

const COLORS = {
  primary: '#004ac6',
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
  series: ['#004ac6', '#006242', '#515f74', '#b45309', '#ba1a1a', '#2563eb', '#007d55'],
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const MAX_CONTENT_Y = PAGE_HEIGHT - 45;
const MAX_TABLE_ROWS = 25;

export function createReportPdf(reportData) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: reportData.header?.reportType === 'analytics' ? 'landscape' : 'portrait', margin: MARGIN, bufferPages: true });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      renderReport(doc, reportData);
      addPageNumbers(doc);
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}

export function getPdfFilename(reportData) {
  const reportType = sanitizeFilePart(reportData.header.reportType || 'report');
  const datasetName = sanitizeFilePart(
    reportData.report.dataset?.originalName ||
    reportData.report.leftUpload?.originalName ||
    (reportData.header.reportType === 'reconciliation' ? reportData.report.title : undefined) ||
    (reportData.header.reportType === 'multi-source' ? reportData.report.title : undefined) ||
    'dashboard-summary',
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
    case 'reconciliation':
      renderReconciliationReport(doc, reportData.report);
      break;
    case 'multi-source':
      renderMultiSourceReport(doc, reportData.report);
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
  const presentation = report.presentation || buildExportPresentation(report);
  if (!presentation || !Array.isArray(presentation.sections)) throw new Error('Analytics presentation is unavailable.');
  renderAnalyticsHeader(doc, header, report);
  renderKpiGrid(doc, presentation.kpis || []);
  if (presentation.statusNote) renderAnalyticsNote(doc, presentation.statusNote, COLORS.textSecondary);
  if (presentation.takeaway) renderAnalyticsNote(doc, `Key Operational Takeaway: ${presentation.takeaway}`, COLORS.primaryDark, true);

  const gap = 10;
  const width = doc.page.width - MARGIN * 2;
  const issues = [...(presentation.issues || [])];
  const draw = (item, layout) => {
    doc.save();
    try {
      renderVisualChart(doc, item.definition, item.result, layout);
    } catch (error) {
      issues.push({ title: item.definition.title || 'Visualization', message: `Could not render this visual: ${error.message}` });
    } finally {
      doc.restore();
    }
  };
  for (const section of presentation.sections) {
    const visuals = (section.visuals || []).filter((item) => {
      const { definition, result } = item || {};
      if (definition?.type === 'kpi') return false;
      const supported = ['line', 'area', 'bar', 'column', 'pie', 'donut', 'histogram', 'scatter', 'table'].includes(definition?.type);
      const valid = supported && !result?.error && Array.isArray(result?.data) && result.data.length > 0
        && result.data.every((point) => point && typeof point === 'object')
        && (definition.type === 'table' || result.data.every((point) => Number.isFinite(Number(point.value ?? point.y)) && (definition.type !== 'scatter' || Number.isFinite(Number(point.x)))));
      if (!valid) issues.push({ title: definition?.title || 'Visualization', message: result?.error?.message || result?.error || 'Unsupported, empty, or malformed visual data; skipped.' });
      return valid;
    });
    if (!visuals.length) continue;
    const bandHeight = sectionBandHeight(doc, section.description, section.takeaway);
    const first = visuals[0];
    const firstFull = first.definition.type === 'table' || (first.definition.id === presentation.primaryVisualId && ['line', 'area'].includes(first.definition.type));
    const firstRow = firstFull || visuals.length === 1 ? chartHeight(first.definition, first.result) : Math.max(chartHeight(first.definition, first.result), chartHeight(visuals[1].definition, visuals[1].result));
    ensureAnalyticsSpace(doc, bandHeight + firstRow + 6);
    renderSectionHeader(doc, section.title, section.description, section.takeaway, section.key);
    let pending = null;
    const flush = () => {
      if (!pending) return;
      const second = pending.second;
      const rowHeight = Math.max(chartHeight(pending.definition, pending.result), second ? chartHeight(second.definition, second.result) : 0);
      const newPage = ensureAnalyticsSpace(doc, rowHeight + 6);
      if (newPage) renderContinuation(doc, section);
      const y = doc.y;
      draw(pending, { x: MARGIN, y, width: second ? (width - gap) / 2 : width });
      if (second) draw(second, { x: MARGIN + (width + gap) / 2, y, width: (width - gap) / 2 });
      doc.y = y + rowHeight + 6;
      pending = null;
    };
    for (const item of visuals) {
      const full = item.definition.type === 'table' || (item.definition.id === presentation.primaryVisualId && ['line', 'area'].includes(item.definition.type));
      if (full) {
        flush();
        if (ensureAnalyticsSpace(doc, chartHeight(item.definition, item.result) + 6)) renderContinuation(doc, section);
        const y = doc.y;
        draw(item, { x: MARGIN, y, width });
        doc.y = y + chartHeight(item.definition, item.result) + 6;
      } else if (pending) {
        pending.second = item;
        flush();
      } else pending = item;
    }
    flush();
    doc.y += 2;
  }
  if (presentation.sourceNotes?.length) {
    const notesHeight = presentation.sourceNotes.reduce((sum, note) => sum + analyticsNoteHeight(doc, `${note.title}: ${note.text}`), 0);
    ensureAnalyticsSpace(doc, sectionBandHeight(doc) + notesHeight);
    renderSectionHeader(doc, 'Sources & definitions', '', '', 'sources');
    for (const note of presentation.sourceNotes) renderAnalyticsNote(doc, `${note.title}: ${note.text}`, COLORS.textSecondary);
  }
  if (issues.length) {
    ensureAnalyticsSpace(doc, sectionBandHeight(doc) + 20);
    renderSectionHeader(doc, 'Export issues', '', '', 'issues');
    for (const issue of issues) renderAnalyticsNote(doc, `${issue.title}: ${issue.message}`, '#b45309');
  }
}

function ensureAnalyticsSpace(doc, height) {
  if (doc.y + height > doc.page.height - 36) {
    doc.addPage();
    doc.y = MARGIN;
    return true;
  }
  return false;
}

function analyticsNoteHeight(doc, text, full = false) {
  const width = doc.page.width - MARGIN * 2;
  doc.font('Helvetica').fontSize(8.5);
  const measured = doc.heightOfString(String(text), { width: width - 20 });
  return (full ? measured : Math.min(35, measured)) + 8;
}

function renderAnalyticsNote(doc, text, color, full = false) {
  const width = doc.page.width - MARGIN * 2;
  const height = analyticsNoteHeight(doc, text, full);
  ensureAnalyticsSpace(doc, height);
  const y = doc.y;
  doc.fillColor(color).text(String(text), MARGIN + 10, y + 2, { width: width - 20, ...(!full && { height: height - 3, ellipsis: true }) });
  doc.y = y + height;
}

function renderContinuation(doc, section) {
  const width = doc.page.width - MARGIN * 2;
  const label = `${section.title} · continued`;
  const takeaway = section.takeaway ? `Key Takeaway: ${section.takeaway}` : '';
  doc.font('Helvetica-Bold').fontSize(8);
  const takeawayHeight = takeaway ? doc.heightOfString(takeaway, { width: width - 16 }) + 4 : 0;
  const y = doc.y;
  doc.fillColor(COLORS.primaryDark).text(label, MARGIN, y, { width, height: 12, ellipsis: true });
  if (takeaway) doc.fillColor(COLORS.textSecondary).text(takeaway, MARGIN + 8, y + 14, { width: width - 16 });
  doc.y = y + 18 + takeawayHeight;
}

function chartHeight(visual, result) {
  if (visual.type === 'bar') return Math.max(155, Math.min(205, 48 + Math.min(result?.data?.length || 0, 10) * 15));
  if (visual.type === 'table') return Math.min(210, 52 + Math.min(result?.data?.length || 0, 10) * 14.5);
  return 155;
}

function renderAnalyticsHeader(doc, header, report) {
  const width = doc.page.width - MARGIN * 2;
  const name = String(report.dataset?.originalName || 'Dataset');
  const sheet = String(report.sheetName || 'Default');
  doc.font('Helvetica').fontSize(8);
  const datasetHeight = Math.min(32, doc.heightOfString(`Dataset: ${name}`, { width }));
  const sheetHeight = Math.min(20, doc.heightOfString(`Sheet: ${sheet}`, { width }));
  const bannerH = 79 + datasetHeight + sheetHeight;
  doc.rect(0, 0, doc.page.width, bannerH).fill(COLORS.background);

  doc.fillColor(COLORS.primary).fontSize(8.5).font('Helvetica-Bold').text(header.appName || 'Analytics Report', MARGIN, 9, { width });
  doc.fillColor(COLORS.text).fontSize(19).font('Helvetica-Bold').text('Analytical Dashboard', MARGIN, 21);

  doc.font('Helvetica').fontSize(8).fillColor(COLORS.textSecondary)
    .text(`Dataset: ${name}`, MARGIN, 45, { width, height: datasetHeight, ellipsis: true })
    .text(`Sheet: ${sheet}`, MARGIN, 45 + datasetHeight, { width, height: sheetHeight, ellipsis: true });
  const details = [
    `Rows: ${formatNumber(report.dataset?.rowCount)}`,
    `Columns: ${formatNumber(report.dataset?.columnCount)}`,
    report.dateRange && `Period: ${report.dateRange}`,
    report.qualityScore != null && `Quality: ${report.qualityScore}%`,
  ].filter(Boolean).join('   |   ');
  doc.font('Helvetica').fontSize(8).text(details, MARGIN, 47 + datasetHeight + sheetHeight, { width, height: 13, ellipsis: true });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(`Exported ${formatDateTime(header.generatedAt)}`, MARGIN, bannerH - 13, { width });
  doc.strokeColor(COLORS.border).lineWidth(0.75).moveTo(0, bannerH).lineTo(doc.page.width, bannerH).stroke();

  doc.y = bannerH + 8;
}

function sectionBandHeight(doc, subtitle, takeaway) {
  if (!takeaway) return 22 + (subtitle ? 14 : 0) + 6;
  doc.font('Helvetica-Bold').fontSize(8);
  const takeawayHeight = doc.heightOfString(`Key Takeaway: ${takeaway}`, { width: doc.page.width - MARGIN * 2 - 24 });
  return 22 + (subtitle ? 14 : 0) + takeawayHeight + 8;
}

function renderSectionHeader(doc, title, subtitle, takeaway, key = '') {
  const y = doc.y;
  const width = doc.page.width - MARGIN * 2;
  const height = sectionBandHeight(doc, subtitle, takeaway);
  const accent = { overview: COLORS.primary, consumption: COLORS.primary, health: '#0891b2', events: '#0891b2', operations: COLORS.textSecondary, data_quality: COLORS.textSecondary }[key] || COLORS.primary;
  doc.roundedRect(MARGIN, y, width, height - 8, 4).fill(COLORS.background);
  doc.rect(MARGIN, y, 4, height - 8).fill(accent);
  doc.fillColor(accent).font('Helvetica-Bold').fontSize(11).text(title, MARGIN + 12, y + 6, { width: width - 24, height: 14, ellipsis: true });
  if (subtitle) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5).text(subtitle, MARGIN + 12, y + 22, { width: width - 24, height: 12, ellipsis: true });
  }
  if (takeaway) doc.fillColor(COLORS.textSecondary).font('Helvetica-Bold').fontSize(8).text(`Key Takeaway: ${takeaway}`, MARGIN + 12, y + (subtitle ? 36 : 22), { width: width - 24 });
  doc.y = y + height;
}

function renderKpiGrid(doc, kpis) {
  if (!kpis.length) return;
  const cardsPerRow = Math.min(4, kpis.length);
  const gap = 8;
  const cardW = (doc.page.width - MARGIN * 2 - (cardsPerRow - 1) * gap) / cardsPerRow;
  const cardH = 70;

  for (let i = 0; i < kpis.length; i += cardsPerRow) {
    ensureAnalyticsSpace(doc, cardH + 10);
    const rowCards = kpis.slice(i, i + cardsPerRow);
    const rowY = doc.y;

    rowCards.forEach((kpi, cIdx) => {
      const cx = MARGIN + cIdx * (cardW + gap);
      const accent = { success: '#059669', warning: '#d97706', error: '#dc2626', neutral: COLORS.primary }[kpi.tone] || COLORS.primary;
      const fill = { success: '#ecfdf5', warning: '#fffbeb', error: '#fef2f2', neutral: COLORS.primaryLight }[kpi.tone] || COLORS.primaryLight;
      doc.roundedRect(cx, rowY, cardW, cardH, 4).fillAndStroke(fill, COLORS.border);
      doc.rect(cx, rowY + 4, 3, cardH - 8).fill(accent);
      doc.font('Helvetica-Bold').fontSize(8).fillColor(accent).text(kpi.title || '', cx + 10, rowY + 7, { width: cardW - 20, height: 13, ellipsis: true });
      const value = typeof kpi.value === 'number' && Number.isFinite(kpi.value) ? formatKpiNumber(kpi.value) : kpi.value ?? '—';
      doc.font('Helvetica-Bold').fontSize(16).fillColor(COLORS.text).text(`${value}${kpi.unit ? ` ${kpi.unit}` : ''}`, cx + 10, rowY + 24, { width: cardW - 20, height: 23, ellipsis: true });
      doc.font('Helvetica').fontSize(7).fillColor(COLORS.textSecondary).text(kpi.description || '', cx + 10, rowY + 51, { width: cardW - 20, height: 17, ellipsis: true });
    });

    doc.y = rowY + cardH + 6;
  }
}

function renderVisualChart(doc, definition, result, layout) {
  switch (definition.type) {
    case 'line':
      renderLineAreaChart(doc, definition, result, { ...layout, isArea: false });
      break;
    case 'area':
      renderLineAreaChart(doc, definition, result, { ...layout, isArea: true });
      break;
    case 'bar':
    case 'column':
      renderColumnBarChart(doc, definition, result, layout);
      break;
    case 'pie':
    case 'donut':
      renderDonutPieChart(doc, definition, result, layout);
      break;
    case 'histogram':
      renderHistogramChart(doc, definition, result, layout);
      break;
    case 'scatter':
      renderScatterChart(doc, definition, result, layout);
      break;
    case 'table':
      renderTableVisual(doc, definition, result, layout);
      break;
    default:
      renderColumnBarChart(doc, definition, result, layout);
  }
}

function renderLineAreaChart(doc, visual, result, { isArea = true, x = MARGIN, y = doc.y, width = CONTENT_WIDTH } = {}) {
  const cardH = 155;
  const cardX = x;
  const cardY = y;
  const cardW = width;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);

  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24, height: 13, ellipsis: true });
  const desc = visual.description || 'Shows trends and values over the recorded timeframe.';
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(desc, cardX + 12, cardY + 21, { width: cardW - 24, height: 12, ellipsis: true });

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

  const values = rawData.map((d) => Number(d.value ?? d.y ?? 0)).filter(Number.isFinite);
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
    minVal = minVal >= 0 ? Math.max(0, minVal - range * 0.05) : minVal - range * 0.05;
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

  const seriesNames = [...new Set(rawData.map((d) => d.legend).filter(Boolean))];
  const groups = seriesNames.length ? seriesNames.map((name) => rawData.filter((d) => d.legend === name)) : [rawData];
  const domain = [...new Set(rawData.map((d) => String(d.x ?? d.label ?? '')))];
  const stepX = domain.length > 1 ? plotW / (domain.length - 1) : plotW / 2;
  const pts = rawData.map((d) => {
    const v = Number(d.value ?? d.y ?? 0);
    const px = domain.length === 1 ? plotX + plotW / 2 : plotX + domain.indexOf(String(d.x ?? d.label ?? '')) * stepX;
    const py = plotY + plotH - ((v - minVal) / (maxVal - minVal)) * plotH;
    return { x: px, y: py, raw: d };
  });

  groups.forEach((group, idx) => {
    const points = group.map((entry) => pts[rawData.indexOf(entry)]).filter((p) => Number.isFinite(p.y));
    if (!points.length) return;
    const color = COLORS.series[idx % COLORS.series.length];
    if (isArea && points.length > 1) {
      doc.save().fillOpacity(0.13).moveTo(points[0].x, plotY + plotH);
      points.forEach((p) => doc.lineTo(p.x, p.y));
      doc.lineTo(points[points.length - 1].x, plotY + plotH).closePath().fill(color).restore();
    }
    doc.moveTo(points[0].x, points[0].y);
    points.slice(1).forEach((p) => doc.lineTo(p.x, p.y));
    doc.strokeColor(color).lineWidth(1.75).stroke();
    if (points.length <= 30) points.forEach((p) => doc.circle(p.x, p.y, 2.2).fillAndStroke('#ffffff', color));
  });

  // X labels & tick marks
  const stride = Math.max(1, Math.ceil(domain.length / (cardW < 450 ? 4 : 7)));
  for (let i = 0; i < domain.length; i += stride) {
    const p = pts.find((point) => String(point.raw.x ?? point.raw.label ?? '') === domain[i]);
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
  if (seriesNames.length) renderSeriesLegend(doc, seriesNames, cardX + 12, cardY + cardH - 16, cardW - 24);

  const metricLabel = visual.yField ? `${visual.aggregation ? `${visual.aggregation}(${visual.yField})` : visual.yField}` : '';
  if (metricLabel) {
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor(COLORS.muted).text(metricLabel, plotX, plotY - 8);
  }
  if (visual.xField) {
    doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted).text(visual.xField, plotX + plotW - 60, plotY + plotH + 14, { width: 60, align: 'right' });
  }

  doc.y = cardY + cardH + 10;
}

function renderSeriesLegend(doc, names, x, y, width) {
  const slot = width / Math.min(4, names.length);
  names.slice(0, 4).forEach((name, i) => {
    doc.rect(x + i * slot, y + 2, 7, 7).fill(COLORS.series[i % COLORS.series.length]);
    doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.textSecondary).text(String(name), x + i * slot + 10, y, { width: slot - 12, height: 10, ellipsis: true });
  });
}

function renderColumnBarChart(doc, visual, result, { x = MARGIN, y = doc.y, width = CONTENT_WIDTH } = {}) {
  const isHorizontal = visual.type === 'bar';
  const rawData = (result?.data || []).slice(0, 10);
  const cardH = chartHeight(visual, result);
  const cardX = x;
  const cardY = y;
  const cardW = width;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24, height: 13, ellipsis: true });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Categorical breakdown and ranking.', cardX + 12, cardY + 21, { width: cardW - 24, height: 12, ellipsis: true });

  if (!rawData.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No data points returned.', cardX + 12, cardY + 60, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const values = rawData.map((d) => Number(d.value ?? d.y ?? 0));
  const minVal = Math.min(...values, 0);
  const maxVal = Math.max(...values, 0);
  const span = maxVal - minVal || 1;
  const legendNames = [...new Set(rawData.map((d) => d.legend).filter(Boolean))];
  const barColor = (item) => legendNames.length ? COLORS.series[legendNames.indexOf(item.legend) % COLORS.series.length] : COLORS.primary;

  if (isHorizontal) {
    const startY = cardY + 36;
    const barAreaW = cardW - 185;
    const zeroX = cardX + 124 + (-minVal / span) * barAreaW;
    doc.strokeColor(COLORS.border).moveTo(zeroX, startY - 2).lineTo(zeroX, startY + rawData.length * 14.5).stroke();
    rawData.forEach((item, idx) => {
      const by = startY + idx * 14.5;
      const cat = item.legend ? `${item.x ?? item.label ?? ''} (${item.legend})` : (item.x ?? item.label ?? `Item ${idx + 1}`);
      const val = Number(item.value ?? item.y ?? 0);
      const barLen = Math.max(1, Math.abs(val / span) * barAreaW);
      const bx = val < 0 ? zeroX - barLen : zeroX;

      doc.font('Helvetica').fontSize(7).fillColor(COLORS.textSecondary).text(truncate(String(cat), 22), cardX + 12, by, { width: 105, align: 'right' });
      doc.roundedRect(bx, by, barLen, 8.5, 2).fill(barColor(item));
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor(COLORS.text).text(formatCompactNumber(val), val < 0 ? bx - 36 : bx + barLen + 3, by + 0.5, { width: 35 });
    });
  } else {
    const plotX = cardX + 48;
    const plotY = cardY + 38;
    const plotW = cardW - 68;
    const plotH = 88;

    for (let i = 0; i <= 3; i++) {
      const gy = plotY + plotH - (i / 3) * plotH;
      const gval = minVal + (i / 3) * span;
      doc.strokeColor(COLORS.borderLight).lineWidth(0.5).moveTo(plotX, gy).lineTo(plotX + plotW, gy).stroke();
      doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted).text(formatCompactNumber(gval), cardX + 6, gy - 3, { width: 38, align: 'right' });
    }
    const baselineY = plotY + plotH - (-minVal / span) * plotH;
    doc.strokeColor(COLORS.border).lineWidth(0.75).moveTo(plotX, baselineY).lineTo(plotX + plotW, baselineY).stroke();

    const categoryNames = [...new Set(rawData.map((d) => String(d.x ?? d.label ?? '')))];
    const colSlot = plotW / categoryNames.length;
    const groupSize = Math.max(1, legendNames.length);
    const colW = Math.min(24, Math.max(3, colSlot * 0.7 / groupSize));
    const stride = rawData.length > 8 ? Math.ceil(rawData.length / 8) : 1;

    rawData.forEach((item) => {
      const val = Number(item.value ?? item.y ?? 0);
      const colH = Math.max(1, Math.abs(val / span) * plotH);
      const groupIndex = categoryNames.indexOf(String(item.x ?? item.label ?? ''));
      const seriesIndex = legendNames.length ? legendNames.indexOf(item.legend) : 0;
      const cx = plotX + groupIndex * colSlot + (colSlot - colW * groupSize) / 2 + seriesIndex * colW;
      const cy = val < 0 ? baselineY : baselineY - colH;

      doc.roundedRect(cx, cy, colW, colH, 2).fill(barColor(item));

      // X-axis tick
      doc.strokeColor(COLORS.border).lineWidth(0.5)
        .moveTo(cx + colW / 2, plotY + plotH)
        .lineTo(cx + colW / 2, plotY + plotH + 3)
        .stroke();

      if (seriesIndex === 0 && (groupIndex % stride === 0 || groupIndex === categoryNames.length - 1)) {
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

  if (legendNames.length) renderSeriesLegend(doc, legendNames, cardX + 12, cardY + cardH - 16, cardW - 24);

  doc.y = cardY + cardH + 10;
}

function renderDonutPieChart(doc, visual, result, { x = MARGIN, y = doc.y, width = CONTENT_WIDTH } = {}) {
  const cardH = 155;
  const cardX = x;
  const cardY = y;
  const cardW = width;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24, height: 13, ellipsis: true });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Distribution across categories.', cardX + 12, cardY + 21, { width: cardW - 24, height: 12, ellipsis: true });

  const rawData = (result?.data || []).slice(0, 8);
  if (!rawData.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No categorical distribution returned.', cardX + 12, cardY + 65, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const values = rawData.map((d) => Math.max(0, Number(d.value ?? d.y ?? 0)));
  const total = values.reduce((sum, v) => sum + v, 0) || 1;

  const cx = cardX + Math.min(90, cardW * 0.25);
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

  const legendX = cardX + Math.min(175, cardW * 0.48);
  const legendY = cardY + 40;
  rawData.forEach((item, idx) => {
    const ly = legendY + idx * 12.5;
    if (ly > cardY + cardH - 12) return;
    const color = colors[idx % colors.length];
    const cat = item.x ?? item.label ?? `Category ${idx + 1}`;
    const val = values[idx];
    const pct = ((val / total) * 100).toFixed(1);

    doc.roundedRect(legendX, ly + 2, 7, 7, 1.5).fill(color);
    const legendW = cardW - (legendX - cardX) - 16;
    doc.font('Helvetica-Bold').fontSize(7).fillColor(COLORS.textSecondary).text(String(cat), legendX + 12, ly, { width: legendW * 0.55 - 12, height: 10, ellipsis: true });
    doc.font('Helvetica').fontSize(7).fillColor(COLORS.muted).text(`${formatNumber(val)} (${pct}%)`, legendX + legendW * 0.55, ly, { width: legendW * 0.45, align: 'right', height: 10, ellipsis: true });
  });

  doc.y = cardY + cardH + 10;
}

function renderHistogramChart(doc, visual, result, { x = MARGIN, y = doc.y, width = CONTENT_WIDTH } = {}) {
  const rawData = (result?.data || []).slice(0, 15);
  const cardH = 155;
  const cardX = x;
  const cardY = y;
  const cardW = width;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24, height: 13, ellipsis: true });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Frequency distribution across value bins.', cardX + 12, cardY + 21, { width: cardW - 24, height: 12, ellipsis: true });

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

function renderScatterChart(doc, visual, result, { x = MARGIN, y = doc.y, width = CONTENT_WIDTH } = {}) {
  const cardH = 155;
  const cardX = x;
  const cardY = y;
  const cardW = width;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24, height: 13, ellipsis: true });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Correlation between variables.', cardX + 12, cardY + 21, { width: cardW - 24, height: 12, ellipsis: true });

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
  doc.y = cardY + cardH + 10;
}

function renderTableVisual(doc, visual, result, { x = MARGIN, y = doc.y, width = CONTENT_WIDTH } = {}) {
  const rows = (result?.data || []).slice(0, 10);
  const cardH = chartHeight(visual, result);
  const cardX = x;
  const cardY = y;
  const cardW = width;

  doc.roundedRect(cardX, cardY, cardW, cardH, 4).fillAndStroke(COLORS.cardBg, COLORS.border);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text).text(visual.title, cardX + 12, cardY + 9, { width: cardW - 24, height: 13, ellipsis: true });
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(visual.description || 'Record details and sample rows.', cardX + 12, cardY + 21, { width: cardW - 24, height: 12, ellipsis: true });

  if (!rows.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text('No rows returned.', cardX + 12, cardY + 60, { align: 'center', width: cardW - 24 });
    doc.y = cardY + cardH + 10;
    return;
  }

  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, 5);
  if (!columns.length) { doc.y = cardY + cardH + 10; return; }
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
    'Total Datasets': formatCount(report.kpis.totalDatasets),
    'Stored Successfully': formatCount(report.kpis.storedDatasets),
    'Datasets Profiled': formatCount(report.kpis.parsedDatasets),
    'Datasets Not Profiled': formatCount(report.kpis.datasetsNotProfiled),
    'Failed Uploads': formatCount(report.kpis.failedUploads),
    'Total Rows': formatCount(report.kpis.totalRows),
    'Total Columns': formatCount(report.kpis.totalColumns),
    'Total Volume': report.kpis.totalVolumeLabel || 'N/A',
    'Average Quality': formatPercent(report.kpis.averageQualityScore),
    'Average Completeness': formatPercent(report.kpis.averageCompleteness),
  });

  renderKeyValueSection(doc, 'Dashboard Populations', {
    'Dataset counts and volume': report.population?.scope?.label || 'N/A',
    'Rows, columns and quality': report.population?.window?.label || 'N/A',
    'Datasets in the window': formatCount(report.population?.window?.size),
    'Could not be included': formatCount(report.population?.window?.notProfiled),
  });

  if (report.warnings?.length) {
    renderKeyValueSection(doc, 'Warnings', Object.fromEntries(
      report.warnings.map((warning, index) => [`${index + 1}. ${warning.code}`, warning.message]),
    ));
  }

  renderTable(doc, 'Recent Dataset KPIs', ['Dataset', 'Status', 'Rows', 'Columns', 'Quality'], (report.recentDatasets || []).map((dataset) => [
    dataset.originalName,
    dataset.statusReason ? `${dataset.status} (${dataset.statusReason})` : dataset.status,
    formatCount(dataset.rowCount),
    formatCount(dataset.columnCount),
    formatPercent(dataset.overallQualityScore),
  ]));
}

function renderReconciliationReport(doc, report) {
  const matching = report.matching || {};
  const selected = new Set(report.selectedSections || []);
  const period = report.sources?.telemetry?.selectedPeriod;

  renderKeyValueSection(doc, 'Report overview', {
    'Report title': report.title,
    'Overall status': report.status,
    'Observation period': period ? `${period.from || '…'} → ${period.to || '…'}` : 'All dates',
    'Generated at': formatDateTime(report.generatedAt),
    'Sections included': (report.selectedSections || [])
      .map((id) => RECONCILIATION_PDF_SECTION_LABELS[id] || id)
      .join(', '),
  });

  renderTextSection(
    doc,
    'Selected sources',
    Object.entries(report.sources || {})
      .filter(([, source]) => source)
      .map(([role, source]) => `• ${role}: ${source.originalName} › ${source.worksheet}`)
      .join('\n'),
  );

  if (selected.has('execSummary')) {
    renderTextSection(
      doc,
      'Executive summary',
      [
        `Unique installed meters: ${formatNumber(matching.uniqueInstalledMeters)}.`,
        `Unique telemetry-observed meters: ${formatNumber(matching.uniqueTelemetryMeters)} in the selected period.`,
        `Matched installed meters: ${formatNumber(matching.matchedInstalledMeters)}${
          matching.matchPercentage != null ? ` (${matching.matchPercentage}% of installed meters)` : ''
        }.`,
        `Installed, not observed: ${formatNumber(matching.installedNotObserved)}.`,
        `Telemetry-only meters: ${formatNumber(matching.telemetryOnlyMeters)}.`,
        `Match quality: ${matching.matchQuality || 'unavailable'}; identity mapping ${
          matching.identityConfirmed ? 'confirmed by the user' : 'not confirmed — counts are informational'
        }.`,
        report.completenessNote || '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  if (selected.has('reconciliation')) {
    renderTable(doc, 'Installed vs. telemetry reconciliation', ['Metric', 'Value'], [
      ['Unique installed meters', formatNumber(matching.uniqueInstalledMeters)],
      ['Unique telemetry-observed meters', formatNumber(matching.uniqueTelemetryMeters)],
      ['Matched installed meters', formatNumber(matching.matchedInstalledMeters)],
      ['Installed, not observed', formatNumber(matching.installedNotObserved)],
      ['Telemetry-only meters', formatNumber(matching.telemetryOnlyMeters)],
      ['Match rate', matching.matchPercentage == null ? '—' : `${matching.matchPercentage}%`],
      ['Match rate denominator', matching.matchPercentageDenominator || 'unique_installed_meters'],
      ['Match quality', matching.matchQuality || '—'],
      ['Mapping status', matching.status || '—'],
      ['Identity confirmed by user', matching.identityConfirmed ? 'yes' : 'no'],
    ]);
  }

  if (selected.has('hesSummary')) {
    const hes = report.sources?.hes?.summary || null;
    if (!hes) {
      renderTextSection(doc, 'HES communication summary', 'HES source unavailable.');
    } else {
      renderKeyValueSection(doc, 'HES communication summary', {
        Level: hes.level === 'meter_level' ? 'Meter level (per-meter status)' : 'Fleet aggregate (daily totals)',
        'Latest reporting date': hes.latestDate || '—',
        'Installed (HES)': formatNumber(hes.counts?.installed),
        Communicating: formatNumber(hes.counts?.communicating),
        'Non-communicating': formatNumber(hes.counts?.nonCommunicating),
      });
      if (hes.level !== 'meter_level') {
        renderTextSection(
          doc,
          'HES scope note',
          'Fleet aggregates describe the whole site on the latest date; they are never assigned to individual meters.',
        );
      }
    }
  }

  if (selected.has('unobservedMeters')) {
    const ids = report.unobservedMeterIds || [];
    renderTable(
      doc,
      `Meters not observed in the selected period (${formatNumber(ids.length)} total)`,
      ['Meter ID'],
      ids.map((meterId) => [meterId]),
    );
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
      .text('This PDF previews the first rows only; the XLSX and CSV exports contain the complete unobserved-meter list.', MARGIN, doc.y, { width: CONTENT_WIDTH });
    doc.moveDown(0.8);
  }

  if (selected.has('exceptionDetails')) {
    const rows = report.exceptions || [];
    renderTable(
      doc,
      `Meter-level exception details (${formatNumber(rows.length)} total)`,
      ['Meter ID', 'Classification', 'Installed', 'First seen', 'Last seen'],
      rows.map((row) => [
        row.meterId,
        row.classification === 'installed_not_observed' ? 'Installed, not observed' : 'Telemetry only',
        row.installedOn || '—',
        row.telemetryFirstSeen ? formatDateTime(row.telemetryFirstSeen) : '—',
        row.telemetryLastSeen ? formatDateTime(row.telemetryLastSeen) : '—',
      ]),
    );
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
      .text('This PDF previews the first rows only; the XLSX and CSV exports contain the complete exception table.', MARGIN, doc.y, { width: CONTENT_WIDTH });
    doc.moveDown(0.8);
  }

  if (selected.has('registrationAppendix')) {
    const registration = report.sources?.registration?.summary || null;
    if (!registration) {
      renderTextSection(doc, 'Registration records appendix', 'Registration source unavailable.');
    } else {
      renderKeyValueSection(doc, 'Registration records appendix', {
        'Distinct meter numbers': formatNumber(registration.distinctMeterNumbers),
        'Valid ID records': formatNumber(registration.validIdRecords),
        Note: 'Registration is supplementary and unlinked; it does not change installed-fleet, HES or telemetry totals.',
      });
    }
  }

  const warnings = report.warnings || [];
  if (warnings.length) {
    renderTextSection(
      doc,
      'Warnings and limitations',
      warnings.map((warning) => `• ${warning.message}`).join('\n'),
    );
  }
}

const RECONCILIATION_PDF_SECTION_LABELS = {
  execSummary: 'Executive summary',
  reconciliation: 'Installed vs. telemetry reconciliation',
  hesSummary: 'HES communication summary',
  unobservedMeters: 'Meters not observed in the selected period',
  exceptionDetails: 'Meter-level exception details',
  registrationAppendix: 'Registration records appendix',
};

function renderMultiSourceReport(doc, report) {
  const selected = new Set(report.selectedSections || []);
  const sources = Object.entries(report.sources || {})
    .filter(([key]) => selected.has(key))
    .map(([, source]) => source);

  renderKeyValueSection(doc, 'Report overview', {
    'Report title': report.title,
    'Overall status': report.status,
    'Sources included': sources.length,
    'Generated at': formatDateTime(report.generatedAt),
    'Sections included': (report.selectedSections || []).join(', '),
  });

  renderTextSection(
    doc,
    'Selected sources',
    sources.map((source, index) => `• Source ${index + 1}: ${source.originalName} › ${source.worksheet}`).join('\n') || 'No sources selected.',
  );

  sources.forEach((source, index) => {
    renderKeyValueSection(doc, `Source ${index + 1}: ${source.originalName}`, {
      Worksheet: source.worksheet,
      'Reported records': source.reportedRecords,
      'Scanned records': source.scannedRecords,
      'Blank records': source.blankRecords,
      'Unresolvable dates': source.invalidDateRecords,
      'Date range': source.appliedDateRange
        ? `${source.appliedDateRange.from || '…'} → ${source.appliedDateRange.to || '…'}`
        : source.dateRange
          ? `${source.dateRange.from} → ${source.dateRange.to}`
          : 'All dates',
    });

    const columns = source.columns || [];
    renderTable(
      doc,
      `Source ${index + 1} columns (${columns.length} total)`,
      ['Column', 'Inferred type'],
      columns.slice(0, 25).map((column) => [column.label || column.key, column.inferredType || '']),
    );
    if (columns.length > 25) {
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
        .text('This PDF previews the first columns only; the XLSX and CSV exports contain the complete column list.', MARGIN, doc.y, { width: CONTENT_WIDTH });
      doc.moveDown(0.8);
    }
  });

  const warnings = report.warnings || [];
  if (warnings.length) {
    renderTextSection(
      doc,
      'Warnings and limitations',
      warnings.map((warning) => `• ${warning.message}`).join('\n'),
    );
  }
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
      doc.page.height - 28,
      { width: doc.page.width - MARGIN * 2, align: 'right', lineBreak: false }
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

function formatKpiNumber(value) {
  // One shared precision policy, so a figure reads the same in the PDF, the
  // workbook and the CSV, and a non-zero measurement is never shown as zero.
  if (!isFiniteNumber(value)) return String(value ?? '');
  return formatNumberForDisplay(value);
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

/** A count that may be unavailable. An unavailable count is never shown as zero. */
function formatCount(value) {
  return value === null || value === undefined ? 'N/A' : formatNumber(value);
}

/** A percentage that may be unavailable. */
function formatPercent(value) {
  return value === null || value === undefined ? 'N/A' : `${value}%`;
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
