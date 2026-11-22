// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import LoginPage from '../pages/auth/LoginPage';
import ProtectedRoute from '../components/auth/ProtectedRoute';
import UploadPage from '../pages/UploadPage';
import DatasetPreviewPage from '../pages/DatasetPreviewPage';
import DatasetSchemaPage from '../pages/DatasetSchemaPage';
import DatasetComparePage from '../pages/DatasetComparePage';
import CombinePage from '../pages/CombinePage';
import DatasetProfilePage from '../pages/DatasetProfilePage';
import DashboardPage from '../pages/DashboardPage';
import AnalyticsPage from '../pages/AnalyticsPage';
import ReportsPage from '../pages/ReportsPage';
import ErrorBoundary from '../components/error/ErrorBoundary';
import PermissionRoute from '../components/auth/PermissionRoute';
import UsersPage from '../pages/UsersPage';

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  getCurrentUser: vi.fn(),
  fetchUploads: vi.fn(),
  uploadFile: vi.fn(),
  fetchDatasetPreview: vi.fn(),
  fetchDatasetSchema: vi.fn(),
  fetchDatasetProfile: vi.fn(),
  fetchAnalyticsMetadata: vi.fn(),
  fetchAnalyticsWorkspace: vi.fn(),
  fetchRecommendedVisuals: vi.fn(),
  persistAnalyticsWorkspace: vi.fn(),
  runAnalyticsQuery: vi.fn(),
  compareDatasetSchemas: vi.fn(),
  previewMatchOperation: vi.fn(),
  previewAppendOperation: vi.fn(),
  createDerivedDataset: vi.fn(),
  fetchReportData: vi.fn(),
  downloadReport: vi.fn(),
  fetchUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  resetUserPassword: vi.fn(),
}));

vi.mock('../services/authService', async (importOriginal) => ({
  ...(await importOriginal()),
  login: mocks.login,
  getCurrentUser: mocks.getCurrentUser,
}));
vi.mock('../services/uploadService', () => ({
  fetchUploads: mocks.fetchUploads,
  fetchUploadPage: async (...args) => {
    const items = await mocks.fetchUploads(...args);
    return { items, pagination: { page: 1, pageSize: 25, total: items.length, totalPages: 1 } };
  },
  uploadFile: mocks.uploadFile,
}));
vi.mock('../services/datasetService', () => ({
  fetchDatasetPreview: mocks.fetchDatasetPreview,
  fetchDatasetSchema: mocks.fetchDatasetSchema,
  fetchDatasetProfile: mocks.fetchDatasetProfile,
  compareDatasetSchemas: mocks.compareDatasetSchemas,
  fetchDatasetDetails: async () => ({ access: 'owner' }),
  fetchDatasetGrants: async () => [],
  createDatasetGrant: vi.fn(),
  revokeDatasetGrant: vi.fn(),
}));
vi.mock('../services/datasetOperationService', () => ({
  previewMatchOperation: mocks.previewMatchOperation,
  previewAppendOperation: mocks.previewAppendOperation,
  createDerivedDataset: mocks.createDerivedDataset,
}));
vi.mock('../services/analyticsService', () => ({
  fetchAnalyticsMetadata: mocks.fetchAnalyticsMetadata,
  fetchAnalyticsWorkspace: mocks.fetchAnalyticsWorkspace,
  fetchRecommendedVisuals: mocks.fetchRecommendedVisuals,
  persistAnalyticsWorkspace: mocks.persistAnalyticsWorkspace,
  runAnalyticsQuery: mocks.runAnalyticsQuery,
}));
vi.mock('../services/reportService', () => ({
  REPORT_TYPES: {
    profile: { id: 'profile', label: 'Dataset Profile Report', description: 'Profile data.' },
  },
  fetchReportData: mocks.fetchReportData,
  downloadReport: mocks.downloadReport,
}));
vi.mock('../services/userService', () => ({
  fetchUsers: mocks.fetchUsers,
  createUser: mocks.createUser,
  updateUser: mocks.updateUser,
  resetUserPassword: mocks.resetUserPassword,
}));

