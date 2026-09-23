// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import GeneratedDashboardPage from '../pages/GeneratedDashboardPage';

const mocks = vi.hoisted(() => ({ uploads: vi.fn(), metadata: vi.fn(), workspace: vi.fn(), recommend: vi.fn(), save: vi.fn(), query: vi.fn() }));
vi.mock('../services/uploadService', () => ({ fetchUploads: mocks.uploads }));
vi.mock('../services/analyticsService', () => ({
  fetchAnalyticsMetadata: mocks.metadata, fetchAnalyticsWorkspace: mocks.workspace,
  fetchRecommendedVisuals: mocks.recommend, persistAnalyticsWorkspace: mocks.save, runAnalyticsQuery: mocks.query,
}));
vi.mock('../components/analytics/VisualizationCard', () => ({ default: ({ visual }) => <div>{visual.title}</div> }));
beforeEach(() => {
  mocks.uploads.mockResolvedValue([{ id: 'dataset-1', originalName: 'QA.xlsx', status: 'UPLOADED' }]);
  mocks.metadata.mockResolvedValue({ defaultSheet: 'First', sheets: [{ sheetName: 'First', fields: [] }, { sheetName: 'Second', fields: [] }] });
  mocks.workspace.mockImplementation(async (_id, sheet) => ({ visuals: [{ id: sheet, type: 'kpi', title: `${sheet} records` }] }));
  mocks.query.mockResolvedValue({ data: [{ value: 3 }] });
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
