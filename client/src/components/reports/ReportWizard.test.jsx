// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import ReportWizard from './ReportWizard';

const mocks = vi.hoisted(() => ({
  fetchUploads: vi.fn(),
  fetchAnalyticsMetadata: vi.fn(),
  validateReconciliation: vi.fn(),
  generateReconciliationReport: vi.fn(),
  downloadReconciliationReport: vi.fn(),
}));

vi.mock('../../services/uploadService', () => ({
  fetchUploads: mocks.fetchUploads,
}));

vi.mock('../../services/analyticsService', () => ({
  fetchAnalyticsMetadata: mocks.fetchAnalyticsMetadata,
}));

vi.mock('../../services/reportService', async (importOriginal) => ({
  ...(await importOriginal()),
  validateReconciliation: mocks.validateReconciliation,
  generateReconciliationReport: mocks.generateReconciliationReport,
  downloadReconciliationReport: mocks.downloadReconciliationReport,
}));

const UPLOADS = [
  { id: 'ds-install', originalName: 'installation.xlsx' },
  { id: 'ds-telemetry', originalName: 'telemetry.xlsx' },
  { id: 'ds-hes', originalName: 'hes.xlsx' },
  { id: 'ds-reg', originalName: 'registry.xlsx' },
];

const METADATA = {
  'ds-install': {
    originalName: 'installation.xlsx',
    defaultSheet: 'Sheet1',
    sheets: [
      {
        sheetName: 'Sheet1',
        rowCount: 120,
        columnCount: 2,
        fields: [
          { key: 'meter_serial', label: 'Meter Serial', inferredType: 'string', classification: 'text', position: 0 },
          { key: 'install_date', label: 'Install Date', inferredType: 'date', classification: 'date', position: 1 },
        ],
      },
    ],
  },
  'ds-telemetry': {
    originalName: 'telemetry.xlsx',
    defaultSheet: 'Readings',
    sheets: [
      {
        sheetName: 'Readings',
        rowCount: 300,
        columnCount: 2,
        fields: [
          { key: 'meter_serial', label: 'Meter Serial', inferredType: 'string', classification: 'text', position: 0 },
          { key: 'reading_ts', label: 'Reading Timestamp', inferredType: 'date', classification: 'date', position: 1 },
        ],
      },
    ],
  },
  'ds-hes': {
    originalName: 'hes.xlsx',
    defaultSheet: 'HESDaily',
    sheets: [
      {
        sheetName: 'HESDaily',
        rowCount: 31,
        columnCount: 6,
        fields: [
          { key: 'report_date', label: 'Report Date', inferredType: 'date', classification: 'date', position: 0 },
          { key: 'installed_count', label: 'Installed Count', inferredType: 'number', classification: 'numeric', position: 1 },
          { key: 'communicating_count', label: 'Communicating Count', inferredType: 'number', classification: 'numeric', position: 2 },
          { key: 'non_communicating_count', label: 'Non-Communicating Count', inferredType: 'number', classification: 'numeric', position: 3 },
          { key: 'hes_meter', label: 'HES Meter', inferredType: 'string', classification: 'text', position: 4 },
          { key: 'hes_status', label: 'HES Status', inferredType: 'string', classification: 'text', position: 5 },
        ],
      },
    ],
  },
  'ds-reg': {
    originalName: 'registry.xlsx',
    defaultSheet: 'Registry',
    sheets: [
      {
        sheetName: 'Registry',
        rowCount: 60,
        columnCount: 2,
        fields: [
          { key: 'meter_number', label: 'Meter Number', inferredType: 'string', classification: 'text', position: 0 },
          { key: 'replaced_by', label: 'Replaced By', inferredType: 'string', classification: 'text', position: 1 },
        ],
      },
    ],
  },
};