const upload = {
  id: 'upload-1',
  originalName: 'readings.csv',
  status: 'UPLOADED',
  version: 1,
  size: 120,
  uploadDate: '2026-08-20T00:00:00.000Z',
  fileType: 'CSV',
  parseStatus: 'PARSED',
  rowCount: 2,
  columnCount: 2,
  sheetNames: ['CSV'],
  qualityScore: 95,
  lastAnalyzedAt: '2026-08-20T00:30:00.000Z',
  lastSheet: 'CSV',
  savedWorkspaceCount: 1,
  capabilities: { open: true, preview: true, schema: true, profile: true, analytics: true, reports: true },
};
const profile = {
  uploadId: upload.id,
  originalName: upload.originalName,
  uploadedAt: upload.uploadDate,
  parserType: 'CSV',
  status: 'PARSED',
  validation: { isValid: true, issues: [] },
  profile: {
    dataset: {
      totalRows: 2,
      totalColumns: 2,
      overallQualityScore: 95,
      completenessPercentage: 90,
      validityPercentage: 100,
      fileSize: 120,
      parsingDurationMs: 4,
      duplicateRows: 0,
      emptyRows: 0,
      missingValues: 1,
      inconsistentTypes: 0,
    },
    columns: [],
  },
};
const analyticsVisual = {
  id: 'visual-1',
  type: 'column',
  sheet: 'CSV',
  xField: 'status',
  yField: 'reading',
  aggregation: 'average',
  filters: [],
  sort: 'metricDesc',
  topN: 10,
  title: 'Average Reading by Status',
  options: { showLegend: true },
};
const analyticsMetadata = {
  uploadId: upload.id,
  originalName: upload.originalName,
  defaultSheet: 'CSV',
  sheets: [{
    sheetName: 'CSV', rowCount: 2, columnCount: 2,
    fields: [
      { key: 'status', label: 'Status', classification: 'categorical', cardinality: 2 },
      { key: 'reading', label: 'Reading', classification: 'numeric', cardinality: 2 },
    ],
  }],
};

function renderAt(element, route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="*" element={element} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('login and protected navigation', () => {
  test('submits login, shows loading, and navigates on success', async () => {
    let resolveLogin;
    mocks.login.mockReturnValue(new Promise((resolve) => { resolveLogin = resolve; }));
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<h1>Dashboard destination</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/work email/i), 'owner@example.test');
    await user.type(screen.getByLabelText(/^password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled();
    await act(async () => resolveLogin({ token: 'token' }));
    expect(await screen.findByText('Dashboard destination')).toBeInTheDocument();
  });

  test('shows invalid-credential feedback', async () => {
    mocks.login.mockRejectedValue({ response: { status: 401 } });
    renderAt(<LoginPage />, '/login');
    fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'owner@example.test' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/email or password.*incorrect/i)).toBeInTheDocument();
  });

  test('redirects unauthorized users and renders authorized children', async () => {
    const routes = (
      <Routes>
        <Route path="/login" element={<h1>Login destination</h1>} />
        <Route path="/private" element={<ProtectedRoute><h1>Private content</h1></ProtectedRoute>} />
      </Routes>
    );
    const first = render(<MemoryRouter initialEntries={['/private']}>{routes}</MemoryRouter>);
    expect(await screen.findByText('Login destination')).toBeInTheDocument();
    first.unmount();

    window.localStorage.setItem('smart-meter-platform.auth.token', 'token');
    mocks.getCurrentUser.mockResolvedValue({ id: 'user-1' });
    render(<MemoryRouter initialEntries={['/private']}>{routes}</MemoryRouter>);
    expect(await screen.findByText('Private content')).toBeInTheDocument();

    act(() => window.dispatchEvent(new window.Event('smart-meter-platform:unauthorized')));
    expect(await screen.findByText('Login destination')).toBeInTheDocument();
  });
});

