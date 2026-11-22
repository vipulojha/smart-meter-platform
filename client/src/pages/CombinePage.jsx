import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchUploads } from '../services/uploadService';
import { fetchAnalyticsMetadata } from '../services/analyticsService';
import {
  createDerivedDataset,
  previewAppendOperation,
  previewMatchOperation,
} from '../services/datasetOperationService';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import Button from '../components/ui/Button';
import Select from '../components/ui/Select';
import Input from '../components/ui/Input';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import Badge from '../components/ui/Badge';
import DataTable from '../components/ui/DataTable';

const AGGREGATION_OPERATIONS = ['count', 'first', 'last', 'min', 'max', 'sum', 'average'];

const emptyMatchSide = () => ({ uploadId: '', sheet: '', matchColumn: '' });

function statusBadgeVariant(status) {
  if (status === 'ready') return 'success';
  if (status === 'needs_attention') return 'warning';
  return 'error';
}

function formatCount(value) {
  return value === null || value === undefined ? '—' : Number(value).toLocaleString();
}

function displayValueType(type) {
  const labels = { string: 'Text', text: 'Text', number: 'Number', numeric: 'Number', date: 'Date', datetime: 'Date and time', boolean: 'Yes / no' };
  return labels[String(type || '').toLowerCase()] || 'Other';
}

function matchPatternLabel(pattern) {
  const labels = {
    one_to_one: 'One row matches one row',
    one_to_many: 'One row matches several rows',
    many_to_one: 'Several rows match one row',
    many_to_many: 'Several rows match several rows',
    no_overlap: 'No matching rows',
  };
  return labels[pattern] || 'Match pattern';
}

