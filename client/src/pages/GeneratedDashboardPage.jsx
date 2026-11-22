import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchUploads } from '../services/uploadService';
import {
  fetchAnalyticsMetadata,
  fetchAnalyticsWorkspace,
  fetchMeterDrilldown,
  fetchRecommendedVisuals,
  persistAnalyticsWorkspace,
  runAnalyticsQuery,
} from '../services/analyticsService';
import { downloadReport } from '../services/reportService';
import Section from '../components/ui/Section';
import Card, { CardBody } from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import Select from '../components/ui/Select';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Spinner from '../components/ui/Spinner';
import Modal from '../components/ui/Modal';
import VisualizationCard from '../components/analytics/VisualizationCard';
import DatasetWorkflow from '../components/datasets/DatasetWorkflow';
import MultiSourceReportWizard from '../components/reports/MultiSourceReportWizard';

import {
  CANONICAL_SECTION_KEYS,
  curateDashboardVisuals,
  getAdaptiveSectionConfig,
  resolveVisualSection,
} from '../utils/dashboardPrioritizer';

const SECTION_ORDER = CANONICAL_SECTION_KEYS;

/**
 * Exception filter chips map to server-owned flag codes, so the filter is
 * evaluated by the same evaluator that produced the counts.
 */
const EXCEPTION_FILTER_FLAGS = {
  all: null,
  sov_stuck: 'sov_stuck',
  low_battery: 'low_battery',
  low_balance: 'low_balance',
  e_balance: 'e_balance_active',
  high_temp: 'high_temp',
  inactive: 'inactive_on_latest_date',
};