describe('upload and dataset views', () => {
  test('validates selection and completes CSV upload', async () => {
    window.localStorage.setItem('smart-meter-platform.auth.user', JSON.stringify({ role: 'ANALYST', permissions: ['datasets:create', 'reports:generate'] }));
    mocks.fetchUploads.mockResolvedValue([]);
    mocks.uploadFile.mockResolvedValue({ message: 'File uploaded successfully.', data: upload });
    renderAt(<UploadPage />, '/upload');
    await screen.findByText(/no datasets yet/i);
    const input = document.querySelector('input[type="file"]');
    const file = new window.File(['meter_id,reading\nM-1,12'], 'readings.csv', { type: 'text/csv' });
    await userEvent.upload(input, file);
    expect(screen.getAllByText('Ready to upload').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: /upload dataset/i }));
    expect(await screen.findByText('File uploaded successfully.')).toBeInTheDocument();
    expect(screen.getByText('readings.csv')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Preview data' })).toHaveAttribute('href', '/upload/upload-1/preview');
    expect(screen.getByRole('link', { name: 'View columns' })).toHaveAttribute('href', '/upload/upload-1/schema');
    expect(screen.getAllByRole('link', { name: 'Data quality' }).map((link) => link.getAttribute('href'))).toEqual([
      '/upload/upload-1/profile',
      '/upload/upload-1/profile',
    ]);
    expect(screen.getByRole('link', { name: 'Go to analytics' })).toHaveAttribute('href', '/analytics?dataset=upload-1&sheet=CSV');
  });

  test('renders revisitable dataset history metadata and open action', async () => {
    mocks.fetchUploads.mockResolvedValue([upload]);
    renderAt(<UploadPage />, '/upload');
    expect(await screen.findByRole('link', { name: 'Open Dataset' })).toHaveAttribute('href', '/analytics?dataset=upload-1&sheet=CSV');
    expect(screen.getByText('2 rows · 2 columns')).toBeInTheDocument();
    expect(screen.getByText('1 saved dashboard')).toBeInTheDocument();
    expect(screen.getByText('95%')).toBeInTheDocument();
  });

  test('renders preview success and unauthorized error states', async () => {
    mocks.fetchDatasetPreview.mockResolvedValue({
      ...profile,
      rowCount: 1,
      columnCount: 2,
      columns: [{ key: 'meter_id', label: 'Meter ID' }, { key: 'reading', label: 'Reading' }],
      previewRows: [{ meter_id: 'M-1', reading: '12' }],
    });
    const view = renderAt(<DatasetPreviewPage />, '/upload/upload-1/preview');
    expect(await screen.findByText('M-1')).toBeInTheDocument();
    view.unmount();

    mocks.fetchDatasetPreview.mockRejectedValue({
      response: { status: 403, data: { message: 'You do not have access to this dataset.' } },
    });
    renderAt(<DatasetPreviewPage />, '/upload/upload-1/preview');
    expect(await screen.findByText('You do not have access to this dataset.')).toBeInTheDocument();
  });

  test('renders schema and profile behavior from service data', async () => {
    mocks.fetchDatasetSchema.mockResolvedValue({
      ...profile,
      rowCount: 2,
      columnCount: 1,
      columns: [{ key: 'meter_id', label: 'Meter ID', sourceHeader: 'meter_id', inferredType: 'string', nullable: false, sampleValues: ['M-1'] }],
    });
    const schemaView = renderAt(<DatasetSchemaPage />, '/upload/upload-1/schema');
    expect(await screen.findByText('Meter ID')).toBeInTheDocument();
    schemaView.unmount();

    mocks.fetchDatasetProfile.mockResolvedValue(profile);
    renderAt(<DatasetProfilePage />, '/upload/upload-1/profile');
    expect((await screen.findAllByText('95%')).length).toBeGreaterThan(0);
    expect(screen.getByText('Missing values: 1')).toBeInTheDocument();
  });

  test('compares dataset structure and exposes record matching without creating a dataset', async () => {
    mocks.fetchUploads.mockResolvedValue([
      upload,
      { ...upload, id: 'upload-2', originalName: 'readings-v2.csv' },
    ]);
    mocks.compareDatasetSchemas.mockResolvedValue({
      leftUpload: { originalName: 'readings.csv', columnCount: 2, rowCount: 2, parserType: 'CSV', status: 'PARSED' },
      rightUpload: { originalName: 'readings-v2.csv', columnCount: 3, rowCount: 2, parserType: 'CSV', status: 'PARSED' },
      summary: { addedColumns: 1, removedColumns: 0, datatypeChanges: 0, reorderedColumns: 0 },
      addedColumns: [{ columnName: 'voltage', position: 2, dataType: 'number' }],
      removedColumns: [],
      datatypeChanges: [],
      reorderedColumns: [],
    });
    renderAt(<DatasetComparePage />, '/upload/compare');
    expect(await screen.findByRole('heading', { name: 'Compare structure' })).toBeInTheDocument();
    expect(screen.getByText(/does not create a new dataset/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Match related rows' })).toHaveAttribute('href', '/upload/combine');
    await screen.findAllByRole('option', { name: 'readings-v2.csv' });
    await userEvent.selectOptions(screen.getByLabelText('First dataset'), 'upload-1');
    await userEvent.selectOptions(screen.getByLabelText('Second dataset'), 'upload-2');
    await userEvent.click(screen.getByRole('button', { name: 'Compare columns' }));
    expect(await screen.findByText('voltage')).toBeInTheDocument();
    expect(mocks.compareDatasetSchemas).toHaveBeenCalledWith('upload-1', 'upload-2');
    expect(mocks.createDerivedDataset).not.toHaveBeenCalled();
  });

  test('explains that match and append create a new dataset while preserving the originals', async () => {
    mocks.fetchUploads.mockResolvedValue([]);
    renderAt(<CombinePage />, '/upload/combine');

    expect(await screen.findByRole('heading', { name: 'Combine datasets' })).toBeInTheDocument();
    expect(screen.getAllByText(/original datasets stay unchanged/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/new dataset.*create dataset/i)).toBeInTheDocument();
    expect(screen.getAllByText(/match related rows/i).length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'Stack rows' }));
    expect(screen.getByText(/stack rows from two or more datasets/i)).toBeInTheDocument();
    expect(screen.getByText(/rows are not matched or removed/i)).toBeInTheDocument();
    expect(mocks.previewMatchOperation).not.toHaveBeenCalled();
    expect(mocks.previewAppendOperation).not.toHaveBeenCalled();
    expect(mocks.createDerivedDataset).not.toHaveBeenCalled();
  });

  test('append preview explains the exact output, omitted columns, and missing values before creation', async () => {
    const sourceA = { ...upload, id: 'append-a', originalName: 'meters-a.csv' };
    const sourceB = { ...upload, id: 'append-b', originalName: 'meters-b.csv' };
    mocks.fetchUploads.mockResolvedValue([sourceA, sourceB]);
    mocks.fetchAnalyticsMetadata.mockImplementation(async (id) => ({
      uploadId: id,
      sheets: [{
        sheetName: 'CSV',
        rowCount: id === 'append-a' ? 2 : 3,
        columnCount: id === 'append-a' ? 3 : 3,
        fields: id === 'append-a'
          ? [
            { key: 'meter_id', label: 'Meter ID', inferredType: 'string' },
            { key: 'status', label: 'Status', inferredType: 'string' },
            { key: 'customer_name', label: 'Customer Name', inferredType: 'string' },
          ]
          : [
            { key: 'meter_id', label: 'Meter ID', inferredType: 'string' },
            { key: 'status', label: 'Status', inferredType: 'string' },
            { key: 'region', label: 'Region', inferredType: 'string' },
          ],
      }],
    }));
    mocks.previewAppendOperation.mockResolvedValue({
      status: 'needs_attention',
      sources: [
        {
          sourceIndex: 0, displayName: 'meters-a.csv', inputRecords: 2, retainedRecords: 2, blankRecordsExcluded: 0,
          columns: [
            { key: 'meter_id', label: 'Meter ID' },
            { key: 'status', label: 'Status' },
            { key: 'customer_name', label: 'Customer Name' },
          ],
        },
        {
          sourceIndex: 1, displayName: 'meters-b.csv', inputRecords: 3, retainedRecords: 3, blankRecordsExcluded: 0,
          columns: [
            { key: 'meter_id', label: 'Meter ID' },
            { key: 'status', label: 'Status' },
            { key: 'region', label: 'Region' },
          ],
        },
      ],
      outputSchema: {
        columns: [
          { name: 'Meter ID', outputType: 'string', contributors: [{ sourceIndex: 0, sourceColumn: 'meter_id' }, { sourceIndex: 1, sourceColumn: 'meter_id' }] },
          { name: 'Status', outputType: 'string', contributors: [{ sourceIndex: 0, sourceColumn: 'status' }, { sourceIndex: 1, sourceColumn: 'status' }] },
          { name: 'Region', outputType: 'string', contributors: [{ sourceIndex: 1, sourceColumn: 'region' }] },
        ],
        provenance: null,
      },
      statistics: { totalInputRecords: 5, totalBlankRecordsExcluded: 0, proposedOutputRecords: 5 },
      samples: { rows: [{ 'Meter ID': 'M-1', Status: 'Active', Region: null }] },
      blockers: [],
      warnings: [],
      validationFingerprint: 'append-preview-fingerprint',
    });
    mocks.createDerivedDataset.mockResolvedValue({
      datasetId: 'derived-append',
      originalName: 'Combined meter records',
      recordCount: 5,
      outputColumns: ['Meter ID', 'Status', 'Region'],
    });

    renderAt(<CombinePage />, '/upload/combine');
    await screen.findAllByRole('option', { name: 'meters-a.csv (v1)' });
    await userEvent.click(screen.getByRole('button', { name: 'Stack rows' }));
    await userEvent.selectOptions(screen.getByLabelText('Source 1 dataset'), 'append-a');
    await screen.findByRole('option', { name: 'CSV' });
    await userEvent.selectOptions(screen.getByLabelText('Source 1 sheet'), 'CSV');
    await userEvent.selectOptions(screen.getByLabelText('Source 2 dataset'), 'append-b');
    await waitFor(() => expect(mocks.fetchAnalyticsMetadata).toHaveBeenCalledWith('append-b'));
    await userEvent.selectOptions(screen.getByLabelText('Source 2 sheet'), 'CSV');
    await userEvent.click(screen.getByRole('button', { name: 'Suggest matching column names' }));

    await userEvent.click(screen.getByRole('button', { name: 'Add mapping' }));
    const sources = screen.getAllByLabelText('Source');
    await userEvent.selectOptions(sources.at(-1), '1');
    const sourceColumns = screen.getAllByLabelText('Source column');
    await userEvent.selectOptions(sourceColumns.at(-1), 'region');
    const outputColumns = screen.getAllByLabelText('Output column');
    await userEvent.clear(outputColumns.at(-1));
    await userEvent.type(outputColumns.at(-1), 'Region');

    await userEvent.click(screen.getByRole('button', { name: 'Run preview' }));
    const outputSummary = await screen.findByRole('region', { name: 'Output dataset preview' });
    expect(outputSummary).toHaveTextContent('5');
    expect(outputSummary).toHaveTextContent('3');
    expect(outputSummary).toHaveTextContent('Columns included');
    expect(outputSummary).toHaveTextContent('Meter ID');
    expect(outputSummary).toHaveTextContent('Status');
    expect(outputSummary).toHaveTextContent('Region');
    expect(outputSummary).toHaveTextContent('Rows from meters-a.csv will have a missing value in this column');
    expect(outputSummary).toHaveTextContent('Source columns not included (1)');
    expect(outputSummary).toHaveTextContent('Customer Name');
    expect(outputSummary).toHaveTextContent('Duplicate rows are kept');
    expect(outputSummary).toHaveTextContent('Rows are added in the source order');
    expect(mocks.createDerivedDataset).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('New dataset name'), 'Combined meter records');
    await userEvent.click(screen.getByRole('button', { name: 'Create dataset' }));
    await waitFor(() => expect(mocks.createDerivedDataset).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'append',
      displayName: 'Combined meter records',
      previewFingerprint: 'append-preview-fingerprint',
      append: expect.objectContaining({ sources: [
        { datasetId: 'append-a', worksheet: 'CSV' },
        { datasetId: 'append-b', worksheet: 'CSV' },
      ] }),
    })));
  });
});