export default function CombinePage() {
  const [operation, setOperation] = useState('match');
  const [uploads, setUploads] = useState([]);
  const [uploadsLoading, setUploadsLoading] = useState(true);
  const [uploadsError, setUploadsError] = useState('');
  const [metadataCache, setMetadataCache] = useState({});
  const [metadataError, setMetadataError] = useState('');

  const [matchLeft, setMatchLeft] = useState(emptyMatchSide());
  const [matchRight, setMatchRight] = useState(emptyMatchSide());
  const [grain, setGrain] = useState('one_row_per_match');
  const [retention, setRetention] = useState('retain_all');
  const [aggregations, setAggregations] = useState([]);

  const [appendSources, setAppendSources] = useState([
    { uploadId: '', sheet: '' },
    { uploadId: '', sheet: '' },
  ]);
  const [mappings, setMappings] = useState([]);
  const [numbersToText, setNumbersToText] = useState(false);
  const [excludeBlankRecords, setExcludeBlankRecords] = useState(true);
  const [confirmUncertain, setConfirmUncertain] = useState(false);
  const [provenanceEnabled, setProvenanceEnabled] = useState(false);
  const [provenanceColumn, setProvenanceColumn] = useState('Source');

  const [displayName, setDisplayName] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [created, setCreated] = useState(null);

  useEffect(() => {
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
  }, []);

  const uploadOptions = useMemo(
    () => (uploads || []).map((upload) => ({ value: upload.id, label: `${upload.originalName} (v${upload.version || 1})` })),
    [uploads],
  );

  const ensureMetadata = async (uploadId) => {
    if (!uploadId || metadataCache[uploadId]) return metadataCache[uploadId] || null;
    try {
      const metadata = await fetchAnalyticsMetadata(uploadId);
      setMetadataCache((cache) => ({ ...cache, [uploadId]: metadata }));
      return metadata;
    } catch (error) {
      setMetadataError(getApiErrorMessage(error, 'We couldn’t load the sheets for this dataset. Try selecting it again.'));
      return null;
    }
  };

  const sheetNamesFor = (uploadId) => metadataCache[uploadId]?.sheets?.map((sheet) => sheet.sheetName) || [];
  const columnsFor = (uploadId, sheetName) => metadataCache[uploadId]?.sheets?.find((sheet) => sheet.sheetName === sheetName)?.fields || [];

  const invalidatePreview = () => {
    setPreview(null);
    setPreviewError('');
    setCreated(null);
    setCreateError('');
  };

  const handleOperationChange = (value) => {
    setOperation(value);
    invalidatePreview();
  };

  const handleMatchSideChange = (side, patch) => {
    const setter = side === 'left' ? setMatchLeft : setMatchRight;
    setter((current) => {
      const next = { ...current, ...patch };
      if (patch.uploadId !== undefined) {
        next.sheet = '';
        next.matchColumn = '';
        ensureMetadata(patch.uploadId);
      }
      if (patch.sheet !== undefined) {
        next.matchColumn = '';
      }
      return next;
    });
    invalidatePreview();
  };

  const handleAppendSourceChange = (index, patch) => {
    setAppendSources((current) => current.map((entry, position) => {
      if (position !== index) return entry;
      const next = { ...entry, ...patch };
      if (patch.uploadId !== undefined) {
        next.sheet = '';
        ensureMetadata(patch.uploadId);
      }
      return next;
    }));
    invalidatePreview();
  };

  const addAppendSource = () => {
    if (appendSources.length >= 8) return;
    setAppendSources((current) => [...current, { uploadId: '', sheet: '' }]);
    invalidatePreview();
  };

  const removeAppendSource = (index) => {
    if (appendSources.length <= 2) return;
    setAppendSources((current) => current.filter((_, position) => position !== index));
    setMappings((current) => current.filter((mapping) => mapping.sourceIndex !== index)
      .map((mapping) => (mapping.sourceIndex > index ? { ...mapping, sourceIndex: mapping.sourceIndex - 1 } : mapping)));
    invalidatePreview();
  };

  const suggestMappings = () => {
    const seen = new Map();
    appendSources.forEach((entry, sourceIndex) => {
      columnsFor(entry.uploadId, entry.sheet).forEach((field) => {
        if (!seen.has(field.key)) seen.set(field.key, []);
        seen.get(field.key).push(sourceIndex);
      });
    });
    const suggested = [];
    for (const [key, indexes] of seen) {
      if (indexes.length > 1) {
        indexes.forEach((sourceIndex) => suggested.push({ sourceIndex, sourceColumn: key, outputColumn: key }));
      }
    }
    setMappings(suggested);
    invalidatePreview();
  };

  const buildMatchPayload = () => ({
    left: { datasetId: matchLeft.uploadId, worksheet: matchLeft.sheet, matchColumn: matchLeft.matchColumn },
    right: { datasetId: matchRight.uploadId, worksheet: matchRight.sheet, matchColumn: matchRight.matchColumn },
  });

  const buildAppendPayload = () => ({
    sources: appendSources.map((entry) => ({ datasetId: entry.uploadId, worksheet: entry.sheet })),
    columnMappings: mappings,
    typeConversions: { numbersToText },
    cleaning: { excludeBlankRecords },
    provenance: provenanceEnabled ? { include: true, columnName: provenanceColumn.trim() || 'Source' } : { include: false },
    ...(confirmUncertain ? { confirmUncertainMappings: true } : {}),
  });

  const handlePreview = async () => {
    setPreviewLoading(true);
    setPreviewError('');
    setCreated(null);
    setCreateError('');
    try {
      const result = operation === 'match'
        ? await previewMatchOperation(buildMatchPayload())
        : await previewAppendOperation(buildAppendPayload());
      setPreview(result);
    } catch (error) {
      setPreviewError(getApiErrorMessage(error, 'We couldn’t prepare this preview. Review the selections and try again.'));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!preview || creating) return;
    setCreating(true);
    setCreateError('');
    try {
      const payload = operation === 'match'
        ? {
          operation: 'match_combine',
          displayName: displayName.trim(),
          previewFingerprint: preview.validationFingerprint,
          match: {
            ...buildMatchPayload(),
            grain,
            retention,
            missingAggregates: 'missing',
            ...(grain === 'one_row_per_primary' ? { aggregations } : {}),
          },
        }
        : {
          operation: 'append',
          displayName: displayName.trim(),
          previewFingerprint: preview.validationFingerprint,
          append: buildAppendPayload(),
        };
      const result = await createDerivedDataset(payload);
      setCreated(result);
    } catch (error) {
      const message = getApiErrorMessage(error, 'We couldn’t create the new dataset. Review the preview and try again.');
      setCreateError(message);
      if (error?.response?.status === 409) {
        setPreview(null);
      }
    } finally {
      setCreating(false);
    }
  };

  const matchReady = matchLeft.uploadId && matchLeft.sheet && matchLeft.matchColumn
    && matchRight.uploadId && matchRight.sheet && matchRight.matchColumn;
  const appendReady = appendSources.every((entry) => entry.uploadId && entry.sheet) && mappings.length > 0;
  const canPreview = operation === 'match' ? matchReady : appendReady;
  const canCreate = Boolean(preview) && preview.status !== 'blocked' && displayName.trim() && !creating;
  const appendOutputColumns = operation === 'append' && preview
    ? [
      ...(preview.outputSchema?.columns || []),
      ...(preview.outputSchema?.provenance ? [{
        name: preview.outputSchema.provenance.columnName,
        generated: true,
        contributors: [],
      }] : []),
    ]
    : [];
  const appendSourceSummaries = operation === 'append' && preview
    ? (preview.sources || []).map((source) => {
      const mappedSourceColumns = new Set((preview.outputSchema?.columns || []).flatMap((column) => (
        (column.contributors || [])
          .filter((contributor) => contributor.sourceIndex === source.sourceIndex)
          .map((contributor) => contributor.sourceColumn)
      )));
      return {
        ...source,
        mappedColumnCount: mappedSourceColumns.size,
        omittedColumns: (source.columns || []).filter((column) => !mappedSourceColumns.has(column.key)),
      };
    })
    : [];
  const omittedColumnCount = appendSourceSummaries.reduce((total, source) => total + source.omittedColumns.length, 0);
  const appendSummaryReady = operation === 'append'
    && preview
    && preview.status !== 'blocked'
    && preview.statistics?.proposedOutputRecords !== null
    && preview.statistics?.proposedOutputRecords !== undefined;

  const renderSourcePicker = (label, value, onChange, showMatchColumn) => (
    <div className="grid gap-3 md:grid-cols-3">
      <Select label={`${label} dataset`} value={value.uploadId} onChange={(event) => onChange({ uploadId: event.target.value })}>
        <option value="">Select a dataset…</option>
        {uploadOptions.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </Select>
      <Select
        label={`${label} sheet`}
        value={value.sheet}
        onChange={(event) => onChange({ sheet: event.target.value })}
        disabled={!value.uploadId}
      >
        <option value="">Select a sheet…</option>
        {sheetNamesFor(value.uploadId).map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </Select>
      {showMatchColumn ? (
        <Select
          label={`${label} matching column`}
          value={value.matchColumn}
          onChange={(event) => onChange({ matchColumn: event.target.value })}
          disabled={!value.sheet}
        >
          <option value="">Select a column…</option>
          {columnsFor(value.uploadId, value.sheet).map((field) => (
            <option key={field.key} value={field.key}>{field.label} ({displayValueType(field.inferredType)})</option>
          ))}
        </Select>
      ) : null}
    </div>
  );

  const sourcesChosen = operation === 'match'
    ? Boolean(matchLeft.uploadId && matchLeft.sheet && matchRight.uploadId && matchRight.sheet)
    : appendSources.length >= 2 && appendSources.every((entry) => entry.uploadId && entry.sheet);
  const mappingsConfigured = operation === 'match'
    ? Boolean(matchLeft.matchColumn && matchRight.matchColumn)
    : mappings.length > 0;
  const currentStep = created ? 7 : preview ? 6 : mappingsConfigured ? 5 : sourcesChosen ? 4 : 2;

  const steps = [
    'Choose an operation',
    'Choose the data sources',
    'Review data quality',
    'Configure matching or mapping',
    'Preview the result',
    'Create the dataset',
    'Open the result',
  ];

  return (
    <Section>
      <PageHeader
        title="Combine datasets"
        subtitle="Match related rows or stack rows to create a new dataset. Your original datasets stay unchanged; nothing is created until you choose Create dataset."
      />
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/70" aria-label="Combine workflow steps">
        {steps.map((label, index) => {
          const position = index + 1;
          const done = position < currentStep;
          const active = position === Math.min(currentStep, steps.length);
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
              {position < steps.length ? <span aria-hidden="true" className="text-base-content/30">›</span> : null}
            </li>
          );
        })}
      </ol>
      {uploadsError ? (
        <div className="rounded-xl border border-error/30 bg-error/10 p-4 text-xs text-error" role="alert">{uploadsError}</div>
      ) : null}
      {metadataError ? (
        <div className="rounded-xl border border-error/30 bg-error/10 p-4 text-xs text-error" role="alert">{metadataError}</div>
      ) : null}

      <Card>
        <CardHeader>
          <h3 className="text-base font-semibold text-base-content">1. Choose an operation</h3>
        </CardHeader>
        <CardBody className="flex flex-wrap gap-3 p-4">
          <Button variant={operation === 'match' ? 'primary' : 'outline'} onClick={() => handleOperationChange('match')}>
            Match rows
          </Button>
          <Button variant={operation === 'append' ? 'primary' : 'outline'} onClick={() => handleOperationChange('append')}>
            Stack rows
          </Button>
          <p className="w-full text-xs text-base-content/60">
            {operation === 'match'
              ? 'Match related rows across two datasets and combine their columns in a new dataset. Review the preview first; your original datasets stay unchanged.'
              : 'Stack rows from two or more datasets into a new dataset. Rows are not matched or removed, and your original datasets stay unchanged.'}
          </p>
          <p className="w-full text-xs text-base-content/60">
            To build a report that keeps sources separate instead of a new dataset, use the{' '}
            <Link className="link link-primary" to="/reports">Reports page</Link>.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h3 className="text-base font-semibold text-base-content">2. Select sources</h3>
        </CardHeader>
        <CardBody className="space-y-4 p-4">
          {uploadsLoading ? (
            <p className="text-sm text-base-content/60">Loading datasets…</p>
          ) : operation === 'match' ? (
            <>
              {renderSourcePicker('Left', matchLeft, (patch) => handleMatchSideChange('left', patch), true)}
              {renderSourcePicker('Right', matchRight, (patch) => handleMatchSideChange('right', patch), true)}
            </>
          ) : (
            <>
              {appendSources.map((entry, index) => (
                <div key={index} className="flex items-end gap-3">
                  <div className="grow">{renderSourcePicker(`Source ${index + 1}`, entry, (patch) => handleAppendSourceChange(index, patch), false)}</div>
                  <Button variant="outline" size="sm" onClick={() => removeAppendSource(index)} disabled={appendSources.length <= 2}>
                    Remove
                  </Button>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={addAppendSource} disabled={appendSources.length >= 8}>
                Add source
              </Button>
            </>
          )}
        </CardBody>
      </Card>

      {sourcesChosen ? (
        <Card>
          <CardHeader>
            <h3 className="text-base font-semibold text-base-content">3. Review data quality</h3>
            <p className="mt-0.5 text-xs text-base-content/60">
              Check each selected dataset before continuing. Matching and stacking leave your original files unchanged.
            </p>
          </CardHeader>
          <CardBody className="grid gap-3 p-4 md:grid-cols-2">
            {(operation === 'match'
              ? [
                { label: 'Left', uploadId: matchLeft.uploadId, sheet: matchLeft.sheet },
                { label: 'Right', uploadId: matchRight.uploadId, sheet: matchRight.sheet },
              ]
              : appendSources.map((entry, index) => ({ label: `Source ${index + 1}`, uploadId: entry.uploadId, sheet: entry.sheet }))
            ).map((entry) => {
              const sheet = columnsFor(entry.uploadId, entry.sheet);
              const meta = (metadataCache[entry.uploadId]?.sheets || []).find((item) => item.sheetName === entry.sheet);
              const datasetName = uploadOptions.find((option) => option.value === entry.uploadId)?.label || entry.uploadId;
              return (
                <div key={`${entry.label}-${entry.uploadId}`} className="rounded-lg border border-base-300 p-3">
                  <p className="text-xs font-semibold text-base-content break-words">{entry.label}: {datasetName}</p>
                  <p className="text-xs text-base-content/60">Sheet: {entry.sheet || '—'}</p>
                  <p className="mt-1 font-mono text-xs text-base-content/70">
                    {meta ? `${Number(meta.rowCount || 0).toLocaleString()} rows · ${sheet.length} columns` : 'Loading sheet details…'}
                  </p>
                  {sheet.length ? (
                    <p className="mt-1 text-[11px] text-base-content/60 break-words">
                      {sheet.slice(0, 8).map((field) => `${field.label} (${displayValueType(field.inferredType)})`).join(', ')}
                      {sheet.length > 8 ? `, +${sheet.length - 8} more` : ''}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <h3 className="text-base font-semibold text-base-content">4. Set up the result</h3>
        </CardHeader>
        <CardBody className="space-y-4 p-4">
          {operation === 'match' ? (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <Select label="Rows in the new dataset" value={grain} onChange={(event) => { setGrain(event.target.value); invalidatePreview(); }}>
                  <option value="one_row_per_match">One row per match</option>
                  <option value="one_row_per_primary">One row for each row in the first dataset</option>
                </Select>
                <Select label="Rows from the first dataset" value={retention} onChange={(event) => { setRetention(event.target.value); invalidatePreview(); }}>
                  <option value="retain_all">Keep all rows</option>
                  <option value="matched_only">Keep rows with a match only</option>
                </Select>
              </div>
              {grain === 'one_row_per_primary' ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-base-content/60">How to summarize extra matches</p>
                  {aggregations.map((aggregation, index) => (
                    <div key={index} className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto]">
                      <Input
                        label="Output column"
                        value={aggregation.outputColumn}
                        onChange={(event) => {
                          setAggregations((current) => current.map((entry, position) => (position === index ? { ...entry, outputColumn: event.target.value } : entry)));
                          invalidatePreview();
                        }}
                      />
                      <Select
                        label="Column to summarize"
                        value={aggregation.sourceColumn}
                        onChange={(event) => {
                          setAggregations((current) => current.map((entry, position) => (position === index ? { ...entry, sourceColumn: event.target.value } : entry)));
                          invalidatePreview();
                        }}
                      >
                        <option value="">Select…</option>
                        {columnsFor(matchRight.uploadId, matchRight.sheet).map((field) => (
                          <option key={field.key} value={field.key}>{field.label}</option>
                        ))}
                      </Select>
                      <Select
                        label="How to summarize"
                        value={aggregation.operation}
                        onChange={(event) => {
                          setAggregations((current) => current.map((entry, position) => (position === index ? { ...entry, operation: event.target.value } : entry)));
                          invalidatePreview();
                        }}
                      >
                        {AGGREGATION_OPERATIONS.map((name) => (
                          <option key={name} value={name}>{({ count: 'Count values', first: 'Keep the first value', last: 'Keep the last value', min: 'Keep the smallest value', max: 'Keep the largest value', sum: 'Add values', average: 'Calculate the average' })[name] || name}</option>
                        ))}
                      </Select>
                      <div className="flex items-end">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => { setAggregations((current) => current.filter((_, position) => position !== index)); invalidatePreview(); }}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { setAggregations((current) => [...current, { outputColumn: '', sourceColumn: '', operation: 'count' }]); invalidatePreview(); }}
                  >
                    Add summary rule
                  </Button>
                  <p className="text-xs text-base-content/60">If a row has no value in the selected column, its summary will be a missing value.</p>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" onClick={suggestMappings}>Suggest matching column names</Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setMappings((current) => [...current, { sourceIndex: 0, sourceColumn: '', outputColumn: '' }]);
                    invalidatePreview();
                  }}
                >
                  Add mapping
                </Button>
              </div>
              {mappings.map((mapping, index) => (
                <div key={index} className="grid gap-3 md:grid-cols-[120px_1fr_1fr_auto]">
                  <Select
                    label="Source"
                    value={mapping.sourceIndex}
                    onChange={(event) => {
                      const sourceIndex = Number(event.target.value);
                      setMappings((current) => current.map((entry, position) => (position === index ? { ...entry, sourceIndex, sourceColumn: '' } : entry)));
                      invalidatePreview();
                    }}
                  >
                    {appendSources.map((_, sourceIndex) => (
                      <option key={sourceIndex} value={sourceIndex}>Source {sourceIndex + 1}</option>
                    ))}
                  </Select>
                  <Select
                    label="Source column"
                    value={mapping.sourceColumn}
                    onChange={(event) => {
                      setMappings((current) => current.map((entry, position) => (position === index ? { ...entry, sourceColumn: event.target.value } : entry)));
                      invalidatePreview();
                    }}
                  >
                    <option value="">Select…</option>
                    {columnsFor(appendSources[mapping.sourceIndex]?.uploadId, appendSources[mapping.sourceIndex]?.sheet).map((field) => (
                      <option key={field.key} value={field.key}>{field.label} ({displayValueType(field.inferredType)})</option>
                    ))}
                  </Select>
                  <Input
                    label="Output column"
                    value={mapping.outputColumn}
                    onChange={(event) => {
                      setMappings((current) => current.map((entry, position) => (position === index ? { ...entry, outputColumn: event.target.value } : entry)));
                      invalidatePreview();
                    }}
                  />
                  <div className="flex items-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setMappings((current) => current.filter((_, position) => position !== index)); invalidatePreview(); }}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
              <label className="flex items-center gap-2 text-sm text-base-content">
                <input type="checkbox" checked={numbersToText} onChange={(event) => { setNumbersToText(event.target.checked); invalidatePreview(); }} />
                Convert numbers to text when a column mixes text and numbers
              </label>
              <label className="flex items-center gap-2 text-sm text-base-content">
                <input type="checkbox" checked={excludeBlankRecords} onChange={(event) => { setExcludeBlankRecords(event.target.checked); invalidatePreview(); }} />
                Exclude completely blank rows (shown in the preview)
              </label>
              <label className="flex items-center gap-2 text-sm text-base-content">
                <input type="checkbox" checked={confirmUncertain} onChange={(event) => { setConfirmUncertain(event.target.checked); invalidatePreview(); }} />
                Confirm matching columns with the same name but different kinds of values
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-base-content">
                  <input type="checkbox" checked={provenanceEnabled} onChange={(event) => { setProvenanceEnabled(event.target.checked); invalidatePreview(); }} />
                  Add a column showing each row’s source
                </label>
                {provenanceEnabled ? (
                  <Input label="Source column name" value={provenanceColumn} onChange={(event) => { setProvenanceColumn(event.target.value); invalidatePreview(); }} />
                ) : null}
              </div>
            </>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h3 className="text-base font-semibold text-base-content">5. Preview</h3>
        </CardHeader>
        <CardBody className="space-y-4 p-4">
          <Button onClick={handlePreview} loading={previewLoading} disabled={!canPreview} variant="primary">
            Run preview
          </Button>
          {previewError ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-4 text-xs text-error" role="alert">{previewError}</div>
          ) : null}
          {preview ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge variant={statusBadgeVariant(preview.status)}>{preview.status.replace(/_/g, ' ')}</Badge>
                {operation === 'match' ? (
                  <span className="text-xs text-base-content/60">
                    Match pattern: {matchPatternLabel(preview.matching.cardinality)} · {formatCount(preview.matching.matchedDistinctKeys)} shared values
                  </span>
                ) : (
                  <span className="text-xs text-base-content/60">
                    {formatCount(preview.statistics.proposedOutputRecords)} rows expected in the new dataset
                  </span>
                )}
              </div>
              {operation === 'match' ? (
                <>
                  <p className="text-xs text-base-content/70">{preview.matching.cardinalityExplanation}</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    {[
                      { side: preview.left, matchedRecords: preview.matching.leftMatchedRecords },
                      { side: preview.right, matchedRecords: preview.matching.rightMatchedRecords },
                    ].map(({ side, matchedRecords }) => (
                      <div key={side.worksheet + side.datasetId} className="rounded-lg border border-base-300 p-3 text-xs text-base-content">
                        <p className="font-semibold break-words">{side.originalName} › {side.worksheet}</p>
                        <p className="mt-1 font-mono text-base-content/70">
                          {formatCount(side.totalRecords)} rows · {formatCount(side.usableRecords)} rows with matching values · {formatCount(side.distinctUsableKeys)} different matching values
                        </p>
                        <p className="font-mono text-base-content/70">
                          {formatCount(matchedRecords)} rows have a matching value in the other dataset · rows with missing or unusable values: {formatCount(side.missingKeyRecords + side.invalidKeyRecords)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-base-content/60">
                    {formatCount(preview.matching.matchedDistinctKeys)} different values are shared, matching {formatCount(preview.matching.leftMatchedRecords)} rows in the first dataset and {formatCount(preview.matching.rightMatchedRecords)} rows in the second.
                  </p>
                </>
              ) : (
                <>
                  <div className="grid gap-3 md:grid-cols-2">
                    {(preview.sources || []).map((entry) => (
                      <div key={entry.sourceIndex} className="rounded-lg border border-base-300 p-3 text-xs text-base-content">
                        <p className="font-semibold break-words">{entry.displayName}</p>
                        <p className="mt-1 font-mono text-base-content/70">
                          {formatCount(entry.inputRecords)} input · {formatCount(entry.retainedRecords)} retained · {formatCount(entry.blankRecordsExcluded)} blank excluded
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-lg border border-base-300 p-3 text-xs text-base-content">
                    <p className="font-semibold">Confirmed column mappings</p>
                    <ul className="mt-1 list-disc pl-5">
                      {(preview.outputSchema?.columns || []).map((column) => (
                        <li key={column.name} className="break-words">
                          {column.name} ({column.outputType || 'unresolved'})
                          {' ← '}
                          {column.contributors.map((entry) => `source ${entry.sourceIndex + 1}.${entry.sourceColumn}`).join(', ')}
                          {column.conversion ? ` [${column.conversion}]` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
              {preview.blockers?.length ? (
                <div className="rounded-xl border border-error/30 bg-error/10 p-4 text-xs text-error" role="alert">
                  <p className="font-semibold">Blocked — resolve these before creating a dataset:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {preview.blockers.map((blocker, index) => (
                      <li key={index}>{blocker.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {preview.warnings?.length ? (
                <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning" role="alert">
                  <p className="font-semibold">Warnings:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {preview.warnings.map((warning, index) => (
                      <li key={index}>{warning.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {operation === 'append' && preview.status === 'blocked' ? (
                <p className="text-xs text-error" role="status">Resolve the mapping issues above to see the final output summary.</p>
              ) : null}
              {appendSummaryReady ? (
                <section className="space-y-4 rounded-xl border border-primary/20 bg-primary/5 p-4" aria-label="Output dataset preview">
                  <div>
                    <h4 className="text-base font-semibold text-base-content">Output dataset</h4>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-lg border border-base-300 bg-base-100 p-3">
                        <p className="text-xs text-base-content/60">Records</p>
                        <p className="mt-1 text-lg font-semibold">{formatCount(preview.statistics.proposedOutputRecords)}</p>
                      </div>
                      <div className="rounded-lg border border-base-300 bg-base-100 p-3">
                        <p className="text-xs text-base-content/60">Columns</p>
                        <p className="mt-1 text-lg font-semibold">{formatCount(appendOutputColumns.length)}</p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h5 className="text-sm font-semibold text-base-content">Rows by source</h5>
                    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                      {appendSourceSummaries.map((source) => (
                        <li key={source.sourceIndex} className="rounded-lg border border-base-300 bg-base-100 p-3 text-xs">
                          <p className="font-semibold break-words">{source.displayName}</p>
                          <p className="mt-1 text-base-content/70">
                            {formatCount(source.retainedRecords)} rows included · {formatCount(source.mappedColumnCount)} columns mapped
                          </p>
                          {source.blankRecordsExcluded > 0 ? (
                            <p className="mt-1 text-warning">{formatCount(source.blankRecordsExcluded)} completely blank rows excluded</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h5 className="text-sm font-semibold text-base-content">Columns included</h5>
                    <ul className="mt-2 space-y-2">
                      {appendOutputColumns.map((column) => {
                        const missingSources = column.generated
                          ? []
                          : appendSourceSummaries.filter((source) => !(column.contributors || []).some((contributor) => contributor.sourceIndex === source.sourceIndex));
                        return (
                          <li key={column.name} className="rounded-lg border border-base-300 bg-base-100 p-3 text-xs">
                            <p className="font-semibold break-words">{column.name}</p>
                            {column.generated ? (
                              <p className="mt-1 text-base-content/70">Added automatically to show which dataset each row came from.</p>
                            ) : (
                              <>
                                <ul className="mt-1 space-y-1 text-base-content/70">
                                  {(column.contributors || []).map((contributor) => {
                                    const source = appendSourceSummaries.find((entry) => entry.sourceIndex === contributor.sourceIndex);
                                    const sourceColumn = source?.columns?.find((entry) => entry.key === contributor.sourceColumn);
                                    return (
                                      <li key={`${contributor.sourceIndex}-${contributor.sourceColumn}`} className="break-words">
                                        {source?.displayName || `Source ${contributor.sourceIndex + 1}`}: {sourceColumn?.label || contributor.sourceColumn}
                                      </li>
                                    );
                                  })}
                                </ul>
                                {missingSources.length ? (
                                  <p className="mt-2 text-warning">
                                    Rows from {missingSources.map((source) => source.displayName).join(', ')} will have a missing value in this column because that dataset does not have a mapped column for it.
                                  </p>
                                ) : null}
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-2 text-xs text-base-content/70">Blank or missing cells in mapped source columns stay missing in the output.</p>
                  </div>

                  <div>
                    <h5 className="text-sm font-semibold text-base-content">Source columns not included ({formatCount(omittedColumnCount)})</h5>
                    {omittedColumnCount ? (
                      <ul className="mt-2 space-y-2">
                        {appendSourceSummaries.map((source) => (
                          <li key={source.sourceIndex} className="rounded-lg border border-base-300 bg-base-100 p-3 text-xs">
                            <p className="font-semibold break-words">{source.displayName}</p>
                            {source.omittedColumns.length ? (
                              <ul className="mt-1 list-disc space-y-1 pl-5 text-base-content/70">
                                {source.omittedColumns.map((column) => <li key={column.key} className="break-words">{column.label || column.key}</li>)}
                              </ul>
                            ) : <p className="mt-1 text-base-content/70">All source columns are included.</p>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-xs text-base-content/70">All source columns are included in the output.</p>
                    )}
                  </div>

                  <p className="text-xs text-base-content/70">
                    Rows are added in the source order shown above. Duplicate rows are kept. {formatCount(preview.statistics.totalBlankRecordsExcluded || 0)} completely blank rows are excluded by the selected setting.
                  </p>
                </section>
              ) : null}
              {operation === 'match' && preview.samples?.matchedKeys?.length ? (
                <DataTable
                  columns={[
                    { key: 'key', header: 'Matched key', accessor: 'key' },
                    { key: 'leftCount', header: 'Left rows', accessor: 'leftCount' },
                    { key: 'rightCount', header: 'Right rows', accessor: 'rightCount' },
                  ]}
                  rows={preview.samples.matchedKeys}
                  emptyTitle="No matched keys"
                  emptyDescription="No overlapping keys were found."
                />
              ) : null}
              {operation === 'append' && preview.samples?.rows?.length ? (
                <DataTable
                  columns={appendOutputColumns.map((column) => ({
                    key: column.name,
                    header: column.name,
                    accessor: (row) => (row[column.name] === null || row[column.name] === undefined ? '—' : String(row[column.name])),
                  }))}
                  rows={preview.samples.rows.map((row, index) => ({ ...row, id: index }))}
                  emptyTitle="No sample rows"
                emptyDescription="No sample rows are available for this preview."
                />
              ) : null}
              <p className="text-xs text-base-content/60">These are sample rows. Counts include all rows that passed the data checks.</p>
            </div>
          ) : (
            <EmptyState title="No preview yet" description="Set up the operation, then run a preview. If you change a selection, run the preview again." />
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h3 className="text-base font-semibold text-base-content">6. Create dataset</h3>
        </CardHeader>
        <CardBody className="space-y-4 p-4">
          <Input label="New dataset name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="e.g. Q1 readings combined" />
          <Button onClick={handleCreate} loading={creating} disabled={!canCreate} variant="primary">
            Create dataset
          </Button>
          {!preview ? <p className="text-xs text-base-content/60">Run a preview first. We check the data again before creating the new dataset.</p> : null}
          {preview && preview.status === 'blocked' ? <p className="text-xs text-error">Resolve the blockers above before creating a dataset.</p> : null}
          {createError ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-4 text-xs text-error" role="alert">{createError}</div>
          ) : null}
          {created ? (
            <div className="rounded-xl border border-success/30 bg-success/10 p-4 text-sm" role="status">
              <p className="font-semibold">Dataset created: {created.originalName}</p>
              <p className="mt-1 text-xs">{formatCount(created.recordCount)} rows · {created.outputColumns.length} columns</p>
              <div className="mt-3 flex flex-wrap gap-3 text-xs">
                <Link className="link link-primary" to={`/upload/${created.datasetId}/preview`}>Open preview</Link>
                <Link className="link link-primary" to={`/upload/${created.datasetId}/schema`}>View columns</Link>
                <Link className="link link-primary" to="/analytics">Open in analytics</Link>
                <Link className="link link-primary" to="/upload">Back to datasets</Link>
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </Section>
  );
}
