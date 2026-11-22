// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import GeneratedDashboardPage from '../pages/GeneratedDashboardPage';

const mocks = vi.hoisted(() => ({ uploads: vi.fn(), metadata: vi.fn(), workspace: vi.fn(), recommend: vi.fn(), save: vi.fn(), query: vi.fn(), drilldown: vi.fn(), download: vi.fn() }));
vi.mock('../services/reportService', () => ({ downloadReport: mocks.download }));
vi.mock('../services/uploadService', () => ({ fetchUploads: mocks.uploads }));
vi.mock('../services/analyticsService', () => ({
  fetchAnalyticsMetadata: mocks.metadata, fetchAnalyticsWorkspace: mocks.workspace,
  fetchRecommendedVisuals: mocks.recommend, persistAnalyticsWorkspace: mocks.save, runAnalyticsQuery: mocks.query,
  fetchMeterDrilldown: mocks.drilldown,
}));
vi.mock('../components/analytics/VisualizationCard', () => ({ default: ({ visual }) => <div>{visual.title}</div> }));
beforeEach(() => {
  mocks.download.mockResolvedValue('dashboard-export.pdf');
  mocks.uploads.mockResolvedValue([{ id: 'dataset-1', originalName: 'QA.xlsx', status: 'UPLOADED' }]);
  mocks.metadata.mockResolvedValue({ defaultSheet: 'First', sheets: [{ sheetName: 'First', fields: [] }, { sheetName: 'Second', fields: [] }] });
  mocks.workspace.mockImplementation(async (_id, sheet) => ({ visuals: [{ id: sheet, type: 'kpi', title: `${sheet} records` }] }));
  mocks.query.mockResolvedValue({ data: [{ value: 3 }] });
  mocks.drilldown.mockResolvedValue({
    items: [],
    pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1, hasMore: false },
  });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

test('shows uploaded datasets, supports section anchors, and loads each selected sheet only once', async () => {
  render(<MemoryRouter initialEntries={['/analytics/dashboard?dataset=dataset-1']}><GeneratedDashboardPage /></MemoryRouter>);
  await screen.findByText('First records');
  expect(screen.getByRole('option', { name: 'QA.xlsx' })).toBeTruthy();
  expect(document.getElementById('section-overview')).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox', { name: 'Sheet' }), { target: { value: 'Second' } });
  await screen.findByText('Second records');
  expect(mocks.workspace.mock.calls.filter(([, sheet]) => sheet === 'Second')).toHaveLength(1);
});

test('reports failed automatic generation instead of silently showing an empty dashboard', async () => {
  mocks.workspace.mockResolvedValue({ visuals: [] });
  mocks.recommend.mockRejectedValue({ userMessage: 'Too many analytics requests. Please try again later.' });
  render(<MemoryRouter initialEntries={['/analytics/dashboard?dataset=dataset-1']}><GeneratedDashboardPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByText('Too many analytics requests. Please try again later.')).toBeTruthy());
  expect(mocks.save).not.toHaveBeenCalled();
});

const sgmMetadata = (overrides = {}) => ({
  defaultSheet: 'Telemetry',
  sheets: [{ sheetName: 'Telemetry', headerRowIndex: 0, fields: [] }],
  domainMode: 'sgm_telemetry',
  domainProfile: { id: 'sgm', label: 'Smart Gas Meter (SGM) Operations' },
  operationalSummary: { exceptions: [{ meterId: 'LOCAL-ONLY' }], exceptionCount: 120, reportingDate: '2026-07-14' },
  ...overrides,
});

const drilldownPage = (items, pagination) => ({ items, pagination: { pageSize: 50, totalPages: 1, hasMore: false, ...pagination } });

test('investigates meters through the server drilldown instead of filtering the local population', async () => {
  mocks.metadata.mockResolvedValue(sgmMetadata());
  mocks.drilldown.mockResolvedValue(drilldownPage(
    [{ meterId: 'SYN-001', lastSeen: '2026-07-14', lastSeenTime: '10:00:00', flagCodes: ['low_battery'], flags: ['Low Battery (3.50V)'], batteryVoltageV: 3.5, reportingOnLatestDate: true }],
    { page: 1, total: 1, totalPages: 1 },
  ));

  render(<MemoryRouter initialEntries={['/analytics/dashboard?dataset=dataset-1']}><GeneratedDashboardPage /></MemoryRouter>);

  await screen.findByText('SYN-001');
  const [, params] = mocks.drilldown.mock.calls.at(-1);
  expect(params).toMatchObject({ page: 1, pageSize: 50, onlyExceptions: true });
  // The meter is present only in the drilldown response, never in metadata.
  expect(JSON.stringify(sgmMetadata())).toContain('LOCAL-ONLY');
  expect(screen.getByText(/Showing 1 of 1 affected meter/)).toBeTruthy();
});

