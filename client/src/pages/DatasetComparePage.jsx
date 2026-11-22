import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getApiErrorMessage } from '../services/apiClient';
import { compareDatasetSchemas } from '../services/datasetService';
import { fetchUploads } from '../services/uploadService';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import Select from '../components/ui/Select';
import Badge from '../components/ui/Badge';

export default function DatasetComparePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [uploads, setUploads] = useState([]);
  const [leftUploadId, setLeftUploadId] = useState(searchParams.get('leftUploadId') || '');
  const [rightUploadId, setRightUploadId] = useState(searchParams.get('rightUploadId') || '');
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadUploads() {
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

  const uploadOptions = useMemo(() => uploads.map((upload) => ({ value: upload.id, label: upload.originalName })), [uploads]);

  const handleCompare = async () => {
    if (!leftUploadId || !rightUploadId) {
      setErrorMessage('Choose two datasets to compare.');
      return;
    }

    setComparing(true);
    setErrorMessage('');
    try {
      const result = await compareDatasetSchemas(leftUploadId, rightUploadId);
      setComparison(result);
      setSearchParams({ leftUploadId, rightUploadId });
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'We couldn’t compare these columns. Check your selections and try again.'));
    } finally {
      setComparing(false);
    }
  };

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Compare datasets"
        subtitle="See how two datasets differ. This comparison does not create a new dataset, and your original datasets stay unchanged."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button as={Link} to="/upload/combine" variant="primary" size="sm">
              Match related rows
            </Button>
            <Button as={Link} to="/upload" variant="ghost" size="sm">
              Back to datasets
            </Button>
          </div>
        }
      />

      {loading ? (
        <DataTable loading />
      ) : errorMessage && !comparison ? (
        <EmptyState title="Comparison unavailable" description={errorMessage} />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <h3 className="text-base font-semibold text-base-content">Compare structure</h3>
              <p className="text-sm text-base-content/70">See which columns are different. This only compares the datasets; it does not create a new one.</p>
            </CardHeader>
            <CardBody className="grid gap-4 lg:grid-cols-[1fr_1fr_auto] items-end p-4">
              <Select label="First dataset" value={leftUploadId} onChange={(event) => setLeftUploadId(event.target.value)}>
                {uploadOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <Select label="Second dataset" value={rightUploadId} onChange={(event) => setRightUploadId(event.target.value)}>
                {uploadOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <div>
                <Button onClick={handleCompare} loading={comparing} disabled={!leftUploadId || !rightUploadId} variant="primary" size="md">
                  Compare columns
                </Button>
              </div>
            </CardBody>
          </Card>

          {comparison ? (
            <>
              {/* Dataset Scope Cards */}
              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">First dataset</span>
                      <Badge variant="neutral">v{comparison.leftUpload.version || 1}</Badge>
                    </div>
                    <h3 className="text-base font-semibold truncate text-base-content">{comparison.leftUpload.originalName}</h3>
                  </CardHeader>
                  <CardBody className="space-y-1.5 font-mono text-xs text-base-content/70 p-4">
                    <div className="flex justify-between border-b border-base-300/50 pb-1">
                      <span className="text-base-content/50 font-sans">Columns:</span>
                      <span>{comparison.leftUpload.columnCount}</span>
                    </div>
                    <div className="flex justify-between border-b border-base-300/50 pb-1">
                      <span className="text-base-content/50 font-sans">Rows:</span>
                      <span>{comparison.leftUpload.rowCount?.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-base-content/50 font-sans">File format:</span>
                      <span>{comparison.leftUpload.parserType}</span>
                    </div>
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Second dataset</span>
                      <Badge variant="neutral">v{comparison.rightUpload.version || 1}</Badge>
                    </div>
                    <h3 className="text-base font-semibold truncate text-base-content">{comparison.rightUpload.originalName}</h3>
                  </CardHeader>
                  <CardBody className="space-y-1.5 font-mono text-xs text-base-content/70 p-4">
                    <div className="flex justify-between border-b border-base-300/50 pb-1">
                      <span className="text-base-content/50 font-sans">Columns:</span>
                      <span>{comparison.rightUpload.columnCount}</span>
                    </div>
                    <div className="flex justify-between border-b border-base-300/50 pb-1">
                      <span className="text-base-content/50 font-sans">Rows:</span>
                      <span>{comparison.rightUpload.rowCount?.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-base-content/50 font-sans">File format:</span>
                      <span>{comparison.rightUpload.parserType}</span>
                    </div>
                  </CardBody>
                </Card>
              </div>

              {/* Drift KPI Summary Strip */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 shadow-xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">Added</span>
                  <div className="font-mono mt-1 text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {comparison.summary.addedColumns}
                  </div>
                </div>
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 shadow-xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">Removed</span>
                  <div className="font-mono mt-1 text-2xl sm:text-3xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                    {comparison.summary.removedColumns}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 shadow-xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">Column type changes</span>
                  <div className="font-mono mt-1 text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                    {comparison.summary.datatypeChanges}
                  </div>
                </div>
                <div className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-4 shadow-xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-outline">Reordered</span>
                  <div className="font-mono mt-1 text-2xl sm:text-3xl font-bold text-on-surface tabular-nums">
                    {comparison.summary.reorderedColumns}
                  </div>
                </div>
              </div>

              {/* Detail Tables */}
              <div className="grid gap-6 xl:grid-cols-2">
                <Card>
                  <CardHeader>
                    <h3 className="text-sm font-bold text-on-surface">Added columns</h3>
                  </CardHeader>
                  <CardBody className="p-4 pt-0">
                    <DataTable
                      columns={[
                        { key: 'columnName', header: 'Column', accessor: 'columnName' },
                        { key: 'position', header: 'Position', accessor: (row) => <span className="font-mono">{row.position}</span> },
                        { key: 'dataType', header: 'Type', accessor: (row) => <Badge variant="neutral"><span className="font-mono text-xs">{row.dataType}</span></Badge> },
                      ]}
                      rows={comparison.addedColumns}
                      emptyTitle="No added columns"
                      emptyDescription="No extra columns were found between these datasets."
                    />
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader>
                    <h3 className="text-base font-semibold text-base-content">Removed columns</h3>
                  </CardHeader>
                  <CardBody className="p-4 pt-0">
                    <DataTable
                      columns={[
                        { key: 'columnName', header: 'Column', accessor: 'columnName' },
                        { key: 'position', header: 'Position', accessor: (row) => <span className="font-mono">{row.position}</span> },
                        { key: 'dataType', header: 'Type', accessor: (row) => <Badge variant="neutral"><span className="font-mono text-xs">{row.dataType}</span></Badge> },
                      ]}
                      rows={comparison.removedColumns}
                      emptyTitle="No removed columns"
                      emptyDescription="No columns were removed between these datasets."
                    />
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader>
                    <h3 className="text-base font-semibold text-base-content">Column type changes</h3>
                  </CardHeader>
                  <CardBody className="p-4 pt-0">
                    <DataTable
                      columns={[
                        { key: 'columnName', header: 'Column', accessor: 'columnName' },
                        { key: 'position', header: 'Position', accessor: (row) => <span className="font-mono">{row.position}</span> },
                        { key: 'fromType', header: 'From', accessor: (row) => <span className="font-mono text-rose-600 text-xs">{row.fromType}</span> },
                        { key: 'toType', header: 'To', accessor: (row) => <span className="font-mono text-emerald-600 text-xs">{row.toType}</span> },
                      ]}
                      rows={comparison.datatypeChanges}
                      emptyTitle="No datatype changes"
                      emptyDescription="The selected columns keep the same data types."
                    />
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader>
                    <h3 className="text-base font-semibold text-base-content">Reordered columns</h3>
                  </CardHeader>
                  <CardBody className="p-4 pt-0">
                    <DataTable
                      columns={[
                        { key: 'columnName', header: 'Column', accessor: 'columnName' },
                        { key: 'fromPosition', header: 'From', accessor: (row) => <span className="font-mono">{row.fromPosition}</span> },
                        { key: 'toPosition', header: 'To', accessor: (row) => <span className="font-mono">{row.toPosition}</span> },
                      ]}
                      rows={comparison.reorderedColumns}
                      emptyTitle="No reordered columns"
                      emptyDescription="The selected datasets keep the same column order."
                    />
                  </CardBody>
                </Card>
              </div>
            </>
          ) : (
            <EmptyState
              title="Select two datasets"
              description="Choose two datasets to see which columns were added, removed, or changed."
            />
          )}
          {errorMessage ? (
            <div className="rounded-xl border border-error/30 bg-error/10 p-4 text-xs text-error" role="alert">
              <span>{errorMessage}</span>
            </div>
          ) : null}
        </div>
      )}
    </Section>
  );
}
