// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import Sidebar from '../components/layout/Sidebar';
import DatasetSharing from '../components/datasets/DatasetSharing';
import UploadPage from '../pages/UploadPage';
import ReportsPage from '../pages/ReportsPage';

const mocks = vi.hoisted(() => ({
  fetchDatasetDetails: vi.fn(),
  fetchDatasetGrants: vi.fn(),
  createDatasetGrant: vi.fn(),
  revokeDatasetGrant: vi.fn(),
  fetchUploads: vi.fn(),
  fetchUploadPage: vi.fn(),
  fetchGeneratedReports: vi.fn(),
}));

vi.mock('../services/datasetService', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchDatasetDetails: mocks.fetchDatasetDetails,
  fetchDatasetGrants: mocks.fetchDatasetGrants,
  createDatasetGrant: mocks.createDatasetGrant,
  revokeDatasetGrant: mocks.revokeDatasetGrant,
}));
vi.mock('../services/uploadService', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchUploads: mocks.fetchUploads,
  fetchUploadPage: mocks.fetchUploadPage,
}));
vi.mock('../services/reportService', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchGeneratedReports: mocks.fetchGeneratedReports,
}));

const ROLE_PERMISSIONS = {
  ADMIN: ['users:manage', 'audit:read', 'datasets:create', 'reports:generate'],
  ANALYST: ['datasets:create', 'reports:generate'],
  VIEWER: ['reports:generate'],
};

function signInAs(role) {
  window.localStorage.setItem('smart-meter-platform.auth.user', JSON.stringify({ role, permissions: ROLE_PERMISSIONS[role] }));
}

const emptyPage = { items: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } };

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('navigation follows the server permission list', () => {
  test('VIEWER sees no Combine, Audit Logs, or Users entries', () => {
    signInAs('VIEWER');
    render(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Datasets' })).toBeInTheDocument();
    for (const name of ['Combine', 'Audit Logs', 'Users']) {
      expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    }
  });

  test('ADMIN sees the administration entries', () => {
    signInAs('ADMIN');
    render(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>);
    for (const name of ['Combine', 'Audit Logs', 'Users']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
  });
});

describe('upload page', () => {
  test('VIEWER gets a read-only notice instead of the uploader', async () => {
    signInAs('VIEWER');
    mocks.fetchUploads.mockResolvedValue([]);
    mocks.fetchUploadPage.mockResolvedValue(emptyPage);
    render(<MemoryRouter><UploadPage /></MemoryRouter>);
    expect(await screen.findByText(/Your role has read-only access/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Upload dataset' })).not.toBeInTheDocument();
  });

  test('ANALYST keeps the uploader', async () => {
    signInAs('ANALYST');
    mocks.fetchUploads.mockResolvedValue([]);
    mocks.fetchUploadPage.mockResolvedValue(emptyPage);
    render(<MemoryRouter><UploadPage /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Upload dataset' })).toBeInTheDocument();
  });
});

describe('dataset sharing panel', () => {
  test('owner grants and revokes read-only access', async () => {
    const grant = { id: 'g1', scope: 'READ', expiresAt: null, recipient: { email: 'admin@example.test' } };
    mocks.fetchDatasetDetails.mockResolvedValue({ access: 'owner' });
    mocks.fetchDatasetGrants.mockResolvedValueOnce([]).mockResolvedValueOnce([grant]).mockResolvedValueOnce([]);
    mocks.createDatasetGrant.mockResolvedValue(grant);
    mocks.revokeDatasetGrant.mockResolvedValue({ id: 'g1' });

    render(<DatasetSharing uploadId="d1" />);
    expect(await screen.findByText('This dataset is not shared with anyone.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Recipient email'), 'admin@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Grant read access' }));
    expect(mocks.createDatasetGrant).toHaveBeenCalledWith('d1', { recipientEmail: 'admin@example.test', expiresAt: null });
    expect(await screen.findByText('Read-only access granted to admin@example.test.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Revoke access for admin@example.test' }));
    expect(mocks.revokeDatasetGrant).toHaveBeenCalledWith('d1', 'g1');
    expect(await screen.findByText('This dataset is not shared with anyone.')).toBeInTheDocument();
  });

  test('a recipient sees a read-only notice and no sharing controls', async () => {
    mocks.fetchDatasetDetails.mockResolvedValue({ access: 'shared' });
    render(<DatasetSharing uploadId="d1" />);
    expect(await screen.findByText(/The owner gave you read-only access/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Recipient email')).not.toBeInTheDocument();
    expect(mocks.fetchDatasetGrants).not.toHaveBeenCalled();
  });
});

describe('report history rate limiting', () => {
  test('a 429 shows the server message and Retry recovers', async () => {
    signInAs('ANALYST');
    mocks.fetchUploads.mockResolvedValue([]);
    mocks.fetchUploadPage.mockResolvedValue(emptyPage);
    mocks.fetchGeneratedReports
      .mockRejectedValueOnce({ response: { status: 429, data: { error: { message: 'Too many report history requests. Please try again later.' } } } })
      .mockResolvedValueOnce([]);

    render(<MemoryRouter><ReportsPage /></MemoryRouter>);
    expect(await screen.findByText('Too many report history requests. Please try again later.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('No generated reports yet')).toBeInTheDocument());
  });
});
