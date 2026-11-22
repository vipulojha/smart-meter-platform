// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import ReportsPage from './ReportsPage';

const mocks = vi.hoisted(() => ({
  fetchUploads: vi.fn(),
  fetchReportData: vi.fn(),
  downloadReport: vi.fn(),
  fetchGeneratedReports: vi.fn(),
  downloadGeneratedReport: vi.fn(),
}));

vi.mock('../services/uploadService', () => ({
  fetchUploads: mocks.fetchUploads,
}));

vi.mock('../services/reportService', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchReportData: mocks.fetchReportData,
  downloadReport: mocks.downloadReport,
  fetchGeneratedReports: mocks.fetchGeneratedReports,
  downloadGeneratedReport: mocks.downloadGeneratedReport,
}));

vi.mock('../components/reports/ReportWizard', () => ({
  default: ({ open, onHistoryUpdated }) =>
    open ? (
      <div role="dialog" aria-label="Create reconciliation report">
        <button type="button" onClick={() => onHistoryUpdated?.()}>
          stub trigger history refresh
        </button>
      </div>
    ) : null,
}));

const READY_ENTRY = {
  id: '65f1aaaaaaaaaaaaaaaaaaaaaa',
  reportType: 'reconciliation',
  title: 'Smart Meter Communication Reconciliation',
  format: 'pdf',
  status: 'ready',
  createdAt: '2026-01-02T10:05:00.000Z',
  generatedAt: '2026-01-02T10:05:00.000Z',
  sections: ['execSummary', 'reconciliation'],
  sources: [
    { role: 'installation', label: 'installation.csv › Installation' },
    { role: 'telemetry', label: 'telemetry.csv › Telemetry' },
  ],
  telemetryPeriod: { from: '2026-07-14', to: '2026-07-14' },
  mappingConfirmed: true,
  summary: { matchPercentage: 66.67 },
  errorSummary: null,
  downloadUrl: '/api/reports/reconciliation/history/65f1aaaaaaaaaaaaaaaaaaaaaa/download',
};

const FAILED_ENTRY = {
  ...READY_ENTRY,
  id: '65f1bbbbbbbbbbbbbbbbbbbbbb',
  format: 'xlsx',
  status: 'failed',
  errorSummary: 'Source data failed validation.',
  downloadUrl: null,
};

function renderPage() {
  return render(
    <MemoryRouter>
      <ReportsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.fetchUploads.mockResolvedValue([]);
  mocks.fetchReportData.mockResolvedValue({ reportType: 'meter', data: [] });
  mocks.fetchGeneratedReports.mockResolvedValue([READY_ENTRY]);
  mocks.downloadGeneratedReport.mockResolvedValue('smart-meter-communication-reconciliation.pdf');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ReportsPage generated report history', () => {
  test('shows ready entries with format, status, sources, and an enabled download', async () => {
    renderPage();

    await screen.findByText('Smart Meter Communication Reconciliation');
    expect(screen.getByText('PDF')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText(/installation\.csv › Installation/)).toBeInTheDocument();
    expect(screen.getByText(/period 2026-07-14 → 2026-07-14/)).toBeInTheDocument();

    const downloadButton = screen.getByRole('button', {
      name: 'Download Smart Meter Communication Reconciliation (PDF)',
    });
    expect(downloadButton).toBeEnabled();
  });

  test('labels reconciliation and multi-source entries by report type', async () => {
    mocks.fetchGeneratedReports.mockResolvedValue([
      READY_ENTRY,
      {
        ...READY_ENTRY,
        id: '65f1cccccccccccccccccccccc',
        reportType: 'multi-source',
        title: 'Regional sales rollup',
        format: 'csv',
        telemetryPeriod: null,
      },
    ]);
    renderPage();

    await screen.findByText('Regional sales rollup');
    expect(screen.getByText('Multi-source')).toBeInTheDocument();
    expect(screen.getByText('Reconciliation')).toBeInTheDocument();
    expect(screen.getByText('CSV')).toBeInTheDocument();
  });

  test('shows an empty state when the user has no generated reports', async () => {
    mocks.fetchGeneratedReports.mockResolvedValue([]);
    renderPage();

    await screen.findByText('No generated reports yet');
    expect(screen.queryByText('Smart Meter Communication Reconciliation')).not.toBeInTheDocument();
  });

  test('shows an error state with a retry that reloads the history', async () => {
    mocks.fetchGeneratedReports.mockRejectedValueOnce(new Error('network down'));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/We couldn’t load your report history/);

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('Smart Meter Communication Reconciliation');
  });

  test('disables download for entries without a stored artifact', async () => {
    mocks.fetchGeneratedReports.mockResolvedValue([FAILED_ENTRY]);
    renderPage();

    await screen.findByText('Smart Meter Communication Reconciliation');
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('XLSX')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Download Smart Meter Communication Reconciliation (XLSX)' }),
    ).toBeDisabled();
  });

  test('downloads a stored report by id', async () => {
    renderPage();

    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Download Smart Meter Communication Reconciliation (PDF)' }),
    );
    await waitFor(() => expect(mocks.downloadGeneratedReport).toHaveBeenCalledWith(READY_ENTRY.id));
  });

  test('refreshes history when the wizard signals a new download', async () => {
    renderPage();
    const user = userEvent.setup();

    await screen.findByText('Smart Meter Communication Reconciliation');
    expect(mocks.fetchGeneratedReports).toHaveBeenCalledTimes(1);

    mocks.fetchGeneratedReports.mockResolvedValue([FAILED_ENTRY, READY_ENTRY]);
    await user.click(await screen.findByRole('button', { name: 'Check installed vs. observed meters' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create reconciliation report' });
    await user.click(dialog.querySelector('button'));

    await waitFor(() => expect(mocks.fetchGeneratedReports).toHaveBeenCalledTimes(2));
  });
});