function buildValidation(overrides = {}) {
  return {
    status: 'ready_with_limitations',
    generatedAt: '2026-01-02T10:00:00.000Z',
    mappingConfirmation: {
      confirmed: false,
      selectedIdFields: { installation: 'meter_serial', telemetry: 'meter_serial' },
      explanation: 'Selected ID fields share the same column name.',
    },
    matching: {
      status: 'provisional',
      trusted: false,
      basis: 'user_confirmed_mapping',
      identityConfirmed: false,
      matchQuality: 'partial_overlap',
      matchPercentage: 60,
      uniqueInstalledMeters: 100,
      uniqueTelemetryMeters: 70,
      matchedInstalledMeters: 60,
      installedNotObserved: 40,
      telemetryOnlyMeters: 10,
      reasons: ['numeric identifier risk'],
    },
    sources: {
      installation: {
        datasetId: 'ds-install',
        worksheet: 'Sheet1',
        originalName: 'installation.xlsx',
        selectedFields: { meterId: 'meter_serial' },
        rowCount: 120,
        summary: {
          totalRecords: 120,
          uniqueInstalledMeters: 100,
          invalidIdRecords: 0,
          duplicateInstallationIds: 0,
          duplicateExtraRows: 0,
          conflictingInstallationIds: 0,
          suspectNumericIdRecords: 0,
        },
      },
      telemetry: {
        datasetId: 'ds-telemetry',
        worksheet: 'Readings',
        originalName: 'telemetry.xlsx',
        selectedFields: { meterId: 'meter_serial', timestamp: 'reading_ts' },
        rowCount: 300,
        selectedPeriod: { from: '2026-01-01', to: '2026-01-31' },
        summary: {
          totalRecords: 300,
          usableRecords: 290,
          uniqueObservedMeters: 70,
          invalidIdRecords: 2,
          invalidTimestampRecords: 0,
          periodWithinCoverage: true,
        },
      },
    },
    sections: {
      execSummary: { status: 'ready', summary: '60 of 100 installed meters were observed.', notes: [] },
      hesSummary: { status: 'unavailable', summary: 'HES source not provided.', notes: [] },
      reconciliation: { status: 'ready_with_limitations', summary: 'Overlap 60% of installed meters.', notes: ['Provisional mapping.'] },
      unobservedMeters: { status: 'ready', summary: '40 installed meters were not observed.', notes: [] },
      exceptionDetails: { status: 'unavailable', summary: 'Meter-level evidence not available.', notes: [] },
      registrationAppendix: { status: 'unavailable', summary: 'Registration not provided.', notes: [] },
    },
    unobservedMeters: { count: 40, sample: ['M-001', 'M-002'], truncated: true },
    blockers: [],
    warnings: [
      {
        code: 'identity_mapping_not_confirmed',
        message: 'Match counts are informational until you confirm the identifier mapping.',
      },
    ],
    ...overrides,
  };
}

function renderWizard(onClose = vi.fn(), props = {}) {
  render(<ReportWizard open onClose={onClose} {...props} />);
  return { onClose };
}

function buildGeneratedReport(overrides = {}) {
  return {
    header: {
      appName: 'Smart Meter Platform',
      reportType: 'reconciliation',
      reportTitle: 'Smart Meter Communication Reconciliation',
      generatedAt: '2026-01-02T10:05:00.000Z',
    },
    report: {
      title: 'Smart Meter Communication Reconciliation',
      status: 'ready_with_limitations',
      selectedSections: ['execSummary', 'reconciliation', 'unobservedMeters'],
      ...overrides,
    },
  };
}

async function pickDataset(user, label, datasetId) {
  const select = await screen.findByLabelText(label);
  const upload = UPLOADS.find((candidate) => candidate.id === datasetId);
  await waitFor(() => expect(within(select).getByText(upload.originalName)).toBeInTheDocument());
  await user.selectOptions(select, datasetId);
  await waitFor(() => expect(mocks.fetchAnalyticsMetadata).toHaveBeenCalledWith(datasetId));
}

async function pickWorksheet(user, label, sheetName) {
  const select = await screen.findByLabelText(label);
  await waitFor(() => expect(select).toBeEnabled());
  await user.selectOptions(select, sheetName);
}

async function fillInstallation(user, { installedOn } = {}) {
  await pickDataset(user, 'Installation dataset', 'ds-install');
  await pickWorksheet(user, 'Installation sheet', 'Sheet1');
  await user.selectOptions(screen.getByLabelText('Meter ID column'), 'meter_serial');
  if (installedOn) {
    await user.selectOptions(screen.getByLabelText('Installation date column (optional)'), installedOn);
  }
}

