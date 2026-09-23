import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchDatasetProfile } from '../services/datasetService';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import DatasetWorkflow from '../components/datasets/DatasetWorkflow';

function show(value, suffix = '') {
  return value == null ? '—' : `${value}${suffix}`;
}

function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${bytes} B`;
}

export default function DatasetProfilePage() {
  const { uploadId } = useParams();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [freshnessKey, setFreshnessKey] = useState('');

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const result = await fetchDatasetProfile(uploadId);
        if (active) {
          setProfile(result);
          setFreshnessKey(result.profile?.dataset?.freshnessFields?.[0]?.fieldKey || '');
        }
      } catch (error) {
        if (active) {
          if (error?.response?.status === 403) {
            navigate('/unauthorized', { replace: true });
            return;
          }
          setErrorMessage(getApiErrorMessage(error, 'Unable to load dataset profile.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, [navigate, uploadId]);

  const freshnessFields = profile?.profile?.dataset?.freshnessFields || [];
  const freshness = freshnessFields.find((field) => field.fieldKey === freshnessKey) || freshnessFields[0];
  const comparison = profile?.previousUploadComparison;

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Data profile"
        subtitle={`Automated structure and quality summary for ${profile?.originalName || 'the selected dataset'}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button as={Link} to={`/analytics/dashboard?dataset=${uploadId}`} variant="primary" size="sm" className="flex items-center gap-1.5 font-semibold shadow-xs">
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">dashboard</span>
              <span>Generate Dashboard</span>
            </Button>
            <Button as={Link} to={`/upload/${uploadId}/preview`} variant="outline" size="sm">
              Open Preview
            </Button>
            <Button as={Link} to={`/upload/${uploadId}/schema`} variant="outline" size="sm">
              View Schema
            </Button>
            <Button as={Link} to="/upload" variant="ghost" size="sm">
              Back to Datasets
            </Button>
          </div>
        }
      />

      {loading ? (
        <DataTable loading />
      ) : errorMessage ? (
        <EmptyState
          title="Profile unavailable"
          description={errorMessage}
          actionLabel="Return to Upload"
          onAction={() => navigate('/upload')}
        />
      ) : (
        <>
          <DatasetWorkflow uploadId={uploadId} datasetName={profile.originalName} sheetName={profile.sheetName} sheetCount={profile.sheetNames?.length || 1} currentStep="profile" />
          
          {/* Quality Hero Banner */}
          <div className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-6 shadow-xs">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-outline">
                  <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">verified</span>
                  <span>Overall Quality Score</span>
                </div>
                <div className="flex items-baseline gap-3">
                  <p className="font-mono text-4xl font-bold tracking-tight text-on-surface">
                    {show(profile?.profile?.dataset?.overallQualityScore, '%')}
                  </p>
                  <Badge variant={profile?.validation?.isValid ? 'success' : 'warning'}>
                    {profile?.validation?.isValid ? 'Valid' : 'Needs attention'}
                  </Badge>
                </div>
                <p className="text-xs text-on-surface-variant">
                  Based on schema validation, missingness, duplicate checks, and outlier thresholds.
                </p>
              </div>

              <div className="w-full md:max-w-xs space-y-2">
                <div className="flex justify-between text-xs font-medium text-on-surface-variant">
                  <span>Data Completeness</span>
                  <span className="font-mono font-bold text-on-surface">{show(profile?.profile?.dataset?.completenessPercentage, '%')}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-container-low">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, profile?.profile?.dataset?.overallQualityScore ?? 0))}%` }}
                    role="progressbar"
                    aria-valuenow={profile?.profile?.dataset?.overallQualityScore ?? 0}
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-label="Overall quality score"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-outline">Rows</p>
                  <span className="material-symbols-outlined text-outline text-lg" aria-hidden="true">table_rows</span>
                </div>
                <h3 className="font-mono mt-1 text-2xl font-bold tracking-tight text-on-surface tabular-nums">{show(profile?.profile?.dataset?.totalRows)}</h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-outline">Columns</p>
                  <span className="material-symbols-outlined text-outline text-lg" aria-hidden="true">view_column</span>
                </div>
                <h3 className="font-mono mt-1 text-2xl font-bold tracking-tight text-on-surface tabular-nums">{show(profile?.profile?.dataset?.totalColumns)}</h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-outline">Quality Score</p>
                  <span className="material-symbols-outlined text-outline text-lg" aria-hidden="true">speed</span>
                </div>
                <h3 className="font-mono mt-1 text-2xl font-bold tracking-tight text-on-surface tabular-nums">{show(profile?.profile?.dataset?.overallQualityScore, '%')}</h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-outline">Completeness</p>
                  <span className="material-symbols-outlined text-outline text-lg" aria-hidden="true">check_circle</span>
                </div>
                <h3 className="font-mono mt-1 text-2xl font-bold tracking-tight text-on-surface tabular-nums">{show(profile?.profile?.dataset?.completenessPercentage, '%')}</h3>
              </CardHeader>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">analytics</span>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Dataset summary</h3>
                </div>
              </CardHeader>
              <CardBody className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Dataset ID: {profile?.uploadId}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Uploaded at: {profile?.uploadedAt ? new Date(profile.uploadedAt).toLocaleString() : '—'}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">File size: {formatBytes(profile?.profile?.dataset?.fileSize)}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Parse duration: {show(profile?.profile?.dataset?.parsingDurationMs, ' ms')}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Duplicate rows: {show(profile?.profile?.dataset?.duplicateRows)}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Empty rows: {show(profile?.profile?.dataset?.emptyRows)}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Missing values: {show(profile?.profile?.dataset?.missingValues)}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Inconsistent types: {show(profile?.profile?.dataset?.inconsistentTypes)}</p>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">verified_user</span>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Quality overview</h3>
                </div>
              </CardHeader>
              <CardBody className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Validity percentage: {show(profile?.profile?.dataset?.validityPercentage, '%')}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Overall quality score: {show(profile?.profile?.dataset?.overallQualityScore, '%')}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Validation state: {profile?.validation?.isValid ? 'Valid' : 'Needs attention'}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Detected issues: {show(profile?.validation?.issues?.length)}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Sheet name: {profile?.sheetName || '—'}</p>
                </div>
                <div className="rounded-md bg-surface-container-low p-3 border border-outline-variant/30">
                  <p className="text-on-surface font-medium">Parser: {profile?.parserType || '—'}</p>
                </div>
              </CardBody>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">update</span>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Data freshness</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-3 text-xs text-on-surface-variant">
                {freshness ? (
                  <>
                    {freshnessFields.length > 1 && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-on-surface">Detected date/time field</span>
                        <select
                          className="w-full rounded-md border border-outline-variant/40 bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
                          value={freshness.fieldKey}
                          onChange={(event) => setFreshnessKey(event.target.value)}
                        >
                          {freshnessFields.map((field) => (
                            <option key={field.fieldKey} value={field.fieldKey}>
                              {field.fieldLabel}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="space-y-1.5 rounded-md bg-surface-container-low p-3.5 border border-outline-variant/30 font-mono">
                      <p><span className="text-outline font-sans">Field:</span> {freshness.fieldLabel}</p>
                      <p><span className="text-outline font-sans">Earliest:</span> {new Date(freshness.earliestObservedAt).toLocaleString()}</p>
                      <p><span className="text-outline font-sans">Latest:</span> {new Date(freshness.latestObservedAt).toLocaleString()}</p>
                      <p><span className="text-outline font-sans">Relative freshness:</span> {freshness.ageDays >= 0 ? `${freshness.ageDays} day(s) ago` : `${Math.abs(freshness.ageDays)} day(s) in the future`}</p>
                    </div>
                  </>
                ) : (
                  <p className="text-outline">Unavailable — no date/time field was detected.</p>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">history</span>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Previous upload comparison</h3>
                </div>
              </CardHeader>
              <CardBody className="space-y-2 text-xs text-on-surface-variant">
                {comparison ? (
                  <div className="space-y-2">
                    {Object.entries(comparison.metrics).map(([key, metric]) => metric && (
                      <div key={key} className="flex items-center justify-between rounded-md bg-surface-container-low p-2.5 border border-outline-variant/30">
                        <span className="capitalize font-medium text-on-surface">{key.replace(/([A-Z])/g, ' $1')}</span>
                        <span className="font-mono">
                          {show(metric.previous)} → {show(metric.current)} ({metric.absolute >= 0 ? '+' : ''}{metric.absolute}{metric.percentage == null ? '' : `, ${metric.percentage >= 0 ? '+' : ''}${metric.percentage}%`})
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-outline">Unavailable — no unambiguous earlier version of this filename exists for its owner.</p>
                )}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">insights</span>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Column profiles</h3>
                </div>
                <Badge variant="info">
                  Bounded values
                </Badge>
              </div>
            </CardHeader>
            <CardBody>
              <DataTable
                columns={[
                  { key: 'column', header: 'Column', accessor: 'label' },
                  { key: 'type', header: 'Type / confidence', accessor: (row) => `${row.inferredType}${row.typeConfidence == null ? '' : ` — ${row.typeConfidence}%`}` },
                  { key: 'nullable', header: 'Nullable', accessor: (row) => (row.nullable ? 'Yes' : 'No') },
                  { key: 'nulls', header: 'Null %', accessor: (row) => show(row.profile?.nullPercentage, '%'), align: 'right' },
                  { key: 'unique', header: 'Unique', accessor: (row) => show(row.profile?.uniqueCount), align: 'right' },
                  { key: 'duplicates', header: 'Duplicates', accessor: (row) => show(row.profile?.duplicateCount), align: 'right' },
                  { key: 'min', header: 'Min', accessor: (row) => show(row.profile?.minValue), align: 'right' },
                  { key: 'max', header: 'Max', accessor: (row) => show(row.profile?.maxValue), align: 'right' },
                  { key: 'mean', header: 'Mean', accessor: (row) => (row.profile?.mean != null ? row.profile.mean.toFixed(2) : '—'), align: 'right' },
                  { key: 'median', header: 'Median', accessor: (row) => (row.profile?.median != null ? row.profile.median.toFixed(2) : '—'), align: 'right' },
                  ...['p10', 'p25', 'p50', 'p75', 'p90'].map((key) => ({ key, header: key.toUpperCase(), accessor: (row) => row.profile?.percentiles?.[key] == null ? '—' : Number(row.profile.percentiles[key]).toFixed(2), align: 'right' })),
                  { key: 'stddev', header: 'Std dev', accessor: (row) => (row.profile?.stddev != null ? row.profile.stddev.toFixed(2) : '—'), align: 'right' },
                  { key: 'outliers', header: 'Outlier count', accessor: (row) => show(row.profile?.outlierCount), align: 'right' },
                ]}
                rows={profile?.profile?.columns || []}
                emptyTitle="No column profiles available"
                emptyDescription="The parser did not produce column quality metadata."
              />
            </CardBody>
          </Card>
        </>
      )}
    </Section>
  );
}
