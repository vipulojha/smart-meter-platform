import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getApiErrorMessage } from '../../services/apiClient';
import { fetchUploads } from '../../services/uploadService';
import { fetchAnalyticsMetadata } from '../../services/analyticsService';
import {
  RECONCILIATION_SECTIONS,
  RECONCILIATION_SECTION_STATUS_LABELS,
  validateReconciliation,
  generateReconciliationReport,
  downloadReconciliationReport,
} from '../../services/reportService';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import Select from '../ui/Select';
import Input from '../ui/Input';
import Spinner from '../ui/Spinner';
import StatCard from '../ui/StatCard';

const STEP_LABELS = ['Choose sources', 'Check data', 'Customize', 'Preview'];
const DEFAULT_TITLE = 'Smart Meter Communication Reconciliation';
const SUPPORTED_SECTION_STATUSES = new Set(['ready', 'ready_with_limitations']);

const emptySource = () => ({ datasetId: '', worksheet: '', meterId: '', installedOn: '' });

function emptySources() {
  return {
    installation: emptySource(),
    telemetry: { ...emptySource(), timestamp: '', periodFrom: '', periodTo: '' },
    hes: {
      enabled: false,
      datasetId: '',
      worksheet: '',
      level: 'fleet_aggregate',
      date: '',
      installed: '',
      communicating: '',
      nonCommunicating: '',
      meterId: '',
      status: '',
    },
    registration: { enabled: false, datasetId: '', worksheet: '', meterNumber: '', replacedMeter: '' },
  };
}

function statusBadgeVariant(status) {
  if (status === 'ready') return 'success';
  if (status === 'ready_with_limitations') return 'warning';
  if (status === 'needs_attention') return 'error';
  return 'neutral';
}

function formatNumber(value) {
  return value == null ? '—' : Number(value).toLocaleString();
}

function statusLabel(status) {
  return RECONCILIATION_SECTION_STATUS_LABELS[status] || status || 'Unknown';
}