async function fillTelemetry(user, { timestamp, periodFrom, periodTo } = {}) {
  await pickDataset(user, 'Telemetry dataset', 'ds-telemetry');
  await pickWorksheet(user, 'Telemetry sheet', 'Readings');
  await user.selectOptions(screen.getByLabelText('Telemetry meter ID column'), 'meter_serial');
  if (timestamp) {
    await user.selectOptions(screen.getByLabelText('Observation date and time column (optional)'), timestamp);
  }
  if (periodFrom) {
    fireEvent.change(screen.getByLabelText('Observation period from (optional)'), {
      target: { value: periodFrom },
    });
  }
  if (periodTo) {
    fireEvent.change(screen.getByLabelText('Observation period to (optional)'), {
      target: { value: periodTo },
    });
  }
}

async function continueToCheck(user) {
  await user.click(screen.getByRole('button', { name: 'Continue to data check' }));
}

async function continueToSections(user) {
  await user.click(await screen.findByRole('button', { name: 'Continue to sections' }));
}

async function continueToPreview(user) {
  await user.click(await screen.findByRole('button', { name: 'Continue to preview' }));
}

async function waitForValidationResult() {
  await screen.findAllByText('Ready with limitations');
}

async function completeToPreview(user, { installedOn, timestamp, periodFrom, periodTo } = {}) {
  await fillInstallation(user, { installedOn });
  await fillTelemetry(user, { timestamp, periodFrom, periodTo });
  await continueToCheck(user);
  await waitForValidationResult();
  await continueToSections(user);
  await screen.findByText('Choose what goes into your report');
  await continueToPreview(user);
  await screen.findByText('Preview your report');
}

function hesCheckbox() {
  return screen.getByRole('checkbox', { name: /Include HES communication data/ });
}

function registrationCheckbox() {
  return screen.getByRole('checkbox', { name: /Include registration data/ });
}

