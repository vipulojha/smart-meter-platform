import Section from '../../components/ui/Section';
import Card, { CardBody, CardFooter, CardHeader } from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import DataTable from '../../components/ui/DataTable';
import FileDropzone from '../../components/upload/FileDropzone';
import FileCard from '../../components/upload/FileCard';
import UploadProgress from '../../components/upload/UploadProgress';
import ValidationAlert from '../../components/upload/ValidationAlert';
import UploadToolbar from '../../components/upload/UploadToolbar';
import UploadEmptyState from '../../components/upload/UploadEmptyState';

export default function UploadPageView({
  selectedFile,
  progress,
  status,
  message,
  historyRows,
  onBrowse,
  onClear,
  onFileSelect,
  onUpload,
  loading,
}) {
  return (
    <Section className="space-y-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold">Upload</h2>
        <p className="max-w-2xl text-sm text-base-content/60">
          Upload CSV or XLSX files to create dataset records. Parsing and analytics are not enabled yet.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold">Dataset Upload</h3>
                  <p className="text-sm text-base-content/60">Drag and drop or browse to select a file.</p>
                </div>
                <Badge variant="info" className="badge-outline">
                  CSV / XLSX
                </Badge>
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
              {loading ? <UploadProgress progress={progress} /> : null}
            </CardBody>
            <CardFooter>
              <div className="text-sm text-base-content/60">
                Supported file size: 25 MB max. Files are stored as dataset metadata only.
              </div>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <h3 className="text-lg font-semibold">Upload History</h3>
            </CardHeader>
            <CardBody>
              {historyRows.length ? (
                <DataTable
                  columns={[
                    { key: 'name', header: 'Filename', accessor: 'originalName' },
                    { key: 'status', header: 'Status', accessor: 'status' },
                    { key: 'version', header: 'Version', accessor: 'version' },
                  ]}
                  rows={historyRows}
                />
              ) : (
                <UploadEmptyState onBrowse={onBrowse} />
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <h3 className="text-lg font-semibold">Upload Status</h3>
            </CardHeader>
            <CardBody className="grid gap-3">
              <div className="rounded-2xl border border-base-300 p-4">
                <p className="text-sm text-base-content/60">Selected file</p>
                <p className="mt-1 font-medium">{selectedFile ? selectedFile.name : 'None'}</p>
              </div>
              <div className="rounded-2xl border border-base-300 p-4">
                <p className="text-sm text-base-content/60">Upload status</p>
                <p className="mt-1 font-medium capitalize">{status}</p>
              </div>
              <div className="rounded-2xl border border-base-300 p-4">
                <p className="text-sm text-base-content/60">Progress</p>
                <p className="mt-1 font-medium">{Math.round(progress)}%</p>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h3 className="text-lg font-semibold">Supported Files</h3>
            </CardHeader>
            <CardBody className="space-y-3 text-sm text-base-content/70">
              <p>Accepted extensions: `.csv`, `.xlsx`</p>
              <p>Maximum file size: 25 MB</p>
              <p>Storage: uploaded files are saved on the server, metadata is persisted in MongoDB.</p>
            </CardBody>
          </Card>
        </div>
      </div>
    </Section>
  );
}