describe('dashboard, reports, and error containment', () => {
  test('renders dashboard empty and success states', async () => {
    mocks.fetchUploads.mockResolvedValue([]);
    const empty = renderAt(<DashboardPage />, '/dashboard');
    expect(await screen.findByText('No datasets yet')).toBeInTheDocument();
    empty.unmount();

    mocks.fetchUploads.mockResolvedValue([upload]);
    mocks.fetchDatasetProfile.mockResolvedValue(profile);
    renderAt(<DashboardPage />, '/dashboard');
    expect(await screen.findByText('readings.csv')).toBeInTheDocument();
    expect(await screen.findByText('95%')).toBeInTheDocument();
  });

  test('loads bounded analytics profiles for recent uploads', async () => {
    mocks.fetchUploads.mockResolvedValue([upload]);
    mocks.fetchAnalyticsMetadata.mockResolvedValue(analyticsMetadata);
    mocks.fetchAnalyticsWorkspace.mockResolvedValue({ sheetName: 'CSV', visuals: [analyticsVisual] });
    mocks.runAnalyticsQuery.mockResolvedValue({ data: [{ x: 'active', value: 12.5 }], meta: { returnedRows: 1 } });
    mocks.persistAnalyticsWorkspace.mockImplementation(async (_uploadId, sheet, visuals) => ({ sheetName: sheet, visuals }));
    renderAt(<AnalyticsPage />, '/analytics?customize=1');
    expect(await screen.findByText('Analytics workspace')).toBeInTheDocument();
    expect(await screen.findByText('Average Reading by Status')).toBeInTheDocument();
    expect(screen.getByText('Numbers')).toBeInTheDocument();
    expect(mocks.runAnalyticsQuery).toHaveBeenCalledWith(upload.id, analyticsVisual);
    await userEvent.selectOptions(screen.getByLabelText('Chart style'), 'bar');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Chart style')).toHaveValue('column');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Chart style'), 'bar');
    await userEvent.selectOptions(screen.getByLabelText('Summary'), 'sum');
    await userEvent.clear(screen.getByLabelText('How many to show'));
    await userEvent.type(screen.getByLabelText('How many to show'), '5');
    await userEvent.selectOptions(screen.getByLabelText('Field'), 'status');
    await userEvent.type(screen.getByLabelText('Filter value'), 'active');
    await userEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    await waitFor(() => expect(mocks.persistAnalyticsWorkspace).toHaveBeenCalledWith(upload.id, 'CSV', [expect.objectContaining({ type: 'bar', aggregation: 'sum', topN: 5, filters: [expect.objectContaining({ field: 'status', value: 'active' })] })]));
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument());
  });

  test('shows an empty saved workspace and generates without fake visuals', async () => {
    mocks.fetchUploads.mockResolvedValue([upload]);
    mocks.fetchAnalyticsMetadata.mockResolvedValue(analyticsMetadata);
    mocks.fetchAnalyticsWorkspace.mockResolvedValue({ sheetName: 'CSV', visuals: [], analysisUpdatedAt: null });
    mocks.fetchRecommendedVisuals.mockResolvedValue([analyticsVisual]);
    mocks.persistAnalyticsWorkspace.mockImplementation(async (_uploadId, sheet, visuals) => ({ sheetName: sheet, visuals, analysisUpdatedAt: '2026-08-20T01:00:00.000Z' }));
    mocks.runAnalyticsQuery.mockResolvedValue({ data: [{ x: 'active', value: 12.5 }] });
    renderAt(<AnalyticsPage />, '/analytics?dataset=upload-1');
    expect(await screen.findByText('Generate an automatic dashboard')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Generate Dashboard' }).at(-1));
    await waitFor(() => expect(mocks.persistAnalyticsWorkspace).toHaveBeenCalledWith(upload.id, 'CSV', [analyticsVisual]));
  });

  test('generates and downloads a report', async () => {
    mocks.fetchUploads.mockResolvedValue([upload]);
    mocks.fetchReportData.mockResolvedValue({
      header: { reportType: 'profile', reportTitle: 'Dataset Profile Report', generatedAt: '2026-08-20T00:00:00.000Z' },
      report: { dataset: profile, summary: { totalRows: 2, totalColumns: 2, fileSizeLabel: '120 B', parsingDurationMs: 4, overallQualityScore: 95, completenessPercentage: 90, validityPercentage: 100, missingValues: 1, duplicateRows: 0, emptyRows: 0, inconsistentTypes: 0 }, columns: [], columnCount: 0 },
    });
    mocks.downloadReport.mockResolvedValue('profile-readings.csv.pdf');
    renderAt(<ReportsPage />, '/reports');
    expect((await screen.findAllByRole('option', { name: 'readings.csv' })).length).toBeGreaterThan(0);
    await userEvent.selectOptions(screen.getByLabelText('Dataset'), upload.id);
    await userEvent.selectOptions(screen.getByLabelText('Report type'), 'profile');
    await userEvent.click(screen.getByRole('button', { name: /generate report/i }));
    expect(await screen.findByText('Report generated successfully.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Download PDF' }).at(-1));
    expect(await screen.findByText(/PDF report downloaded/i)).toBeInTheDocument();
  });

  test('shows error-boundary fallback for render failures', () => {
    vi.spyOn(globalThis.console, 'error').mockImplementation(() => {});
    function Broken() { throw new Error('render failure'); }
    renderAt(<ErrorBoundary><Broken /></ErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong.');
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
  });
});