export default function ReportWizard({ open, onClose, onHistoryUpdated }) {
  const [step, setStep] = useState(1);
  const [uploads, setUploads] = useState([]);
  const [uploadsLoading, setUploadsLoading] = useState(false);
  const [uploadsError, setUploadsError] = useState('');
  const [metadataByDataset, setMetadataByDataset] = useState({});
  const [metadataLoadingId, setMetadataLoadingId] = useState('');
  const [metadataErrors, setMetadataErrors] = useState({});
  const [sources, setSources] = useState(emptySources);
  const [confirmSameMeterIdentity, setConfirmSameMeterIdentity] = useState(false);
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [selectedSections, setSelectedSections] = useState([]);
  const [validation, setValidation] = useState(null);
  const [validating, setValidating] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [exportFormat, setExportFormat] = useState('pdf');
  const [generating, setGenerating] = useState(false);
  const [generatedReport, setGeneratedReport] = useState(null);
  const [exportError, setExportError] = useState('');
  const validatingRef = useRef(false);
  const generatingRef = useRef(false);

  const closeWizard = useCallback(() => {
    if (validatingRef.current) return;
    onClose?.();
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setUploadsLoading(true);
    setUploadsError('');
    fetchUploads()
      .then((rows) => {
        if (active) setUploads(rows || []);
      })
      .catch((error) => {
        if (active) setUploadsError(getApiErrorMessage(error, 'We couldn’t load your datasets. Refresh the page and try again.'));
      })
      .finally(() => {
        if (active) setUploadsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setStep(1);
      setSources(emptySources());
      setConfirmSameMeterIdentity(false);
      setTitle(DEFAULT_TITLE);
      setSelectedSections([]);
      setValidation(null);
      setValidationError('');
      setExportFormat('pdf');
      setGeneratedReport(null);
      setExportError('');
      setMetadataByDataset({});
      setMetadataErrors({});
    }
  }, [open]);

  const loadMetadata = useCallback(async (datasetId) => {
    if (!datasetId) return;
    setMetadataByDataset((current) => (current[datasetId] ? current : current));
    setMetadataLoadingId(datasetId);
    setMetadataErrors((current) => {
      const next = { ...current };
      delete next[datasetId];
      return next;
    });
    try {
      const metadata = await fetchAnalyticsMetadata(datasetId);
      setMetadataByDataset((current) => ({ ...current, [datasetId]: metadata }));
    } catch (error) {
      setMetadataErrors((current) => ({
        ...current,
        [datasetId]: getApiErrorMessage(error, 'We couldn’t load the sheets and columns for this dataset. Try selecting it again.'),
      }));
    } finally {
      setMetadataLoadingId('');
    }
  }, []);

  const invalidateValidation = useCallback(() => {
    setValidation(null);
    setValidationError('');
    setSelectedSections([]);
    setGeneratedReport(null);
    setExportError('');
  }, []);

  const patchSource = useCallback(
    (role, patch, { resetWorksheet = false } = {}) => {
      setSources((current) => {
        const nextSource = { ...current[role], ...patch };
        if (resetWorksheet) {
          nextSource.worksheet = '';
          if (role === 'installation' || role === 'telemetry') {
            nextSource.meterId = '';
            if (role === 'installation') nextSource.installedOn = '';
            if (role === 'telemetry') {
              nextSource.timestamp = '';
              nextSource.periodFrom = '';
              nextSource.periodTo = '';
            }
          }
          if (role === 'hes') {
            nextSource.date = '';
            nextSource.installed = '';
            nextSource.communicating = '';
            nextSource.nonCommunicating = '';
            nextSource.meterId = '';
            nextSource.status = '';
          }
          if (role === 'registration') {
            nextSource.meterNumber = '';
            nextSource.replacedMeter = '';
          }
        }
        return { ...current, [role]: nextSource };
      });
      invalidateValidation();
      const datasetId = patch.datasetId;
      if (datasetId !== undefined) loadMetadata(datasetId);
    },
    [invalidateValidation, loadMetadata],
  );

  const metadataFor = useCallback(
    (datasetId) => (datasetId ? metadataByDataset[datasetId] : null),
    [metadataByDataset],
  );

  const sheetFor = useCallback(
    (role) => {
      const source = sources[role];
      const metadata = metadataFor(source.datasetId);
      if (!metadata?.sheets?.length) return null;
      return metadata.sheets.find((sheet) => sheet.sheetName === source.worksheet) || null;
    },
    [metadataFor, sources],
  );

  const fieldOptions = useCallback(
    (role) => {
      const sheet = sheetFor(role);
      if (!sheet?.fields?.length) return [];
      return sheet.fields.map((field) => ({
        value: field.key,
        label: `${field.label || field.key} (${field.classification || field.inferredType || 'unknown'})`,
      }));
    },
    [sheetFor],
  );

  const worksheetOptions = useCallback(
    (role) => {
      const metadata = metadataFor(sources[role].datasetId);
      return (metadata?.sheets || []).map((sheet) => ({
        value: sheet.sheetName,
        label: `${sheet.sheetName} (${formatNumber(sheet.rowCount)} rows)`,
      }));
    },
    [metadataFor, sources],
  );

  const numericFieldSelected = useCallback(
    (role, fieldKey) => {
      if (!fieldKey) return false;
      const sheet = sheetFor(role);
      const field = sheet?.fields?.find((candidate) => candidate.key === fieldKey);
      return field?.classification === 'numeric' || /number/i.test(field?.inferredType || '');
    },
    [sheetFor],
  );

  const uploadOptions = useMemo(
    () => uploads.map((upload) => ({ value: upload.id, label: upload.originalName })),
    [uploads],
  );

  const installationReady = Boolean(
    sources.installation.datasetId && sources.installation.worksheet && sources.installation.meterId,
  );
  const telemetryReady = Boolean(
    sources.telemetry.datasetId && sources.telemetry.worksheet && sources.telemetry.meterId,
  );
  const hesReady = !sources.hes.enabled || Boolean(sources.hes.datasetId && sources.hes.worksheet);
  const registrationReady =
    !sources.registration.enabled || Boolean(sources.registration.datasetId && sources.registration.worksheet);
  const stepOneReady = installationReady && telemetryReady && hesReady && registrationReady;

  const buildRequest = useCallback(() => {
    const request = {
      installation: {
        datasetId: sources.installation.datasetId,
        worksheet: sources.installation.worksheet,
        fields: {
          meterId: sources.installation.meterId,
          ...(sources.installation.installedOn ? { installedOn: sources.installation.installedOn } : {}),
        },
      },
      telemetry: {
        datasetId: sources.telemetry.datasetId,
        worksheet: sources.telemetry.worksheet,
        fields: {
          meterId: sources.telemetry.meterId,
          ...(sources.telemetry.timestamp ? { timestamp: sources.telemetry.timestamp } : {}),
        },
        ...(sources.telemetry.periodFrom || sources.telemetry.periodTo
          ? {
              period: {
                ...(sources.telemetry.periodFrom ? { from: sources.telemetry.periodFrom } : {}),
                ...(sources.telemetry.periodTo ? { to: sources.telemetry.periodTo } : {}),
              },
            }
          : {}),
      },
      confirmSameMeterIdentity,
    };
    if (sources.hes.enabled) {
      request.hes = {
        datasetId: sources.hes.datasetId,
        worksheet: sources.hes.worksheet,
        ...(sources.hes.level ? { level: sources.hes.level } : {}),
        fields: {
          ...(sources.hes.date ? { date: sources.hes.date } : {}),
          ...(sources.hes.installed ? { installed: sources.hes.installed } : {}),
          ...(sources.hes.communicating ? { communicating: sources.hes.communicating } : {}),
          ...(sources.hes.nonCommunicating ? { nonCommunicating: sources.hes.nonCommunicating } : {}),
          ...(sources.hes.meterId ? { meterId: sources.hes.meterId } : {}),
          ...(sources.hes.status ? { status: sources.hes.status } : {}),
        },
      };
    }
    if (sources.registration.enabled) {
      request.registration = {
        datasetId: sources.registration.datasetId,
        worksheet: sources.registration.worksheet,
        fields: {
          ...(sources.registration.meterNumber ? { meterNumber: sources.registration.meterNumber } : {}),
          ...(sources.registration.replacedMeter ? { replacedMeter: sources.registration.replacedMeter } : {}),
        },
      };
    }
    return request;
  }, [confirmSameMeterIdentity, sources]);

  const applyValidationResult = useCallback((result) => {
    setValidation(result);
    const defaults = RECONCILIATION_SECTIONS.filter((section) =>
      SUPPORTED_SECTION_STATUSES.has(result.sections?.[section.id]?.status),
    ).map((section) => section.id);
    setSelectedSections(defaults);
  }, []);

  const runValidation = useCallback(async (overrides = {}) => {
    if (validatingRef.current) return;
    validatingRef.current = true;
    setValidating(true);
    setValidationError('');
    try {
      const result = await validateReconciliation({ ...buildRequest(), ...overrides });
      applyValidationResult(result);
    } catch (error) {
      setValidation(null);
      setSelectedSections([]);
      setValidationError(getApiErrorMessage(error, 'We couldn’t check the selected data. Review your selections and try again.'));
    } finally {
      validatingRef.current = false;
      setValidating(false);
    }
  }, [applyValidationResult, buildRequest]);

  const goToCheckStep = () => {
    setStep(2);
    runValidation();
  };

  const buildGeneratePayload = useCallback(
    () => ({ ...buildRequest(), title, sections: selectedSections }),
    [buildRequest, selectedSections, title],
  );

  const runGenerate = useCallback(async () => {
    if (generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setExportError('');
    try {
      const reportData = await generateReconciliationReport(buildGeneratePayload());
      setGeneratedReport(reportData);
    } catch (error) {
      setGeneratedReport(null);
      setExportError(getApiErrorMessage(error, 'We couldn’t create the report. Check the selected data and try again.'));
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  }, [buildGeneratePayload]);

  const runDownload = useCallback(async () => {
    if (generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setExportError('');
    try {
      await downloadReconciliationReport(exportFormat, buildGeneratePayload());
      // The server persisted a history entry for this artifact; let the page refresh.
      onHistoryUpdated?.();
    } catch (error) {
      setExportError(getApiErrorMessage(error, `We couldn’t download the ${exportFormat.toUpperCase()} report. Try again.`));
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  }, [buildGeneratePayload, exportFormat, onHistoryUpdated]);

  const busy = validating || uploadsLoading || generating;

  const toggleSection = (sectionId) => {
    setSelectedSections((current) =>
      current.includes(sectionId) ? current.filter((id) => id !== sectionId) : [...current, sectionId],
    );
  };

  const result = validation;
  const matching = result?.matching || null;
  const overallStatus = result?.status || null;
  const currentFingerprint = JSON.stringify({
    title: title.trim() || DEFAULT_TITLE,
    sections: [...selectedSections].sort().join(','),
  });
  const generatedStale = Boolean(
    generatedReport &&
      JSON.stringify({
        title: generatedReport.report?.title ?? '',
        sections: [...(generatedReport.report?.selectedSections ?? [])].sort().join(','),
      }) !== currentFingerprint,
  );

  return (
    <Modal
      open={open}
      title="Create reconciliation report"
      size="xl"
      onClose={closeWizard}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-on-surface-variant">
            {step > 1 ? 'Your selections are saved if you go back.' : 'Choose installation data and telemetry data to continue.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={closeWizard} disabled={busy}>
              Cancel
            </Button>
            {step > 1 ? (
              <Button
                variant="outline"
                onClick={() => setStep((current) => Math.max(1, current - 1))}
                disabled={busy}
              >
                Back
              </Button>
            ) : null}
            {step === 1 ? (
              <Button onClick={goToCheckStep} disabled={!stepOneReady || uploadsLoading}>
                Continue to data check
              </Button>
            ) : null}
            {step === 2 ? (
              <Button onClick={() => setStep(3)} disabled={!result || validating}>
                Continue to sections
              </Button>
            ) : null}
            {step === 3 ? (
              <Button onClick={() => setStep(4)} disabled={selectedSections.length === 0}>
                Continue to preview
              </Button>
            ) : null}
            {step === 4 ? (
              <Button variant="outline" onClick={() => setStep(3)}>
                Back to sections
              </Button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-xs text-on-surface-variant">
          This report checks the selected installation and telemetry data, with optional HES and registration details. Each source is summarized separately.
        </p>
        <StepIndicator step={step} />

        {step === 1 ? (
          <div className="space-y-5">
            <div>
              <h3 className="text-base font-semibold text-on-surface">Choose your data</h3>
              <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                Select the datasets and sheets you want to use. We&apos;ll check what can be reported before generating anything.
              </p>
            </div>

            {uploadsError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-800" role="alert">
                {uploadsError}
              </div>
            ) : null}

            {uploadsLoading ? (
              <div className="flex items-center gap-2 text-xs text-on-surface-variant" role="status">
                <Spinner size="sm" /> Loading datasets…
              </div>
            ) : uploads.length === 0 && !uploadsError ? (
              <div className="rounded-lg border border-dashed border-outline-variant/40 p-4 text-xs text-on-surface-variant">
                No datasets are available yet. Upload installation and telemetry workbooks first, then return to this wizard.
              </div>
            ) : null}

            <SourceBlock
              heading="A. Installed meters"
              description="The list of installed meters according to your installation workbook. Required."
              required
            >
              <DatasetSelect
                label="Installation dataset"
                value={sources.installation.datasetId}
                options={uploadOptions}
                disabled={uploadsLoading}
                onChange={(value) => patchSource('installation', { datasetId: value }, { resetWorksheet: true })}
              />
              <WorksheetSelect
                role="installation"
                label="Installation sheet"
                value={sources.installation.worksheet}
                options={worksheetOptions('installation')}
                loading={metadataLoadingId === sources.installation.datasetId}
                error={metadataErrors[sources.installation.datasetId]}
                disabled={!sources.installation.datasetId}
                onChange={(value) => patchSource('installation', { worksheet: value })}
              />
              <FieldSelect
                label="Meter ID column"
                value={sources.installation.meterId}
                options={fieldOptions('installation')}
                disabled={!sources.installation.worksheet}
                onChange={(value) => patchSource('installation', { meterId: value })}
              />
              {numericFieldSelected('installation', sources.installation.meterId) ? (
                <NumericIdWarning />
              ) : null}
              <FieldSelect
                label="Installation date column (optional)"
                value={sources.installation.installedOn}
                options={fieldOptions('installation')}
                disabled={!sources.installation.worksheet}
                onChange={(value) => patchSource('installation', { installedOn: value })}
              />
            </SourceBlock>

            <SourceBlock
              heading="B. Telemetry observations"
              description="Meters seen reporting telemetry, with observation timestamps. Required."
              required
            >
              <DatasetSelect
                label="Telemetry dataset"
                value={sources.telemetry.datasetId}
                options={uploadOptions}
                disabled={uploadsLoading}
                onChange={(value) => patchSource('telemetry', { datasetId: value }, { resetWorksheet: true })}
              />
              <WorksheetSelect
                role="telemetry"
                label="Telemetry sheet"
                value={sources.telemetry.worksheet}
                options={worksheetOptions('telemetry')}
                loading={metadataLoadingId === sources.telemetry.datasetId}
                error={metadataErrors[sources.telemetry.datasetId]}
                disabled={!sources.telemetry.datasetId}
                onChange={(value) => patchSource('telemetry', { worksheet: value })}
              />
              <FieldSelect
                label="Telemetry meter ID column"
                value={sources.telemetry.meterId}
                options={fieldOptions('telemetry')}
                disabled={!sources.telemetry.worksheet}
                onChange={(value) => patchSource('telemetry', { meterId: value })}
              />
              {numericFieldSelected('telemetry', sources.telemetry.meterId) ? <NumericIdWarning /> : null}
              <FieldSelect
                label="Observation date and time column (optional)"
                value={sources.telemetry.timestamp}
                options={fieldOptions('telemetry')}
                disabled={!sources.telemetry.worksheet}
                onChange={(value) => patchSource('telemetry', { timestamp: value })}
              />
              <Input
                label="Observation period from (optional)"
                type="date"
                value={sources.telemetry.periodFrom}
                disabled={!sources.telemetry.worksheet}
                onChange={(event) => patchSource('telemetry', { periodFrom: event.target.value })}
              />
              <Input
                label="Observation period to (optional)"
                type="date"
                value={sources.telemetry.periodTo}
                disabled={!sources.telemetry.worksheet}
                onChange={(event) => patchSource('telemetry', { periodTo: event.target.value })}
              />
            </SourceBlock>

            <SourceBlock
              heading="C. HES communication data (optional)"
              description="HES data can show daily totals or the latest status for each meter."
            >
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-outline-variant/30 bg-surface-container-low/40 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-outline-variant/50 text-primary focus:ring-primary"
                  checked={sources.hes.enabled}
                  onChange={(event) => patchSource('hes', { enabled: event.target.checked })}
                />
                <span>
                  <span className="block text-xs font-semibold text-on-surface">Include HES communication data</span>
                  <span className="block text-[11px] text-on-surface-variant">
                    Adds daily totals or per-meter status to the report.
                  </span>
                </span>
              </label>
              {sources.hes.enabled ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <DatasetSelect
                    label="HES dataset"
                    value={sources.hes.datasetId}
                    options={uploadOptions}
                    disabled={uploadsLoading}
                    onChange={(value) => patchSource('hes', { datasetId: value }, { resetWorksheet: true })}
                  />
                  <WorksheetSelect
                    role="hes"
                    label="HES sheet"
                    value={sources.hes.worksheet}
                    options={worksheetOptions('hes')}
                    loading={metadataLoadingId === sources.hes.datasetId}
                    error={metadataErrors[sources.hes.datasetId]}
                    disabled={!sources.hes.datasetId}
                    onChange={(value) => patchSource('hes', { worksheet: value })}
                  />
                  <Select
                    label="HES data type"
                    value={sources.hes.level}
                    onChange={(event) => patchSource('hes', { level: event.target.value })}
                    disabled={!sources.hes.worksheet}
                  >
                    <option value="fleet_aggregate">Daily totals for all meters</option>
                    <option value="meter_level">Status for each meter</option>
                  </Select>
                  <FieldSelect
                label="Reporting date column"
                    value={sources.hes.date}
                    options={fieldOptions('hes')}
                    disabled={!sources.hes.worksheet}
                    onChange={(value) => patchSource('hes', { date: value })}
                  />
                  {sources.hes.level === 'meter_level' ? (
                    <>
                      <FieldSelect
                    label="HES meter ID column"
                        value={sources.hes.meterId}
                        options={fieldOptions('hes')}
                        disabled={!sources.hes.worksheet}
                        onChange={(value) => patchSource('hes', { meterId: value })}
                      />
                      <FieldSelect
                label="HES status column"
                        value={sources.hes.status}
                        options={fieldOptions('hes')}
                        disabled={!sources.hes.worksheet}
                        onChange={(value) => patchSource('hes', { status: value })}
                      />
                    </>
                  ) : (
                    <>
                      <FieldSelect
                label="Installed count column"
                        value={sources.hes.installed}
                        options={fieldOptions('hes')}
                        disabled={!sources.hes.worksheet}
                        onChange={(value) => patchSource('hes', { installed: value })}
                      />
                      <FieldSelect
                label="Communicating meter count column"
                        value={sources.hes.communicating}
                        options={fieldOptions('hes')}
                        disabled={!sources.hes.worksheet}
                        onChange={(value) => patchSource('hes', { communicating: value })}
                      />
                      <FieldSelect
                label="Meters without observed communication column"
                        value={sources.hes.nonCommunicating}
                        options={fieldOptions('hes')}
                        disabled={!sources.hes.worksheet}
                        onChange={(value) => patchSource('hes', { nonCommunicating: value })}
                      />
                    </>
                  )}
                </div>
              ) : null}
            </SourceBlock>

            <SourceBlock
              heading="D. Registration data (optional)"
              description="A separate registration list. It stays supplementary and separate unless its relationship to other data has been checked."
            >
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-outline-variant/30 bg-surface-container-low/40 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-outline-variant/50 text-primary focus:ring-primary"
                  checked={sources.registration.enabled}
                  onChange={(event) => patchSource('registration', { enabled: event.target.checked })}
                />
                <span>
                  <span className="block text-xs font-semibold text-on-surface">Include registration data</span>
                  <span className="block text-[11px] text-on-surface-variant">
                    This information stays separate. It does not change installed-meter or observed-meter totals.
                  </span>
                </span>
              </label>
              {sources.registration.enabled ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <DatasetSelect
                    label="Registration dataset"
                    value={sources.registration.datasetId}
                    options={uploadOptions}
                    disabled={uploadsLoading}
                    onChange={(value) => patchSource('registration', { datasetId: value }, { resetWorksheet: true })}
                  />
                  <WorksheetSelect
                    role="registration"
                    label="Registration sheet"
                    value={sources.registration.worksheet}
                    options={worksheetOptions('registration')}
                    loading={metadataLoadingId === sources.registration.datasetId}
                    error={metadataErrors[sources.registration.datasetId]}
                    disabled={!sources.registration.datasetId}
                    onChange={(value) => patchSource('registration', { worksheet: value })}
                  />
                  <FieldSelect
                    label="Meter number column"
                    value={sources.registration.meterNumber}
                    options={fieldOptions('registration')}
                    disabled={!sources.registration.worksheet}
                    onChange={(value) => patchSource('registration', { meterNumber: value })}
                  />
                  <FieldSelect
                    label="Replacement meter column"
                    value={sources.registration.replacedMeter}
                    options={fieldOptions('registration')}
                    disabled={!sources.registration.worksheet}
                    onChange={(value) => patchSource('registration', { replacedMeter: value })}
                  />
                </div>
              ) : null}
            </SourceBlock>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-5">
            <div>
              <h3 className="text-base font-semibold text-on-surface">Check your data</h3>
              <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                We&apos;ve inspected your selected sources. Review the results and resolve any issues before choosing report sections.
              </p>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-outline-variant/40 bg-surface-container-low/50 p-4">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-outline-variant/50 text-primary focus:ring-primary"
                checked={confirmSameMeterIdentity}
                onChange={(event) => {
                  const confirmed = event.target.checked;
                  setConfirmSameMeterIdentity(confirmed);
                  runValidation({ confirmSameMeterIdentity: confirmed });
                }}
                aria-label="Confirm same meter identity"
              />
              <span>
                <span className="block text-xs font-semibold text-on-surface">
                  I confirm that these selected fields represent the same meter identifier in both datasets.
                </span>
                <span className="block text-[11px] leading-relaxed text-on-surface-variant">
                  This is your confirmation of the relationship between the chosen columns. It is not proof of identity inferred from similar field names, and match counts stay informational until you confirm.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => runValidation()} loading={validating} disabled={validating}>
                {result ? 'Re-check data' : 'Check data'}
              </Button>
              {validating ? (
                <span className="flex items-center gap-2 text-xs text-on-surface-variant" role="status">
                  <Spinner size="sm" /> Checking your data…
                </span>
              ) : null}
            </div>

            {validationError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-800" role="alert">
                <p className="font-semibold">The data check could not be completed.</p>
                <p className="mt-1">{validationError}</p>
                <p className="mt-1 text-[11px]">Your selections are preserved. Fix the issue if possible, then check again.</p>
                <Button variant="outline" size="sm" className="mt-2" onClick={() => runValidation()}>
                  Retry check
                </Button>
              </div>
            ) : null}

            {result ? <ValidationSummary result={result} /> : null}
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-5">
            <div>
              <h3 className="text-base font-semibold text-on-surface">Choose what goes into your report</h3>
              <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                  Sections with enough information to create a report start selected. Sections that need more data stay unavailable until you add it.
              </p>
            </div>

            <Input
              label="Report title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
            />

            <div className="grid gap-3 lg:grid-cols-2">
              {RECONCILIATION_SECTIONS.map((section) => {
                const sectionResult = result?.sections?.[section.id] || null;
                const status = sectionResult?.status || 'unavailable';
                const unavailable = status === 'unavailable';
                const checked = selectedSections.includes(section.id);
                return (
                  <label
                    key={section.id}
                    className={[
                      'flex items-start gap-3 rounded-xl border p-4 transition-colors',
                      unavailable
                        ? 'cursor-not-allowed border-outline-variant/20 bg-surface-container-low/30 opacity-70'
                        : 'cursor-pointer border-outline-variant/30 bg-surface-container-lowest hover:border-primary/40',
                    ].join(' ')}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-outline-variant/50 text-primary focus:ring-primary"
                      checked={checked}
                      disabled={unavailable}
                      onChange={() => toggleSection(section.id)}
                      aria-label={`Include ${section.label}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-on-surface">{section.label}</span>
                        <Badge variant={statusBadgeVariant(status)}>{statusLabel(status)}</Badge>
                      </span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-on-surface-variant">{section.description}</span>
                      {status !== 'ready' && sectionResult?.summary ? (
                        <span className="mt-1.5 block text-[11px] italic text-on-surface-variant">{sectionResult.summary}</span>
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>

            <details className="rounded-lg border border-outline-variant/30 bg-surface-container-low/40 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-on-surface">Advanced source-matching details</summary>
              <div className="mt-2 space-y-1 font-mono text-[11px] text-on-surface-variant">
                <p>Mapping basis: {matching?.basis || '—'}</p>
                <p>Mapping confirmed by you: {matching?.identityConfirmed ? 'yes' : 'no'}</p>
                <p>Mapping status: {matching?.status || '—'}{matching?.trusted === false ? ' (counts not fully trusted)' : ''}</p>
                <p>Match quality: {matching?.matchQuality || '—'}</p>
                <p>Installation ID field: {result?.mappingConfirmation?.selectedIdFields?.installation || '—'}</p>
                <p>Telemetry ID field: {result?.mappingConfirmation?.selectedIdFields?.telemetry || '—'}</p>
                {matching?.reasons?.length ? (
                  <ul className="list-disc pl-4">
                    {matching.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </details>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="space-y-5">
            <div>
              <h3 className="text-base font-semibold text-on-surface">Preview your report</h3>
              <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                This preview uses the latest data check. Generate the report to confirm it reflects your current sources and totals before downloading.
              </p>
            </div>

            <Input
              label="Report title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
            />

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusBadgeVariant(overallStatus)}>
                {statusLabel(overallStatus)}
              </Badge>
              <span className="text-[11px] text-on-surface-variant">
                Preview ready · checked {result ? new Date(result.generatedAt).toLocaleString() : '—'}
              </span>
            </div>

            <SourceRecap result={result} sources={sources} />

            <PreviewMetrics result={result} />

            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-on-surface">Report sections ({selectedSections.length})</h4>
              {selectedSections.map((sectionId) => {
                const meta = RECONCILIATION_SECTIONS.find((section) => section.id === sectionId);
                const sectionResult = result?.sections?.[sectionId];
                return (
                  <div key={sectionId} className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-on-surface">{meta?.label || sectionId}</span>
                      <Badge variant={statusBadgeVariant(sectionResult?.status)}>
                        {statusLabel(sectionResult?.status)}
                      </Badge>
                    </div>
                    {sectionResult?.summary ? (
                      <p className="mt-1.5 text-xs leading-relaxed text-on-surface">{sectionResult.summary}</p>
                    ) : null}
                    {sectionResult?.notes?.length ? (
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-on-surface-variant">
                        {sectionResult.notes.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <FindingsPanel result={result} />

            <OmittedSections result={result} selectedSections={selectedSections} />

            <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
              <p className="text-xs font-semibold text-on-surface">Generate and export your report</p>
              <p className="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-on-surface-variant">
                We check your selected sources again each time you create or download a report. Generate the report to confirm the latest results, then choose a format to download it.
              </p>

              <div className="mt-3 flex flex-wrap items-end gap-3">
                <Select
                  label="Report format"
                  value={exportFormat}
                  onChange={(event) => setExportFormat(event.target.value)}
                  disabled={generating}
                >
                  <option value="pdf">PDF</option>
                  <option value="xlsx">XLSX</option>
                  <option value="csv">CSV</option>
                </Select>
                <Button
                  variant="outline"
                  onClick={runGenerate}
                  loading={generating}
                  disabled={generating || selectedSections.length === 0}
                >
                  Generate report
                </Button>
                <Button
                  onClick={runDownload}
                  loading={generating}
                  disabled={generating || !generatedReport}
                >
                  Download {exportFormat.toUpperCase()}
                </Button>
              </div>

              {generating ? (
                <p className="mt-2 flex items-center gap-2 text-[11px] text-on-surface-variant" role="status">
                  <Spinner size="sm" /> Generating — checking your data again…
                </p>
              ) : null}

              {generatedReport && !generating ? (
                <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900" role="status">
                  <p className="font-semibold">
                    {generatedStale
                      ? 'Report generated — selections changed since.'
                      : 'Report generated from the current data check.'}
                  </p>
                  <p className="mt-0.5 text-[11px]">
                    {generatedReport.report?.status === 'ready'
                      ? 'All selected sections were ready.'
                      : 'Some selected sections carry limitations — see the warnings above.'}{' '}
                    The exported file includes the complete lists of meters not observed and exceptions. This preview shows a sample.
                  </p>
                  {generatedStale ? (
                    <p className="mt-1 text-[11px] italic">
                      Title or sections changed after generating. Generate again to refresh before downloading.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {exportError ? (
                <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-800" role="alert">
                  <p className="font-semibold">The report could not be generated.</p>
                  <p className="mt-1">{exportError}</p>
                  <p className="mt-1 text-[11px]">Your title and section selections are preserved. Adjust them if possible, then generate again.</p>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function StepIndicator({ step }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 border-b border-outline-variant/20 pb-3" aria-label="Wizard progress">
      {STEP_LABELS.map((label, index) => {
        const stepNumber = index + 1;
        const current = stepNumber === step;
        const done = stepNumber < step;
        return (
          <li
            key={label}
            className={[
              'flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold',
              current
                ? 'bg-primary text-primary-content'
                : done
                  ? 'bg-emerald-500/10 text-emerald-700 border border-emerald-500/30'
                  : 'bg-surface-container-low text-on-surface-variant border border-outline-variant/30',
            ].join(' ')}
            aria-current={current ? 'step' : undefined}
          >
            <span aria-hidden="true">{done ? '✓' : stepNumber}</span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

function SourceBlock({ heading, description, required = false, children }) {
  return (
    <section className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4" aria-label={heading}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-on-surface">{heading}</h4>
        {required ? <Badge variant="info">Required</Badge> : <Badge variant="neutral">Optional</Badge>}
      </div>
      <p className="mb-3 text-[11px] leading-relaxed text-on-surface-variant">{description}</p>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function DatasetSelect({ label, value, options, onChange, disabled }) {
  return (
    <Select
      label={label}
      placeholder="Select a dataset"
      value={value}
      options={options}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function WorksheetSelect({ label, value, options, onChange, disabled, loading, error }) {
  return (
    <div>
      <Select
        label={label}
        placeholder="Select a sheet"
        value={value}
        options={options}
        disabled={disabled || loading || !options.length}
        onChange={(event) => onChange(event.target.value)}
        error={error || (!disabled && !loading && !options.length && value === '' && options.length === 0 ? undefined : undefined)}
      />
      {loading ? (
        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-on-surface-variant" role="status">
          <Spinner size="sm" /> Loading sheets…
        </p>
      ) : error ? (
        <p className="mt-1 text-[11px] text-rose-700" role="alert">{error}</p>
      ) : !disabled && !loading && options.length === 0 ? (
        <p className="mt-1 text-[11px] text-on-surface-variant">No worksheets are available for this dataset yet.</p>
      ) : null}
    </div>
  );
}

function FieldSelect({ label, value, options, onChange, disabled }) {
  return (
    <Select
      label={label}
      placeholder="Select a column"
      value={value}
      options={options}
      disabled={disabled || !options.length}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function NumericIdWarning() {
  return (
    <p className="sm:col-span-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] leading-relaxed text-amber-800" role="status">
      <span className="material-symbols-outlined text-amber-600 text-sm" aria-hidden="true">warning</span>
      <span>
        This field is numeric. If meter IDs were stored as spreadsheet numbers, leading zeros may already have been lost during parsing — the original zeros cannot be recovered here. Prefer a text-formatted ID column when one exists.
      </span>
    </p>
  );
}

function ValidationSummary({ result }) {
  const installation = result.sources?.installation?.summary || null;
  const telemetry = result.sources?.telemetry?.summary || null;
  const hes = result.sources?.hes?.summary || null;
  const registration = result.sources?.registration?.summary || null;
  const matching = result.matching || {};
  const period = result.sources?.telemetry?.selectedPeriod || null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={statusBadgeVariant(result.status)}>{statusLabel(result.status)}</Badge>
        <span className="text-[11px] text-on-surface-variant">Overall validation status from the server.</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          title="Installed meters"
          value={formatNumber(installation?.uniqueInstalledMeters)}
          trend={
            installation
              ? `${formatNumber(installation.totalRecords)} installation rows · ${formatNumber(installation.invalidIdRecords)} with a blank or invalid Meter ID`
              : 'Installation source unavailable'
          }
        />
        <StatCard
          title="Telemetry-observed meters"
          value={formatNumber(telemetry?.uniqueObservedMeters)}
          trend={
            telemetry
              ? `${formatNumber(telemetry.usableRecords)} usable rows out of ${formatNumber(telemetry.totalRecords)} · ${formatNumber(telemetry.uniqueObservedMeters)} different meters observed`
              : 'Telemetry source unavailable'
          }
        />
        <StatCard
          title="Matched installed meters"
          value={matching.uniqueInstalledMeters == null ? '—' : formatNumber(matching.matchedInstalledMeters)}
          trend={
            matching.matchQuality
              ? `Overlap: ${matching.matchPercentage ?? 0}% of installed meters · quality: ${matching.matchQuality.replace(/_/g, ' ')}`
              : 'Matching could not be established'
          }
        />
        <StatCard
          title="Installed, not observed"
          value={formatNumber(matching.installedNotObserved)}
          trend="Installed meters absent from the selected telemetry window"
        />
        <StatCard
          title="Telemetry-only meters"
          value={formatNumber(matching.telemetryOnlyMeters)}
          trend="Observed in telemetry but not in installation records"
        />
        <StatCard
          title="Telemetry period"
          value={period ? `${period.from || '…'} → ${period.to || '…'}` : 'All dates'}
          trend={
            telemetry?.periodWithinCoverage === false
              ? 'Selected period extends beyond the available telemetry dates'
              : 'Scope applied to telemetry observations'
          }
        />
      </div>

      {hes ? (
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-xs font-semibold text-on-surface">HES communication</h4>
            <Badge variant={hes.level === 'meter_level' ? 'info' : 'neutral'}>
              {hes.level === 'meter_level' ? 'HES status by meter' : hes.level === 'fleet_aggregate' ? 'Summary for all meters' : 'Level unclear'}
            </Badge>
            {hes.latestDate ? <span className="font-mono text-[11px] text-on-surface-variant">Latest reporting date: {hes.latestDate}</span> : null}
          </div>
          {hes.counts ? (
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <p className="text-xs text-on-surface"><span className="text-on-surface-variant">Installed (HES):</span> <span className="font-mono font-semibold">{formatNumber(hes.counts.installed)}</span></p>
              <p className="text-xs text-on-surface"><span className="text-on-surface-variant">Communicating:</span> <span className="font-mono font-semibold">{formatNumber(hes.counts.communicating)}</span></p>
              <p className="text-xs text-on-surface"><span className="text-on-surface-variant">Non-communicating:</span> <span className="font-mono font-semibold">{formatNumber(hes.counts.nonCommunicating)}</span></p>
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-on-surface-variant">No communication counts were available from the selected HES snapshot.</p>
          )}
          {hes.level !== 'meter_level' ? (
            <p className="mt-2 text-[11px] italic text-on-surface-variant">
              Daily totals cover the whole site on the latest date; they do not show the status of individual meters.
            </p>
          ) : null}
        </div>
      ) : null}

      {registration ? (
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-xs font-semibold text-on-surface">Registration records</h4>
            <Badge variant="neutral">Additional data · kept separate</Badge>
          </div>
          <p className="mt-1.5 text-[11px] text-on-surface-variant">
            {formatNumber(registration.distinctMeterNumbers)} different meter numbers across {formatNumber(registration.validIdRecords)} rows with a valid Meter ID. Registration data does not change installed or observed totals.
          </p>
        </div>
      ) : null}

      {(installation?.duplicateInstallationIds > 0 || installation?.conflictingInstallationIds > 0 || installation?.suspectNumericIdRecords > 0 || telemetry?.invalidIdRecords > 0) ? (
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4 text-[11px] text-on-surface-variant">
          <h4 className="text-xs font-semibold text-on-surface">Meter ID checks</h4>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
            {installation?.duplicateInstallationIds > 0 ? (
              <li>{formatNumber(installation.duplicateInstallationIds)} installation IDs repeat in identical rows and were counted once ({formatNumber(installation.duplicateExtraRows)} extra rows).</li>
            ) : null}
            {installation?.conflictingInstallationIds > 0 ? (
              <li>{formatNumber(installation.conflictingInstallationIds)} installation IDs have different details and need review.</li>
            ) : null}
            {installation?.suspectNumericIdRecords > 0 ? (
              <li>{formatNumber(installation.suspectNumericIdRecords)} installation IDs were read as numbers and may have lost leading zeros.</li>
            ) : null}
            {telemetry?.invalidIdRecords > 0 ? (
              <li>{formatNumber(telemetry.invalidIdRecords)} telemetry rows have a blank or invalid Meter ID.</li>
            ) : null}
            {telemetry?.invalidTimestampRecords > 0 ? (
              <li>{formatNumber(telemetry.invalidTimestampRecords)} telemetry rows have an unreadable date or time.</li>
            ) : null}
          </ul>
        </div>
      ) : null}

      <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
        <h4 className="text-xs font-semibold text-on-surface">Section readiness</h4>
        <ul className="mt-2 space-y-1.5">
          {RECONCILIATION_SECTIONS.map((section) => {
            const sectionResult = result.sections?.[section.id];
            return (
              <li key={section.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-medium text-on-surface">{section.label}</span>
                <Badge variant={statusBadgeVariant(sectionResult?.status)}>{statusLabel(sectionResult?.status)}</Badge>
                {sectionResult?.status !== 'ready' && sectionResult?.summary ? (
                  <span className="text-on-surface-variant">{sectionResult.summary}</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>

      <FindingsPanel result={result} />
    </div>
  );
}

function FindingsPanel({ result }) {
  const blockers = result?.blockers || [];
  const warnings = result?.warnings || [];
  return (
    <div className="space-y-3">
      {blockers.length ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4" role="alert">
          <h4 className="text-xs font-semibold text-rose-800">Blockers ({blockers.length})</h4>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-rose-800">
            {blockers.map((blocker) => (
              <li key={`${blocker.code}-${blocker.message}`}>{blocker.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {warnings.length ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <h4 className="text-xs font-semibold text-amber-800">Warnings ({warnings.length})</h4>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-amber-800">
            {warnings.map((warning) => (
              <li key={`${warning.code}-${warning.message}`}>{warning.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {!blockers.length && !warnings.length ? (
        <p className="text-[11px] text-on-surface-variant">No blockers or warnings were reported for this selection.</p>
      ) : null}
    </div>
  );
}

function SourceRecap({ result, sources }) {
  const rows = [
    { role: 'Installation', source: result?.sources?.installation, fallback: sources.installation },
    { role: 'Telemetry', source: result?.sources?.telemetry, fallback: sources.telemetry },
    { role: 'HES', source: result?.sources?.hes, fallback: sources.hes },
    { role: 'Registration', source: result?.sources?.registration, fallback: sources.registration },
  ].filter((row) => row.source);

  return (
    <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
      <h4 className="text-xs font-semibold text-on-surface">Selected sources</h4>
      <ul className="mt-2 space-y-1.5 text-[11px] text-on-surface">
        {rows.map((row) => (
          <li key={row.role} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-semibold">{row.role}:</span>
            <span className="font-mono">{row.source.originalName} › {row.source.worksheet}</span>
            {row.source.selectedFields ? (
              <span className="text-on-surface-variant">
                ({Object.entries(row.source.selectedFields).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join(', ') || 'no fields selected'})
              </span>
            ) : null}
            {row.role === 'Telemetry' && row.source.selectedPeriod ? (
              <span className="font-mono text-on-surface-variant">
                period {row.source.selectedPeriod.from || '…'} → {row.source.selectedPeriod.to || '…'}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PreviewMetrics({ result }) {
  const matching = result?.matching || {};
  const hes = result?.sources?.hes?.summary || null;
  const unobserved = result?.unobservedMeters || null;

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-bold uppercase tracking-wider text-on-surface">Key numbers</h4>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Installed meters" value={formatNumber(matching.uniqueInstalledMeters)} />
        <StatCard title="Telemetry-observed meters" value={formatNumber(matching.uniqueTelemetryMeters)} />
        <StatCard title="Matched" value={formatNumber(matching.matchedInstalledMeters)} />
        <StatCard title="Not observed" value={formatNumber(matching.installedNotObserved)} />
        <StatCard title="Telemetry-only" value={formatNumber(matching.telemetryOnlyMeters)} />
        {hes?.counts ? <StatCard title="HES communicating" value={formatNumber(hes.counts.communicating)} trend={`of ${formatNumber(hes.counts.installed)} installed (HES)`} /> : null}
      </div>
      {unobserved?.sample?.length ? (
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <h4 className="text-xs font-semibold text-on-surface">
            Preview sample — meters not observed ({unobserved.sample.length}
            {unobserved.truncated ? ` of ${formatNumber(unobserved.count)}` : ''})
          </h4>
          <p className="mt-1 font-mono text-[11px] break-all text-on-surface-variant">{unobserved.sample.join(', ')}</p>
          {unobserved.truncated ? (
            <p className="mt-1 text-[11px] italic text-on-surface-variant">
              This is a sample, not the full list. The exported PDF, XLSX, and CSV files include the complete list.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function OmittedSections({ result, selectedSections }) {
  const omitted = RECONCILIATION_SECTIONS.filter((section) => !selectedSections.includes(section.id));
  if (!omitted.length) return null;
  return (
    <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
      <h4 className="text-xs font-semibold text-on-surface">Omitted from this report ({omitted.length})</h4>
      <ul className="mt-1.5 space-y-1 text-[11px] text-on-surface-variant">
        {omitted.map((section) => {
          const sectionResult = result?.sections?.[section.id];
          return (
            <li key={section.id}>
              <span className="font-medium text-on-surface">{section.label}</span>
              {' — '}
              {sectionResult?.summary || `Status: ${statusLabel(sectionResult?.status)}.`}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