beforeEach(() => {
  mocks.fetchUploads.mockResolvedValue(UPLOADS);
  mocks.fetchAnalyticsMetadata.mockImplementation(async (datasetId) => METADATA[datasetId]);
  mocks.validateReconciliation.mockResolvedValue(buildValidation());
  mocks.generateReconciliationReport.mockResolvedValue(buildGeneratedReport());
  mocks.downloadReconciliationReport.mockResolvedValue('reconciliation-report.pdf');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ReportWizard', () => {
  test('renders nothing while closed', () => {
    render(<ReportWizard open={false} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('opens the dialog, loads datasets, and closes via Cancel and Escape', async () => {
    const user = userEvent.setup();
    let resolveUploads;
    mocks.fetchUploads.mockReturnValue(
      new Promise((resolve) => {
        resolveUploads = resolve;
      }),
    );
    const { onClose } = renderWizard();

    const dialog = await screen.findByRole('dialog', { name: 'Create reconciliation report' });
    expect(within(dialog).getByText('Loading datasets…')).toBeInTheDocument();

    resolveUploads(UPLOADS);
    await waitFor(() =>
      expect(screen.getByLabelText('Installation dataset').querySelector('option[value="ds-install"]')).toBeTruthy(),
    );

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('blocks closing while validation is in flight', async () => {
    const user = userEvent.setup();
    mocks.validateReconciliation.mockReturnValue(new Promise(() => {}));
    const { onClose } = renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);

    await screen.findByText('Checking your data…');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  test('offers worksheet rows and classified field labels from metadata', async () => {
    const user = userEvent.setup();
    renderWizard();

    await pickDataset(user, 'Installation dataset', 'ds-install');
    const worksheet = await screen.findByLabelText('Installation sheet');
    await waitFor(() => expect(worksheet).toBeEnabled());
    expect(within(worksheet).getByText('Sheet1 (120 rows)')).toBeInTheDocument();

    await user.selectOptions(worksheet, 'Sheet1');
    const meterField = screen.getByLabelText('Meter ID column');
    await waitFor(() => expect(meterField).toBeEnabled());
    expect(within(meterField).getByText('Meter Serial (text)')).toBeInTheDocument();
    expect(within(meterField).getByText('Install Date (date)')).toBeInTheDocument();
  });

  test('requires installation and telemetry before continuing; HES and registration stay optional', async () => {
    const user = userEvent.setup();
    renderWizard();

    const continueButton = screen.getByRole('button', { name: 'Continue to data check' });
    expect(continueButton).toBeDisabled();

    await fillInstallation(user);
    expect(continueButton).toBeDisabled();

    await pickDataset(user, 'Telemetry dataset', 'ds-telemetry');
    await pickWorksheet(user, 'Telemetry sheet', 'Readings');
    await user.selectOptions(screen.getByLabelText('Telemetry meter ID column'), 'meter_serial');
    expect(continueButton).toBeEnabled();

    await user.click(hesCheckbox());
    expect(continueButton).toBeDisabled();
    await pickDataset(user, 'HES dataset', 'ds-hes');
    expect(continueButton).toBeDisabled();
    await pickWorksheet(user, 'HES sheet', 'HESDaily');
    expect(continueButton).toBeEnabled();

    await user.click(registrationCheckbox());
    expect(continueButton).toBeDisabled();
    await pickDataset(user, 'Registration dataset', 'ds-reg');
    expect(continueButton).toBeDisabled();
    await pickWorksheet(user, 'Registration sheet', 'Registry');
    expect(continueButton).toBeEnabled();
  });

  test('sends the contract-correct validation request with optional sources and period', async () => {
    const user = userEvent.setup();
    renderWizard();

    await fillInstallation(user, { installedOn: 'install_date' });
    await fillTelemetry(user, { timestamp: 'reading_ts', periodFrom: '2026-01-01', periodTo: '2026-01-31' });

    await user.click(hesCheckbox());
    await pickDataset(user, 'HES dataset', 'ds-hes');
    await pickWorksheet(user, 'HES sheet', 'HESDaily');
    await user.selectOptions(screen.getByLabelText('Reporting date column'), 'report_date');
    await user.selectOptions(screen.getByLabelText('Installed count column'), 'installed_count');
    await user.selectOptions(screen.getByLabelText('Communicating meter count column'), 'communicating_count');
    await user.selectOptions(screen.getByLabelText('Meters without observed communication column'), 'non_communicating_count');

    await user.click(registrationCheckbox());
    await pickDataset(user, 'Registration dataset', 'ds-reg');
    await pickWorksheet(user, 'Registration sheet', 'Registry');
    await user.selectOptions(screen.getByLabelText('Meter number column'), 'meter_number');
    await user.selectOptions(screen.getByLabelText('Replacement meter column'), 'replaced_by');

    await continueToCheck(user);

    await waitFor(() => expect(mocks.validateReconciliation).toHaveBeenCalledTimes(1));
    expect(mocks.validateReconciliation).toHaveBeenCalledWith({
      installation: {
        datasetId: 'ds-install',
        worksheet: 'Sheet1',
        fields: { meterId: 'meter_serial', installedOn: 'install_date' },
      },
      telemetry: {
        datasetId: 'ds-telemetry',
        worksheet: 'Readings',
        fields: { meterId: 'meter_serial', timestamp: 'reading_ts' },
        period: { from: '2026-01-01', to: '2026-01-31' },
      },
      confirmSameMeterIdentity: false,
      hes: {
        datasetId: 'ds-hes',
        worksheet: 'HESDaily',
        level: 'fleet_aggregate',
        fields: {
          date: 'report_date',
          installed: 'installed_count',
          communicating: 'communicating_count',
          nonCommunicating: 'non_communicating_count',
        },
      },
      registration: {
        datasetId: 'ds-reg',
        worksheet: 'Registry',
        fields: { meterNumber: 'meter_number', replacedMeter: 'replaced_by' },
      },
    });
  });

  test('renders server metrics, overall status, period scope and source recap', async () => {
    const user = userEvent.setup();
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user, { periodFrom: '2026-01-01', periodTo: '2026-01-31' });
    await continueToCheck(user);

    await waitForValidationResult();
    expect(screen.getByText('Installed meters')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('Telemetry-observed meters')).toBeInTheDocument();
    expect(screen.getByText('70')).toBeInTheDocument();
    expect(screen.getByText('Matched installed meters')).toBeInTheDocument();
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByText('Installed, not observed')).toBeInTheDocument();
    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('Telemetry-only meters')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('2026-01-01 → 2026-01-31')).toBeInTheDocument();
    expect(screen.getByText(/Overlap: 60% of installed meters/)).toBeInTheDocument();
    expect(
      screen.getByText('Match counts are informational until you confirm the identifier mapping.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/installation rows ·/)).toBeInTheDocument();
  });

  test('shows fleet-level HES as aggregates and meter-level HES as per-meter status', async () => {
    const user = userEvent.setup();
    mocks.validateReconciliation.mockResolvedValue(
      buildValidation({
        sources: {
          ...buildValidation().sources,
          hes: {
            datasetId: 'ds-hes',
            worksheet: 'HESDaily',
            originalName: 'hes.xlsx',
            selectedFields: { date: 'report_date', installed: 'installed_count' },
            rowCount: 31,
            declaredLevel: 'fleet_aggregate',
            summary: {
              level: 'fleet_aggregate',
              latestDate: '2026-01-15',
              counts: { installed: 100, communicating: 80, nonCommunicating: 20 },
            },
          },
        },
        sections: {
          ...buildValidation().sections,
          hesSummary: { status: 'ready', summary: 'Fleet communication totals for 2026-01-15.', notes: [] },
        },
      }),
    );
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await user.click(hesCheckbox());
    await pickDataset(user, 'HES dataset', 'ds-hes');
    await pickWorksheet(user, 'HES sheet', 'HESDaily');

    expect(screen.getByText('Daily totals for all meters')).toBeInTheDocument();
    expect(screen.getByText('Installed count column')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('HES data type'), 'meter_level');
    expect(screen.getByText('HES meter ID column')).toBeInTheDocument();
    expect(screen.getByText('HES status column')).toBeInTheDocument();
    expect(screen.queryByText('Installed count column')).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('HES data type'), 'fleet_aggregate');
    await continueToCheck(user);

    await screen.findByText('Summary for all meters');
    expect(screen.getByText('Latest reporting date: 2026-01-15')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(
      screen.getByText('Daily totals cover the whole site on the latest date; they do not show the status of individual meters.'),
    ).toBeInTheDocument();
  });

  test('shows per-meter HES status without the fleet-only disclaimer', async () => {
    const user = userEvent.setup();
    mocks.validateReconciliation.mockResolvedValue(
      buildValidation({
        sources: {
          ...buildValidation().sources,
          hes: {
            datasetId: 'ds-hes',
            worksheet: 'HESDaily',
            originalName: 'hes.xlsx',
            selectedFields: { meterId: 'hes_meter', status: 'hes_status' },
            rowCount: 31,
            declaredLevel: 'meter_level',
            summary: { level: 'meter_level', latestDate: '2026-01-15', counts: null },
          },
        },
        sections: {
          ...buildValidation().sections,
          hesSummary: { status: 'ready', summary: 'Per-meter HES status available.', notes: [] },
        },
      }),
    );
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);

    await screen.findByText('HES status by meter');
    expect(screen.getByText('No communication counts were available from the selected HES snapshot.')).toBeInTheDocument();
    expect(
      screen.queryByText('Daily totals cover the whole site on the latest date; they do not show the status of individual meters.'),
    ).not.toBeInTheDocument();
  });

  test('revalidates with the identity confirmation included when the checkbox is toggled', async () => {
    const user = userEvent.setup();
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);
    await waitForValidationResult();
    expect(mocks.validateReconciliation).toHaveBeenCalledTimes(1);
    expect(mocks.validateReconciliation.mock.calls[0][0].confirmSameMeterIdentity).toBe(false);

    await user.click(screen.getByLabelText('Confirm same meter identity'));

    await waitFor(() => expect(mocks.validateReconciliation).toHaveBeenCalledTimes(2));
    expect(mocks.validateReconciliation.mock.calls[1][0].confirmSameMeterIdentity).toBe(true);
  });

  test('shows blocking errors with retry and preserves selections', async () => {
    const user = userEvent.setup();
    mocks.validateReconciliation
      .mockRejectedValueOnce({ response: { status: 400, data: { message: 'Unknown worksheet for the selected dataset.' } } })
      .mockResolvedValue(buildValidation());
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The data check could not be completed.');
    expect(alert).toHaveTextContent('Unknown worksheet for the selected dataset.');
    expect(screen.getByRole('button', { name: 'Continue to sections' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Retry check' }));
    await waitForValidationResult();
    expect(mocks.validateReconciliation).toHaveBeenCalledTimes(2);
    expect(mocks.validateReconciliation.mock.calls[1][0].installation.datasetId).toBe('ds-install');
    expect(mocks.validateReconciliation.mock.calls[1][0].telemetry.worksheet).toBe('Readings');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Installation dataset')).toHaveValue('ds-install');
    expect(screen.getByLabelText('Telemetry sheet')).toHaveValue('Readings');
  });

  test('surfaces authentication failures from the validation endpoint', async () => {
    const user = userEvent.setup();
    mocks.validateReconciliation.mockRejectedValue({
      response: { status: 401, data: { message: 'Please sign in to continue.' } },
    });
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Please sign in to continue.');
  });

  test('warns when a selected meter ID field is numeric', async () => {
    const user = userEvent.setup();
    mocks.fetchAnalyticsMetadata.mockImplementation(async (datasetId) => {
      if (datasetId !== 'ds-install') return METADATA[datasetId];
      return {
        ...METADATA['ds-install'],
        sheets: [
          {
            ...METADATA['ds-install'].sheets[0],
            fields: [
              { key: 'meter_serial', label: 'Meter Serial', inferredType: 'number', classification: 'numeric', position: 0 },
              { key: 'install_date', label: 'Install Date', inferredType: 'date', classification: 'date', position: 1 },
            ],
          },
        ],
      };
    });
    renderWizard();

    await pickDataset(user, 'Installation dataset', 'ds-install');
    await pickWorksheet(user, 'Installation sheet', 'Sheet1');
    await user.selectOptions(screen.getByLabelText('Meter ID column'), 'meter_serial');

    expect(screen.getByText(/leading zeros may already have been lost/)).toBeInTheDocument();
  });

  test('selects ready sections by default and disables unavailable ones', async () => {
    const user = userEvent.setup();
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);
    await waitForValidationResult();
    await continueToSections(user);

    await screen.findByText('Choose what goes into your report');

    const execSummary = screen.getByLabelText('Include Executive summary');
    expect(execSummary).toBeChecked();
    const reconciliation = screen.getByLabelText('Include Installed vs. telemetry reconciliation');
    expect(reconciliation).toBeChecked();
    const unobserved = screen.getByLabelText('Include Meters not observed in the selected period');
    expect(unobserved).toBeChecked();

    const hesSummary = screen.getByLabelText('Include HES communication summary');
    expect(hesSummary).toBeDisabled();
    expect(hesSummary).not.toBeChecked();
    const exceptions = screen.getByLabelText('Include Meter-level exception details');
    expect(exceptions).toBeDisabled();
    const registration = screen.getByLabelText('Include Registration data');
    expect(registration).toBeDisabled();

    expect(screen.getByRole('button', { name: 'Continue to preview' })).toBeEnabled();

    await user.click(execSummary);
    await user.click(reconciliation);
    await user.click(unobserved);
    expect(screen.getByRole('button', { name: 'Continue to preview' })).toBeDisabled();
  });

  test('does not default-select needs-attention sections but leaves them opt-in', async () => {
    const user = userEvent.setup();
    mocks.validateReconciliation.mockResolvedValue(
      buildValidation({
        status: 'needs_attention',
        matching: {
          ...buildValidation().matching,
          matchQuality: 'no_overlap',
          matchPercentage: 0,
          matchedInstalledMeters: 0,
          installedNotObserved: 100,
          telemetryOnlyMeters: 0,
        },
        sections: {
          ...buildValidation().sections,
          reconciliation: {
            status: 'needs_attention',
            summary: 'No installed meter IDs were observed in the selected telemetry window.',
            notes: [],
          },
        },
        unobservedMeters: { count: 100, sample: [], truncated: false },
        blockers: [
          {
            code: 'zero_overlap_requires_confirmation',
            message: 'No installed meters were observed in the selected period. Confirm this is expected before relying on the report.',
          },
        ],
      }),
    );
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);

    const blockerPanel = await screen.findByRole('alert');
    expect(blockerPanel).toHaveTextContent('Blockers (1)');
    expect(blockerPanel).toHaveTextContent('No installed meters were observed in the selected period.');
    expect(screen.getAllByText('Needs attention').length).toBeGreaterThan(0);

    await continueToSections(user);
    await screen.findByText('Choose what goes into your report');

    const reconciliation = screen.getByLabelText('Include Installed vs. telemetry reconciliation');
    expect(reconciliation).toBeEnabled();
    expect(reconciliation).not.toBeChecked();
  });

  test('invalidates stale validation when a source selection changes', async () => {
    const user = userEvent.setup();
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);
    await waitForValidationResult();
    expect(mocks.validateReconciliation).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.selectOptions(screen.getByLabelText('Telemetry meter ID column'), 'reading_ts');

    await continueToCheck(user);
    await waitFor(() => expect(mocks.validateReconciliation).toHaveBeenCalledTimes(2));
    expect(mocks.validateReconciliation.mock.calls[1][0].telemetry.fields.meterId).toBe('reading_ts');
    expect(mocks.validateReconciliation.mock.calls[1][0].installation.fields.meterId).toBe('meter_serial');
  });

  test('disables navigation and shows progress while validation is running', async () => {
    const user = userEvent.setup();
    mocks.validateReconciliation.mockReturnValue(new Promise(() => {}));
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);

    expect(await screen.findByText('Checking your data…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to sections' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  });

  test('previews real server values and never fakes report generation', async () => {
    const user = userEvent.setup();
    renderWizard();

    await fillInstallation(user);
    await fillTelemetry(user, { periodFrom: '2026-01-01', periodTo: '2026-01-31' });
    await continueToCheck(user);
    await waitForValidationResult();
    await continueToSections(user);
    await screen.findByText('Choose what goes into your report');

    expect(screen.getByLabelText('Report title')).toHaveValue('Smart Meter Communication Reconciliation');
    await continueToPreview(user);

    await screen.findByText('Preview your report');
    expect(screen.getByRole('heading', { name: 'Report sections (3)' })).toBeInTheDocument();
    expect(screen.getByText('installation.xlsx › Sheet1')).toBeInTheDocument();
    expect(screen.getByText('telemetry.xlsx › Readings')).toBeInTheDocument();
    expect(screen.getByText(/period 2026-01-01 → 2026-01-31/)).toBeInTheDocument();
    expect(screen.getByText('Preview sample — meters not observed (2 of 40)')).toBeInTheDocument();
    expect(screen.getByText('M-001, M-002')).toBeInTheDocument();
    expect(screen.getByText(/Preview ready · checked/)).toBeInTheDocument();

    expect(screen.getByText('Omitted from this report (3)')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Generate report' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
    expect(mocks.generateReconciliationReport).not.toHaveBeenCalled();
    expect(mocks.downloadReconciliationReport).not.toHaveBeenCalled();
    expect(screen.queryByText('Report generated successfully.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Your report is ready/)).not.toBeInTheDocument();
  });

  test('exposes dialog semantics, labelled controls and wizard progress', async () => {
    const user = userEvent.setup();
    renderWizard();

    const dialog = await screen.findByRole('dialog', { name: 'Create reconciliation report' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByLabelText('Wizard progress')).toBeInTheDocument();

    await fillInstallation(user);
    await fillTelemetry(user);
    await continueToCheck(user);
    await waitForValidationResult();

    expect(screen.getByLabelText('Confirm same meter identity')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-check data' })).toBeInTheDocument();

    await continueToSections(user);
    await screen.findByText('Choose what goes into your report');
    expect(screen.getByLabelText('Include Executive summary')).toBeInTheDocument();
    expect(screen.getByLabelText('Report title')).toBeInTheDocument();
  });

  describe('report generation and export', () => {
    test('generates only after the user clicks Generate and sends sources, title and sections', async () => {
      const user = userEvent.setup();
      renderWizard();
      await completeToPreview(user);

      await user.click(screen.getByRole('button', { name: 'Generate report' }));

      await screen.findByText('Report generated from the current data check.');
      expect(mocks.generateReconciliationReport).toHaveBeenCalledTimes(1);
      expect(mocks.generateReconciliationReport).toHaveBeenCalledWith(
        expect.objectContaining({
          installation: expect.objectContaining({ datasetId: 'ds-install' }),
          telemetry: expect.objectContaining({ datasetId: 'ds-telemetry' }),
          confirmSameMeterIdentity: false,
          title: 'Smart Meter Communication Reconciliation',
          sections: expect.arrayContaining(['execSummary', 'reconciliation', 'unobservedMeters']),
        }),
      );
      expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled();
    });

    test('shows a generation failure without losing the title and section selections', async () => {
      const user = userEvent.setup();
      renderWizard();
      await completeToPreview(user);

      mocks.generateReconciliationReport.mockRejectedValueOnce(new Error('blocked'));

      await user.click(screen.getByRole('button', { name: 'Generate report' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('The report could not be generated.');
      expect(alert).toHaveTextContent('We couldn’t create the report. Check the selected data and try again.');
      expect(screen.getByLabelText('Report title')).toHaveValue('Smart Meter Communication Reconciliation');
      expect(screen.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
      expect(screen.getByText('Omitted from this report (3)')).toBeInTheDocument();

      mocks.generateReconciliationReport.mockResolvedValue(buildGeneratedReport());
      await user.click(screen.getByRole('button', { name: 'Generate report' }));
      await screen.findByText('Report generated from the current data check.');
    });

    test('marks the generated report stale when the title changes afterwards', async () => {
      const user = userEvent.setup();
      renderWizard();
      await completeToPreview(user);

      await user.click(screen.getByRole('button', { name: 'Generate report' }));
      await screen.findByText('Report generated from the current data check.');

      fireEvent.change(screen.getByLabelText('Report title'), {
        target: { value: 'Quarterly Comms Audit' },
      });

      await screen.findByText('Report generated — selections changed since.');
      expect(screen.getByText(/Title or sections changed after generating/)).toBeInTheDocument();
    });

    test('downloads in the selected format after generation', async () => {
      const user = userEvent.setup();
      renderWizard();
      await completeToPreview(user);

      expect(screen.getByRole('button', { name: 'Download PDF' })).toBeDisabled();

      await user.click(screen.getByRole('button', { name: 'Generate report' }));
      await screen.findByText('Report generated from the current data check.');

      await user.click(screen.getByRole('button', { name: 'Download PDF' }));
      await waitFor(() => expect(mocks.downloadReconciliationReport).toHaveBeenCalledTimes(1));
      expect(mocks.downloadReconciliationReport).toHaveBeenCalledWith(
        'pdf',
        expect.objectContaining({
          title: 'Smart Meter Communication Reconciliation',
          sections: expect.arrayContaining(['execSummary', 'reconciliation']),
        }),
      );

      await user.selectOptions(screen.getByLabelText('Report format'), 'xlsx');
      await user.click(screen.getByRole('button', { name: 'Download XLSX' }));
      await waitFor(() => expect(mocks.downloadReconciliationReport).toHaveBeenCalledTimes(2));
      expect(mocks.downloadReconciliationReport).toHaveBeenLastCalledWith(
        'xlsx',
        expect.objectContaining({ sections: expect.any(Array) }),
      );
    });

    test('notifies the parent after a successful history download only', async () => {
      const user = userEvent.setup();
      const onHistoryUpdated = vi.fn();
      renderWizard(vi.fn(), { onHistoryUpdated });
      await completeToPreview(user);

      await user.click(screen.getByRole('button', { name: 'Generate report' }));
      await screen.findByText('Report generated from the current data check.');

      mocks.downloadReconciliationReport.mockRejectedValueOnce(new Error('network down'));
      await user.click(screen.getByRole('button', { name: 'Download PDF' }));
      await screen.findByRole('alert');
      expect(onHistoryUpdated).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Download PDF' }));
      await waitFor(() => expect(onHistoryUpdated).toHaveBeenCalledTimes(1));

      await user.selectOptions(screen.getByLabelText('Report format'), 'csv');
      await user.click(screen.getByRole('button', { name: 'Download CSV' }));
      await waitFor(() => expect(onHistoryUpdated).toHaveBeenCalledTimes(2));
    });

    test('reports a download failure and keeps the wizard usable', async () => {
      const user = userEvent.setup();
      renderWizard();
      await completeToPreview(user);

      await user.click(screen.getByRole('button', { name: 'Generate report' }));
      await screen.findByText('Report generated from the current data check.');

      mocks.downloadReconciliationReport.mockRejectedValueOnce(new Error('network down'));

      await user.click(screen.getByRole('button', { name: 'Download PDF' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('The report could not be generated.');
      expect(alert).toHaveTextContent('We couldn’t download the PDF report. Try again.');
      expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled();
      expect(screen.getByText('Report generated from the current data check.')).toBeInTheDocument();
    });
  });
});