export default function GeneratedDashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDataset = searchParams.get('dataset') || '';
  const [uploads, setUploads] = useState([]);
  const [uploadId, setUploadId] = useState(requestedDataset);
  const [requestedSheet, setRequestedSheet] = useState(searchParams.get('sheet') || '');
  const [metadata, setMetadata] = useState(null);
  const [sheetName, setSheetName] = useState('');
  const [visuals, setVisuals] = useState([]);
  const [results, setResults] = useState({});
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [visualLoading, setVisualLoading] = useState({});
  const [activeSection, setActiveSection] = useState('all');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [workspaceMeta, setWorkspaceMeta] = useState(null);
  const [exceptionFilter, setExceptionFilter] = useState('all');
  const [exceptionSearch, setExceptionSearch] = useState('');
  const [selectedMeter, setSelectedMeter] = useState(null);
  const [drilldown, setDrilldown] = useState(null);
  const [drilldownLoading, setDrilldownLoading] = useState(false);
  const [drilldownError, setDrilldownError] = useState('');
  const [drilldownPage, setDrilldownPage] = useState(1);
  const DRILLDOWN_PAGE_SIZE = 50;

  // 1. Load uploads
  useEffect(() => {
    let active = true;
    fetchUploads()
      .then((items) => {
        if (!active) return;
        const validUploads = (items || []).filter((u) => u.status === 'UPLOADED');
        setUploads(validUploads);
        setUploadId((current) => current || (validUploads.some((row) => row.id === requestedDataset) ? requestedDataset : validUploads[0]?.id || ''));
      })
      .catch((error) => {
        if (active) setErrorMessage(getApiErrorMessage(error, 'We couldn’t load your datasets. Refresh the page and try again.'));
      });
    return () => {
      active = false;
    };
  }, [requestedDataset]);

  // 2. Synchronize search params
  useEffect(() => {
    if (uploadId && sheetName) {
      setSearchParams({ dataset: uploadId, sheet: sheetName }, { replace: true });
    }
  }, [uploadId, sheetName, setSearchParams]);

  // 3. Load metadata and workspace
  useEffect(() => {
    if (!uploadId) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setErrorMessage('');
    setVisuals([]);
    setResults({});
    setActiveSection('all');

    fetchAnalyticsMetadata(uploadId)
      .then((meta) => {
        if (!active) return;
        setMetadata(meta);
        const resolvedSheet = requestedSheet && meta.sheets?.some((s) => s.sheetName === requestedSheet)
          ? requestedSheet
          : meta.defaultSheet || meta.sheets?.[0]?.sheetName || '';
        setSheetName(resolvedSheet);

        return fetchAnalyticsWorkspace(uploadId, resolvedSheet).then(async (ws) => {
          if (!active) return;
          if (!ws?.visuals || ws.visuals.length === 0) {
            const recommended = await fetchRecommendedVisuals(uploadId, resolvedSheet);
            if (!active) return;
            if (recommended && recommended.length > 0) {
              const saved = await persistAnalyticsWorkspace(uploadId, resolvedSheet, recommended);
              if (!active) return;
              setWorkspaceMeta(saved);
              setVisuals(saved.visuals || recommended);
              return;
            }
          }
          setWorkspaceMeta(ws);
          setVisuals(ws?.visuals || []);
        });
      })
      .catch((error) => {
        if (active) {
          if (error?.response?.status === 403) {
            navigate('/unauthorized', { replace: true });
            return;
          }
          setErrorMessage(getApiErrorMessage(error, 'We couldn’t load this dashboard. Try again.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [navigate, requestedSheet, uploadId]);

  // 4. Query visual data
  useEffect(() => {
    if (!uploadId || !visuals.length) {
      setResults({});
      return;
    }

    let active = true;
    visuals.forEach((visual) => {
      setVisualLoading((prev) => ({ ...prev, [visual.id]: true }));
      runAnalyticsQuery(uploadId, visual)
        .then((result) => {
          if (!active) return;
          setResults((prev) => ({ ...prev, [visual.id]: result }));
        })
        .catch((error) => {
          if (!active) return;
          setResults((prev) => ({
            ...prev,
            [visual.id]: { data: [], error: getApiErrorMessage(error, 'We couldn’t load this chart. Try again or choose a different chart.') },
          }));
        })
        .finally(() => {
          if (active) setVisualLoading((prev) => ({ ...prev, [visual.id]: false }));
        });
    });

    return () => {
      active = false;
    };
  }, [uploadId, visuals]);

  // Handle Sheet Change
  const handleSheetChange = (newSheet) => {
    setRequestedSheet(newSheet);
  };

  // Handle Regenerate
  const handleRegenerate = async () => {
    if (!uploadId) return;
    setRegenerating(true);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      const recommended = await fetchRecommendedVisuals(uploadId, sheetName);
      const saved = await persistAnalyticsWorkspace(uploadId, sheetName, recommended);
      setWorkspaceMeta(saved);
      setVisuals(saved.visuals || recommended);
      setSuccessMessage(`Regenerated ${recommended.length} visuals successfully.`);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'We couldn’t refresh the charts. Try again.'));
    } finally {
      setRegenerating(false);
    }
  };

  const [multiSourceWizardOpen, setMultiSourceWizardOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState('');

  const handleExport = async (format) => {
    if (!uploadId) return;
    setExportingFormat(format);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      const filename = await downloadReport('analytics', uploadId, format, { includeVisuals: true, sheet: sheetName, viewMode });
      setSuccessMessage(`${format.toUpperCase()} dashboard exported as ${filename}.`);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, `We couldn’t download the ${format.toUpperCase()} file. Try again.`));
    } finally {
      setExportingFormat('');
    }
  };

  const [viewMode, setViewMode] = useState('curated');

  const selectedUpload = uploads.find((u) => u.id === uploadId);

  const currentSheetData = useMemo(() => {
    return metadata?.sheets?.find((s) => s.sheetName === sheetName);
  }, [metadata, sheetName]);

  const rowCount = currentSheetData?.rowCount ?? metadata?.profile?.rowCount ?? selectedUpload?.rowCount;
  const columnCount = currentSheetData?.columnCount ?? metadata?.profile?.columnCount ?? selectedUpload?.columnCount;
  const qualityScore = metadata?.profile?.qualityScore ?? selectedUpload?.qualityScore;

  const dateRange = useMemo(() => {
    const temporalField = currentSheetData?.fields?.find((f) => f.classification === 'datetime');
    if (temporalField?.minValue && temporalField?.maxValue) {
      return `${new Date(temporalField.minValue).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} – ${new Date(temporalField.maxValue).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    if (metadata?.profile?.dataset?.temporalRange) {
      return metadata.profile.dataset.temporalRange;
    }
    return null;
  }, [currentSheetData, metadata]);

  const isSgm = Boolean(metadata?.domainProfile?.id === 'sgm' || metadata?.domainMode?.startsWith('sgm'));
  const hasTemporal = Boolean(currentSheetData?.fields?.some((f) => f.classification === 'datetime') || dateRange);

  const isConsumptionDomain = useMemo(() => {
    return visuals.some((v) => /consum|volume|flow|usage|m3|kwh|meter/i.test(`${v.title || ''} ${v.yField || ''} ${v.xField || ''}`));
  }, [visuals]);

  const hasFinancialFields = useMemo(() => {
    return visuals.some((v) => /tariff|balance|account|rate|cost|price|billing/i.test(`${v.title || ''} ${v.yField || ''} ${v.xField || ''}`));
  }, [visuals]);

  const { curatedVisuals, isCurated, primaryVisualId } = useMemo(() => {
    return curateDashboardVisuals(visuals, {
      isSgm,
      rowCount,
    });
  }, [visuals, isSgm, rowCount]);

  const displayedVisuals = useMemo(() => {
    if (viewMode === 'all' || !isCurated) {
      return visuals;
    }
    return curatedVisuals;
  }, [viewMode, isCurated, visuals, curatedVisuals]);

  // Group displayed visuals by canonical section
  const groupedVisuals = useMemo(() => {
    const groups = {};
    SECTION_ORDER.forEach((key) => {
      groups[key] = [];
    });
    displayedVisuals.forEach((visual) => {
      const sec = resolveVisualSection(visual, isSgm);
      if (!groups[sec]) groups[sec] = [];
      groups[sec].push(visual);
    });
    return groups;
  }, [displayedVisuals, isSgm]);

  const sectionConfig = useMemo(() => {
    return getAdaptiveSectionConfig({
      isSgm,
      hasTemporal,
      isConsumptionDomain,
      hasFinancialFields,
    });
  }, [isSgm, hasTemporal, isConsumptionDomain, hasFinancialFields]);

  const activeSections = useMemo(() => {
    return SECTION_ORDER.filter((key) => {
      if (key === 'exceptions') {
        return Boolean(metadata?.operationalSummary?.exceptions?.length);
      }
      return groupedVisuals[key]?.length > 0;
    });
  }, [groupedVisuals, metadata]);

  // The server owns the filtered population, so the count shown in the section
  // header comes from the drilldown response and falls back to the observed
  // exception count published in metadata.
  const exceptionsList = useMemo(() => metadata?.operationalSummary?.exceptions || [], [metadata]);
  const observedExceptionCount = metadata?.operationalSummary?.exceptionCount ?? exceptionsList.length;
  const drilldownPagination = drilldown?.pagination || null;
  const drilldownTotalCount = drilldownPagination?.total ?? observedExceptionCount;

  useEffect(() => {
    setDrilldownPage(1);
  }, [exceptionFilter, exceptionSearch]);

  // Meter-level investigation is a bounded server query. The client never
  // receives the full observed population, so filtering, searching, and paging
  // all happen server side against the same flag evaluator as the counts.
  useEffect(() => {
    if (!uploadId || !metadata?.operationalSummary) {
      setDrilldown(null);
      return undefined;
    }

    let active = true;
    const flagCode = EXCEPTION_FILTER_FLAGS[exceptionFilter] ?? null;
    setDrilldownLoading(true);
    setDrilldownError('');

    const handle = setTimeout(() => {
      fetchMeterDrilldown(uploadId, {
        page: drilldownPage,
        pageSize: DRILLDOWN_PAGE_SIZE,
        onlyExceptions: true,
        search: exceptionSearch.trim() || undefined,
        flags: flagCode || undefined,
      })
        .then((result) => {
          if (!active) return;
          setDrilldown(result);
        })
        .catch((error) => {
          if (!active) return;
          setDrilldown(null);
          setDrilldownError(getApiErrorMessage(error, 'We couldn’t load details for this meter. Try again.'));
        })
        .finally(() => {
          if (active) setDrilldownLoading(false);
        });
    }, 250);

    return () => {
      active = false;
      clearTimeout(handle);
    };
  }, [drilldownPage, exceptionFilter, exceptionSearch, metadata?.operationalSummary, uploadId]);

  // The drilldown item shape is mapped onto the display shape the existing
  // table and diagnose modal already consume.
  const filteredExceptions = useMemo(() => {
    const items = drilldown?.items || [];
    return items.map((item) => ({
      meterId: item.meterId,
      latestDateTime: [item.lastSeen, item.lastSeenTime].filter(Boolean).join(' ') || '—',
      dateRx: item.lastSeen,
      timeRx: item.lastSeenTime,
      reportingOnLatestDate: item.reportingOnLatestDate,
      sovStatus: item.sovStatus,
      batteryVoltage: item.batteryVoltageV,
      accountBalance: item.accountBalanceInr,
      eBalance: item.eBalanceInr,
      temperature: item.temperatureC,
      rssi: item.rssiRaw,
      gasConsumption: item.gasConsumptionM3,
      totalConsumption: item.totalConsumptionM3,
      tariff: item.tariff,
      tamperIndicators: item.tamperIndicators,
      flags: item.flags,
      flagCodes: item.flagCodes,
      exceptionCount: item.exceptionCount,
    }));
  }, [drilldown]);

  // Observed meter count and thresholds are server-owned. Older workspaces may
  // still carry the pre-rename `installedMeters` shape, so accept it as a
  // fallback rather than rendering NaN.
  const observedMeterCount = metadata?.operationalSummary?.observedMeters
    ?? metadata?.operationalSummary?.installedMeters
    ?? 0;

  const resolveThreshold = (key) => metadata?.operationalThresholds?.[key]
    ?? metadata?.operationalSummary?.thresholds?.[key]
    ?? null;

  const thresholdLabel = (key, unit, fallback) => {
    const value = resolveThreshold(key);
    if (value == null) return fallback;
    return `< ${value} ${unit}`;
  };

  // Row-level highlight helpers. Each returns false when the server did not
  // publish a threshold, so a missing rule never renders as a violation.
  const isBelowThreshold = (value, key) => {
    const limit = resolveThreshold(key);
    return value != null && limit != null && value < limit;
  };

  const isAboveThreshold = (value, key) => {
    const limit = resolveThreshold(key);
    return value != null && limit != null && value > limit;
  };

  // The source RSSI column is an unsigned raw reading. The only detectable
  // signal condition is the zero placeholder, so no dBm comparison is used.
  const isUnmeasuredSignal = (value) => {
    const zero = resolveThreshold('UNMEASURED_SIGNAL_RSSI_RAW');
    return value != null && (zero == null ? value === 0 : value === zero);
  };

  const formatRawRssi = (value) => {
    if (value == null) return '—';
    if (isUnmeasuredSignal(value)) return `${value} (unmeasured)`;
    return `${value} (raw)`;
  };

  const formattedTimestamp = workspaceMeta?.analysisUpdatedAt
    ? new Date(workspaceMeta.analysisUpdatedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="space-y-6 pb-16">
      {/* Workflow Navigation Ribbon */}
      {uploadId && (
        <DatasetWorkflow
          uploadId={uploadId}
          datasetName={metadata?.originalName || selectedUpload?.originalName || 'Dataset'}
          sheetName={sheetName}
          sheetCount={metadata?.sheets?.length || 1}
          currentStep="dashboard"
        />
      )}

      {/* Page Header */}
      <PageHeader
        title="Analytical Dashboard"
        subtitle={isSgm
          ? 'Comprehensive automated insights, telemetry trends, and operational metrics.'
          : 'Key metrics, trends, and breakdowns derived from this dataset.'}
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/upload')}
              className="flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">arrow_back</span>
              <span>Back to Datasets</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRegenerate}
              disabled={regenerating || loading}
              className="flex items-center gap-1.5"
            >
              <span className={`material-symbols-outlined text-sm ${regenerating ? 'animate-spin' : ''}`} aria-hidden="true">
                refresh
              </span>
              <span>{regenerating ? 'Regenerating…' : 'Regenerate'}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/analytics?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}&customize=1#visual-customizer`)}
              className="flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">tune</span>
              <span>Customize in Studio</span>
            </Button>
            <div className="flex flex-wrap items-center gap-1 rounded-md border border-outline-variant/40 bg-surface-container-low px-2 py-1 shadow-2xs">
              <span className="text-[11px] font-bold text-on-surface-variant flex items-center gap-1 pr-1.5 border-r border-outline-variant/30">
                <span className="material-symbols-outlined text-[15px] text-primary" aria-hidden="true">ios_share</span>
                <span>Export Dashboard</span>
              </span>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleExport('pdf')}
                disabled={Boolean(exportingFormat) || loading || !visuals.length}
                loading={exportingFormat === 'pdf'}
                className="flex items-center gap-1 text-xs py-1 px-2.5 shadow-none"
                title="Visual dashboard report"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">picture_as_pdf</span>
                <span>PDF</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleExport('xlsx')}
                disabled={Boolean(exportingFormat) || loading || !visuals.length}
                loading={exportingFormat === 'xlsx'}
                className="flex items-center gap-1 text-xs py-1 px-2.5 bg-surface"
                title="Excel dashboard with charts and supporting data"
              >
                <span className="material-symbols-outlined text-[15px] text-emerald-600 dark:text-emerald-400" aria-hidden="true">table_view</span>
                <span>XLSX</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleExport('csv')}
                disabled={Boolean(exportingFormat) || loading || !visuals.length}
                loading={exportingFormat === 'csv'}
                className="flex items-center gap-1 text-xs py-1 px-2.5 bg-surface"
                title="Clean analytical data behind the dashboard"
              >
                <span className="material-symbols-outlined text-[15px] text-primary" aria-hidden="true">download</span>
                <span>CSV</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleExport('summary-csv')}
                disabled={Boolean(exportingFormat) || loading || !visuals.length}
                loading={exportingFormat === 'summary-csv'}
                className="flex items-center gap-1 text-xs py-1 px-2.5 bg-surface"
                title="Quick summary of key metrics"
              >
                <span className="material-symbols-outlined text-[15px] text-amber-600 dark:text-amber-400" aria-hidden="true">summarize</span>
                <span>Summary CSV</span>
              </Button>
            </div>
          </div>
        }
      />
      <p id="multi-dataset-report-description" className="-mt-2 text-xs text-on-surface-variant">Upload or select multiple datasets to generate one consolidated analytical report.</p>

      {/* Top High-Level Context Banner */}
      <Card className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest shadow-xs">
        <CardBody className="p-4 space-y-3">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-56">
                <Select
                  label="Dataset"
                  value={uploadId}
                  onChange={(e) => setUploadId(e.target.value)}
                  options={uploads.map((u) => ({ value: u.id, label: u.originalName }))}
                />
              </div>
              {metadata?.sheets?.length > 1 && (
                <div className="w-44">
                  <Select
                    label="Sheet"
                    value={sheetName}
                    onChange={(e) => handleSheetChange(e.target.value)}
                    options={metadata.sheets.map((s) => ({ value: s.sheetName, label: s.sheetName }))}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="info">
                {visuals.length} Visuals Ready
              </Badge>
              {formattedTimestamp && (
                <span className="text-on-surface-variant font-mono text-[11px]">
                  Generated: {formattedTimestamp}
                </span>
              )}
            </div>
          </div>

          {/* Quick Dataset Spec Metrics */}
          <div className="flex flex-wrap items-center gap-4 border-t border-outline-variant/20 pt-3 text-xs text-on-surface-variant">
            <div className="flex items-center gap-1.5 font-medium">
              <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">table_rows</span>
              <span>{rowCount != null ? `${Number(rowCount).toLocaleString()} rows` : '—'}</span>
            </div>
            <div className="flex items-center gap-1.5 font-medium">
              <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">view_column</span>
              <span>{columnCount != null ? `${Number(columnCount).toLocaleString()} columns` : '—'}</span>
            </div>
            {dateRange && (
              <div className="flex items-center gap-1.5 font-medium">
                <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">calendar_month</span>
                <span>{dateRange}</span>
              </div>
            )}
            {qualityScore != null && (
              <div className="flex items-center gap-1.5 font-medium">
                <span className="material-symbols-outlined text-[16px] text-emerald-600 dark:text-emerald-400" aria-hidden="true">verified</span>
                <span>Quality score: <strong className="text-on-surface">{qualityScore}%</strong></span>
              </div>
            )}
          </div>
        </CardBody>
      </Card>

      {/* Operational Fleet Banner (when SGM domain mode) */}
      {metadata?.operationalSummary && (
        <Card className="rounded-xl border border-primary/30 bg-gradient-to-r from-primary/10 via-surface-container-low to-surface-container-lowest shadow-xs">
          <CardBody className="p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-content shadow-xs">
                  <span className="material-symbols-outlined text-[22px]" aria-hidden="true">sensors</span>
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-on-surface tracking-tight">Smart Meter Fleet Operations</h2>
                    <span className="rounded bg-primary/20 text-primary dark:text-primary px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider">
                      SGM Operations Mode
                    </span>
                  </div>
                  <p className="text-xs text-on-surface-variant">
                    Telemetry observed through <strong className="text-on-surface font-semibold">{metadata.operationalSummary.reportingDate}</strong> (Latest Available Date)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>{metadata.operationalSummary.activeReportingMeters} / {observedMeterCount} observed meters reported on {metadata.operationalSummary.reportingDate} ({metadata.operationalSummary.activeReportingPercentage}%)</span>
                </span>
              </div>
            </div>

            {/* Observed-fleet KPI cards. Thresholds come from the server so the
                client never hardcodes a rule that the server can change. */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
              <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-on-surface-variant flex items-center justify-between">
                  <span>Observed Meters</span>
                  <span className="material-symbols-outlined text-[15px] text-primary" aria-hidden="true">inventory_2</span>
                </div>
                <div className="mt-1 text-xl font-bold text-on-surface">{observedMeterCount}</div>
                <div className="text-[10px] text-on-surface-variant">Distinct meters sending telemetry</div>
              </div>

              <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-on-surface-variant flex items-center justify-between">
                  <span>Active Reporting</span>
                  <span className="material-symbols-outlined text-[15px] text-emerald-600 dark:text-emerald-400" aria-hidden="true">check_circle</span>
                </div>
                <div className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">{metadata.operationalSummary.activeReportingMeters}</div>
                <div className="text-[10px] text-on-surface-variant">{metadata.operationalSummary.activeReportingPercentage}% on {metadata.operationalSummary.reportingDate}</div>
              </div>

              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-between">
                  <span>Low Battery</span>
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">battery_alert</span>
                </div>
                <div className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-300">{metadata.operationalSummary.lowBatteryCount}</div>
                <div className="text-[10px] text-amber-700/80 dark:text-amber-300/80">{thresholdLabel('LOW_BATTERY_V', 'V', 'Server threshold unavailable')}</div>
              </div>

              <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-on-surface-variant flex items-center justify-between">
                  <span>Low Balance</span>
                  <span className="material-symbols-outlined text-[15px] text-amber-600" aria-hidden="true">account_balance_wallet</span>
                </div>
                <div className="mt-1 text-xl font-bold text-on-surface">{metadata.operationalSummary.lowBalanceCount}</div>
                <div className="text-[10px] text-on-surface-variant">{thresholdLabel('LOW_ACCOUNT_BALANCE_INR', 'Rs', 'Server threshold unavailable')}</div>
              </div>

              <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-on-surface-variant flex items-center justify-between">
                  <span>E-Balance</span>
                  <span className="material-symbols-outlined text-[15px] text-amber-600" aria-hidden="true">credit_card</span>
                </div>
                <div className="mt-1 text-xl font-bold text-on-surface">{metadata.operationalSummary.eBalanceCount}</div>
                <div className="text-[10px] text-on-surface-variant">{thresholdLabel('E_BALANCE_ACTIVE_INR', 'Rs', 'Server threshold unavailable')}</div>
              </div>

              <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between">
                  <span>SOV Stuck</span>
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">error</span>
                </div>
                <div className="mt-1 text-xl font-bold text-rose-700 dark:text-rose-300">{metadata.operationalSummary.sovStuckCount}</div>
                <div className="text-[10px] text-rose-700/80 dark:text-rose-300/80">Valve stuck issues</div>
              </div>

              <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-on-surface-variant flex items-center justify-between">
                  <span>Tamper Indicators</span>
                  <span className="material-symbols-outlined text-[15px] text-rose-600" aria-hidden="true">warning</span>
                </div>
                <div className="mt-1 text-xl font-bold text-on-surface">{metadata.operationalSummary.tamperAlertMetersCount}</div>
                <div className="text-[10px] text-on-surface-variant">Meters with a non-zero counter</div>
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {/* Alerts */}
      {errorMessage && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-800 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300" role="alert">
          {errorMessage}
        </div>
      )}
      {successMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-300" role="alert">
          {successMessage}
        </div>
      )}

      {/* Detected SGM source populations. Each source is reported as its own
          labelled block because installed, communication, command, and
          registration figures describe different populations. */}
      {metadata?.domainProfile?.id === 'sgm' && (metadata.hesSummary || metadata.commandSummary || metadata.registrationSummary) && (
        <Card className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest shadow-xs">
          <CardBody className="p-5 space-y-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
                  <span className="material-symbols-outlined text-[20px]">account_tree</span>
                </span>
                <div>
                  <h2 className="text-sm font-bold text-on-surface tracking-tight">Detected Source Populations</h2>
                  <p className="text-xs text-on-surface-variant">
                    Each source below is shown separately. Rows are not matched or combined across sources.
                  </p>
                </div>
              </div>
              <span className="rounded bg-primary/20 text-primary px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider self-start">
                {metadata.domainMode}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {metadata.hesSummary?.fleet && (
                <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs space-y-1.5">
                  <div className="text-[11px] font-bold text-on-surface">HES Fleet Communication</div>
                  <div className="text-[10px] text-on-surface-variant">
                    Source sheet: {metadata.hesSummary.fleet.latestRowSource} · latest date {metadata.hesSummary.fleet.latestDate}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Installed (HES)</div>
                      <div className="text-lg font-bold text-on-surface">{metadata.hesSummary.installedMeters ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Communicating (HES)</div>
                      <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{metadata.hesSummary.fleet.communicatingMeters ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Non-communicating (HES)</div>
                      <div className="text-lg font-bold text-amber-600 dark:text-amber-400">{metadata.hesSummary.fleet.nonCommunicatingMeters ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Communication rate</div>
                      <div className="text-lg font-bold text-on-surface">
                        {metadata.hesSummary.fleet.communicationPercentage != null ? `${metadata.hesSummary.fleet.communicationPercentage}%` : '—'}
                      </div>
                    </div>
                  </div>
                  <p className="text-[10px] text-on-surface-variant pt-1">
                    {metadata.hesSummary.populationNote}
                  </p>
                </div>
              )}

              {metadata.hesSummary?.installation && (
                <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs space-y-1.5">
                  <div className="text-[11px] font-bold text-on-surface">HES Installation Ledger</div>
                  <div className="text-[10px] text-on-surface-variant">
                    Source sheet: {metadata.hesSummary.installation.sourceSheet}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Installed meters (distinct)</div>
                      <div className="text-lg font-bold text-on-surface">{metadata.hesSummary.installation.installedMeters}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Ledger rows</div>
                      <div className="text-lg font-bold text-on-surface">{metadata.hesSummary.installation.ledgerRows}</div>
                    </div>
                  </div>
                  {metadata.hesSummary.installation.installationDateRange && (
                    <p className="text-[10px] text-on-surface-variant pt-1">
                      Installation dates {metadata.hesSummary.installation.installationDateRange.from} to {metadata.hesSummary.installation.installationDateRange.to}
                    </p>
                  )}
                  <p className="text-[10px] text-on-surface-variant">{metadata.hesSummary.installation.populationNote}</p>
                </div>
              )}

              {metadata.commandSummary && (
                <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs space-y-1.5">
                  <div className="text-[11px] font-bold text-on-surface">HES Command Log</div>
                  <div className="text-[10px] text-on-surface-variant">Command records, not meters and not events</div>
                  <div className="pt-1">
                    <div className="text-[10px] text-on-surface-variant">Total command rows</div>
                    <div className="text-lg font-bold text-on-surface">{metadata.commandSummary.totalCommandRows}</div>
                  </div>
                  <ul className="space-y-0.5 pt-1">
                    {(metadata.commandSummary.statusCounts || []).map((entry) => (
                      <li key={entry.value} className="flex items-center justify-between text-[10px] text-on-surface-variant">
                        <span>{entry.value}</span>
                        <span className="font-mono font-semibold text-on-surface">{entry.count}</span>
                      </li>
                    ))}
                  </ul>
                  {metadata.commandSummary.logDateTimeFormat === 'serialized_runtime_date_text' && (
                    <p className="text-[10px] text-on-surface-variant pt-1">
                      Log timestamps are serialized runtime text in this source and are not interpreted as dates.
                    </p>
                  )}
                </div>
              )}

              {metadata.registrationSummary && (
                <div className="rounded-lg border border-outline-variant/30 bg-surface p-3 shadow-2xs space-y-1.5">
                  <div className="text-[11px] font-bold text-on-surface">SGM Registration Ledger</div>
                  <div className="text-[10px] text-on-surface-variant">Registration records, not linked to telemetry or HES meters</div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Registration rows</div>
                      <div className="text-lg font-bold text-on-surface">{metadata.registrationSummary.registrationRows}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Rows with replaced meter</div>
                      <div className="text-lg font-bold text-on-surface">{metadata.registrationSummary.rowsWithReplacedMeter}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Distinct meter numbers</div>
                      <div className="text-lg font-bold text-on-surface">{metadata.registrationSummary.distinctMeterNumberCount}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-variant">Replacement rate</div>
                      <div className="text-lg font-bold text-on-surface">{metadata.registrationSummary.replacementRatePct}%</div>
                    </div>
                  </div>
                  <p className="text-[10px] text-on-surface-variant pt-1">{metadata.registrationSummary.joinReason}</p>
                </div>
              )}
            </div>

            {Array.isArray(metadata.excludedSheets) && metadata.excludedSheets.length > 0 && (
              <div className="rounded-lg border border-outline-variant/30 bg-surface-container-low p-3">
                <div className="text-[11px] font-bold text-on-surface mb-1">Sheets excluded as non-tabular</div>
                <ul className="space-y-0.5">
                  {metadata.excludedSheets.map((sheet) => (
                    <li key={`${sheet.sheetName}-${sheet.sheetIndex}`} className="text-[10px] text-on-surface-variant">
                      <span className="font-mono font-semibold text-on-surface">{sheet.sheetName}</span> - {(sheet.exclusionReason || 'not available for analysis').replace(/_/g, ' ')}
                      {sheet.detail ? `: ${sheet.detail}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* Loading state */}
      {loading ? (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-8" role="status">
          <Spinner size="lg" />
          <p className="text-sm font-semibold text-on-surface">Loading dashboard…</p>
          <p className="text-xs text-on-surface-variant">Preparing summaries and charts from your data.</p>
        </div>
      ) : visuals.length === 0 ? (
        /* Empty state */
        <Card className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-8 text-center">
          <EmptyState
            title="No charts yet"
            description="Create charts from the columns in this dataset."
            action={
              <Button variant="primary" onClick={handleRegenerate} disabled={regenerating} className="flex items-center gap-2">
                <span className="material-symbols-outlined text-sm" aria-hidden="true">auto_awesome</span>
                <span>Generate Visuals</span>
              </Button>
            }
          />
        </Card>
      ) : (
        /* Analytical Sections */
        <div className="space-y-6">
          {/* Dashboard Mode Switch: Curated (Default) vs All Generated */}
          {isCurated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant/30 bg-surface-container-low/60 p-2.5">
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-outline-variant/30 bg-surface p-0.5 text-xs font-semibold shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setViewMode('curated')}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1 transition-all ${
                      viewMode === 'curated'
                        ? 'bg-primary text-primary-content shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">auto_awesome</span>
                    <span>Curated View ({curatedVisuals.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('all')}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1 transition-all ${
                      viewMode === 'all'
                        ? 'bg-primary text-primary-content shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">dashboard_customize</span>
                    <span>All Visuals ({visuals.length})</span>
                  </button>
                </div>
                <span className="text-[11px] text-on-surface-variant hidden sm:inline">
                  {viewMode === 'curated'
                    ? `Showing ${curatedVisuals.length} curated high-impact visuals. Switch to 'All Visuals' to view every generated chart.`
                    : `Showing full catalog of ${visuals.length} generated visuals.`}
                </span>
              </div>
            </div>
          )}

          {/* Section Navigation Pills */}
          <div className="sticky top-16 z-30 flex items-center gap-1.5 overflow-x-auto rounded-lg border border-outline-variant/30 bg-surface/95 px-3 py-2 backdrop-blur-md shadow-xs">
            <button
              type="button"
              onClick={() => setActiveSection('all')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-all ${
                activeSection === 'all'
                  ? 'bg-primary text-primary-content shadow-xs'
                  : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
              }`}
            >
              All Sections ({displayedVisuals.length})
            </button>
            {activeSections.map((secKey) => {
              const cfg = sectionConfig[secKey];
              const count = secKey === 'exceptions'
                ? drilldownTotalCount
                : (groupedVisuals[secKey]?.length || 0);
              const isSelected = activeSection === secKey;
              return (
                <button
                  key={secKey}
                  type="button"
                  onClick={() => {
                    setActiveSection(secKey);
                    const el = document.getElementById(`section-${secKey}`);
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap transition-all ${
                    isSelected
                      ? 'bg-primary text-primary-content shadow-xs'
                      : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">{cfg.icon}</span>
                  <span>{cfg.label}</span>
                  <span className={`ml-1 rounded px-1.5 py-0.2 font-mono text-[10px] ${isSelected ? 'bg-white/20 text-primary-content' : 'bg-surface-container-high text-on-surface-variant'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Render Sections */}
          {activeSections.map((secKey) => {
            if (activeSection !== 'all' && activeSection !== secKey) return null;
            const cfg = sectionConfig[secKey];
            const secVisuals = groupedVisuals[secKey] || [];
            const isOverview = secKey === 'overview';

            return (
              <Section key={secKey} id={`section-${secKey}`} className="space-y-4 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/30 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 items-center justify-center rounded bg-primary/10 text-primary" aria-hidden="true">
                      <span className="material-symbols-outlined text-[17px]">{cfg.icon}</span>
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-on-surface tracking-tight">
                        {cfg.label}
                      </h2>
                      <p className="text-[11px] text-on-surface-variant">
                        {cfg.description}
                      </p>
                    </div>
                  </div>
                  <span className="rounded bg-surface-container px-2 py-0.5 font-mono text-[11px] text-on-surface-variant">
                    {secKey === 'exceptions'
                      ? `${drilldownTotalCount} affected meter${drilldownTotalCount === 1 ? '' : 's'}`
                      : `${secVisuals.length} visual${secVisuals.length === 1 ? '' : 's'}`}
                  </span>
                </div>

                {/* Section Operational Key Takeaway */}
                {metadata?.operationalSummary?.takeaways?.[secKey] && (
                  <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs text-on-surface flex items-start gap-2.5">
                    <span className="material-symbols-outlined text-[18px] text-primary shrink-0 mt-0.5" aria-hidden="true">insights</span>
                    <div>
                      <span className="font-bold text-primary mr-1">Key Operational Takeaway:</span>
                      <span className="text-on-surface-variant font-medium">{metadata.operationalSummary.takeaways[secKey]}</span>
                    </div>
                  </div>
                )}

                {/* Grid Layouts by Section */}
                {secKey === 'exceptions' ? (
                  <div className="space-y-4">
                    {/* Filter Chips & Search */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-surface-container-low p-3 rounded-lg border border-outline-variant/30">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setExceptionFilter('all')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            exceptionFilter === 'all'
                              ? 'bg-primary text-primary-content shadow-xs'
                              : 'bg-surface text-on-surface-variant hover:bg-surface-container hover:text-on-surface border border-outline-variant/20'
                          }`}
                        >
                          All Exceptions ({metadata.operationalSummary?.exceptionCount ?? metadata.operationalSummary?.exceptions?.length ?? 0})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExceptionFilter('sov_stuck')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            exceptionFilter === 'sov_stuck'
                              ? 'bg-rose-600 text-white shadow-xs'
                              : 'bg-surface text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/20 border border-rose-200 dark:border-rose-900/30'
                          }`}
                        >
                          SOV Stuck ({metadata.operationalSummary?.sovStuckCount || 0})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExceptionFilter('low_battery')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            exceptionFilter === 'low_battery'
                              ? 'bg-amber-600 text-amber-950 shadow-xs'
                              : 'bg-surface text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30'
                          }`}
                        >
                          Low Battery ({metadata.operationalSummary?.lowBatteryCount || 0})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExceptionFilter('low_balance')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            exceptionFilter === 'low_balance'
                              ? 'bg-primary text-primary-content shadow-xs'
                              : 'bg-surface text-on-surface-variant hover:bg-surface-container hover:text-on-surface border border-outline-variant/20'
                          }`}
                        >
                          Low Balance ({metadata.operationalSummary?.lowBalanceCount || 0})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExceptionFilter('e_balance')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            exceptionFilter === 'e_balance'
                              ? 'bg-primary text-primary-content shadow-xs'
                              : 'bg-surface text-on-surface-variant hover:bg-surface-container hover:text-on-surface border border-outline-variant/20'
                          }`}
                        >
                          E-Balance ({metadata.operationalSummary?.eBalanceCount || 0})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExceptionFilter('high_temp')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            exceptionFilter === 'high_temp'
                              ? 'bg-rose-600 text-white shadow-xs'
                              : 'bg-surface text-on-surface-variant hover:bg-surface-container hover:text-on-surface border border-outline-variant/20'
                          }`}
                        >
                          High Temp ({metadata.operationalSummary?.highTempCount || 0})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExceptionFilter('inactive')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                            exceptionFilter === 'inactive'
                              ? 'bg-primary text-primary-content shadow-xs'
                              : 'bg-surface text-on-surface-variant hover:bg-surface-container hover:text-on-surface border border-outline-variant/20'
                          }`}
                        >
                          Inactive ({metadata.operationalSummary?.inactiveLatestCount || 0})
                        </button>
                      </div>

                      <div className="relative w-full sm:w-60">
                        <span className="material-symbols-outlined absolute left-2.5 top-2 text-[16px] text-on-surface-variant" aria-hidden="true">search</span>
                        <input
                          type="text"
                          placeholder="Filter by Meter ID…"
                          value={exceptionSearch}
                          onChange={(e) => setExceptionSearch(e.target.value)}
                          className="w-full rounded-md border border-outline-variant/40 bg-surface pl-8 pr-3 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          aria-label="Filter by meter ID"
                        />
                      </div>
                    </div>

                    {/* Table */}
                    <div className="overflow-x-auto rounded-lg border border-outline-variant/30 bg-surface shadow-2xs">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-surface-container-low border-b border-outline-variant/30 font-semibold text-on-surface-variant">
                          <tr>
                            <th className="py-2.5 px-3">Meter ID</th>
                            <th className="py-2.5 px-3">Latest Rx</th>
                            <th className="py-2.5 px-3">SOV Status</th>
                            <th className="py-2.5 px-3">Battery</th>
                            <th className="py-2.5 px-3">RSSI (raw)</th>
                            <th className="py-2.5 px-3">Temp</th>
                            <th className="py-2.5 px-3">Account Balance</th>
                            <th className="py-2.5 px-3">E-Balance</th>
                            <th className="py-2.5 px-3">Flagged Issues</th>
                            <th className="py-2.5 px-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant/20 text-on-surface font-normal">
                          {filteredExceptions.map((row) => (
                            <tr key={row.meterId} className="hover:bg-surface-container-low/50 transition-colors">
                              <td className="py-2 px-3 font-mono font-bold text-primary">{row.meterId}</td>
                              <td className="py-2 px-3 font-mono text-[11px] text-on-surface-variant">{row.latestDateTime || '—'}</td>
                              <td className="py-2 px-3">
                                <span className={`inline-flex rounded px-2 py-0.5 text-[10px] font-semibold ${
                                  row.sovStatus === 'SOV Stuck' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                                  : row.sovStatus === 'SOV Open' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'bg-surface-container text-on-surface-variant'
                                }`}>
                                  {row.sovStatus || 'Unknown'}
                                </span>
                              </td>
                              <td className={`py-2 px-3 font-mono ${isBelowThreshold(row.batteryVoltage, 'LOW_BATTERY_V') ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}`}>
                                {row.batteryVoltage != null ? `${row.batteryVoltage.toFixed(2)} V` : '—'}
                              </td>
                              <td className={`py-2 px-3 font-mono ${isUnmeasuredSignal(row.rssi) ? 'text-amber-600 dark:text-amber-400' : ''}`}>
                                {formatRawRssi(row.rssi)}
                              </td>
                              <td className={`py-2 px-3 font-mono ${isAboveThreshold(row.temperature, 'HIGH_TEMP_C') ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}`}>
                                {row.temperature != null ? `${row.temperature}°C` : '—'}
                              </td>
                              <td className={`py-2 px-3 font-mono ${isBelowThreshold(row.accountBalance, 'LOW_ACCOUNT_BALANCE_INR') ? 'text-amber-600 font-semibold' : ''}`}>
                                {row.accountBalance != null ? `₹${row.accountBalance.toFixed(2)}` : '—'}
                              </td>
                              <td className={`py-2 px-3 font-mono ${isBelowThreshold(row.eBalance, 'E_BALANCE_ACTIVE_INR') ? 'text-amber-600 font-semibold' : ''}`}>
                                {row.eBalance != null ? `₹${row.eBalance.toFixed(2)}` : '—'}
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex flex-wrap gap-1">
                                  {(row.flags || []).map((f) => (
                                    <span key={f} className="rounded bg-surface-container px-1.5 py-0.5 text-[10px] text-on-surface-variant">
                                      {f}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right">
                                <Button variant="ghost" size="xs" onClick={() => setSelectedMeter(row)} className="text-[11px] py-0.5 px-2">
                                  Diagnose
                                </Button>
                              </td>
                            </tr>
                          ))}
                          {filteredExceptions.length === 0 && !drilldownLoading && (
                            <tr>
                              <td colSpan={10} className="py-6 text-center text-xs text-on-surface-variant">
                                No meters match the selected filter.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {drilldownError && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
                        {drilldownError}
                      </p>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-[11px] text-on-surface-variant">
                      <span>
                        {drilldownLoading
                          ? 'Loading meter investigation data…'
                          : `Showing ${filteredExceptions.length} of ${drilldownTotalCount} affected meter${drilldownTotalCount === 1 ? '' : 's'} (page ${drilldownPagination?.page ?? 1} of ${drilldownPagination?.totalPages ?? 1})`}
                      </span>
                      {drilldownPagination && drilldownPagination.totalPages > 1 && (
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="ghost"
                            size="xs"
                            disabled={drilldownLoading || drilldownPagination.page <= 1}
                            onClick={() => setDrilldownPage((page) => Math.max(1, page - 1))}
                            className="text-[11px] py-0.5 px-2"
                          >
                            Previous
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            disabled={drilldownLoading || !drilldownPagination.hasMore}
                            onClick={() => setDrilldownPage((page) => page + 1)}
                            className="text-[11px] py-0.5 px-2"
                          >
                            Next
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : isOverview ? (
                  /* Compact 3-4 column grid for KPIs */
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                    {secVisuals.map((visual) => (
                      <VisualizationCard
                        key={visual.id}
                        visual={visual}
                        result={results[visual.id]}
                        fields={currentSheetData?.fields || []}
                        loading={visualLoading[visual.id] ?? false}
                        readOnly={true}
                        onCustomize={() =>
                          navigate(`/analytics?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}&visualId=${visual.id}#visual-customizer`)
                        }
                      />
                    ))}
                  </div>
                ) : secKey === 'consumption' ? (
                  /* 2-column layout for consumption, wide time series */
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {secVisuals.map((visual) => {
                      const isTimeSeries = visual.type === 'line' || visual.type === 'area';
                      const isPrimary = visual.id === primaryVisualId;
                      return (
                        <div key={visual.id} className={isTimeSeries || isPrimary ? 'lg:col-span-2' : ''}>
                          <VisualizationCard
                            visual={visual}
                            result={results[visual.id]}
                            fields={currentSheetData?.fields || []}
                            loading={visualLoading[visual.id] ?? false}
                            readOnly={true}
                            onCustomize={() =>
                              navigate(`/analytics?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}&visualId=${visual.id}#visual-customizer`)
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : secKey === 'data_quality' ? (
                  /* Full-width table/sample records */
                  <div className="space-y-4">
                    {secVisuals.map((visual) => (
                      <VisualizationCard
                        key={visual.id}
                        visual={visual}
                        result={results[visual.id]}
                        fields={currentSheetData?.fields || []}
                        loading={visualLoading[visual.id] ?? false}
                        readOnly={true}
                        onCustomize={() =>
                          navigate(`/analytics?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}&visualId=${visual.id}#visual-customizer`)
                        }
                      />
                    ))}
                  </div>
                ) : (
                  /* Compact 2-column grid for Health, Events, Operations */
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {secVisuals.map((visual) => (
                      <VisualizationCard
                        key={visual.id}
                        visual={visual}
                        result={results[visual.id]}
                        fields={currentSheetData?.fields || []}
                        loading={visualLoading[visual.id] ?? false}
                        readOnly={true}
                        onCustomize={() =>
                          navigate(`/analytics?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}&visualId=${visual.id}#visual-customizer`)
                        }
                      />
                    ))}
                  </div>
                )}
              </Section>
            );
          })}
        </div>
      )}

      {/* Meter Diagnostic Modal */}
      {selectedMeter && (
        <Modal
          open={Boolean(selectedMeter)}
          title={`Meter Diagnostics — ${selectedMeter.meterId}`}
          onClose={() => setSelectedMeter(null)}
          footer={
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setSelectedMeter(null)}>
                Close
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] text-on-surface-variant font-medium">Latest Observed Telemetry</div>
                <div className="text-sm font-mono font-bold text-primary">{selectedMeter.latestDateTime || 'Unknown'}</div>
              </div>
              <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${
                selectedMeter.sovStatus === 'SOV Stuck' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                : selectedMeter.sovStatus === 'SOV Open' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-surface-container text-on-surface-variant'
              }`}>
                {selectedMeter.sovStatus || 'Unknown'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">Battery Voltage</span>
                <div className={`text-sm font-mono font-bold ${isBelowThreshold(selectedMeter.batteryVoltage, 'LOW_BATTERY_V') ? 'text-amber-600' : 'text-on-surface'}`}>
                  {selectedMeter.batteryVoltage != null ? `${selectedMeter.batteryVoltage.toFixed(2)} V` : '—'}
                </div>
              </div>

              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">Signal (RSSI raw)</span>
                <div className={`text-sm font-mono font-bold ${isUnmeasuredSignal(selectedMeter.rssi) ? 'text-amber-600' : 'text-on-surface'}`}>
                  {formatRawRssi(selectedMeter.rssi)}
                </div>
              </div>

              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">Internal Temp</span>
                <div className={`text-sm font-mono font-bold ${isAboveThreshold(selectedMeter.temperature, 'HIGH_TEMP_C') ? 'text-rose-600' : 'text-on-surface'}`}>
                  {selectedMeter.temperature != null ? `${selectedMeter.temperature}°C` : '—'}
                </div>
              </div>

              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">Gas Consumption</span>
                <div className="text-sm font-mono font-bold text-on-surface">
                  {selectedMeter.gasConsumption != null ? `${selectedMeter.gasConsumption.toFixed(3)} m³` : '—'}
                </div>
              </div>

              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">Account Balance</span>
                <div className={`text-sm font-mono font-bold ${isBelowThreshold(selectedMeter.accountBalance, 'LOW_ACCOUNT_BALANCE_INR') ? 'text-amber-600' : 'text-on-surface'}`}>
                  {selectedMeter.accountBalance != null ? `₹${selectedMeter.accountBalance.toFixed(2)}` : '—'}
                </div>
              </div>

              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">E-Balance</span>
                <div className={`text-sm font-mono font-bold ${isBelowThreshold(selectedMeter.eBalance, 'E_BALANCE_ACTIVE_INR') ? 'text-amber-600' : 'text-on-surface'}`}>
                  {selectedMeter.eBalance != null ? `₹${selectedMeter.eBalance.toFixed(2)}` : '—'}
                </div>
              </div>

              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">Tariff Category</span>
                <div className="text-xs font-semibold text-on-surface truncate">
                  {selectedMeter.tariff || 'Standard'}
                </div>
              </div>

              <div className="rounded border border-outline-variant/30 bg-surface-container-low p-2.5">
                <span className="text-[10px] text-on-surface-variant">Total Gas Recorded</span>
                <div className="text-sm font-mono font-bold text-on-surface">
                  {selectedMeter.totalConsumption != null ? `${selectedMeter.totalConsumption.toFixed(2)} m³` : '—'}
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-on-surface mb-1.5">Operational Flags & Health Summary</div>
              <div className="flex flex-wrap gap-1.5">
                {(selectedMeter.flags || []).map((flag) => (
                  <span key={flag} className="rounded-md border border-outline-variant/40 bg-surface-container px-2 py-1 text-xs font-medium text-on-surface">
                    {flag}
                  </span>
                ))}
                {(!selectedMeter.flags || selectedMeter.flags.length === 0) && (
                  <span className="text-xs text-on-surface-variant">No operational flags for this meter.</span>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}

      <MultiSourceReportWizard
        open={multiSourceWizardOpen}
        onClose={() => setMultiSourceWizardOpen(false)}
      />
    </div>
  );
}
