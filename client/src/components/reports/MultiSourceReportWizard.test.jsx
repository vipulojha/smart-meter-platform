// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import MultiSourceReportWizard from './MultiSourceReportWizard';

const mocks = vi.hoisted(() => ({
  fetchUploads: vi.fn(),
  uploadFile: vi.fn(),
  fetchAnalyticsMetadata: vi.fn(),
  prepareMultiSourceReport: vi.fn(),
  generateMultiSourceReport: vi.fn(),
  downloadMultiSourceReport: vi.fn(),
}));

vi.mock('../../services/uploadService', () => ({
  fetchUploads: mocks.fetchUploads,
  uploadFile: mocks.uploadFile,
}));

vi.mock('../../services/analyticsService', () => ({
  fetchAnalyticsMetadata: mocks.fetchAnalyticsMetadata,
}));

vi.mock('../../services/reportService', () => ({
  prepareMultiSourceReport: mocks.prepareMultiSourceReport,
  generateMultiSourceReport: mocks.generateMultiSourceReport,
  downloadMultiSourceReport: mocks.downloadMultiSourceReport,
}));

const UPLOADS = [
  { id: 'upload-a', originalName: 'alpha.csv', version: 1 },
  { id: 'upload-b', originalName: 'beta.csv', version: 2 },
];

const metadataFor = (sheets) => ({ sheets, defaultSheet: sheets[0]?.sheetName || null });

const alphaMetadata = () => metadataFor([
  {
    sheetName: 'S1',
    rowCount: 3,
    fields: [
      { key: 'id', label: 'ID', inferredType: 'text' },
      { key: 'value', label: 'Value', inferredType: 'number' },
    ],
  },
]);

const betaMetadata = () => metadataFor([
  {
    sheetName: 'S1',
    rowCount: 2,
    fields: [
      { key: 'id', label: 'ID', inferredType: 'text' },
      { key: 'amount', label: 'Amount', inferredType: 'number' },
    ],
  },
  {
    sheetName: 'S2',
    rowCount: 4,
    fields: [{ key: 'id', label: 'ID', inferredType: 'text' }],
  },
]);

const sourceSummary = (overrides = {}) => ({
  key: 'source-1',
  datasetId: 'upload-a',
  worksheet: 'S1',
  originalName: 'alpha.csv',
  reportedRecords: 3,
  scannedRecords: 3,
  blankRecords: 0,
  invalidDateRecords: 0,
  columns: [
    { key: 'id', label: 'ID', inferredType: 'text' },
    { key: 'value', label: 'Value', inferredType: 'number' },
  ],
  dateRange: { from: '2026-01-01', to: '2026-01-03' },
  warnings: [],
  blockers: [],
  ...overrides,
});

const preparationResponse = (sources) => ({
  status: 'ready',
  generatedAt: '2026-10-15T00:00:00.000Z',
  sourceCount: sources.length,
  sources,
  sections: Object.fromEntries([
    ['overview', { status: 'ready', label: 'Report scope' }],
    ...sources.map((entry) => [entry.key, { status: 'ready', label: entry.originalName }]),
  ]),
  blockers: [],
  warnings: [],
});

const previewResponse = (sources) => ({
  header: { appName: 'Smart Meter Platform', reportType: 'multi-source', reportTitle: 'T', generatedAt: '2026-10-15T00:00:00.000Z' },
  report: {
    title: 'T',
    status: 'ready',
    generatedAt: '2026-10-15T00:00:00.000Z',
    selectedSections: ['overview', ...sources.map((entry) => entry.key)],
    sections: {},
    sources: Object.fromEntries(sources.map((entry) => [entry.key, entry])),
    warnings: [],
    completenessNote: 'Each dataset was checked separately and has its own summary. The report does not combine the datasets into one group.',
  },
});

function renderWizard(props = {}) {
  return render(<MemoryRouter><MultiSourceReportWizard open onClose={() => {}} onHistoryUpdated={() => {}} {...props} /></MemoryRouter>);
}

