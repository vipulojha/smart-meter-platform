import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchDatasetSchema } from '../services/datasetService';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import DatasetWorkflow from '../components/datasets/DatasetWorkflow';

export default function DatasetSchemaPage() {
  const { uploadId } = useParams();
  const navigate = useNavigate();
  const [schema, setSchema] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadSchema() {
      try {
        const result = await fetchDatasetSchema(uploadId);
        if (active) {
          setSchema(result);
        }
      } catch (error) {
        if (active) {
          if (error?.response?.status === 403) {
            navigate('/unauthorized', { replace: true });
            return;
          }
          setErrorMessage(getApiErrorMessage(error, 'Unable to load dataset schema.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadSchema();

    return () => {
      active = false;
    };
  }, [navigate, uploadId]);

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Detected schema"
        subtitle={`Inferred column structure and type specifications for ${schema?.originalName || 'the selected dataset'}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button as={Link} to={`/analytics/dashboard?dataset=${uploadId}`} variant="primary" size="sm" className="flex items-center gap-1.5 font-semibold shadow-xs">
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">dashboard</span>
              <span>Generate Dashboard</span>
            </Button>
            <Button as={Link} to={`/upload/compare?leftUploadId=${uploadId}`} variant="outline" size="sm">
              Compare datasets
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
          title="Schema unavailable"
          description={errorMessage}
          actionLabel="Return to Upload"
          onAction={() => navigate('/upload')}
        />
      ) : (
        <>
          <DatasetWorkflow
            uploadId={uploadId}
            datasetName={schema.originalName}
            sheetName={schema.sheetName}
            sheetCount={schema.sheetNames?.length || 1}
            currentStep="schema"
          />

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardHeader>
                <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Source file</span>
                <h3 className="text-sm font-bold truncate text-on-surface mt-1" title={schema.originalName}>
                  {schema.originalName}
                </h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Columns</span>
                <h3 className="font-mono text-2xl font-bold text-on-surface mt-1 tabular-nums">{schema.columnCount ?? '—'}</h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Rows</span>
                <h3 className="font-mono text-2xl font-bold text-on-surface mt-1 tabular-nums">{schema.rowCount != null ? schema.rowCount.toLocaleString() : '—'}</h3>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-outline">Parser</span>
                  <Badge variant={schema.status === 'PARSED' ? 'success' : 'warning'}>
                    {schema.status}
                  </Badge>
                </div>
                <h3 className="font-mono text-sm font-bold text-on-surface mt-1">{schema.parserType}</h3>
              </CardHeader>
            </Card>
          </div>

          {/* Inferred Columns Table */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
              <div>
                <h3 className="text-sm font-bold text-on-surface">Inferred columns</h3>
                <p className="text-xs text-on-surface-variant">Strongly typed metadata detected across all rows during server ingestion.</p>
              </div>
              <Badge variant="info">
                {schema.columnCount} columns
              </Badge>
            </CardHeader>
            <CardBody className="p-4 pt-0">
              <DataTable
                columns={[
                  { key: 'position', header: '#', accessor: (row) => <span className="font-mono text-xs">{row.position}</span> },
                  { key: 'name', header: 'Column', accessor: (row) => <span className="font-medium text-xs sm:text-sm">{row.label}</span> },
                  {
                    key: 'type',
                    header: 'Type',
                    accessor: (row) => <Badge variant="neutral"><span className="font-mono text-[11px]">{row.inferredType}</span></Badge>,
                  },
                  {
                    key: 'nullable',
                    header: 'Nullable',
                    accessor: (row) => (
                      <span className={row.nullable ? 'text-amber-600 dark:text-amber-400 font-mono text-xs' : 'text-emerald-600 dark:text-emerald-400 font-mono text-xs'}>
                        {row.nullable ? 'Yes' : 'No'}
                      </span>
                    ),
                  },
                  { key: 'sourceHeader', header: 'Source header', accessor: (row) => <span className="font-mono text-xs text-base-content/70">{row.sourceHeader}</span> },
                  {
                    key: 'samples',
                    header: 'Sample',
                    accessor: (row) => (
                      <span className="font-mono text-xs text-base-content/60 truncate block max-w-xs" title={(row.sampleValues || []).join(', ')}>
                        {(row.sampleValues || []).map((value) => String(value)).join(', ') || '—'}
                      </span>
                    ),
                  },
                ]}
                rows={schema.columns}
                emptyTitle="No schema columns available"
                emptyDescription="The parser did not infer any columns."
              />
            </CardBody>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <h3 className="text-base font-semibold text-base-content">Schema Details</h3>
              </CardHeader>
              <CardBody className="space-y-2 font-mono text-xs text-base-content/70">
                <div className="flex justify-between border-b border-base-300/60 pb-1.5">
                  <span className="text-base-content/50">Dataset ID:</span>
                  <span>{schema.uploadId}</span>
                </div>
                <div className="flex justify-between border-b border-base-300/60 pb-1.5">
                  <span className="text-base-content/50">Uploaded at:</span>
                  <span>{schema.uploadedAt ? new Date(schema.uploadedAt).toLocaleString() : 'Unknown'}</span>
                </div>
                <div className="flex justify-between border-b border-base-300/60 pb-1.5">
                  <span className="text-base-content/50">Sheet name:</span>
                  <span>{schema.sheetName || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-base-content/50">Validation state:</span>
                  <span className={schema.validation?.isValid ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600'}>
                    {schema.validation?.isValid ? 'Valid' : 'Needs attention'}
                  </span>
                </div>
              </CardBody>
            </Card>

            {schema.errorMessage ? (
              <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning" role="alert">
                <span>{schema.errorMessage}</span>
              </div>
            ) : (
              <Card>
                <CardHeader>
                  <h3 className="text-base font-semibold text-base-content">Preview Access</h3>
                </CardHeader>
                <CardBody className="space-y-3 text-xs text-base-content/70">
                  <p>The schema page only exposes bounded metadata. Use preview when you need a short row sample.</p>
                  <div>
                    <Button as={Link} to={`/upload/${uploadId}/preview`} variant="outline" size="sm">
                      Open Preview
                    </Button>
                  </div>
                </CardBody>
              </Card>
            )}
          </div>
        </>
      )}
    </Section>
  );
}
