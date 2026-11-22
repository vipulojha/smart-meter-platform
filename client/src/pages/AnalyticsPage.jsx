import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { randomId } from '../utils/randomId';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchUploads } from '../services/uploadService';
import {
  fetchAnalyticsMetadata,
  fetchAnalyticsWorkspace,
  fetchRecommendedVisuals,
  persistAnalyticsWorkspace,
  runAnalyticsQuery,
} from '../services/analyticsService';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import Select from '../components/ui/Select';
import Input from '../components/ui/Input';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import VisualizationCard from '../components/analytics/VisualizationCard';
import DatasetWorkflow from '../components/datasets/DatasetWorkflow';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import MultiSourceReportWizard from '../components/reports/MultiSourceReportWizard';

const VISUAL_TYPES = [
  ['kpi', 'Summary card'],
  ['bar', 'Bar Chart'],
  ['column', 'Column Chart'],
  ['line', 'Line Chart'],
  ['area', 'Area Chart'],
  ['pie', 'Pie Chart'],
  ['donut', 'Donut Chart'],
  ['scatter', 'Scatter Plot'],
  ['histogram', 'Value distribution'],
  ['table', 'Table'],
  ['heatmap', 'Heatmap'],
];

const AGGREGATIONS = [
  ['sum', 'Sum'],
  ['average', 'Average'],
  ['median', 'Median'],
  ['minimum', 'Minimum'],
  ['maximum', 'Maximum'],
  ['count', 'Count'],
  ['distinctCount', 'Unique values'],
];

const FIELD_GROUPS = [
  ['numeric', 'Numbers'],
  ['categorical', 'Categories'],
  ['datetime', 'Dates and times'],
  ['boolean', 'Yes / no'],
  ['text', 'Text'],
  ['identifier', 'IDs'],
  ['other', 'Other'],
];

function fieldContext(field) {
  if (field.classification !== 'numeric') return `${(field.cardinality ?? 0).toLocaleString()} unique values`;
  const percentile = field.percentiles?.p50 == null ? '' : `Middle value ${Number(field.percentiles.p50).toLocaleString()}`;
  const outliers = field.outlierCount == null ? '' : `${field.outlierCount.toLocaleString()} unusual values`;
  return [percentile, outliers].filter(Boolean).join(' · ');
}

