import { useEffect, useMemo, useState } from "react";
import { getApiErrorMessage } from "../services/apiClient";
import { useNavigate, useSearchParams } from "react-router-dom";
import { fetchUploads } from "../services/uploadService";
import {
  REPORT_TYPES,
  fetchReportData,
  downloadReport,
  fetchGeneratedReports,
  downloadGeneratedReport,
} from "../services/reportService";
import Section from "../components/ui/Section";
import Card, { CardBody, CardHeader } from "../components/ui/Card";
import PageHeader from "../components/ui/PageHeader";
import Select from "../components/ui/Select";
import Button from "../components/ui/Button";
import Badge from "../components/ui/Badge";
import DataTable from "../components/ui/DataTable";
import EmptyState from "../components/ui/EmptyState";
import ReportWizard from "../components/reports/ReportWizard";
import MultiSourceReportWizard from "../components/reports/MultiSourceReportWizard";

function formatDateTime(value) {
  if (!value) {
    return "—";
  }
  return new Date(value).toLocaleString();
}

function formatNumber(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

function formatBytes(bytes) {
  if (bytes == null) return "—";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }
  return `${bytes} B`;
}

function statusVariant(status) {  if (status === "PARSED" || status === "UPLOADED") {
    return "success";
  }
  if (status === "FAILED") {
    return "error";
  }
  return "warning";
}

function reportHistoryTypeLabel(reportType) {
  if (reportType === "reconciliation") return "Reconciliation";
  if (reportType === "multi-source") return "Multi-source";
  if (reportType === "schema-comparison") return "Column comparison";
  if (reportType === "profile") return "Dataset summary";
  if (reportType === "analytics") return "Dataset insights";
  return reportType ? String(reportType) : "Report";
}

