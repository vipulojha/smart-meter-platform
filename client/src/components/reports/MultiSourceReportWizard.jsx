import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getApiErrorMessage } from '../../services/apiClient';
import { fetchUploads, uploadFile } from '../../services/uploadService';
import { fetchAnalyticsMetadata } from '../../services/analyticsService';
import {
  downloadMultiSourceReport,
  generateMultiSourceReport,
  prepareMultiSourceReport,
} from '../../services/reportService';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import Select from '../ui/Select';
import Input from '../ui/Input';
import EmptyState from '../ui/EmptyState';

const STEP_LABELS = ['Choose sources', 'Review sources', 'Sections & preview', 'Export'];
const MAX_SOURCES = 8;

function formatCount(value) {
  return value === null || value === undefined ? '—' : Number(value).toLocaleString();
}

function normalizeColumnType(type) {
  const value = String(type || '').toLowerCase();
  if (['number', 'numeric', 'integer', 'decimal'].includes(value)) return 'number';
  if (['date', 'datetime', 'timestamp'].includes(value)) return 'date';
  if (['boolean', 'bool'].includes(value)) return 'boolean';
  if (['text', 'string'].includes(value)) return 'text';
  return value || 'other';
}

function relationshipSummary(sources) {
  if (sources.length < 2) return null;
  const columnMaps = sources.map((source) => new Map((source.columns || []).map((column) => [String(column.key || column.label || '').toLowerCase(), { label: column.label || column.key, type: normalizeColumnType(column.inferredType) }])));
  const sharedKeys = [...columnMaps[0].keys()].filter((key) => columnMaps.every((map) => map.has(key)));
  const compatibleKeys = sharedKeys.filter((key) => {
    const types = columnMaps.map((map) => map.get(key).type);
    return types.every((type) => type === types[0]);
  });
  const incompatibleKeys = sharedKeys.filter((key) => !compatibleKeys.includes(key));
  const candidateIdentifiers = compatibleKeys.filter((key) => /(^|[_\s-])(id|identifier|meter|account|serial|number)([_\s-]|$)/i.test(key));
  return {
    sharedCount: sharedKeys.length,
    compatibleKeys,
    incompatibleKeys,
    candidateIdentifiers,
  };
}

function formatDateRange(source) {
  const range = source.appliedDateRange || source.dateRange;
  if (!range) return 'All dates';
  return `${range.from || '…'} → ${range.to || '…'}`;
}

function sectionLabel(sectionId, index) {
  if (sectionId === 'overview') return 'Overview';
  return `Dataset ${index} details`;
}