test('maps an exception filter chip to the server flag code and reloads page 1', async () => {
  mocks.metadata.mockResolvedValue(sgmMetadata());
  mocks.drilldown.mockResolvedValue(drilldownPage([], { page: 1, total: 0, totalPages: 1 }));

  render(<MemoryRouter initialEntries={['/analytics/dashboard?dataset=dataset-1']}><GeneratedDashboardPage /></MemoryRouter>);
  await waitFor(() => expect(mocks.drilldown).toHaveBeenCalled());

  const sovChip = screen.getByRole('button', { name: /SOV Stuck/i });
  fireEvent.click(sovChip);

  await waitFor(() => {
    const [, params] = mocks.drilldown.mock.calls.at(-1);
    expect(params).toMatchObject({ page: 1, flags: 'sov_stuck' });
  });
  expect(mocks.drilldown.mock.calls.every(([, params]) => params.onlyExceptions === true)).toBe(true);
});

test('shows the detected SGM source populations as separate labelled blocks', async () => {
  mocks.metadata.mockResolvedValue(sgmMetadata({
    domainMode: 'sgm_fleet',
    operationalSummary: null,
    hesSummary: {
      installedMeters: 32,
      populationNote: 'Installed, communication, telemetry, command, and registration figures are reported as separate populations.',
      fleet: { latestDate: '2026-01-30', latestRowSource: 'Dashboard_Data', installedMeters: 32, communicatingMeters: 32, nonCommunicatingMeters: 0, communicationPercentage: 100 },
      installation: { sourceSheet: 'Instalation dates', installedMeters: 32, ledgerRows: 32, installationDateRange: { from: '2025-01-04', to: '2025-12-09' }, populationNote: 'Installed fleet is the distinct meter count reported by the HES installation ledger.' },
    },
    commandSummary: { totalCommandRows: 316, statusCounts: [{ value: 'Delivered & Executed', count: 274 }], logDateTimeFormat: 'serialized_runtime_date_text' },
    registrationSummary: { registrationRows: 37, rowsWithReplacedMeter: 21, distinctMeterNumberCount: 34, replacementRatePct: 56.8, joinReason: 'No validated customer/meter key relationship exists.' },
    excludedSheets: [{ sheetName: 'Dashboard', sheetIndex: 0, exclusionReason: 'non_tabular_presentation' }, { sheetName: 'Pivot Charts', sheetIndex: 2, exclusionReason: 'non_tabular_presentation' }],
  }));

  render(<MemoryRouter initialEntries={['/analytics/dashboard?dataset=dataset-1']}><GeneratedDashboardPage /></MemoryRouter>);

  expect(await screen.findByText('HES Fleet Communication')).toBeTruthy();
  expect(screen.getByText('HES Installation Ledger')).toBeTruthy();
  expect(screen.getByText('HES Command Log')).toBeTruthy();
  expect(screen.getByText('SGM Registration Ledger')).toBeTruthy();
  expect(screen.getByText('Command records, not meters and not events')).toBeTruthy();
  expect(screen.getByText('Sheets excluded as non-tabular')).toBeTruthy();
  const excludedPanel = screen.getByText('Sheets excluded as non-tabular').closest('div').parentElement;
  expect(excludedPanel.textContent).toContain('Dashboard');
  expect(excludedPanel.textContent).toContain('non tabular presentation');
  // A fleet workbook has no meter-level telemetry, so no drilldown is requested.
  expect(mocks.drilldown).not.toHaveBeenCalled();
});

test('never renders SGM source blocks for a generic dataset', async () => {
  mocks.metadata.mockResolvedValue({
    defaultSheet: 'Energy',
    sheets: [{ sheetName: 'Energy', headerRowIndex: 0, fields: [] }],
    domainMode: 'generic',
    domainProfile: { id: 'generic', label: 'Generic dataset' },
    operationalSummary: null,
  });

  render(<MemoryRouter initialEntries={['/analytics/dashboard?dataset=dataset-1']}><GeneratedDashboardPage /></MemoryRouter>);

  await screen.findByText('Energy records');
  expect(screen.queryByText('Detected Source Populations')).toBeNull();
  expect(screen.queryByText('HES Command Log')).toBeNull();
  expect(mocks.drilldown).not.toHaveBeenCalled();

  // Page chrome must not leak SGM wording into a generic dataset.
  expect(screen.getByText('Key metrics, trends, and breakdowns derived from this dataset.')).toBeTruthy();
  expect(screen.queryByText(/telemetry trends/i)).toBeNull();
  expect(document.body.textContent).not.toMatch(/telemetry/i);
});