describe('user administration', () => {
  const managedUser = {
    id: 'managed-1',
    name: 'Managed User',
    email: 'managed@example.test',
    role: 'VIEWER',
    status: 'ACTIVE',
    createdAt: '2026-08-20T00:00:00.000Z',
  };

  test('blocks non-admin UI routing', () => {
    window.localStorage.setItem('smart-meter-platform.auth.user', JSON.stringify({ role: 'ANALYST', permissions: ['datasets:create', 'reports:generate'] }));
    render(
      <MemoryRouter initialEntries={['/users']}>
        <Routes>
          <Route path="/unauthorized" element={<h1>Unauthorized destination</h1>} />
          <Route path="/users" element={<PermissionRoute permission="users:manage"><h1>Users administration</h1></PermissionRoute>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Unauthorized destination')).toBeInTheDocument();
  });

  test('searches, filters, edits, and resets managed users', async () => {
    window.localStorage.setItem('smart-meter-platform.auth.user', JSON.stringify({ role: 'ADMIN', permissions: ['users:manage', 'audit:read', 'datasets:create', 'reports:generate'] }));
    mocks.fetchUsers.mockResolvedValue([
      managedUser,
      { ...managedUser, id: 'admin-1', name: 'Administrator', email: 'admin@example.test', role: 'ADMIN' },
    ]);
    mocks.updateUser.mockResolvedValue({ ...managedUser, role: 'ANALYST' });
    mocks.resetUserPassword.mockResolvedValue(managedUser);

    renderAt(<UsersPage />, '/users');
    expect(await screen.findByText('Managed User')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search users'), 'managed@');
    expect(screen.queryByText('Administrator')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search users'));
    await userEvent.selectOptions(screen.getByLabelText('Filter by role'), 'VIEWER');
    expect(screen.queryByText('Administrator')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.selectOptions(screen.getByLabelText('User role'), 'ANALYST');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith('managed-1', expect.objectContaining({ role: 'ANALYST' })));

    await userEvent.selectOptions(screen.getByLabelText('Filter by role'), '');
    await userEvent.type(screen.getByLabelText('Search users'), 'managed@');
    await userEvent.click(screen.getByRole('button', { name: 'Reset access' }));
    await userEvent.type(await screen.findByLabelText('New temporary password'), 'ReplacementPass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Reset user password?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Reset password' }));
    await waitFor(() => expect(mocks.resetUserPassword).toHaveBeenCalledWith('managed-1', 'ReplacementPass123!'));
  });
});