async function chooseSource(user, sourceNumber, datasetLabel, worksheetLabel) {
  const datasetSelect = await screen.findByLabelText(new RegExp(`Source ${sourceNumber} dataset`, 'i'));
  const datasetOption = Array.from(datasetSelect.options).find((option) => option.text.includes(datasetLabel));
  await user.selectOptions(datasetSelect, datasetOption.value);
  const worksheetSelect = await screen.findByLabelText(new RegExp(`Source ${sourceNumber} sheet`, 'i'));
  await waitFor(() => expect(worksheetSelect.disabled).toBe(false));
  const worksheetOption = Array.from(worksheetSelect.options).find((option) => option.text.includes(worksheetLabel));
  await user.selectOptions(worksheetSelect, worksheetOption.value);
}

async function goToExport(user) {
  await user.click(screen.getByRole('button', { name: 'Run preview' }));
  await screen.findByText('Each dataset was checked separately and has its own summary. The report does not combine the datasets into one group.');
  await user.click(screen.getByRole('button', { name: 'Continue to export' }));
}

beforeEach(() => {
  mocks.fetchUploads.mockResolvedValue(UPLOADS);
  mocks.fetchAnalyticsMetadata.mockImplementation(async (uploadId) => (
    uploadId === 'upload-a' ? alphaMetadata() : betaMetadata()
  ));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MultiSourceReportWizard', () => {
  test('opens with two empty source slots and a disabled review action', async () => {
    renderWizard();
    await screen.findByText('Source 1 dataset');
    expect(screen.getByText('Source 2 dataset')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review sources' })).toBeDisabled();
  });

  test('uploads two files and selects them in the reporting session', async () => {
    const user = userEvent.setup();
    const created = [];
    mocks.uploadFile.mockImplementation(async (file) => {
      const uploaded = { id: `upload-new-${created.length + 1}`, originalName: file.name, version: 1 };
      created.push(uploaded);
      return { data: uploaded };
    });
    mocks.fetchUploads.mockImplementation(async () => [...UPLOADS, ...created]);
    mocks.fetchAnalyticsMetadata.mockResolvedValue(metadataFor([
      {
        sheetName: 'S1',
        rowCount: 1,
        fields: [{ key: 'id', label: 'ID', inferredType: 'text' }],
      },
    ]));
    const summaries = [
      sourceSummary({ key: 'source-1', datasetId: 'upload-new-1', originalName: 'client-a.csv', reportedRecords: 1 }),
      sourceSummary({ key: 'source-2', datasetId: 'upload-new-2', originalName: 'client-b.xlsx', reportedRecords: 1 }),
    ];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    renderWizard();

    const fileInputs = await screen.findAllByLabelText('Upload CSV/XLSX');
    await user.upload(fileInputs[0], new globalThis.File(['id\n1\n'], 'client-a.csv', { type: 'text/csv' }));
    await user.upload(fileInputs[1], new globalThis.File(['id\n2\n'], 'client-b.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));

    await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Review sources' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    await waitFor(() => expect(mocks.prepareMultiSourceReport).toHaveBeenCalledWith({
      sources: [
        { datasetId: 'upload-new-1', worksheet: 'S1' },
        { datasetId: 'upload-new-2', worksheet: 'S1' },
      ],
    }));
  });

  test('prepares two different uploads and shows separate summaries', async () => {
    const user = userEvent.setup();
    const summaries = [sourceSummary(), sourceSummary({ key: 'source-2', datasetId: 'upload-b', worksheet: 'S1', originalName: 'beta.csv', reportedRecords: 2 })];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    renderWizard();

    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));

    await waitFor(() => expect(mocks.prepareMultiSourceReport).toHaveBeenCalledWith({
      sources: [
        { datasetId: 'upload-a', worksheet: 'S1' },
        { datasetId: 'upload-b', worksheet: 'S1' },
      ],
    }));
    expect(await screen.findByText(/alpha\.csv › S1/)).toBeInTheDocument();
    expect(screen.getByText(/beta\.csv › S1/)).toBeInTheDocument();
    expect(screen.getByText('Detected relationship')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Combine datasets' })).toHaveAttribute('href', '/upload/combine');
    expect(screen.getByText(/3 rows/)).toBeInTheDocument();
  });

  test('supports two worksheets from one workbook', async () => {
    const user = userEvent.setup();
    const summaries = [
      sourceSummary({ key: 'source-1', datasetId: 'upload-b', worksheet: 'S1', originalName: 'beta.csv', reportedRecords: 2 }),
      sourceSummary({ key: 'source-2', datasetId: 'upload-b', worksheet: 'S2', originalName: 'beta.csv', reportedRecords: 4 }),
    ];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    renderWizard();

    await chooseSource(user, 1, 'beta.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S2');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));

    await waitFor(() => expect(mocks.prepareMultiSourceReport).toHaveBeenCalledWith({
      sources: [
        { datasetId: 'upload-b', worksheet: 'S1' },
        { datasetId: 'upload-b', worksheet: 'S2' },
      ],
    }));
    expect((await screen.findAllByText(/beta\.csv › S1/)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/beta\.csv › S2/)).length).toBeGreaterThan(0);
  });

  test('removes and reorders sources before preparation', async () => {
    const user = userEvent.setup();
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse([
      sourceSummary({ key: 'source-1', datasetId: 'upload-b', originalName: 'beta.csv' }),
      sourceSummary({ key: 'source-2', datasetId: 'upload-a', originalName: 'alpha.csv' }),
    ]));
    renderWizard();

    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Add source' }));
    await chooseSource(user, 3, 'beta.csv', 'S2');
    expect(screen.getByRole('button', { name: 'Review sources' })).toBeEnabled();
    await user.click(screen.getAllByRole('button', { name: 'Remove' })[2]);
    await user.click(screen.getByRole('button', { name: 'Move source 1 down' }));
    await user.click(screen.getByRole('button', { name: 'Review sources' }));

    await waitFor(() => expect(mocks.prepareMultiSourceReport).toHaveBeenCalledWith({
      sources: [
        { datasetId: 'upload-b', worksheet: 'S1' },
        { datasetId: 'upload-a', worksheet: 'S1' },
      ],
    }));
  });

  test('shows preparation errors and blocks on blockers', async () => {
    const user = userEvent.setup();
    renderWizard();
    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');

    mocks.prepareMultiSourceReport.mockRejectedValueOnce(new Error('boom'));
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('We couldn’t prepare these datasets. Check your selections and try again.');

    const blocked = preparationResponse([sourceSummary()]);
    blocked.blockers = [{ code: 'x', message: 'Fix the source file first.', section: 'source-1' }];
    mocks.prepareMultiSourceReport.mockResolvedValue(blocked);
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    expect(await screen.findByText('Fix the source file first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to sections' })).toBeDisabled();
  });

  test('runs a titled preview with selected sections', async () => {
    const user = userEvent.setup();
    const summaries = [sourceSummary(), sourceSummary({ key: 'source-2', datasetId: 'upload-b', worksheet: 'S1', originalName: 'beta.csv', reportedRecords: 2 })];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    mocks.generateMultiSourceReport.mockResolvedValue(previewResponse(summaries));
    renderWizard();

    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    await user.click(await screen.findByRole('button', { name: 'Continue to sections' }));

    const titleInput = screen.getByLabelText('Report title');
    await user.clear(titleInput);
    await user.type(titleInput, 'Regional rollup');
    await user.click(screen.getByRole('button', { name: 'Run preview' }));

    await waitFor(() => expect(mocks.generateMultiSourceReport).toHaveBeenCalledWith({
      title: 'Regional rollup',
      sections: ['overview', 'source-1', 'source-2'],
      sources: [
        { datasetId: 'upload-a', worksheet: 'S1' },
        { datasetId: 'upload-b', worksheet: 'S1' },
      ],
    }));
    expect(await screen.findByText('Each dataset was checked separately and has its own summary. The report does not combine the datasets into one group.')).toBeInTheDocument();
  });

  test('exports each format, reports the filename, and refreshes history', async () => {
    const user = userEvent.setup();
    const summaries = [sourceSummary(), sourceSummary({ key: 'source-2', datasetId: 'upload-b', worksheet: 'S1', originalName: 'beta.csv', reportedRecords: 2 })];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    mocks.generateMultiSourceReport.mockResolvedValue(previewResponse(summaries));
    mocks.downloadMultiSourceReport.mockResolvedValue('multi-source-report.pdf');
    const onHistoryUpdated = vi.fn();
    renderWizard({ onHistoryUpdated });

    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    await user.click(await screen.findByRole('button', { name: 'Continue to sections' }));
    await user.click(screen.getByRole('button', { name: 'Run preview' }));
    await screen.findByText('Each dataset was checked separately and has its own summary. The report does not combine the datasets into one group.');
    await user.click(screen.getByRole('button', { name: 'Continue to export' }));
    await user.click(screen.getByRole('button', { name: 'Export PDF' }));
    await waitFor(() => expect(mocks.downloadMultiSourceReport).toHaveBeenCalledWith('pdf', expect.objectContaining({
      sections: ['overview', 'source-1', 'source-2'],
    })));
    expect(await screen.findByText('Downloaded: multi-source-report.pdf')).toBeInTheDocument();
    expect(onHistoryUpdated).toHaveBeenCalledTimes(1);

    mocks.downloadMultiSourceReport.mockResolvedValue('multi-source-report.xlsx');
    await user.click(screen.getByRole('button', { name: 'Export XLSX' }));
    await waitFor(() => expect(mocks.downloadMultiSourceReport).toHaveBeenCalledWith('xlsx', expect.anything()));

    mocks.downloadMultiSourceReport.mockResolvedValue('multi-source-report.csv');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(mocks.downloadMultiSourceReport).toHaveBeenCalledWith('csv', expect.anything()));
    expect(onHistoryUpdated).toHaveBeenCalledTimes(3);
  });

  test('shows export failures without claiming success', async () => {
    const user = userEvent.setup();
    const summaries = [sourceSummary(), sourceSummary({ key: 'source-2', datasetId: 'upload-b', worksheet: 'S1', originalName: 'beta.csv', reportedRecords: 2 })];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    mocks.generateMultiSourceReport.mockResolvedValue(previewResponse(summaries));
    mocks.downloadMultiSourceReport.mockRejectedValueOnce(new Error('disk full'));
    renderWizard();

    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    await user.click(await screen.findByRole('button', { name: 'Continue to sections' }));
    await goToExport(user);
    await user.click(screen.getByRole('button', { name: 'Export PDF' }));

    expect(await screen.findByText('We couldn’t download the PDF report. Try again.')).toBeInTheDocument();
    expect(screen.queryByText(/Downloaded:/)).not.toBeInTheDocument();
  });

  test('prevents repeated export submissions while one is in flight', async () => {
    const user = userEvent.setup();
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const summaries = [sourceSummary(), sourceSummary({ key: 'source-2', datasetId: 'upload-b', worksheet: 'S1', originalName: 'beta.csv', reportedRecords: 2 })];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    mocks.generateMultiSourceReport.mockResolvedValue(previewResponse(summaries));
    mocks.downloadMultiSourceReport.mockReturnValue(pending);
    renderWizard();

    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    await user.click(await screen.findByRole('button', { name: 'Continue to sections' }));
    await goToExport(user);

    await user.click(screen.getByRole('button', { name: 'Export PDF' }));
    expect(screen.getByRole('button', { name: 'Export XLSX' })).toBeDisabled();
    release('multi-source-report.pdf');
    await waitFor(() => expect(mocks.downloadMultiSourceReport).toHaveBeenCalledTimes(1));
  });

  test('changing a source after preview requires a fresh preparation', async () => {
    const user = userEvent.setup();
    const summaries = [sourceSummary(), sourceSummary({ key: 'source-2', datasetId: 'upload-b', worksheet: 'S1', originalName: 'beta.csv', reportedRecords: 2 })];
    mocks.prepareMultiSourceReport.mockResolvedValue(preparationResponse(summaries));
    mocks.generateMultiSourceReport.mockResolvedValue(previewResponse(summaries));
    renderWizard();

    await chooseSource(user, 1, 'alpha.csv', 'S1');
    await chooseSource(user, 2, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));
    await user.click(await screen.findByRole('button', { name: 'Continue to sections' }));
    await user.click(screen.getByRole('button', { name: 'Run preview' }));
    await screen.findByText('Each dataset was checked separately and has its own summary. The report does not combine the datasets into one group.');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await chooseSource(user, 1, 'beta.csv', 'S1');
    await user.click(screen.getByRole('button', { name: 'Review sources' }));

    await waitFor(() => expect(mocks.prepareMultiSourceReport).toHaveBeenCalledTimes(2));
    expect(mocks.prepareMultiSourceReport).toHaveBeenLastCalledWith({
      sources: [
        { datasetId: 'upload-b', worksheet: 'S1' },
        { datasetId: 'upload-b', worksheet: 'S1' },
      ],
    });
  });
});
