import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchUploads } from '../services/uploadService';
import { fetchDatasetProfile } from '../services/datasetService';
import { fetchAnalyticsMetadata, fetchAnalyticsWorkspace, runAnalyticsQuery } from '../services/analyticsService';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import DataTable from '../components/ui/DataTable';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import Select from '../components/ui/Select';
import EmptyState from '../components/ui/EmptyState';
import StatCard from '../components/ui/StatCard';

const VisualizationCard = lazy(() => import('../components/analytics/VisualizationCard'));

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }
  return `${bytes} B`;
}

function formatNumber(value) {
  return value == null ? '—' : Number(value).toLocaleString();
}

function formatDate(value) {
  return new Date(value).toLocaleString();
}

function statusBadgeVariant(status) {
  if (status === 'UPLOADED') return 'success';
  if (status === 'FAILED') return 'error';
  return 'neutral';
}

function datasetStatusLabel(status) {
  if (status === 'UPLOADED') return 'Uploaded';
  if (status === 'FAILED') return 'Needs attention';
  return 'Ready';
}

function workspaceSheetQuery(sheetName) {
  return sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : '';
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [uploads, setUploads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [latestProfile, setLatestProfile] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [insightVisuals, setInsightVisuals] = useState([]);
  const [insightResults, setInsightResults] = useState({});
  const [insightFields, setInsightFields] = useState([]);
  const [insightsLoading, setInsightsLoading] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadUploads() {
      setLoading(true);
      setErrorMessage('');

      try {
        const rows = await fetchUploads();
        if (active) {
          setUploads(rows);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'We couldn’t load your datasets. Refresh the page and try again.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadUploads();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadLatestProfile() {
      if (!uploads.length) {
        setLatestProfile(null);
        return;
      }

      setProfileLoading(true);
      const latestUpload = uploads[0];

      try {
        const profile = await fetchDatasetProfile(latestUpload.id);
        if (active) {
          setLatestProfile(profile);
        }
      } catch {
        if (active) {
          setLatestProfile(null);
        }
      } finally {
        if (active) {
          setProfileLoading(false);
        }
      }
    }

    loadLatestProfile();

    return () => {
      active = false;
    };
  }, [uploads]);

  useEffect(() => {
    let active = true;
    if (!uploads.length) {
      setInsightVisuals([]);
      setInsightResults({});
      setInsightFields([]);
      return undefined;
    }
    setInsightsLoading(true);
    (async () => {
      try {
        const uploadId = uploads[0].id;
        const metadata = await fetchAnalyticsMetadata(uploadId);
        const workspace = await fetchAnalyticsWorkspace(uploadId);
        const selectedSheet = metadata?.sheets?.find((sheet) => sheet.sheetName === workspace.sheetName) ||
          metadata?.sheets?.find((sheet) => sheet.sheetName === metadata.defaultSheet);
        const selected = workspace.visuals.filter((visual) => visual.type !== 'table').slice(0, 3);
        const results = await Promise.all(
          selected.map(async (visual) => [visual.id, await runAnalyticsQuery(uploadId, visual)])
        );
        if (active) {
          setInsightVisuals(selected);
          setInsightResults(Object.fromEntries(results));
          setInsightFields(selectedSheet?.fields || []);
        }
      } catch {
        if (active) {
          setInsightVisuals([]);
          setInsightResults({});
          setInsightFields([]);
        }
      } finally {
        if (active) setInsightsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [uploads]);

  const filteredUploads = useMemo(() => {
    return uploads.filter((upload) => {
      const matchesSearch = upload.originalName.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesStatus = statusFilter ? upload.status === statusFilter : true;
      return matchesSearch && matchesStatus;
    });
  }, [uploads, searchTerm, statusFilter]);

  const summary = useMemo(() => {
    const totalUploads = uploads.length;
    const totalBytes = uploads.reduce((sum, upload) => sum + (upload.size || 0), 0);
    const failedUploads = uploads.filter((upload) => upload.status === 'FAILED').length;
    const lastUploadDate = uploads.length ? uploads[0].uploadDate : null;

    return {
      totalUploads,
      totalBytes,
      failedUploads,
      lastUploadDate,
      qualityScore: latestProfile?.profile?.dataset?.overallQualityScore ?? null,
      completeness: latestProfile?.profile?.dataset?.completenessPercentage ?? null,
    };
  }, [uploads, latestProfile]);

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Your datasets at a glance, with recent uploads and their dashboard status."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button as={Link} to="/analytics" variant="outline" size="sm">
              View analytics
            </Button>
            <Button as={Link} to="/upload" variant="primary" size="sm">
              Upload dataset
            </Button>
          </div>
        }
      />

      {/* KPI Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total datasets"
          value={loading ? '—' : summary.totalUploads}
          icon={<span className="material-symbols-outlined text-[20px]">database</span>}
        />
        <StatCard
          title="Data volume"
          value={loading ? '—' : formatBytes(summary.totalBytes)}
          icon={<span className="material-symbols-outlined text-[20px]">analytics</span>}
        />
        <StatCard
          title="Failed uploads"
          value={loading ? '—' : summary.failedUploads}
          icon={<span className="material-symbols-outlined text-[20px] text-rose-500">warning</span>}
        />
        <StatCard
          title="Latest upload"
          value={loading ? '—' : summary.lastUploadDate ? new Date(summary.lastUploadDate).toLocaleDateString() : '—'}
          icon={<span className="material-symbols-outlined text-[20px]">schedule</span>}
        />
      </div>

      {/* Visual Highlights */}
      {insightsLoading || insightVisuals.length ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-base-content">Latest dataset insights</h2>
              <p className="text-xs text-base-content/60">
                Verified analysis from {uploads[0]?.originalName || 'latest dataset'}.
              </p>
            </div>
            <Button
              as={Link}
              to={`/analytics?dataset=${uploads[0]?.id}${workspaceSheetQuery(uploads[0]?.lastSheet)}`}
              variant="outline"
              size="sm"
            >
              Explore analytics
            </Button>
          </div>
          {insightsLoading ? (
            <div className="grid gap-4 lg:grid-cols-3" aria-label="Loading dataset insights">
              {[0, 1, 2].map((item) => (
                <div key={item} className="h-72 animate-pulse rounded-xl bg-base-200/70 border border-base-300" />
              ))}
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="grid gap-4 lg:grid-cols-3">
                  {[0, 1, 2].map((item) => (
                    <div key={item} className="h-72 animate-pulse rounded-xl bg-base-200/70 border border-base-300" />
                  ))}
                </div>
              }
            >
              <div className="grid gap-4 lg:grid-cols-3">
                {insightVisuals.map((visual) => (
                  <VisualizationCard
                    key={visual.id}
                    visual={visual}
                    result={insightResults[visual.id]}
                    fields={insightFields}
                    readOnly
                  />
                ))}
              </div>
            </Suspense>
          )}
        </div>
      ) : null}

      {/* Recent Datasets & Latest Profile Grid */}
      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start">
        {/* Recent Uploads Table Card */}
        <Card className="min-w-0">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-on-surface">Recent uploads</h2>
              <p className="text-xs text-on-surface-variant">Your uploaded datasets, ready to review and analyze.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="dashboard-search">
                Search datasets
              </label>
              <input
                id="dashboard-search"
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search datasets"
                className="h-8 w-44 rounded-md border border-outline-variant/40 bg-surface-container-lowest px-2.5 text-xs text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
              />
              <select
                aria-label="Filter status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="h-8 rounded-md border border-outline-variant/40 bg-surface-container-lowest px-2 text-xs text-on-surface focus:border-primary focus:outline-none cursor-pointer"
              >
                <option value="">All statuses</option>
                <option value="UPLOADED">Uploaded</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>
          </CardHeader>
          <CardBody className="p-4">
            {loading ? (
              <DataTable loading />
            ) : filteredUploads.length ? (
              <DataTable
                columns={[
                  {
                    key: 'name',
                    header: 'File name',
                    accessor: (row) => (
                      <span className="font-medium truncate max-w-44 block text-on-surface" title={row.originalName}>
                        {row.originalName}
                      </span>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    accessor: (row) => <Badge variant={statusBadgeVariant(row.status)}>{datasetStatusLabel(row.status)}</Badge>,
                  },
                  {
                    key: 'version',
                    header: 'Version',
                    accessor: (row) => <span className="font-mono text-xs text-on-surface-variant">v{row.version}</span>,
                  },
                  {
                    key: 'uploadedAt',
                    header: 'Uploaded',
                    accessor: (row) => <span className="font-mono text-xs text-on-surface-variant">{formatDate(row.uploadDate)}</span>,
                  },
                  {
                    key: 'size',
                    header: 'Size',
                    accessor: (row) => <span className="font-mono text-xs text-on-surface-variant">{formatBytes(row.size)}</span>,
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    accessor: (row) => (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button as={Link} to={`/analytics/dashboard?dataset=${row.id}`} variant="primary" size="sm">
                          Generate Dashboard
                        </Button>
                        <Button as={Link} to={`/upload/${row.id}/preview`} variant="ghost" size="sm">
                          Preview
                        </Button>
                        <Button as={Link} to={`/upload/${row.id}/schema`} variant="ghost" size="sm">
                          Columns
                        </Button>
                        <Button as={Link} to={`/upload/${row.id}/profile`} variant="ghost" size="sm">
                          Data quality
                        </Button>
                      </div>
                    ),
                  },
                ]}
                rows={filteredUploads}
              />
            ) : (
              <EmptyState
                title={errorMessage ? 'Something went wrong' : uploads.length ? 'No matching datasets' : 'No datasets yet'}
                description={
                  errorMessage ||
                  (uploads.length ? 'Adjust search or status filters.' : 'Upload your first CSV or Excel file to begin.')
                }
                actionLabel="Upload dataset"
                onAction={() => navigate('/upload')}
              />
            )}
          </CardBody>
        </Card>

        {/* Latest Dataset Health Card */}
        <Card className="min-w-0">
          <CardHeader>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-on-surface">Latest dataset insight</h2>
              {latestProfile?.status ? (
                <Badge variant={latestProfile.status === 'PARSED' ? 'success' : 'warning'}>
                  {latestProfile.status}
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-on-surface-variant">A quick summary of the dataset and its data quality.</p>
          </CardHeader>
          <CardBody className="p-4 space-y-4">
            {profileLoading ? (
              <DataTable loading />
            ) : latestProfile ? (
              <div className="space-y-4">
                <div className="rounded-md border border-outline-variant/30 bg-surface-container-low p-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Filename</span>
                  <p className="font-medium text-xs sm:text-sm truncate text-on-surface mt-0.5">{latestProfile.originalName}</p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-md border border-outline-variant/30 bg-surface-container-lowest p-3 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Quality score</span>
                    <p className="font-mono mt-0.5 text-xl font-bold text-emerald-600 dark:text-emerald-400">
                      {latestProfile.profile?.dataset?.overallQualityScore != null
                        ? `${latestProfile.profile.dataset.overallQualityScore}%`
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-md border border-outline-variant/30 bg-surface-container-lowest p-3 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Completeness</span>
                    <p className="font-mono mt-0.5 text-xl font-bold text-on-surface">
                      {latestProfile.profile?.dataset?.completenessPercentage != null
                        ? `${latestProfile.profile.dataset.completenessPercentage}%`
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-md border border-outline-variant/30 bg-surface-container-lowest p-3 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Rows</span>
                    <p className="font-mono mt-0.5 text-xl font-bold text-on-surface">
                      {formatNumber(latestProfile.profile?.dataset?.totalRows)}
                    </p>
                  </div>
                  <div className="rounded-md border border-outline-variant/30 bg-surface-container-lowest p-3 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Columns</span>
                    <p className="font-mono mt-0.5 text-xl font-bold text-on-surface">
                      {formatNumber(latestProfile.profile?.dataset?.totalColumns)}
                    </p>
                  </div>
                  <div className="rounded-md border border-outline-variant/30 bg-surface-container-lowest p-3 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Missing values</span>
                    <p className="font-mono mt-0.5 text-xl font-bold text-on-surface">
                      {formatNumber(latestProfile.profile?.dataset?.missingValues)}
                    </p>
                  </div>
                  <div className="rounded-md border border-outline-variant/30 bg-surface-container-lowest p-3 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Duplicate rows</span>
                    <p className="font-mono mt-0.5 text-xl font-bold text-on-surface">
                      {formatNumber(latestProfile.profile?.dataset?.duplicateRows)}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-md border border-outline-variant/30 bg-surface-container-low p-3 font-mono text-[11px] text-on-surface-variant">
                  <div className="flex justify-between">
                    <span className="text-outline">File size:</span>
                    <span>{latestProfile.profile?.dataset?.fileSize != null ? formatBytes(latestProfile.profile.dataset.fileSize) : '—'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-outline">File format:</span>
                    <span>{latestProfile.parserType}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-outline">Uploaded:</span>
                    <span>{latestProfile.uploadedAt ? formatDate(latestProfile.uploadedAt) : '—'}</span>
                  </div>
                  <div className="flex justify-between">
                  <span className="text-outline">Unusual values:</span>
                    <span>{formatNumber((latestProfile.profile?.columns || []).reduce((sum, col) => sum + (col.profile?.outlierCount || 0), 0))}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <Button as={Link} to={`/upload/${latestProfile.uploadId}/profile`} variant="outline" size="sm">
                    View data quality
                  </Button>
                  <Button as={Link} to={`/upload/${latestProfile.uploadId}/schema`} variant="outline" size="sm">
                    View columns
                  </Button>
                </div>
              </div>
            ) : (
              <EmptyState
                title="No dataset insights"
                description="Upload a dataset and profile it to see insights here."
                actionLabel="Upload dataset"
                onAction={() => navigate('/upload')}
              />
            )}
          </CardBody>
        </Card>
      </div>
    </Section>
  );
}