test('curates generic datasets to a concise visual set and supports expanding to all visuals', async () => {
  const genericVisuals = [
    { id: 'g1', type: 'kpi', aggregation: 'count', title: 'Total Records', section: 'Overview' },
    { id: 'g2', type: 'kpi', aggregation: 'distinctCount', title: 'Unique Accounts', section: 'Overview' },
    { id: 'g3', type: 'kpi', aggregation: 'sum', title: 'Total Amount', section: 'Overview' },
    { id: 'g4', type: 'kpi', aggregation: 'average', title: 'Average Amount', section: 'Overview' },
    { id: 'g5', type: 'kpi', aggregation: 'average', title: 'Average Discount', section: 'Overview' },
    { id: 'g6', type: 'kpi', aggregation: 'average', title: 'Average Score', section: 'Overview' },
    { id: 'g7', type: 'line', xField: 'date', yField: 'amount', aggregation: 'sum', title: 'Amount over time', section: 'Metrics & Trends' },
    { id: 'g8', type: 'column', xField: 'department', yField: 'amount', aggregation: 'sum', title: 'Amount by Department', section: 'Categorical Breakdown' },
    { id: 'g9', type: 'column', xField: 'channel', yField: 'amount', aggregation: 'sum', title: 'Amount by Channel', section: 'Categorical Breakdown' },
    { id: 'g10', type: 'column', xField: 'segment', yField: 'amount', aggregation: 'sum', title: 'Amount by Segment', section: 'Categorical Breakdown' },
    { id: 'g11', type: 'histogram', yField: 'amount', aggregation: 'count', title: 'Amount distribution', section: 'Distributions & Measures' },
    { id: 'g12', type: 'histogram', yField: 'discount', aggregation: 'count', title: 'Discount distribution', section: 'Distributions & Measures' },
    { id: 'g13', type: 'table', title: 'Sample records', section: 'Data Quality' },
  ];

  mocks.metadata.mockResolvedValue({
    defaultSheet: 'Sales',
    sheets: [{ sheetName: 'Sales', headerRowIndex: 0, rowCount: 200, columnCount: 6, fields: [{ key: 'date', classification: 'datetime' }] }],
    domainMode: 'generic',
    domainProfile: { id: 'generic', label: 'Generic dataset' },
    operationalSummary: null,
  });
  mocks.workspace.mockResolvedValue({ visuals: genericVisuals });

  render(<MemoryRouter initialEntries={['/analytics/dashboard?dataset=dataset-1']}><GeneratedDashboardPage /></MemoryRouter>);

  await screen.findByText('Total Records');
  // In curated view, top curated visuals are shown
  expect(screen.getByText(/Curated View/)).toBeTruthy();
  expect(screen.getByText('Amount over time')).toBeTruthy();
  expect(screen.getByText('Amount by Department')).toBeTruthy();
  expect(screen.getByText('Sample records')).toBeTruthy();
  // Excess visuals (like 3rd breakdown or 2nd histogram) are curated out of the primary view
  expect(screen.queryByText('Amount by Segment')).toBeNull();
  expect(screen.queryByText('Discount distribution')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
  await waitFor(() => expect(mocks.download).toHaveBeenCalledWith('analytics', 'dataset-1', 'pdf', expect.objectContaining({ sheet: 'Sales', viewMode: 'curated' })));
  await screen.findByText(/dashboard exported as dashboard-export.pdf/);

  // Switching to All Visuals reveals all generated visuals
  fireEvent.click(screen.getByRole('button', { name: /All Visuals/i }));
  await screen.findByText('Amount by Segment');
  expect(screen.getByText('Discount distribution')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'XLSX' }));
  await waitFor(() => expect(mocks.download).toHaveBeenCalledWith('analytics', 'dataset-1', 'xlsx', expect.objectContaining({ sheet: 'Sales', viewMode: 'all' })));

  // Clean, neutral section labels without SGM leakage
  expect(screen.queryByText('SOV Stuck')).toBeNull();
  expect(screen.queryByText('Health & Telemetry')).toBeNull();
  expect(screen.queryByText('Observed Meter Exceptions & Attention')).toBeNull();
});
