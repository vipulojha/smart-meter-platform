import { useMemo, useState } from 'react';
import Section from '../../components/ui/Section';
import Card, { CardBody, CardFooter, CardHeader } from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import DataTable from '../../components/ui/DataTable';
import { Link } from 'react-router-dom';
import Button from '../../components/ui/Button';
import FileDropzone from '../../components/upload/FileDropzone';
import FileCard from '../../components/upload/FileCard';
import UploadProgress from '../../components/upload/UploadProgress';
import ValidationAlert from '../../components/upload/ValidationAlert';
import UploadToolbar from '../../components/upload/UploadToolbar';
import UploadEmptyState from '../../components/upload/UploadEmptyState';
import PageHeader from '../../components/ui/PageHeader';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';

export default function UploadPageView({
  selectedFile,
  progress,
  status,
  message,
  historyRows,
  historyLoading,
  historyPagination,
  onHistoryPageChange,
  onBrowse,
  onClear,
  onFileSelect,
  onUpload,
  loading,
  lastUploaded,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [formatFilter, setFormatFilter] = useState('');
  const [sortOrder, setSortOrder] = useState('newest');

  const visibleRows = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return historyRows
      .filter((row) => !normalizedSearch || row.originalName.toLowerCase().includes(normalizedSearch) || row.id.toLowerCase().includes(normalizedSearch))
      .filter((row) => !formatFilter || row.fileType === formatFilter)
      .sort((left, right) => {
        if (sortOrder === 'oldest') return dateValue(left.uploadDate) - dateValue(right.uploadDate);
        if (sortOrder === 'name') return left.originalName.localeCompare(right.originalName);
        if (sortOrder === 'analyzed') return dateValue(right.lastAnalyzedAt) - dateValue(left.lastAnalyzedAt);
        return dateValue(right.uploadDate) - dateValue(left.uploadDate);
      });
  }, [formatFilter, historyRows, searchTerm, sortOrder]);

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Datasets"
        subtitle="Ingest, inspect, and maintain persistent smart meter telemetry analytical workspaces."
        actions={
          <Button as={Link} to="/upload/compare" variant="outline" size="sm">
            Compare datasets
          </Button>
        }
      />

      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)] items-start">
        {/* Left: Ingestion & History */}
        <div className="min-w-0 space-y-6">
          {/* Upload Card */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-base-content">Upload dataset</h3>
                  <p className="text-xs text-base-content/60">Choose a supported file for validation, parsing, and automated profiling.</p>
                </div>
                <Badge variant="info">CSV / XLSX</Badge>
              </div>
            </CardHeader>
            <CardBody className="space-y-4">
              <FileDropzone accept=".csv,.xlsx" onFileSelect={onFileSelect} disabled={loading} />
              <UploadToolbar
                onBrowse={onBrowse}
                onClear={onClear}
                onUpload={onUpload}
                disabled={loading}
                canUpload={Boolean(selectedFile)}
                loading={loading}
              />
              <FileCard file={selectedFile} onClear={onClear} />
              <ValidationAlert type={status === 'error' ? 'error' : 'info'} message={message} />
              {loading ? <UploadProgress progress={progress} message={message} /> : null}
              {status === 'success' && lastUploaded ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4" role="status">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold text-sm">
                    <span className="material-symbols-outlined text-[18px]">check_circle</span>
                    <span>Upload complete. Ready to analyze.</span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button as={Link} to={`/analytics/dashboard?dataset=${lastUploaded.id}&sheet=${lastUploaded.lastSheet || 'Default'}`} size="sm" variant="primary" className="font-semibold shadow-xs">
                      Generate Dashboard
                    </Button>
                    <Button as={Link} to={`/upload/${lastUploaded.id}/preview`} size="sm" variant="outline">
                      Preview data
                    </Button>
                    <Button as={Link} to={`/upload/${lastUploaded.id}/schema`} variant="outline" size="sm">
                      View schema
                    </Button>
                    <Button as={Link} to={`/upload/${lastUploaded.id}/profile`} variant="outline" size="sm">
                      Open profile
                    </Button>
                    <Button as={Link} to={analyticsLink(lastUploaded)} variant="outline" size="sm">
                      Go to analytics
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardBody>
            <CardFooter>
              <span className="text-xs text-base-content/50">
                Maximum size: 25 MB. Server-side validation inspects extension, content signature, and workbook structure.
              </span>
            </CardFooter>
          </Card>

          {/* Dataset Library Table */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-base-content">Dataset library</h3>
                  <p className="text-xs text-base-content/60">Persistent catalog of analytical workspaces available to your account.</p>
                </div>
                <Badge variant="neutral">
                  {historyPagination.total.toLocaleString()} cataloged
                </Badge>
              </div>
            </CardHeader>
            <CardBody className="space-y-4">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_150px_170px]">
                <Input
                  label="Search datasets"
                  type="search"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Name or dataset ID"
                />
                <Select
                  label="Format"
                  value={formatFilter}
                  onChange={(event) => setFormatFilter(event.target.value)}
                  placeholder=""
                >
                  <option value="">All formats</option>
                  <option value="CSV">CSV</option>
                  <option value="XLSX">XLSX</option>
                </Select>
                <Select
                  label="Sort"
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value)}
                  placeholder=""
                >
                  <option value="newest">Newest upload</option>
                  <option value="oldest">Oldest upload</option>
                  <option value="name">Dataset name</option>
                  <option value="analyzed">Recently analyzed</option>
                </Select>
              </div>

              {historyRows.length ? (
                <>
                  <DataTable
                    columns={[
                      {
                        key: 'name',
                        header: 'Dataset',
                        accessor: (row) => (
                          <div>
                            <p className="max-w-56 truncate font-medium text-xs sm:text-sm text-on-surface" title={row.originalName}>
                              {row.originalName}
                            </p>
                            <p className="font-mono text-[11px] text-outline">
                              v{row.version} · {row.id.slice(-8)}
                            </p>
                          </div>
                        ),
                      },
                      {
                        key: 'format',
                        header: 'Format',
                        accessor: (row) => <Badge variant="neutral">{row.fileType || '—'}</Badge>,
                      },
                      {
                        key: 'uploadedAt',
                        header: 'Uploaded',
                        accessor: (row) => <span className="font-mono text-xs text-on-surface-variant">{formatDateTime(row.uploadDate)}</span>,
                      },
                      {
                        key: 'structure',
                        header: 'Structure',
                        accessor: (row) => (
                          <div>
                            <p className="font-mono text-xs text-on-surface">{formatCount(row.rowCount)} rows · {formatCount(row.columnCount)} columns</p>
                            <p className="text-[11px] text-outline">
                              {row.sheetNames?.length ? `${row.sheetNames.length} sheet${row.sheetNames.length === 1 ? '' : 's'}` : 'Sheet data pending'}
                            </p>
                          </div>
                        ),
                      },
                      {
                        key: 'quality',
                        header: 'Quality',
                        accessor: (row) => (
                          <span className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400">
                            {row.qualityScore == null ? '—' : `${row.qualityScore}%`}
                          </span>
                        ),
                      },
                      {
                        key: 'status',
                        header: 'Status',
                        accessor: (row) => (
                          <div>
                            <p className="text-xs font-semibold text-on-surface">{row.parseStatus === 'NOT_PARSED' ? row.status : row.parseStatus}</p>
                            <p className="text-[11px] text-outline">
                              {row.savedWorkspaceCount ? `${row.savedWorkspaceCount} saved workspace${row.savedWorkspaceCount === 1 ? '' : 's'}` : 'No saved analysis'}
                            </p>
                          </div>
                        ),
                      },
                      {
                        key: 'analyzed',
                        header: 'Last analyzed',
                        accessor: (row) => <span className="font-mono text-xs text-on-surface-variant">{formatDateTime(row.lastAnalyzedAt)}</span>,
                      },
                      {
                        key: 'actions',
                        header: 'Actions',
                        accessor: (row) => (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              as={Link}
                              to={`/analytics/dashboard?dataset=${row.id}${row.lastSheet ? `&sheet=${encodeURIComponent(row.lastSheet)}` : ''}`}
                              variant="primary"
                              size="sm"
                              className="font-semibold shadow-xs"
                            >
                              {row.savedWorkspaceCount ? 'View Dashboard' : 'Generate Dashboard'}
                            </Button>
                            {row.capabilities?.open ? (
                              <Button as={Link} to={analyticsLink(row)} variant="outline" size="sm">
                                Open Dataset
                              </Button>
                            ) : null}
                            {row.capabilities?.preview ? (
                              <Button as={Link} to={`/upload/${row.id}/preview`} variant="ghost" size="sm">
                                Preview
                              </Button>
                            ) : null}
                            {row.capabilities?.schema ? (
                              <Button as={Link} to={`/upload/${row.id}/schema`} variant="ghost" size="sm">
                                Schema
                              </Button>
                            ) : null}
                            {row.capabilities?.profile ? (
                              <Button as={Link} to={`/upload/${row.id}/profile`} variant="ghost" size="sm">
                                Profile
                              </Button>
                            ) : null}
                            {row.capabilities?.reports ? (
                              <Button as={Link} to={`/reports?dataset=${row.id}`} variant="ghost" size="sm">
                                Reports
                              </Button>
                            ) : null}
                          </div>
                        ),
                      },
                    ]}
                    rows={visibleRows}
                    loading={historyLoading}
                    emptyTitle="No matching datasets"
                    emptyDescription="Adjust search, format, or sort controls."
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-base-content/60 pt-1">
                    <span>
                      {historyPagination.total.toLocaleString()} datasets · page {historyPagination.page} of {historyPagination.totalPages}
                    </span>
                    <div className="flex gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={historyLoading || historyPagination.page <= 1}
                        onClick={() => onHistoryPageChange(historyPagination.page - 1)}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={historyLoading || historyPagination.page >= historyPagination.totalPages}
                        onClick={() => onHistoryPageChange(historyPagination.page + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <UploadEmptyState onBrowse={onBrowse} loading={historyLoading} />
              )}
            </CardBody>
          </Card>
        </div>

        {/* Right: Telemetry Context & Technical Specs */}
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <h3 className="text-base font-semibold text-base-content">Current upload</h3>
              <p className="text-xs text-base-content/60">Live staging pipeline status.</p>
            </CardHeader>
            <CardBody className="space-y-3">
              <div className="rounded-lg border border-base-300 bg-base-200/40 p-3">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Selected file</span>
                <p className="mt-0.5 break-all font-mono text-xs font-medium text-base-content">
                  {selectedFile ? selectedFile.name : '—'}
                </p>
              </div>
              <div className="rounded-lg border border-base-300 bg-base-200/40 p-3">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Upload status</span>
                <p className="mt-0.5 font-medium text-xs capitalize text-base-content">{status}</p>
              </div>
              <div className="rounded-lg border border-base-300 bg-base-200/40 p-3">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Progress</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-primary">{Math.round(progress)}%</p>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h3 className="text-base font-semibold text-base-content">Technical specifications</h3>
              <p className="text-xs text-base-content/60">Ingestion requirements and verification rules.</p>
            </CardHeader>
            <CardBody className="space-y-2.5 font-mono text-[11px] text-base-content/70">
              <div className="flex justify-between border-b border-base-300/60 pb-1.5">
                <span className="text-base-content/50">Accepted formats:</span>
                <span className="font-semibold text-base-content">CSV, XLSX</span>
              </div>
              <div className="flex justify-between border-b border-base-300/60 pb-1.5">
                <span className="text-base-content/50">Maximum file size:</span>
                <span className="font-semibold text-base-content">25 MB</span>
              </div>
              <div className="flex justify-between border-b border-base-300/60 pb-1.5">
                <span className="text-base-content/50">Cadence:</span>
                <span>Diurnal (15-min)</span>
              </div>
              <div className="flex justify-between border-b border-base-300/60 pb-1.5">
                <span className="text-base-content/50">Sampling:</span>
                <span>Bounded (max 25 rows)</span>
              </div>
              <p className="text-xs text-base-content/50 pt-1 font-sans">
                Parsed datasets are stored in MongoDB with bounded metadata, preserving column schemas, IQR outliers, and sheet separation.
              </p>
            </CardBody>
          </Card>
        </div>
      </div>
    </Section>
  );
}

function analyticsLink(row) {
  const params = new window.URLSearchParams({ dataset: row.id });
  if (row.lastSheet) params.set('sheet', row.lastSheet);
  return `/analytics?${params.toString()}`;
}

function dateValue(value) {
  return value ? new Date(value).getTime() : 0;
}

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString() : '—';
}

function formatCount(value) {
  return value == null ? '—' : Number(value).toLocaleString();
}
