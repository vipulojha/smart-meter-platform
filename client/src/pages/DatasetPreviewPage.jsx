import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchDatasetPreview } from '../services/datasetService';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import DataTable from '../components/ui/DataTable';
import Badge from '../components/ui/Badge';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import DatasetWorkflow from '../components/datasets/DatasetWorkflow';
import DatasetLineage from '../components/datasets/DatasetLineage';
import DatasetSharing from '../components/datasets/DatasetSharing';

export default function DatasetPreviewPage() {
  const { uploadId } = useParams();
  const navigate = useNavigate();
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadPreview() {
      try {
        const result = await fetchDatasetPreview(uploadId);
        if (active) {
          setPreview(result);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'We couldn’t open this dataset. Try again.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadPreview();

    return () => {
      active = false;
    };
  }, [navigate, uploadId]);

  const previewColumns = (preview?.columns || []).map((column) => ({
    key: column.key,
    header: column.label,
    accessor: column.key,
  }));

  const validationIssues = preview?.validation?.issues || [];

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Dataset preview"
        subtitle={`A sample of rows from ${preview?.originalName || 'the selected dataset'}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button as={Link} to={`/analytics/dashboard?dataset=${uploadId}${preview?.sheetName ? `&sheet=${encodeURIComponent(preview.sheetName)}` : ''}`} variant="primary" size="sm" className="flex items-center gap-1.5 font-semibold shadow-xs">
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">dashboard</span>
              <span>Generate Dashboard</span>
            </Button>
            <Button as={Link} to={`/upload/${uploadId}/schema`} variant="outline" size="sm">
            View columns
            </Button>
            <Button as={Link} to={`/upload/compare?leftUploadId=${uploadId}`} variant="outline" size="sm">
              Compare
            </Button>
            <Button as={Link} to="/upload" variant="ghost" size="sm">
              Back to datasets
            </Button>
          </div>
        }
      />

      {loading ? (
        <DataTable loading />
      ) : errorMessage ? (
        <EmptyState
          title="Preview unavailable"
          description={errorMessage}
          actionLabel="Return to Upload"
          onAction={() => navigate('/upload')}
        />
      ) : preview ? (
        <>
          <DatasetWorkflow
            uploadId={uploadId}
            datasetName={preview.originalName}
            sheetName={preview.sheetName}
            sheetCount={preview.sheetNames?.length || 1}
            currentStep="preview"
          />

          {/* Metric Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardHeader>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Source file</span>
                <h3 className="text-base font-semibold truncate text-base-content" title={preview.originalName}>
                  {preview.originalName}
                </h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Total Rows</span>
                <h3 className="text-base font-semibold text-base-content">
                  {preview.rowCount == null ? '—' : Number(preview.rowCount).toLocaleString()}
                </h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Columns</span>
                <h3 className="text-base font-semibold text-base-content">
                  {preview.columnCount == null ? '—' : Number(preview.columnCount).toLocaleString()}
                </h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-base-content/50">Data checks</span>
                <div>
                  <Badge variant={validationIssues.length ? 'warning' : 'success'} className="badge-outline">
                    {validationIssues.length ? `${validationIssues.length} items to review` : 'No issues found'}
                  </Badge>
                </div>
              </CardHeader>
            </Card>
          </div>

          <DatasetLineage uploadId={uploadId} />

          <DatasetSharing uploadId={uploadId} />

          {validationIssues.length > 0 && (
            <Card>
              <CardHeader>
                <h3 className="text-sm font-semibold text-base-content">Items to review</h3>
              </CardHeader>
              <CardBody>
                <ul className="space-y-1 text-xs text-base-content/70">
                  {validationIssues.map((issue, index) => (
                    <li key={index} className="flex items-start gap-2">
                      <span className="badge badge-warning badge-xs mt-1">!</span>
                      <span>{issue.message || JSON.stringify(issue)}</span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
              <div>
                <h3 className="text-base font-semibold text-base-content">Sample rows</h3>
                <p className="text-xs text-base-content/60">A sample of the rows in your dataset.</p>
              </div>
              <Badge variant="info">
                {preview.sampling?.sampled
                  ? `Showing ${(preview.sampling.sampleSize ?? 0).toLocaleString()} of ${(preview.sampling.totalRows ?? 0).toLocaleString()} rows`
                  : `Showing all ${(preview.previewRows?.length ?? 0).toLocaleString()} rows`}
              </Badge>
            </CardHeader>
            <CardBody className="p-4 pt-0">
              <DataTable
                columns={previewColumns}
                rows={preview.previewRows}
                emptyTitle="No preview rows available"
                emptyDescription="No rows were available to show. Check that the file contains data."
              />
            </CardBody>
          </Card>
        </>
      ) : null}
    </Section>
  );
}
