// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import LoginPage from '../pages/auth/LoginPage';
import ProtectedRoute from '../components/auth/ProtectedRoute';
import UploadPage from '../pages/UploadPage';
import DatasetPreviewPage from '../pages/DatasetPreviewPage';
import DatasetSchemaPage from '../pages/DatasetSchemaPage';
import DatasetComparePage from '../pages/DatasetComparePage';
import DatasetProfilePage from '../pages/DatasetProfilePage';
import DashboardPage from '../pages/DashboardPage';
import AnalyticsPage from '../pages/AnalyticsPage';
import ReportsPage from '../pages/ReportsPage';
import ErrorBoundary from '../components/error/ErrorBoundary';
import AdminRoute from '../components/auth/AdminRoute';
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
    expect(screen.getByRole('link', { name: 'View schema' })).toHaveAttribute('href', '/upload/upload-1/schema');
    expect(screen.getByRole('link', { name: 'Open profile' })).toHaveAttribute('href', '/upload/upload-1/profile');
    expect(screen.getByRole('link', { name: 'Go to analytics' })).toHaveAttribute('href', '/analytics?dataset=upload-1&sheet=CSV');
  });

  test('renders revisitable dataset history metadata and open action', async () => {
    mocks.fetchUploads.mockResolvedValue([upload]);
    renderAt(<UploadPage />, '/upload');
    expect(await screen.findByRole('link', { name: 'Open Dataset' })).toHaveAttribute('href', '/analytics?dataset=upload-1&sheet=CSV');
    expect(screen.getByText('2 rows · 2 columns')).toBeInTheDocument();
    expect(screen.getByText('1 saved workspace')).toBeInTheDocument();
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

  test('compares two schemas through user selections', async () => {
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
    await screen.findAllByRole('option', { name: 'readings-v2.csv' });
    await userEvent.selectOptions(screen.getByLabelText('Left dataset'), 'upload-1');
    await userEvent.selectOptions(screen.getByLabelText('Right dataset'), 'upload-2');
    await userEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(await screen.findByText('voltage')).toBeInTheDocument();
    expect(mocks.compareDatasetSchemas).toHaveBeenCalledWith('upload-1', 'upload-2');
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
    expect(screen.getByText('Numeric')).toBeInTheDocument();
    expect(mocks.runAnalyticsQuery).toHaveBeenCalledWith(upload.id, analyticsVisual);
    await userEvent.selectOptions(screen.getByLabelText('Chart type'), 'bar');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Chart type')).toHaveValue('column');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Chart type'), 'bar');
    await userEvent.selectOptions(screen.getByLabelText('Aggregation'), 'sum');
    await userEvent.clear(screen.getByLabelText('Top N / bins'));
    await userEvent.type(screen.getByLabelText('Top N / bins'), '5');
    await userEvent.selectOptions(screen.getByLabelText('Field'), 'status');
    await userEvent.type(screen.getByLabelText('Value'), 'active');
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
    window.localStorage.setItem('smart-meter-platform.auth.user', JSON.stringify({ role: 'ANALYST' }));
    render(
      <MemoryRouter initialEntries={['/users']}>
        <Routes>
          <Route path="/unauthorized" element={<h1>Unauthorized destination</h1>} />
          <Route path="/users" element={<AdminRoute><h1>Users administration</h1></AdminRoute>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Unauthorized destination')).toBeInTheDocument();
  });

  test('searches, filters, edits, and resets managed users', async () => {
    window.localStorage.setItem('smart-meter-platform.auth.user', JSON.stringify({ role: 'ADMIN' }));
    mocks.fetchUsers.mockResolvedValue([
      managedUser,
      { ...managedUser, id: 'admin-1', name: 'Administrator', email: 'admin@example.test', role: 'ADMIN' },
    ]);
    mocks.updateUser.mockResolvedValue({ ...managedUser, role: 'ANALYST' });
    mocks.resetUserPassword.mockResolvedValue(managedUser);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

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
    await waitFor(() => expect(mocks.resetUserPassword).toHaveBeenCalledWith('managed-1', 'ReplacementPass123!'));
  });
});