export default function MultiSourceReportWizard({ open, onClose, onHistoryUpdated }) {
  const [step, setStep] = useState(1);
  const [uploads, setUploads] = useState([]);
  const [uploadsLoading, setUploadsLoading] = useState(false);
  const [sourceUploading, setSourceUploading] = useState(-1);
  const [sourceUploadError, setSourceUploadError] = useState('');
  const [uploadsError, setUploadsError] = useState('');
  const [metadataCache, setMetadataCache] = useState({});
  const [sources, setSources] = useState([
    { datasetId: '', worksheet: '' },
    { datasetId: '', worksheet: '' },
  ]);
  const [preparation, setPreparation] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState('');
  const [title, setTitle] = useState('');
  const [sections, setSections] = useState([]);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [exportingFormat, setExportingFormat] = useState('');
  const [exportError, setExportError] = useState('');
  const [exportedFile, setExportedFile] = useState('');

  useEffect(() => {
    if (!open) return;
    let active = true;
    async function loadUploads() {
      setUploadsLoading(true);
      try {
        const items = await fetchUploads({ pageSize: 100 });
        if (active) setUploads(items || []);
      } catch (error) {
        if (active) setUploadsError(getApiErrorMessage(error, 'We couldn’t load your datasets. Refresh the page and try again.'));
      } finally {
        if (active) setUploadsLoading(false);
      }
    }
    loadUploads();
    return () => {
      active = false;
    };
  }, [open ]);

  const uploadOptions = (uploads || []).map((upload) => ({
    value: upload.id,
    label: `${upload.originalName} (v${upload.version || 1})`,
  }));

  const ensureMetadata = async (uploadId) => {
    if (!uploadId || metadataCache[uploadId]) return metadataCache[uploadId] || null;
    const metadata = await fetchAnalyticsMetadata(uploadId);
    setMetadataCache((cache) => ({ ...cache, [uploadId]: metadata }));
    return metadata;
  };

  const sheetNamesFor = (uploadId) => metadataCache[uploadId]?.sheets?.map((sheet) => sheet.sheetName) || [];

  const clearPreparation = () => {
    setPreparation(null);
    setPrepareError('');
    setPreview(null);
    setPreviewError('');
    setExportedFile('');
    setExportError('');
  };

  const handleSourceChange = (index, patch) => {
    setSources((current) => current.map((entry, position) => {
      if (position !== index) return entry;
      const next = { ...entry, ...patch };
      if (patch.datasetId !== undefined) {
        next.worksheet = '';
        ensureMetadata(patch.datasetId).catch(() => {
          setUploadsError('We couldn’t load the sheets for this dataset. Try selecting it again.');
        });
      }
      return next;
    }));
    clearPreparation();
  };

  const addSource = () => {
    if (sources.length >= MAX_SOURCES) return;
    setSources((current) => [...current, { datasetId: '', worksheet: '' }]);
    clearPreparation();
  };

  const removeSource = (index) => {
    if (sources.length <= 2) return;
    setSources((current) => current.filter((_, position) => position !== index));
    clearPreparation();
  };

  const moveSource = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= sources.length) return;
    setSources((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    clearPreparation();
  };

  const handleSourceFileSelect = async (event, index) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const extension = `.${file.name.split('.').pop()?.toLowerCase() || ''}`;
    if (!['.csv', '.xlsx'].includes(extension)) {
      setSourceUploadError('Only CSV and XLSX files are supported.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setSourceUploadError('File size must be 25 MB or smaller.');
      return;
    }

    setSourceUploading(index);
    setSourceUploadError('');
    try {
      const response = await uploadFile(file);
      const created = response?.data || response;
      const newDatasetId = created?.id || created?._id;
      if (!newDatasetId) throw new Error('Upload response did not include a dataset reference.');

      const items = await fetchUploads({ pageSize: 100 });
      setUploads(items || []);

      let metadata = null;
      try {
        metadata = await ensureMetadata(newDatasetId);
      } catch {
        setSourceUploadError('The file was uploaded, but we couldn’t load its worksheets yet. Select the dataset and try again.');
      }
      const defaultSheet = metadata?.defaultSheet || metadata?.sheets?.[0]?.sheetName || '';
      setSources((current) => current.map((entry, position) => (position === index
        ? { ...entry, datasetId: newDatasetId, worksheet: defaultSheet }
        : entry)));
      clearPreparation();
    } catch (error) {
      setSourceUploadError(getApiErrorMessage(error, 'We couldn’t upload this file. Check the file and try again.'));
    } finally {
      setSourceUploading(-1);
    }
  };

  const sourcesValid = sources.length >= 2
    && sources.length <= MAX_SOURCES
    && sources.every((entry) => entry.datasetId && entry.worksheet);

  const handlePrepare = async () => {
    setPreparing(true);
    setPrepareError('');
    setPreview(null);
    setPreviewError('');
    setExportedFile('');
    try {
      const result = await prepareMultiSourceReport({ sources });
      setPreparation(result);
      const defaultSections = ['overview', ...(result.sources || []).map((entry, position) => `source-${position + 1}`)];
      setSections(defaultSections);
      setTitle((current) => current || 'Report from multiple datasets');
      setStep(2);
    } catch (error) {
      setPrepareError(getApiErrorMessage(error, 'We couldn’t prepare these datasets. Check your selections and try again.'));
    } finally {
      setPreparing(false);
    }
  };

  const toggleSection = (sectionId) => {
    setSections((current) => (current.includes(sectionId)
      ? current.filter((entry) => entry !== sectionId)
      : [...current, sectionId]));
    setPreview(null);
    setPreviewError('');
    setExportedFile('');
  };

  const handlePreview = async () => {
    setPreviewLoading(true);
    setPreviewError('');
    setExportedFile('');
    try {
      const result = await generateMultiSourceReport({ title: title.trim(), sections, sources });
      setPreview(result);
      setStep(3);
    } catch (error) {
      setPreviewError(getApiErrorMessage(error, 'We couldn’t create the report preview. Check your selections and try again.'));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExport = async (format) => {
    if (exportingFormat) return;
    setExportingFormat(format);
    setExportError('');
    try {
      const filename = await downloadMultiSourceReport(format, { title: title.trim(), sections, sources });
      setExportedFile(filename);
      onHistoryUpdated?.();
    } catch (error) {
      setExportError(getApiErrorMessage(error, `We couldn’t download the ${format.toUpperCase()} report. Try again.`));
    } finally {
      setExportingFormat('');
    }
  };

  const handleClose = () => {
    setStep(1);
    setPreparation(null);
    setPreview(null);
    setExportedFile('');
    onClose?.();
  };

  const blockers = preparation?.blockers || [];
  const reportSources = preview ? Object.entries(preview.report.sources || {}) : [];
  const relationship = relationshipSummary(preparation?.sources || []);

  return (
    <Modal open={open} title="Create report from multiple datasets" onClose={handleClose} size="xl">
      <p className="text-xs text-base-content/70">
        Create one report from several datasets. Each dataset stays separate, and your original data is unchanged.
      </p>
      <ol className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/70" aria-label="Report steps">
        {STEP_LABELS.map((label, index) => {
          const position = index + 1;
          const done = position < step;
          const active = position === step;
          return (
            <li key={label} className="flex items-center gap-1.5">
              <span
                aria-current={active ? 'step' : undefined}
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  done ? 'bg-success text-success-content' : active ? 'bg-primary text-primary-content' : 'bg-base-300 text-base-content/60'
                }`}
              >
                {done ? '✓' : position}
              </span>
              <span className={active ? 'font-semibold text-base-content' : ''}>{label}</span>
              {position < STEP_LABELS.length ? <span aria-hidden="true" className="text-base-content/30">›</span> : null}
            </li>
          );
        })}
      </ol>

      {step === 1 ? (
        <div className="mt-4 space-y-3">
          {uploadsError ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">{uploadsError}</div>
          ) : null}
          {sourceUploadError ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">{sourceUploadError}</div>
          ) : null}
          {uploadsLoading ? (
            <p className="text-sm text-base-content/60">Loading datasets…</p>
          ) : (
            sources.map((entry, index) => (
              <div key={index} className="space-y-2 rounded-lg border border-base-300 p-3">
                <div className="flex items-end gap-2">
                  <div className="grid grow gap-2 md:grid-cols-2">
                    <Select
                      label={`Source ${index + 1} dataset`}
                      value={entry.datasetId}
                      onChange={(event) => handleSourceChange(index, { datasetId: event.target.value })}
                    >
                      <option value="">Select a dataset…</option>
                      {uploadOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </Select>
                    <Select
                      label={`Source ${index + 1} sheet`}
                      value={entry.worksheet}
                      onChange={(event) => handleSourceChange(index, { worksheet: event.target.value })}
                      disabled={!entry.datasetId}
                    >
                      <option value="">Select a sheet…</option>
                      {sheetNamesFor(entry.datasetId).map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Button variant="outline" size="sm" onClick={() => moveSource(index, -1)} disabled={index === 0} aria-label={`Move source ${index + 1} up`}>↑</Button>
                    <Button variant="outline" size="sm" onClick={() => moveSource(index, 1)} disabled={index === sources.length - 1} aria-label={`Move source ${index + 1} down`}>↓</Button>
                    <Button variant="outline" size="sm" onClick={() => removeSource(index)} disabled={sources.length <= 2}>Remove</Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id={`source-upload-${index}`}
                    type="file"
                    accept=".csv,.xlsx"
                    className="sr-only"
                    onChange={(event) => handleSourceFileSelect(event, index)}
                    disabled={sourceUploading === index}
                  />
                  <label
                    htmlFor={`source-upload-${index}`}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-outline-variant/50 bg-surface-container-low px-3 text-xs font-semibold text-on-surface hover:bg-surface-container focus-within:outline focus-within:outline-2 focus-within:outline-primary"
                  >
                    {sourceUploading === index ? 'Uploading…' : 'Upload CSV/XLSX'}
                  </label>
                  <span className="text-[11px] text-base-content/60">Or select an existing dataset above.</span>
                </div>
              </div>
            ))
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={addSource} disabled={sources.length >= MAX_SOURCES}>
              Add source
            </Button>
            <span className="self-center text-xs text-base-content/60">Choose 2–{MAX_SOURCES} datasets and a sheet from each.</span>
          </div>
          {prepareError && step === 1 ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">{prepareError}</div>
          ) : null}
        </div>
      ) : null}

      {step === 2 ? (
        <div className="mt-4 space-y-3">
          {prepareError ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">{prepareError}</div>
          ) : null}
          {(preparation?.sources || []).map((summary, index) => (
            <div key={summary.key || index} className="rounded-lg border border-base-300 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-base-content break-words">{summary.originalName} › {summary.worksheet}</p>
                <Badge variant="info">Source {index + 1}</Badge>
              </div>
              <p className="mt-1 font-mono text-xs text-base-content/70">
                {formatCount(summary.reportedRecords)} rows · {formatCount(summary.columns?.length)} columns · {formatDateRange(summary)}
              </p>
              {summary.columns?.length ? (
                <p className="mt-1 text-[11px] text-base-content/60 break-words">
                  {summary.columns.slice(0, 8).map((column) => column.label).join(', ')}
                  {summary.columns.length > 8 ? `, +${summary.columns.length - 8} more` : ''}
                </p>
              ) : null}
              {(summary.warnings || []).map((warning, position) => (
                <p key={position} className="mt-1 text-xs text-warning">⚠ {warning.message}</p>
              ))}
              {(summary.blockers || []).map((blocker, position) => (
                <p key={position} className="mt-1 text-xs text-error">⛔ {blocker.message}</p>
              ))}
            </div>
          ))}
          {relationship ? (
            <section className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-on-surface" aria-labelledby="relationship-heading">
              <div>
                <h3 id="relationship-heading" className="text-xs font-bold uppercase tracking-wider text-primary">Detected relationship</h3>
                <p className="mt-1 text-on-surface-variant">Column names and types are checked only as hints. This report keeps every selected dataset separate and does not join or stack rows automatically.</p>
              </div>
              <dl className="grid gap-2 sm:grid-cols-2">
                <div><dt className="text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant">Shared columns</dt><dd className="font-semibold text-on-surface">{relationship.sharedCount} · {relationship.compatibleKeys.length} compatible</dd></div>
                <div><dt className="text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant">Conflicts</dt><dd className="font-semibold text-on-surface">{relationship.incompatibleKeys.length ? relationship.incompatibleKeys.join(', ') : 'None detected'}</dd></div>
                <div className="sm:col-span-2"><dt className="text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant">Possible identifiers — review before use</dt><dd className="font-semibold text-on-surface">{relationship.candidateIdentifiers.length ? relationship.candidateIdentifiers.join(', ') : 'None detected from common columns'}</dd></div>
              </dl>
              <p className="text-on-surface-variant">
                {relationship.compatibleKeys.length
                  ? 'These datasets share columns, but sharing names does not prove record-level compatibility. Keep sources separate for this report, or validate a key on the Combine page before joining.'
                  : 'No common column structure was detected. This is expected for different datasets; the report will summarise each dataset separately and provide source-specific findings.'}
              </p>
              {relationship.candidateIdentifiers.length || relationship.compatibleKeys.length ? (
                <p className="text-on-surface-variant">To match records or stack compatible datasets, create and validate a derived dataset on the Combine page, then select it here as a source. Use Compare to inspect column differences before creating a joined output.</p>
              ) : (
                <p className="text-on-surface-variant">No safe relationship is assumed. Do not infer a join from similar names.</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Link to="/upload/combine" className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5" onClick={handleClose}>Open Combine datasets</Link>
                <Link to="/upload/compare" className="inline-flex items-center gap-1 rounded-md border border-outline-variant/40 bg-surface px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container" onClick={handleClose}>Compare columns</Link>
              </div>
            </section>
          ) : null}
          {blockers.length ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">
              <p className="font-semibold">Blocked — resolve these before continuing:</p>
              <ul className="mt-1 list-disc pl-5">
                {blockers.map((blocker, index) => (
                  <li key={index}>{blocker.message}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {(preparation?.warnings || []).filter((warning) => !warning.section?.startsWith('source-')).map((warning, index) => (
            <p key={index} className="text-xs text-warning">⚠ {warning.message}</p>
          ))}
        </div>
      ) : null}

      {step === 3 ? (
        <div className="mt-4 space-y-3">
          <Input
            label="Report title"
            value={title}
            maxLength={120}
            onChange={(event) => { setTitle(event.target.value); setPreview(null); setPreviewError(''); setExportedFile(''); }}
          />
          <fieldset>
                    <legend className="text-xs font-semibold uppercase tracking-wider text-base-content/60">What to include</legend>
            <div className="mt-1 space-y-1">
              {['overview', ...Object.keys(preview?.report?.sections || preparation?.sections || {})].filter((value, position, list) => list.indexOf(value) === position).map((sectionId, index) => (
                <label key={sectionId} className="flex items-center gap-2 text-sm text-base-content">
                  <input
                    type="checkbox"
                    checked={sections.includes(sectionId)}
                    onChange={() => toggleSection(sectionId)}
                  />
                  {sectionId === 'overview' ? 'Overview' : sectionLabel(sectionId, (preparation?.sources || []).findIndex((entry) => entry.key === sectionId) + 1)}
                </label>
              ))}
            </div>
          </fieldset>
          {previewError ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">{previewError}</div>
          ) : null}
          {preview ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge variant={preview.report.status === 'ready' ? 'success' : 'warning'}>{preview.report.status.replace(/_/g, ' ')}</Badge>
                <span className="text-xs text-base-content/60">{preview.report.title}</span>
              </div>
              {reportSources.map(([key, source]) => (
                <div key={key} className="rounded-lg border border-base-300 p-3">
                  <p className="text-sm font-semibold text-base-content break-words">{source.originalName} › {source.worksheet}</p>
                  <p className="mt-1 font-mono text-xs text-base-content/70">
                    {formatCount(source.reportedRecords)} rows · {formatCount(source.columns?.length)} columns · {formatDateRange(source)}
                  </p>
                </div>
              ))}
              <p className="text-xs text-base-content/60">{preview.report.completenessNote}</p>
              {(preview.report.warnings || []).length ? (
                <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning" role="alert">
                  <p className="font-semibold">Warnings and limitations:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {preview.report.warnings.map((warning, index) => (
                      <li key={index}>{warning.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <EmptyState title="No preview yet" description="Choose sections, then run a preview. The preview always reflects the current selections." />
          )}
        </div>
      ) : null}

      {step === 4 ? (
        <div className="mt-4 space-y-3">
          {exportError ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">{exportError}</div>
          ) : null}
          {exportedFile ? (
            <div className="rounded-xl border border-success/30 bg-success/10 p-3 text-sm" role="status">
              <p className="font-semibold">Downloaded: {exportedFile}</p>
              <p className="mt-1 text-xs">Saved to your report history. You can download it again at any time.</p>
            </div>
          ) : null}
          <p className="text-xs text-base-content/60">You can download this report again from your report history.</p>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          {step > 1 ? <Button variant="outline" onClick={() => setStep((current) => current - 1)}>Back</Button> : null}
          <Button variant="ghost" onClick={handleClose}>Close</Button>
        </div>
        <div className="flex gap-2">
          {step === 1 ? (
            <Button variant="primary" onClick={handlePrepare} loading={preparing} disabled={!sourcesValid}>Review sources</Button>
          ) : null}
          {step === 2 ? (
            <Button variant="primary" onClick={() => setStep(3)} disabled={blockers.length > 0}>Continue to sections</Button>
          ) : null}
          {step === 3 ? (
            <>
              <Button variant="primary" onClick={handlePreview} loading={previewLoading} disabled={sections.length === 0}>
                {preview ? 'Refresh preview' : 'Run preview'}
              </Button>
              <Button variant="outline" onClick={() => setStep(4)} disabled={!preview}>
                Continue to export
              </Button>
            </>
          ) : null}
          {step === 4 ? (
            ['pdf', 'xlsx', 'csv'].map((format) => (
              <Button
                key={format}
                variant={format === 'pdf' ? 'primary' : 'outline'}
                onClick={() => handleExport(format)}
                loading={exportingFormat === format}
                disabled={Boolean(exportingFormat)}
              >
                Export {format.toUpperCase()}
              </Button>
            ))
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