export default function AnalyticsPage() {
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirmDialog();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDataset = searchParams.get('dataset') || '';
  const requestedVisualId = searchParams.get('visualId') || '';
  const showCustomizer = searchParams.get('customize') === '1' || Boolean(requestedVisualId);
  const [uploads, setUploads] = useState([]);
  const [uploadId, setUploadId] = useState(requestedDataset);
  const [requestedSheet, setRequestedSheet] = useState(searchParams.get('sheet') || '');
  const [metadata, setMetadata] = useState(null);
  const [sheetName, setSheetName] = useState('');
  const [visuals, setVisuals] = useState([]);
  const [results, setResults] = useState({});
  const [loading, setLoading] = useState(true);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [generatingProgress, setGeneratingProgress] = useState('');
  const [visualLoading, setVisualLoading] = useState({});
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState(null);
  const [fieldSearch, setFieldSearch] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [workspaceMeta, setWorkspaceMeta] = useState(null);
  const [multiSourceWizardOpen, setMultiSourceWizardOpen] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const rows = await fetchUploads();
        if (!active) return;
        setUploads(rows);
        setUploadId((current) => current || (rows.some((row) => row.id === requestedDataset) ? requestedDataset : rows[0]?.id || ''));
      } catch (error) {
        if (active) setErrorMessage(getApiErrorMessage(error, 'We couldn’t load your datasets. Refresh the page and try again.'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [requestedDataset]);

  useEffect(() => {
    if (!uploadId) {
      setMetadata(null);
      setVisuals([]);
      return undefined;
    }
    let active = true;
    setWorkspaceLoading(true);
    setErrorMessage('');
    (async () => {
      try {
        const [next, preferredWorkspace] = await Promise.all([
          fetchAnalyticsMetadata(uploadId),
          fetchAnalyticsWorkspace(uploadId),
        ]);
        if (!active) return;
        setMetadata(next);
        const nextSheet = next.sheets.some((sheet) => sheet.sheetName === requestedSheet)
          ? requestedSheet
          : preferredWorkspace.sheetName || next.defaultSheet || '';
        setSheetName(nextSheet);
        setWorkspaceMeta(preferredWorkspace);
      } catch (error) {
        if (active) {
          if (error?.response?.status === 403) {
            navigate('/unauthorized', { replace: true });
            return;
          }
          setErrorMessage(getApiErrorMessage(error, 'We couldn’t prepare this dataset for analysis. Check the file and try again.'));
        }
      } finally {
        if (active) setWorkspaceLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [navigate, requestedSheet, uploadId]);

  useEffect(() => {
    if (!uploadId || !sheetName) return;
    const nextParams = { dataset: uploadId, sheet: sheetName };
    if (requestedVisualId) nextParams.visualId = requestedVisualId;
    else if (showCustomizer) nextParams.customize = '1';
    setSearchParams(nextParams, { replace: true });
  }, [requestedVisualId, sheetName, setSearchParams, showCustomizer, uploadId]);

  useEffect(() => {
    if (!uploadId || !sheetName) return undefined;
    let active = true;
    setWorkspaceLoading(true);
    setErrorMessage('');
    (async () => {
      try {
        const workspace = await fetchAnalyticsWorkspace(uploadId, sheetName);
        if (!active) return;
        setVisuals(workspace.visuals);
        const reqVisualId = searchParams.get('visualId');
        setSelectedId(reqVisualId && workspace.visuals.some((v) => v.id === reqVisualId) ? reqVisualId : workspace.visuals[0]?.id || '');
        setWorkspaceMeta(workspace);
        await executeVisuals(workspace.visuals, active);
      } catch (error) {
        if (active) {
          if (error?.response?.status === 403) {
            navigate('/unauthorized', { replace: true });
            return;
          }
          setErrorMessage(getApiErrorMessage(error, 'We couldn’t load the chart settings. Try again.'));
        }
      } finally {
        if (active) setWorkspaceLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadId, sheetName]);

  useEffect(() => {
    const selected = visuals.find((visual) => visual.id === selectedId);
    setDraft(selected ? cloneVisual(selected) : null);
  }, [selectedId, visuals]);

  const currentSheet = metadata?.sheets?.find((sheet) => sheet.sheetName === sheetName) || null;
  const fields = useMemo(() => currentSheet?.fields || [], [currentSheet]);
  const filteredFields = useMemo(() => fields.filter((field) => field.label.toLowerCase().includes(fieldSearch.toLowerCase())), [fields, fieldSearch]);
  const selectedUpload = uploads.find((upload) => upload.id === uploadId);
  const savedDraft = visuals.find((visual) => visual.id === draft?.id);
  const hasUnsavedChanges = Boolean(draft && savedDraft && JSON.stringify(draft) !== JSON.stringify(savedDraft));

  async function executeVisuals(nextVisuals, active = true) {
    if (!nextVisuals.length) {
      if (active) setResults({});
      return;
    }
    setVisualLoading(Object.fromEntries(nextVisuals.map((visual) => [visual.id, true])));
    const settled = await Promise.all(
      nextVisuals.map(async (visual) => {
        try {
          return [visual.id, await runAnalyticsQuery(uploadId, visual)];
        } catch (error) {
          return [visual.id, { data: [], error: getApiErrorMessage(error, 'We couldn’t load this chart. Try again or choose a different chart.') }];
        }
      })
    );
    if (active) {
      setResults(Object.fromEntries(settled));
      setVisualLoading({});
    }
  }

  async function saveAndRun(nextVisuals, message) {
    setWorkspaceLoading(true);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      const workspace = await persistAnalyticsWorkspace(uploadId, sheetName, nextVisuals);
      setVisuals(workspace.visuals);
      setWorkspaceMeta(workspace);
      await executeVisuals(workspace.visuals);
      if (message) setSuccessMessage(message);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'We couldn’t save these chart changes. Try again.'));
    } finally {
      setWorkspaceLoading(false);
    }
  }

  async function autoGenerate() {
    setWorkspaceLoading(true);
    setErrorMessage('');
    setGeneratingProgress('Reviewing the dataset…');
    try {
      setGeneratingProgress('Finding useful patterns…');
      const recommended = await fetchRecommendedVisuals(uploadId, sheetName);
      setGeneratingProgress('Creating charts…');
      const saved = await persistAnalyticsWorkspace(uploadId, sheetName, recommended);
      setVisuals(saved.visuals || recommended);
      setWorkspaceMeta(saved);
      setSelectedId(saved.visuals?.[0]?.id || recommended[0]?.id || '');
      setGeneratingProgress('Preparing dashboard…');
      navigate(`/analytics/dashboard?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}`);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'We couldn’t create suggested charts for this dataset. Check the data and try again.'));
    } finally {
      setWorkspaceLoading(false);
      setGeneratingProgress('');
    }
  }

  function addVisual() {
    const numeric = fields.find((field) => field.classification === 'numeric');
    const category = fields.find((field) => ['categorical', 'boolean'].includes(field.classification));
    const date = fields.find((field) => field.classification === 'datetime');
    const visual = {
      id: randomId(),
      type: category ? 'column' : numeric ? 'kpi' : 'table',
      sheet: sheetName,
      xField: category?.key || date?.key || null,
      yField: numeric?.key || null,
      legendField: null,
      sizeField: null,
      aggregation: numeric ? 'average' : 'count',
      filters: [],
      sort: 'metricDesc',
      topN: 10,
      title: numeric ? `Average ${numeric.label}${category ? ` by ${category.label}` : ''}` : `${sheetName} sample`,
      options: { showLegend: true, showLabels: false, stacked: false },
    };
    saveAndRun([...visuals, visual], 'Visual created.');
    setSelectedId(visual.id);
  }

  function updateOrder(id, direction) {
    const index = visuals.findIndex((visual) => visual.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= visuals.length) return;
    const next = [...visuals];
    [next[index], next[target]] = [next[target], next[index]];
    saveAndRun(next);
  }

  function duplicateVisual(visual) {
    const duplicate = { ...cloneVisual(visual), id: randomId(), title: `${visual.title} copy` };
    setSelectedId(duplicate.id);
    saveAndRun([...visuals, duplicate], 'Visual duplicated.');
  }

  async function deleteVisual(visual) {
    const confirmed = await confirm({
      title: 'Delete visual?',
      description: `"${visual.title}" will be removed from this analytics workspace. This cannot be undone.`,
      confirmLabel: 'Delete visual',
      destructive: true,
    });
    if (!confirmed) return;
    const next = visuals.filter((entry) => entry.id !== visual.id);
    setSelectedId(next[0]?.id || '');
    saveAndRun(next, 'Visual deleted.');
  }

  const updateDraft = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const updateFilter = (key, value) =>
    setDraft((current) => ({
      ...current,
      filters: [
        {
          field: current.filters?.[0]?.field || '',
          operator: current.filters?.[0]?.operator || 'equals',
          value: current.filters?.[0]?.value || '',
          valueTo: current.filters?.[0]?.valueTo || '',
          [key]: value,
        },
      ],
    }));
  const applyDraft = () =>
    draft &&
    saveAndRun(
      visuals.map((visual) => (visual.id === draft.id ? { ...draft, filters: draft.filters?.[0]?.field ? draft.filters : [] } : visual)),
      'Visual updated.'
    );
  const cancelDraft = () => savedDraft && setDraft(cloneVisual(savedDraft));

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Analytics workspace"
        subtitle="Explore your data, open a suggested dashboard, or create your own charts."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => setMultiSourceWizardOpen(true)}
              className="flex items-center gap-1.5"
              aria-describedby="multi-dataset-report-description"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">library_books</span>
              <span>Create Multi-Dataset Report</span>
            </Button>
            {visuals.length > 0 && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(`/analytics/dashboard?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}`)}
                className="flex items-center gap-1.5 shadow-xs"
              >
                <span className="material-symbols-outlined text-sm" aria-hidden="true">dashboard</span>
                <span>Open Generated Dashboard</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => executeVisuals(visuals)}
              disabled={!visuals.length || workspaceLoading}
              className="flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">refresh</span>
              <span>Refresh</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                addVisual();
                setSearchParams({ dataset: uploadId, sheet: sheetName, customize: '1' });
              }}
              disabled={!currentSheet}
              className="flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">add_chart</span>
              <span>Create / customize visual</span>
            </Button>
            <Button
              variant={visuals.length > 0 ? 'outline' : 'primary'}
              size="sm"
              onClick={autoGenerate}
              loading={workspaceLoading}
              disabled={!currentSheet}
              className="flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">auto_awesome</span>
              <span>Generate Dashboard</span>
            </Button>
          </div>
        }
      />

      <p id="multi-dataset-report-description" className="-mt-2 text-xs text-on-surface-variant">Upload or select multiple datasets to generate one consolidated analytical report.</p>

      {errorMessage ? (
        <div className="flex items-center gap-3 rounded-lg border border-error/30 bg-error/10 p-4 text-xs text-error" role="alert">
          <span className="material-symbols-outlined text-error text-lg" aria-hidden="true">error</span>
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {successMessage ? (
        <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-700 dark:text-emerald-300" role="status">
          <span className="material-symbols-outlined text-emerald-600 text-lg" aria-hidden="true">check_circle</span>
          <span>{successMessage}</span>
        </div>
      ) : null}

      {/* Control Bar & Global Dataset Strip */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 p-3.5 bg-surface-container-lowest border border-outline-variant/30 rounded-lg shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-56">
            <Select
              label="Dataset"
              value={uploadId}
              onChange={(event) => {
                setRequestedSheet('');
                setSheetName('');
                setWorkspaceMeta(null);
                setSearchParams({ dataset: event.target.value });
                setUploadId(event.target.value);
              }}
              disabled={loading}
            >
              {uploads.map((upload) => (
                <option key={upload.id} value={upload.id}>
                  {upload.originalName} · v{upload.version}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-44">
            <Select
              label="Sheet"
              value={sheetName}
              onChange={(event) => {
                setRequestedSheet('');
                setSheetName(event.target.value);
              }}
              disabled={!metadata?.sheets?.length}
            >
              {metadata?.sheets?.map((sheet) => (
                <option key={sheet.sheetName} value={sheet.sheetName}>
                  {sheet.sheetName}
                </option>
              ))}
            </Select>
          </div>

          <div className="hidden sm:flex flex-wrap items-center gap-2 pt-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-low border border-outline-variant/30 font-mono text-[11px] text-on-surface">
              <span className="text-outline">Columns:</span>
              <span className="font-semibold">{currentSheet ? `${currentSheet.fields?.length || currentSheet.columnCount} found` : 'Ready'}</span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-low border border-outline-variant/30 font-mono text-[11px] text-on-surface">
              <span className="text-outline">Dashboard:</span>
              <span className="font-semibold">Suggested charts</span>
            </div>
          </div>
        </div>

        {/* Right Status Indicator */}
        <div className="flex items-center gap-3 shrink-0 pt-2 xl:pt-0">
          <div className="flex items-center gap-1.5 font-mono text-xs text-outline border-r border-outline-variant/30 pr-3">
            <span className="material-symbols-outlined text-[16px] text-tertiary" aria-hidden="true">check_circle</span>
            <span className="font-bold text-on-surface">{visuals.length} Visual{visuals.length === 1 ? '' : 's'} Active</span>
          </div>
          {currentSheet ? (
            <span className="font-mono text-[11px] text-outline">
              {currentSheet.rowCount.toLocaleString()} rows · {currentSheet.columnCount} cols
            </span>
          ) : null}
        </div>
      </div>

      {currentSheet && selectedUpload ? (
        <DatasetWorkflow
          uploadId={uploadId}
          datasetName={selectedUpload.originalName}
          sheetName={sheetName}
          sheetCount={metadata.sheets.length}
          currentStep="analytics"
        />
      ) : null}

      {/* Progressive Generation Status Card */}
      {generatingProgress && (
        <Card className="rounded-lg border border-primary/40 bg-primary/5 p-4 shadow-xs animate-pulse">
          <div className="flex items-center gap-3.5">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent shrink-0" />
            <div>
              <p className="text-xs font-bold text-primary tracking-wide uppercase">{generatingProgress}</p>
              <p className="text-[11px] text-on-surface-variant">Checking columns and preparing charts from your data.</p>
            </div>
          </div>
        </Card>
      )}

      {/* Generated Dashboard Banner when visuals exist */}
      {visuals.length > 0 && !generatingProgress && (
        <Card className="rounded-xl border border-primary/20 bg-surface-container-lowest p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-content shrink-0 shadow-xs" aria-hidden="true">
                <span className="material-symbols-outlined text-[24px]">monitoring</span>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-on-surface">Generated Analytical Dashboard Ready</h2>
                  <Badge variant="success">Active</Badge>
                </div>
                <p className="mt-0.5 text-xs text-on-surface-variant">
                  {visuals.length} automated visuals generated across Overview, Consumption, Health, Events, and Operations for <span className="font-semibold text-on-surface">{sheetName}</span>.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(`/analytics/dashboard?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}`)}
                className="flex items-center gap-1.5 shadow-xs"
              >
                <span>Open Generated Dashboard</span>
                <span className="material-symbols-outlined text-sm" aria-hidden="true">arrow_forward</span>
              </Button>
            </div>
          </div>
        </Card>
      )}

      {loading || (workspaceLoading && !metadata) ? (
        <div className="grid gap-4 md:grid-cols-2" aria-label="Loading analytics workspace">
          <div className="h-72 animate-pulse rounded-lg bg-surface-container-low border border-outline-variant/30" />
          <div className="h-72 animate-pulse rounded-lg bg-surface-container-low border border-outline-variant/30" />
        </div>
      ) : !uploads.length ? (
        <EmptyState
          title="No datasets yet"
          description="Upload a CSV or XLSX dataset before building analytics."
          actionLabel="Upload dataset"
          onAction={() => navigate('/upload')}
        />
      ) : currentSheet && showCustomizer ? (
        <WorkspaceLayout
          {...{
            currentSheet,
            fields,
            filteredFields,
            fieldSearch,
            setFieldSearch,
            draft,
            updateDraft,
            updateFilter,
            applyDraft,
            cancelDraft,
            hasUnsavedChanges,
            visuals,
            results,
            visualLoading,
            selectedId,
            setSelectedId,
            duplicateVisual,
            deleteVisual,
            updateOrder,
            autoGenerate,
            saveAndRun,
            workspaceLoading,
            sheetName,
            uploadId,
            navigate,
          }}
        />
      ) : currentSheet ? (
        <Card>
          <CardBody className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl">
              <h2 className="text-base font-semibold text-on-surface">
                {visuals.length ? 'Generated dashboard is ready' : 'Generate an automatic dashboard'}
              </h2>
              <p className="mt-1 text-sm text-on-surface-variant">
                {visuals.length
                  ? `Open ${visuals.length} saved visualizations for ${sheetName}, or customize them when needed.`
                  : 'Create useful summaries, trends, and comparisons from this dataset.'}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:min-w-52">
              <Button
                variant="primary"
                onClick={visuals.length
                  ? () => navigate(`/analytics/dashboard?dataset=${uploadId}&sheet=${encodeURIComponent(sheetName)}`)
                  : autoGenerate}
                loading={workspaceLoading}
              >
                {visuals.length ? 'Open Generated Dashboard' : 'Generate Dashboard'}
              </Button>
              <Button
                variant="outline"
                onClick={() => setSearchParams({ dataset: uploadId, sheet: sheetName, customize: '1' })}
              >
                Create / customize visual
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : null}

      <MultiSourceReportWizard
        open={multiSourceWizardOpen}
        onClose={() => setMultiSourceWizardOpen(false)}
      />
      {dialog}
    </Section>
  );
}

function WorkspaceLayout(props) {
  const {
    fields,
    filteredFields,
    fieldSearch,
    setFieldSearch,
    draft,
    updateDraft,
    updateFilter,
    applyDraft,
    cancelDraft,
    hasUnsavedChanges,
    visuals,
    results,
    visualLoading,
    selectedId,
    setSelectedId,
    duplicateVisual,
    deleteVisual,
    updateOrder,
    autoGenerate,
    saveAndRun,
    workspaceLoading,
  } = props;

  const selectedVisual = visuals.find((v) => v.id === selectedId) || visuals[0] || null;
  const { confirm, dialog } = useConfirmDialog();

  async function handleResetWorkspace() {
    const confirmed = await confirm({
      title: 'Reset analytics workspace?',
      description:
        'All saved visuals in this workspace will be removed. The datasets themselves are not affected. This cannot be undone.',
      confirmLabel: 'Reset workspace',
      destructive: true,
    });
    if (confirmed) {
      saveAndRun([], 'Workspace reset.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Visual Customization Studio */}
      <section id="visual-customizer" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/20 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-base" aria-hidden="true">tune</span>
              <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface">Analytics workspace</h2>
            </div>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              Choose the columns and summaries for your chart, then adjust filters if needed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {visuals.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetWorkspace}
                disabled={workspaceLoading}
                className="text-xs text-on-surface-variant hover:text-rose-600"
              >
                Reset workspace
              </Button>
            )}
          </div>
        </div>

        {visuals.length === 0 ? (
          <EmptyState
            title="No saved analysis yet."
            description="Generate recommended visuals or create a visual for this sheet."
            actionLabel="Generate visuals"
            onAction={autoGenerate}
          />
        ) : (
          /* Visual Selection Tabs / Ribbon */
          <div className="flex items-center gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Visuals list">
            {visuals.map((visual, index) => {
              const isSelected = visual.id === (draft?.id || selectedId);
              return (
                <button
                  key={visual.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedId(visual.id)}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-primary shadow-xs ring-1 ring-primary/20'
                      : 'border-outline-variant/30 bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`}
                >
                  <span className="truncate max-w-[200px]">#{index + 1} · {visual.title}</span>
                  <span className="font-mono text-[10px] uppercase opacity-75">{visual.type}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="grid min-w-0 gap-6 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)] items-start">
          {/* Left rail: Fields / data */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-base" aria-hidden="true">view_column</span>
                <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface">Fields / data</h2>
              </div>
              <p className="mt-0.5 text-xs text-on-surface-variant">Classified from real values and profile metadata.</p>
            </CardHeader>
            <CardBody className="space-y-4 pt-2">
              <Input
                label="Search fields"
                type="search"
                value={fieldSearch}
                onChange={(event) => setFieldSearch(event.target.value)}
                placeholder="Filter fields..."
              />
              <div className="max-h-[50vh] space-y-4 overflow-auto pr-1">
                {FIELD_GROUPS.map(([classification, label]) => {
                  const grouped = filteredFields.filter((field) => field.classification === classification);
                  return grouped.length ? (
                    <section key={classification} className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-outline">
                          {label}
                        </h3>
                        <span className="font-mono text-[10px] text-outline">{grouped.length}</span>
                      </div>
                      <div className="space-y-1">
                        {grouped.map((field) => (
                          <button
                            key={field.key}
                            type="button"
                            className="block w-full rounded-md border border-transparent px-2.5 py-1.5 text-left text-xs transition-colors hover:border-outline-variant/40 hover:bg-surface-container-low cursor-pointer group"
                            onClick={() => draft && updateDraft(draft.type === 'kpi' || draft.type === 'histogram' ? 'yField' : 'xField', field.key)}
                          >
                            <span className="block truncate font-medium text-on-surface group-hover:text-primary transition-colors">
                              {field.label}
                            </span>
                            <span className="block truncate font-mono text-[10px] text-outline">
                              {fieldContext(field)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  ) : null;
                })}
              </div>
            </CardBody>
          </Card>

          {/* Right area: Selected visual preview & ConfigPanel */}
          <div className="space-y-6">
            {selectedVisual ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-outline">Active Visual Preview</span>
                  <span className="text-xs font-mono text-outline">
                    {visuals.findIndex((v) => v.id === selectedVisual.id) + 1} of {visuals.length}
                  </span>
                </div>
                <VisualizationCard
                  visual={draft || selectedVisual}
                  result={results[selectedVisual.id]}
                  fields={fields}
                  loading={visualLoading[selectedVisual.id]}
                  selected={true}
                  onSelect={() => setSelectedId(selectedVisual.id)}
                  onDuplicate={() => duplicateVisual(selectedVisual)}
                  onDelete={() => deleteVisual(selectedVisual)}
                  onMoveUp={() => updateOrder(selectedVisual.id, -1)}
                  onMoveDown={() => updateOrder(selectedVisual.id, 1)}
                />
              </div>
            ) : null}

            <ConfigPanel
              {...{
                draft,
                fields,
                updateDraft,
                updateFilter,
                applyDraft,
                cancelDraft,
                hasUnsavedChanges,
                workspaceLoading,
              }}
            />
          </div>
        </div>
      </section>
      {dialog}
    </div>
  );
}

function ConfigPanel({ draft, fields, updateDraft, updateFilter, applyDraft, cancelDraft, hasUnsavedChanges, workspaceLoading }) {
  return (
    <Card className="xl:sticky xl:top-20">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-base" aria-hidden="true">tune</span>
            <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface">Chart settings</h2>
          </div>
          {hasUnsavedChanges ? (
            <Badge variant="warning" role="status">
              Unsaved changes
            </Badge>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs text-on-surface-variant">Choose what this chart shows.</p>
      </CardHeader>
      <CardBody className="space-y-4 pt-2">
        {draft ? (
          <>
            <Input label="Title" value={draft.title || ''} onChange={(event) => updateDraft('title', event.target.value)} />
            <Select label="Chart style" value={draft.type} onChange={(event) => updateDraft('type', event.target.value)} placeholder="">
              {VISUAL_TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <FieldSelect label="Category or date" value={draft.xField || ''} fields={fields} onChange={(value) => updateDraft('xField', value)} />
            <FieldSelect label="Column to measure" value={draft.yField || ''} fields={fields} onChange={(value) => updateDraft('yField', value)} numericPreferred />
            <FieldSelect label="Group by" value={draft.legendField || ''} fields={fields} onChange={(value) => updateDraft('legendField', value)} />
            <FieldSelect
              label="Size"
              value={draft.sizeField || ''}
              fields={fields.filter((field) => field.classification === 'numeric')}
              onChange={(value) => updateDraft('sizeField', value)}
            />
            <Select label="Summary" value={draft.aggregation} onChange={(event) => updateDraft('aggregation', event.target.value)} placeholder="">
              {AGGREGATIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <Select label="Sort" value={draft.sort} onChange={(event) => updateDraft('sort', event.target.value)} placeholder="">
              <option value="metricDesc">Highest value first</option>
              <option value="metricAsc">Lowest value first</option>
              <option value="alphabeticalAsc">A to Z</option>
              <option value="alphabeticalDesc">Z to A</option>
            </Select>
            <Input
              label="How many to show"
              type="number"
              min="1"
              max="50"
              value={draft.topN ?? 10}
              onChange={(event) => updateDraft('topN', event.target.value === '' ? '' : Number(event.target.value))}
            />

            {/* Filter subsection */}
            <div className="rounded-md border border-outline-variant/30 bg-surface-container-low/50 p-3.5">
              <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-outline">Filter this chart</h3>
              <div className="space-y-3">
                <FieldSelect label="Field" value={draft.filters?.[0]?.field || ''} fields={fields} onChange={(value) => updateFilter('field', value)} />
                <Select label="Operator" value={draft.filters?.[0]?.operator || 'equals'} onChange={(event) => updateFilter('operator', event.target.value)} placeholder="">
                  <option value="equals">Equals</option>
                  <option value="contains">Contains</option>
                  <option value="in">In list</option>
                  <option value="greaterThan">Greater than</option>
                  <option value="lessThan">Less than</option>
                  <option value="between">Between</option>
                  <option value="before">Before</option>
                  <option value="after">After</option>
                </Select>
                <Input label="Filter value" value={draft.filters?.[0]?.value || ''} onChange={(event) => updateFilter('value', event.target.value)} />
                {draft.filters?.[0]?.operator === 'between' ? (
                  <Input label="End value" value={draft.filters?.[0]?.valueTo || ''} onChange={(event) => updateFilter('valueTo', event.target.value)} />
                ) : null}
              </div>
            </div>

            {/* Display options */}
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2.5 text-xs font-medium text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-outline-variant/50 text-primary focus:ring-primary"
                  checked={draft.options?.showLegend !== false}
                  onChange={(event) => updateDraft('options', { ...draft.options, showLegend: event.target.checked })}
                />
                <span>Show legend</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs font-medium text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-outline-variant/50 text-primary focus:ring-primary"
                  checked={draft.options?.stacked === true}
                  onChange={(event) => updateDraft('options', { ...draft.options, stacked: event.target.checked })}
                />
                <span>Stack series</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <Button variant="outline" onClick={cancelDraft} disabled={!hasUnsavedChanges || workspaceLoading}>
                Cancel
              </Button>
              <Button onClick={applyDraft} loading={workspaceLoading} disabled={!hasUnsavedChanges}>
                Apply changes
              </Button>
            </div>
          </>
        ) : (
          <EmptyState title="Select a visual" description="Choose a card to configure it." />
        )}
      </CardBody>
    </Card>
  );
}

function FieldSelect({ label, value, fields, onChange, numericPreferred = false }) {
  const ordered = numericPreferred
    ? [...fields].sort((left, right) => Number(right.classification === 'numeric') - Number(left.classification === 'numeric'))
    : fields;
  return (
    <Select label={label} value={value} onChange={(event) => onChange(event.target.value)} placeholder="">
      <option value="">None</option>
      {ordered.map((field) => (
        <option key={field.key} value={field.key}>
          {field.label} · {field.classification}
        </option>
      ))}
    </Select>
  );
}

function cloneVisual(visual) {
  return JSON.parse(JSON.stringify(visual));
}