export default function ReportsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [uploads, setUploads] = useState([]);
  const [loadingUploads, setLoadingUploads] = useState(true);
  const [selectedUploadId, setSelectedUploadId] = useState(searchParams.get("dataset") || "");
  const [rightUploadId, setRightUploadId] = useState("");
  const [reportTypeId, setReportTypeId] = useState("");
  const [includeVisuals, setIncludeVisuals] = useState(false);
  const [report, setReport] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState("");
  const [dashboardDownloadingFormat, setDashboardDownloadingFormat] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [reconciliationWizardOpen, setReconciliationWizardOpen] = useState(false);
  const [multiSourceWizardOpen, setMultiSourceWizardOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [historyDownloadingId, setHistoryDownloadingId] = useState("");

  useEffect(() => {
    let active = true;

    async function loadUploads() {
      setLoadingUploads(true);
      setErrorMessage("");

      try {
        const rows = await fetchUploads();
        if (active) {
          setUploads(rows);
          setSelectedUploadId((current) => (rows.some((upload) => upload.id === current) ? current : ""));
        }
      } catch (error) {
        if (active) {
          setErrorMessage(
            getApiErrorMessage(error, "We couldn’t load your datasets. Refresh the page and try again."),
          );
        }
      } finally {
        if (active) {
          setLoadingUploads(false);
        }
      }
    }

    loadUploads();

    return () => {
      active = false;
    };
  }, []);

  const loadHistory = async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const rows = await fetchGeneratedReports();
      setHistory(rows || []);
    } catch (error) {
      setHistoryError(
        getApiErrorMessage(error, "We couldn’t load your report history. Refresh the page and try again."),
      );
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const handleHistoryDownload = async (reportId) => {
    setHistoryDownloadingId(reportId);
    setErrorMessage("");
    setSuccessMessage("");
    try {
      const filename = await downloadGeneratedReport(reportId);
      setSuccessMessage(`Report downloaded as ${filename}.`);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "We couldn’t download this report. Try again."));
    } finally {
      setHistoryDownloadingId("");
    }
  };

  const reportTypeOptions = useMemo(
    () =>
      Object.values(REPORT_TYPES).map((reportType) => ({
        value: reportType.id,
        label: reportType.label,
      })),
    [],
  );

  const uploadOptions = useMemo(
    () =>
      uploads.map((upload) => ({
        value: upload.id,
        label: upload.originalName,
      })),
    [uploads],
  );

  const requiresSecondDataset =
    REPORT_TYPES[reportTypeId]?.requiresSecondDataset === true;

  const selectedReportType = REPORT_TYPES[reportTypeId];

  const canGenerate = Boolean(
    selectedUploadId &&
    reportTypeId &&
    (!requiresSecondDataset || rightUploadId),
  );

  const handleGenerate = async () => {
    if (!canGenerate) {
      setErrorMessage(
        "Select a dataset and a report type to generate a report.",
      );
      return;
    }

    setGenerating(true);
    setErrorMessage("");
    setSuccessMessage("");
    setReport(null);

    try {
      const result = await fetchReportData(reportTypeId, selectedUploadId, {
        rightUploadId: requiresSecondDataset ? rightUploadId : undefined,
        includeVisuals: reportTypeId === "dashboard" && includeVisuals,
      });
      setReport(result);
      setSuccessMessage("Report generated successfully.");
    } catch (error) {
      if (error?.response?.status === 403) {
        navigate('/unauthorized', { replace: true });
        return;
      }
      setReport(null);
      setErrorMessage(getErrorMessage(error));
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = async (format) => {
    if (!report || !selectedUploadId || !reportTypeId) {
      setErrorMessage("Generate a report before downloading.");
      return;
    }

    setDownloadingFormat(format);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const filename = await downloadReport(
        reportTypeId,
        selectedUploadId,
        format,
        {
          rightUploadId: requiresSecondDataset ? rightUploadId : undefined,
          includeVisuals: reportTypeId === "dashboard" && includeVisuals,
        },
      );
      setSuccessMessage(
        `${format.toUpperCase()} report downloaded as ${filename}.`,
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setDownloadingFormat("");
    }
  };

  const handleDashboardExport = async (format) => {
    if (!selectedUploadId) {
      setErrorMessage("Select a dataset before exporting its dashboard.");
      return;
    }

    setDashboardDownloadingFormat(format);
    setErrorMessage("");
    setSuccessMessage("");
    try {
      const filename = await downloadReport("analytics", selectedUploadId, format, { includeVisuals: true });
      setSuccessMessage(`${format.toUpperCase()} dashboard exported as ${filename}.`);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setDashboardDownloadingFormat("");
    }
  };

  function getErrorMessage(error) {
    if (error?.response?.status === 401) {
      return "Your session has expired. Sign in again to generate reports.";
    }
    if (error?.response?.status === 403) {
      return "You do not have access to this dataset.";
    }
    if (error?.response?.status === 404) {
      return "The selected dataset could not be found.";
    }
    if (error?.response?.status === 400) {
      return getApiErrorMessage(error, "Check the selected data and report options, then try again.");
    }
    return getApiErrorMessage(error, "We couldn’t complete the report. Try again.");
  }

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Reports & export"
        subtitle="Generate one report from available dataset insights, then export it as PDF, CSV, or XLSX."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => setMultiSourceWizardOpen(true)}
              aria-describedby="multi-dataset-report-description"
            >
              <span className="material-symbols-outlined text-[16px] mr-1" aria-hidden="true">library_books</span>
              Create Multi-Dataset Report
            </Button>
            <Button
              variant="outline"
              onClick={() => setReconciliationWizardOpen(true)}
            >
              <span className="material-symbols-outlined text-[16px] mr-1" aria-hidden="true">compare_arrows</span>
              Check installed vs. observed meters
            </Button>
          </div>
        }
      />

      <p id="multi-dataset-report-description" className="-mt-2 text-xs text-on-surface-variant">Upload or select multiple datasets to generate one consolidated analytical report.</p>

      {errorMessage && !generating ? (
        <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300" role="alert">
          <span className="material-symbols-outlined text-rose-600 text-lg">error</span>
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {successMessage ? (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300" role="status">
          <span className="material-symbols-outlined text-emerald-600 text-lg">check_circle</span>
          <span>{successMessage}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">dashboard</span>
            <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface">Export Dashboard</h2>
          </div>
          <p className="mt-0.5 text-xs text-on-surface-variant">
            Export saved charts and data. Choose a dataset summary, compare columns, or create a report from multiple data sources.
          </p>
        </CardHeader>
        <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 sm:max-w-md">
            <Select
              label="Dashboard dataset"
              placeholder="Select a dataset"
              value={selectedUploadId}
              onChange={(event) => setSelectedUploadId(event.target.value)}
              disabled={loadingUploads}
            >
              {uploadOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!selectedUploadId || Boolean(dashboardDownloadingFormat)} loading={dashboardDownloadingFormat === "pdf"} onClick={() => handleDashboardExport("pdf")}>Download PDF</Button>
            <Button variant="outline" disabled={!selectedUploadId || Boolean(dashboardDownloadingFormat)} loading={dashboardDownloadingFormat === "xlsx"} onClick={() => handleDashboardExport("xlsx")}>Export XLSX</Button>
            <Button variant="outline" disabled={!selectedUploadId || Boolean(dashboardDownloadingFormat)} loading={dashboardDownloadingFormat === "csv"} onClick={() => handleDashboardExport("csv")}>Export CSV</Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">tune</span>
            <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Reports for one dataset</h3>
          </div>
          <p className="mt-0.5 text-xs text-on-surface-variant">
            Choose a dataset and report type to begin.
          </p>
        </CardHeader>
        <CardBody className="space-y-4">
          {loadingUploads ? (
            <div
              className="grid gap-4 md:grid-cols-2"
              aria-label="Loading report options"
            >
              <div className="h-20 animate-pulse rounded-lg bg-surface-container-low border border-outline-variant/30" />
              <div className="h-20 animate-pulse rounded-lg bg-surface-container-low border border-outline-variant/30" />
            </div>
          ) : uploads.length === 0 ? (
            <EmptyState
              title="No datasets available"
              description="Upload a dataset first, then return here to generate reports."
              actionLabel="Go to Upload"
              onAction={() => navigate("/upload")}
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Select
                label="Dataset"
                placeholder="Select a dataset"
                value={selectedUploadId}
                onChange={(event) => {
                  setSelectedUploadId(event.target.value);
                  setReport(null);
                  setSuccessMessage("");
                  setErrorMessage("");
                }}
              >
                {uploadOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>

              <Select
                label="Report type"
                placeholder="Select a report type"
                value={reportTypeId}
                onChange={(event) => {
                  setReportTypeId(event.target.value);
                  setReport(null);
                  setSuccessMessage("");
                  setErrorMessage("");
                }}
              >
                {reportTypeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>

              {requiresSecondDataset ? (
                <Select
                  label="Compare against"
                  placeholder="Select the second dataset"
                  value={rightUploadId}
                  onChange={(event) => {
                    setRightUploadId(event.target.value);
                    setReport(null);
                    setSuccessMessage("");
                    setErrorMessage("");
                  }}
                >
                  {uploadOptions
                    .filter((option) => option.value !== selectedUploadId)
                    .map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                </Select>
              ) : null}

              {reportTypeId === "dashboard" ? (
                <label className="flex cursor-pointer items-center gap-3 rounded-md border border-outline-variant/30 bg-surface-container-low/50 p-4 lg:col-span-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-outline-variant/50 text-primary focus:ring-primary"
                    checked={includeVisuals}
                    onChange={(event) => {
                      setIncludeVisuals(event.target.checked);
                      setReport(null);
                    }}
                  />
                  <span>
                    <span className="block font-medium text-xs text-on-surface">Include current visuals</span>
                    <span className="block text-[11px] text-on-surface-variant">Use up to eight saved visuals from this dataset's current analytics workspace.</span>
                  </span>
                </label>
              ) : null}

              {selectedReportType ? (
                <div className="flex flex-col justify-end gap-1.5 rounded-md border border-outline-variant/30 bg-surface-container-low/50 p-4 lg:col-span-2">
                  <Badge variant="info" className="w-fit">
                    {selectedReportType.label}
                  </Badge>
                  <p className="text-xs text-on-surface">
                    {selectedReportType.description}
                  </p>
                  {requiresSecondDataset ? (
                    <p className="text-xs text-on-surface-variant">
                      This report shows how the columns in two selected datasets differ.
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-end lg:col-span-2 pt-2">
                <Button
                  onClick={handleGenerate}
                  loading={generating}
                  disabled={!canGenerate || generating}
                >
                  <span className="material-symbols-outlined text-[16px] mr-1" aria-hidden="true">analytics</span>
                  Generate report
                </Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {report ? (
        <ReportPreview report={report} />
      ) : (
        <Card>
          <CardBody>
            <EmptyState
              title="No report generated"
              description="Configure a dataset and report type above, then generate the report to preview it here."
            />
          </CardBody>
        </Card>
      )}

      {report ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">download</span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Download</h3>
            </div>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              Download the generated report in your preferred format.
            </p>
          </CardHeader>
          <CardBody className="flex flex-wrap gap-3">
            <Button
              variant="primary"
              loading={downloadingFormat === "pdf"}
              disabled={Boolean(downloadingFormat)}
              onClick={() => handleDownload("pdf")}
            >
              <span className="material-symbols-outlined text-[16px] mr-1" aria-hidden="true">picture_as_pdf</span>
              Download PDF
            </Button>
            <Button
              variant="outline"
              loading={downloadingFormat === "csv"}
              disabled={Boolean(downloadingFormat)}
              onClick={() => handleDownload("csv")}
            >
              <span className="material-symbols-outlined text-[16px] mr-1" aria-hidden="true">table_chart</span>
              Download CSV
            </Button>
            <Button
              variant="outline"
              loading={downloadingFormat === "xlsx"}
              disabled={Boolean(downloadingFormat)}
              onClick={() => handleDownload("xlsx")}
            >
              <span className="material-symbols-outlined text-[16px] mr-1" aria-hidden="true">grid_on</span>
              Download XLSX
            </Button>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">history</span>
            <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface">Generated Reports</h3>
          </div>
          <p className="mt-0.5 text-xs text-on-surface-variant">
            Reports you have downloaded. Each entry keeps the file created at that time so you can download it again.
          </p>
        </CardHeader>
        <CardBody>
          {historyLoading ? (
            <div className="space-y-2" aria-label="Loading generated reports">
              <div className="h-14 animate-pulse rounded-lg bg-surface-container-low border border-outline-variant/30" />
              <div className="h-14 animate-pulse rounded-lg bg-surface-container-low border border-outline-variant/30" />
            </div>
          ) : historyError ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-800" role="alert">
              <p>{historyError}</p>
              <Button variant="outline" size="sm" className="mt-2" onClick={loadHistory}>
                Retry
              </Button>
            </div>
          ) : history.length === 0 ? (
            <EmptyState
              title="No generated reports yet"
              description="Create a report above and download it as PDF, XLSX, or CSV. It will appear here so you can download it again."
            />
          ) : (
            <ul className="divide-y divide-outline-variant/20">
              {history.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-on-surface">{entry.title}</span>
                      <Badge variant="info">{String(entry.format || "").toUpperCase()}</Badge>
                      <Badge variant={entry.status === "ready" ? "success" : "error"}>
                        {entry.status === "ready" ? "Ready" : "Failed"}
                      </Badge>
                      <span className="text-[11px] text-on-surface-variant">{reportHistoryTypeLabel(entry.reportType)}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-on-surface-variant">
                      {formatDateTime(entry.generatedAt || entry.createdAt)}
                      {entry.sources?.length
                        ? ` · ${entry.sources.map((source) => source.label).join(", ")}`
                        : ""}
                      {entry.telemetryPeriod?.from || entry.telemetryPeriod?.to
                        ? ` · period ${entry.telemetryPeriod.from || "…"} → ${entry.telemetryPeriod.to || "…"}`
                        : ""}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Download ${entry.title} (${String(entry.format || "").toUpperCase()})`}
                    disabled={entry.status !== "ready" || Boolean(historyDownloadingId)}
                    loading={historyDownloadingId === entry.id}
                    onClick={() => handleHistoryDownload(entry.id)}
                  >
                    <span className="material-symbols-outlined text-[16px] mr-1" aria-hidden="true">download</span>
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <ReportWizard
        open={reconciliationWizardOpen}
        onClose={() => setReconciliationWizardOpen(false)}
        onHistoryUpdated={loadHistory}
      />
      <MultiSourceReportWizard
        open={multiSourceWizardOpen}
        onClose={() => setMultiSourceWizardOpen(false)}
        onHistoryUpdated={loadHistory}
      />
    </Section>
  );
}

function ReportPreview({ report }) {
  const reportType = report?.header?.reportType;
  const title = report?.header?.reportTitle || "Report";
  const generatedAt = report?.header?.generatedAt;
  const dataset = report?.report?.dataset;

  return (
    <Card className="shadow-sm border-outline-variant/30 bg-surface-container-lowest">
      <CardHeader className="border-b border-outline-variant/20 bg-surface-container-low/40 px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl" aria-hidden="true">description</span>
              <h3 className="text-base font-bold tracking-tight text-on-surface">{title}</h3>
            </div>
            <p className="text-xs text-on-surface-variant font-mono">
              Generated {formatDateTime(generatedAt)}
            </p>
          </div>
          <Badge variant="success">
            Ready
          </Badge>
        </div>
      </CardHeader>
      <CardBody className="space-y-6 p-6">
        <ReportContext report={report.report} />
        {reportType === "profile" ? (
          <ProfileReportPreview report={report.report} dataset={dataset} />
        ) : reportType === "quality" ? (
          <QualityReportPreview report={report.report} dataset={dataset} />
        ) : reportType === "schema-comparison" ? (
          <SchemaComparisonReportPreview report={report.report} />
        ) : reportType === "dashboard" ? (
          <DashboardReportPreview report={report.report} />
        ) : reportType === "analytics" ? (
          <AnalyticsReportPreview report={report.report} />
        ) : null}
      </CardBody>
    </Card>
  );
}

function SummaryGrid({ items }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">{item.label}</p>
          <p className="metric mt-1 text-xl font-bold tracking-tight text-on-surface font-mono">{item.value}</p>
        </div>
      ))}
    </div>
  );
}

function DatasetSummary({ dataset }) {
  if (!dataset) {
    return null;
  }

  return (
    <div className="space-y-2 rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4 text-xs font-mono text-on-surface">
      <div className="flex items-center justify-between font-sans pb-1 border-b border-outline-variant/20">
        <span className="font-semibold text-on-surface">Dataset</span>
        <Badge variant={statusVariant(dataset.status)}>
          {dataset.status === "PARSED" ? "Ready" : dataset.status === "UPLOADED" ? "Uploaded" : dataset.status === "FAILED" ? "Needs attention" : "Status unavailable"}
        </Badge>
      </div>
      <p><span className="text-on-surface-variant font-sans">File:</span> {dataset.originalName}</p>
      <p>
        <span className="text-on-surface-variant font-sans">File format:</span> {dataset.parserType}
      </p>
      <p><span className="text-on-surface-variant font-sans">Uploaded:</span> {formatDateTime(dataset.uploadedAt)}</p>
      <p><span className="text-on-surface-variant font-sans">Ready:</span> {formatDateTime(dataset.parsedAt)}</p>
    </div>
  );
}

function ReportContext({ report }) {
  if (!report?.narrative && !report?.methodology?.length) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {report.narrative ? (
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <div className="flex items-center gap-2 mb-2">
            <span className="material-symbols-outlined text-primary text-base" aria-hidden="true">subject</span>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-on-surface">Summary</h4>
          </div>
          <p className="text-xs leading-relaxed text-on-surface-variant">{report.narrative}</p>
        </div>
      ) : null}
      {report.methodology?.length ? (
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <div className="flex items-center gap-2 mb-2">
            <span className="material-symbols-outlined text-primary text-base" aria-hidden="true">fact_check</span>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-on-surface">Methodology</h4>
          </div>
          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-on-surface-variant">
            {report.methodology.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {report.qualityExplanation ? (
            <p className="mt-2.5 text-[11px] text-on-surface-variant font-mono">{report.qualityExplanation}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ProfileReportPreview({ report, dataset }) {
  const summary = report.summary;

  return (
    <div className="space-y-6">
      <DatasetSummary dataset={dataset} />
      <div className="space-y-3">
        <h4 className="font-semibold">Dataset Summary</h4>
        <SummaryGrid
          items={[
            { label: "Rows", value: formatNumber(summary.totalRows) },
            { label: "Columns", value: formatNumber(summary.totalColumns) },
            { label: "File size", value: summary.fileSizeLabel },
            {
              label: "Parse duration",
              value: `${formatNumber(summary.parsingDurationMs)} ms`,
            },
          ]}
        />
      </div>
      <div className="space-y-3">
        <h4 className="font-semibold">Column statistics</h4>
        <SummaryGrid
          items={[
            {
              label: "Quality score",
              value: `${summary.overallQualityScore}%`,
            },
            {
              label: "Completeness",
              value: `${summary.completenessPercentage}%`,
            },
            { label: "Checks passed", value: `${summary.validityPercentage}%` },
            {
              label: "Missing values",
              value: formatNumber(summary.missingValues),
            },
            {
              label: "Duplicate rows",
              value: formatNumber(summary.duplicateRows),
            },
            { label: "Empty rows", value: formatNumber(summary.emptyRows) },
            {
              label: "Rows with different kinds of values",
              value: formatNumber(summary.inconsistentTypes),
            },
            { label: "Column count", value: formatNumber(report.columnCount) },
          ]}
        />
      </div>
      <div className="space-y-3">
        <h4 className="font-semibold">Column / Type Information</h4>
        <DataTable
          columns={[
            { key: "label", header: "Column", accessor: "label" },
            { key: "inferredType", header: "Type", accessor: "inferredType" },
            {
              key: "nullable",
              header: "Can have missing values",
              accessor: (row) => (row.nullable ? "Yes" : "No"),
            },
            {
              key: "completenessScore",
              header: "Completeness",
              accessor: (row) => `${row.completenessScore}%`,
            },
          ]}
          rows={report.columns}
          emptyTitle="No column data"
          emptyDescription="No inferred columns are available for this dataset."
        />
      </div>
    </div>
  );
}

function QualityReportPreview({ report, dataset }) {
  const quality = report.quality;

  return (
    <div className="space-y-6">
      <DatasetSummary dataset={dataset} />
      <div className="space-y-3">
        <h4 className="font-semibold">Quality Overview</h4>
        <SummaryGrid
          items={[
            {
              label: "Quality score",
              value: `${quality.overallQualityScore}%`,
            },
            {
              label: "Completeness",
              value: `${quality.completenessPercentage}%`,
            },
            { label: "Checks passed", value: `${quality.validityPercentage}%` },
            {
              label: "Missing values",
              value: formatNumber(quality.missingValues),
            },
            {
              label: "Duplicate rows",
              value: formatNumber(quality.duplicateRows),
            },
            { label: "Empty rows", value: formatNumber(quality.emptyRows) },
            {
              label: "Inconsistent types",
              value: formatNumber(quality.inconsistentTypes),
            },
            {
              label: "Issues to review",
              value: formatNumber(report.issueCount),
            },
          ]}
        />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-3">
          <h4 className="font-semibold">Missing values by column</h4>
          <DataTable
            columns={[
              { key: "columnName", header: "Column", accessor: "columnName" },
              {
                key: "nullCount",
                header: "Missing",
                accessor: (row) => formatNumber(row.nullCount),
              },
              {
                key: "nullPercentage",
                header: "Missing %",
                accessor: (row) => `${row.nullPercentage}%`,
              },
            ]}
            rows={report.missingByColumn}
            emptyTitle="No missing values"
            emptyDescription="No columns contain missing values."
          />
        </div>
        <div className="space-y-3">
          <h4 className="font-semibold">Repeated values by column</h4>
          <DataTable
            columns={[
              { key: "columnName", header: "Column", accessor: "columnName" },
              {
                key: "duplicateCount",
                header: "Duplicates",
                accessor: (row) => formatNumber(row.duplicateCount),
              },
              {
                key: "uniqueCount",
                header: "Unique",
                accessor: (row) => formatNumber(row.uniqueCount),
              },
            ]}
            rows={report.duplicatesByColumn}
            emptyTitle="No duplicates"
            emptyDescription="No columns contain duplicate values."
          />
        </div>
      </div>
    </div>
  );
}

function SchemaComparisonReportPreview({ report }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">Left dataset</p>
          <p className="mt-1 font-semibold text-sm text-on-surface">{report.leftUpload.originalName}</p>
          <p className="mt-1 text-xs text-on-surface-variant font-mono">
            {formatNumber(report.leftUpload.rowCount)} rows ·{" "}
            {formatNumber(report.leftUpload.columnCount)} columns
          </p>
        </div>
        <div className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">Right dataset</p>
          <p className="mt-1 font-semibold text-sm text-on-surface">{report.rightUpload.originalName}</p>
          <p className="mt-1 text-xs text-on-surface-variant font-mono">
            {formatNumber(report.rightUpload.rowCount)} rows ·{" "}
            {formatNumber(report.rightUpload.columnCount)} columns
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="font-semibold text-on-surface">Column changes</h4>
        <SummaryGrid
          items={[
            {
              label: "Added",
              value: formatNumber(report.summary.addedColumns),
            },
            {
              label: "Removed",
              value: formatNumber(report.summary.removedColumns),
            },
            {
              label: "Type changes",
              value: formatNumber(report.summary.datatypeChanges),
            },
            {
              label: "Reordered",
              value: formatNumber(report.summary.reorderedColumns),
            },
          ]}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-3">
          <h4 className="font-semibold text-on-surface">Added Columns</h4>
          <DataTable
            columns={[
              { key: "columnName", header: "Column", accessor: "columnName" },
              { key: "position", header: "Position", accessor: "position" },
              { key: "dataType", header: "Type", accessor: "dataType" },
            ]}
            rows={report.addedColumns}
            emptyTitle="No added columns"
            emptyDescription="Neither dataset has additional columns."
          />
        </div>
        <div className="space-y-3">
          <h4 className="font-semibold text-on-surface">Removed Columns</h4>
          <DataTable
            columns={[
              { key: "columnName", header: "Column", accessor: "columnName" },
              { key: "position", header: "Position", accessor: "position" },
              { key: "dataType", header: "Type", accessor: "dataType" },
            ]}
            rows={report.removedColumns}
            emptyTitle="No removed columns"
            emptyDescription="Neither dataset is missing columns from the other."
          />
        </div>
        <div className="space-y-3">
          <h4 className="font-semibold text-on-surface">Datatype Changes</h4>
          <DataTable
            columns={[
              { key: "columnName", header: "Column", accessor: "columnName" },
              { key: "fromType", header: "From", accessor: "fromType" },
              { key: "toType", header: "To", accessor: "toType" },
            ]}
            rows={report.datatypeChanges}
            emptyTitle="No datatype changes"
            emptyDescription="The selected columns have the same value types."
          />
        </div>
        <div className="space-y-3">
          <h4 className="font-semibold text-on-surface">Reordered Columns</h4>
          <DataTable
            columns={[
              { key: "columnName", header: "Column", accessor: "columnName" },
              { key: "fromPosition", header: "From", accessor: "fromPosition" },
              { key: "toPosition", header: "To", accessor: "toPosition" },
            ]}
            rows={report.reorderedColumns}
            emptyTitle="No reordered columns"
            emptyDescription="The selected datasets use the same column order."
          />
        </div>
      </div>
    </div>
  );
}

function DashboardReportPreview({ report }) {
  const kpis = report.kpis;

  return (
    <div className="space-y-6">
      <DatasetSummary dataset={report.dataset} />
      <div className="space-y-3">
        <h4 className="font-semibold text-on-surface">Dashboard summary</h4>
        <SummaryGrid
          items={[
            {
              label: "Total datasets",
              value: formatNumber(kpis.totalDatasets),
            },
            {
              label: "Parsed datasets",
              value: formatNumber(kpis.parsedDatasets),
            },
            {
              label: "Failed uploads",
              value: formatNumber(kpis.failedUploads),
            },
            { label: "Total rows", value: formatNumber(kpis.totalRows) },
            { label: "Total columns", value: formatNumber(kpis.totalColumns) },
            { label: "Total volume", value: kpis.totalVolumeLabel },
            { label: "Average quality", value: kpis.averageQualityScore == null ? "-" : `${kpis.averageQualityScore}%` },
            {
              label: "Average completeness",
              value: kpis.averageCompleteness == null ? "-" : `${kpis.averageCompleteness}%`,
            },
          ]}
        />
      </div>
      <div className="space-y-3">
        <h4 className="font-semibold text-on-surface">Recent dataset summary</h4>
        <DataTable
          columns={[
            {
              key: "originalName",
              header: "Dataset",
              accessor: "originalName",
            },
            {
              key: "rowCount",
              header: "Rows",
              accessor: (row) => formatNumber(row.rowCount),
            },
            {
              key: "columnCount",
              header: "Columns",
              accessor: (row) => formatNumber(row.columnCount),
            },
            {
              key: "status",
              header: "Status",
              accessor: (row) =>
                row.statusReason ? `${row.status} - ${row.statusReason}` : row.status,
            },
            {
              key: "overallQualityScore",
              header: "Quality",
              accessor: (row) =>
                row.overallQualityScore == null ? "-" : `${row.overallQualityScore}%`,
            },
          ]}
          rows={report.recentDatasets}
          emptyTitle="No dataset summaries"
          emptyDescription="Upload a dataset to see its summary here."
        />
      </div>
      <VisualSummaries visuals={report.visuals || []} sheetName={report.sheetName} workspaceModifiedAt={report.workspaceModifiedAt} />
    </div>
  );
}

function VisualSummaries({ visuals, sheetName, workspaceModifiedAt }) {
  if (!visuals.length) return <div className="rounded-xl border border-dashed border-outline-variant/30 p-4 text-xs text-on-surface-variant">Current visuals were not included.</div>;
  return (
    <div className="space-y-4">
      <div>
        <h4 className="text-sm font-semibold uppercase tracking-wider text-on-surface">Current visual summaries</h4>
        <p className="text-xs text-on-surface-variant font-mono">Sheet: {sheetName} · Workspace saved {formatDateTime(workspaceModifiedAt)}</p>
      </div>
      {visuals.map(({ definition, result }) => (
        <div key={definition.id} className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
          <h5 className="font-semibold text-sm text-on-surface">{definition.title}</h5>
          <p className="mb-3 text-xs text-on-surface-variant font-mono">{definition.type} · {definition.aggregation} · X: {definition.xField || "—"} · Y: {definition.yField || "—"}</p>
          <DataTable columns={buildAnalyticsColumns(result.data)} rows={(result.data || []).slice(0, 20)} emptyTitle="No analytical values" emptyDescription="Current visual configuration returned no values." />
        </div>
      ))}
    </div>
  );
}

function AnalyticsReportPreview({ report }) {
  return (
    <div className="space-y-6">
      <DatasetSummary dataset={report.dataset} />
      <SummaryGrid
        items={[
          { label: "Sheet", value: report.sheetName },
          { label: "Rows", value: formatNumber(report.dataset.rowCount) },
          { label: "Columns", value: formatNumber(report.dataset.columnCount) },
          { label: "Quality score", value: report.profile.qualityScore == null ? "—" : `${report.profile.qualityScore}%` },
          { label: "Completeness", value: report.profile.completeness == null ? "—" : `${report.profile.completeness}%` },
          { label: "Visuals", value: formatNumber(report.visuals.length) },
        ]}
      />
      <div className="space-y-4">
        <h4 className="text-sm font-semibold uppercase tracking-wider text-on-surface">Analytical results</h4>
        {report.visuals.map(({ definition, result }) => (
          <div key={definition.id} className="rounded-xl border border-outline-variant/30 bg-surface-container-low/40 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h5 className="font-semibold text-sm text-on-surface">{definition.title}</h5>
                <p className="text-xs text-on-surface-variant font-mono">{definition.type} · {definition.aggregation}</p>
              </div>
              <Badge variant="neutral" className="font-mono">{formatNumber(result.meta?.returnedRows)} values</Badge>
            </div>
            <DataTable columns={buildAnalyticsColumns(result.data)} rows={(result.data || []).slice(0, 20)} emptyTitle="No analytical values" emptyDescription="Current visual configuration returned no values." />
          </div>
        ))}
      </div>
    </div>
  );
}

function buildAnalyticsColumns(rows) {
  return [...new Set((rows || []).flatMap((row) => Object.keys(row)))].slice(0, 6).map((key) => ({
    key,
    header: key,
    accessor: (row) => typeof row[key] === "number" ? formatNumber(row[key]) : String(row[key] ?? "—"),
  }));
}
