import { apiClient } from './apiClient';

export const REPORT_TYPES = {
  profile: {
    id: 'profile',
    label: 'Dataset Summary Report',
    description: 'A summary of the file, its columns, and important values.',
  },
  quality: {
    id: 'quality',
    label: 'Data Quality Report',
    description: 'A summary of missing values, repeated values, and data checks.',
  },
  'schema-comparison': {
    id: 'schema-comparison',
    label: 'Column Comparison Report',
    description: 'Changes in columns between two datasets.',
    requiresSecondDataset: true,
  },
  dashboard: {
    id: 'dashboard',
    label: 'Dashboard Summary Report',
    description: 'Relevant dashboard KPIs across your datasets.',
  },
  analytics: {
    id: 'analytics',
    label: 'Dataset Insights Report',
    description: 'Charts and summaries from the selected dataset.',
  },
};

export const RECONCILIATION_SECTIONS = [
  {
    id: 'execSummary',
    label: 'Executive summary',
    description: 'Main findings, key counts and important limitations.',
  },
  {
    id: 'hesSummary',
    label: 'HES communication summary',
    description: 'Latest available aggregate or meter-level HES findings, according to actual source capability.',
  },
  {
    id: 'reconciliation',
    label: 'Installed vs. telemetry reconciliation',
    description: 'Comparison of unique installed and telemetry-observed meter IDs after validation.',
  },
  {
    id: 'unobservedMeters',
    label: 'Meters not observed in the selected period',
    description: 'Installed meters absent from the selected telemetry window, where supportable.',
  },
  {
    id: 'exceptionDetails',
    label: 'Meter-level exception details',
    description: 'Individual meter information backed by actual meter-level evidence.',
  },
  {
    id: 'registrationAppendix',
    label: 'Registration data',
    description: 'A separate section for registration data, kept separate from installation and telemetry totals.',
  },
];

export const RECONCILIATION_SECTION_STATUS_LABELS = {
  ready: 'Ready',
  ready_with_limitations: 'Ready with limitations',
  needs_attention: 'Needs attention',
  unavailable: 'Unavailable',
};

/**
 * Validate reconciliation sources against the server. The server loads
 * records from the referenced datasets; the request only carries dataset,
 * worksheet and field selections plus the identity-mapping confirmation.
 */
export async function validateReconciliation(request) {
  const response = await apiClient.post('/api/reports/reconciliation/validate', request);
  return response.data.data;
}

/**
 * Reconciliation reports are stateless: the server re-validates the referenced
 * datasets on every generate/download request and recomputes all metrics.
 */
export async function generateReconciliationReport(request) {
  const response = await apiClient.post('/api/reports/reconciliation/report', request);
  return response.data.data;
}

export async function downloadReconciliationReport(format, request) {
  const allowed = ['pdf', 'csv', 'xlsx'];
  const chosen = allowed.includes(format) ? format : 'pdf';

  const response = await apiClient.post(`/api/reports/reconciliation/report/${chosen}`, request, {
    responseType: 'blob',
  });

  const filename = getFilenameFromDisposition(response.headers?.['content-disposition'])
    || `reconciliation-report.${chosen}`;
  saveBlob(response.data, filename);
  return filename;
}

export async function fetchGeneratedReports() {
  const response = await apiClient.get('/api/reports/reconciliation/history');
  return response.data.data.reports;
}
/**
 * Download a previously generated artifact by history id. The server streams
 * the stored snapshot; sources are never re-read or re-validated.
 */
export async function downloadGeneratedReport(reportId) {
  const response = await apiClient.get(`/api/reports/reconciliation/history/${reportId}/download`, {
    responseType: 'blob',
  });

  const filename = getFilenameFromDisposition(response.headers?.['content-disposition'])
    || 'reconciliation-report';
  saveBlob(response.data, filename);
  return filename;
}

/**
 * Validate multiple independent sources for a multi-source report. Sources
 * stay separate; the response carries one summary per source plus any
 * blockers and warnings.
 */
export async function prepareMultiSourceReport(request) {
  const response = await apiClient.post('/api/datasets/operations/sources', request);
  return response.data.data;
}

/**
 * Generate a multi-source report DTO (preview) from validated sources.
 */
export async function generateMultiSourceReport(request) {
  const response = await apiClient.post('/api/reports/multi-source/report', request);
  return response.data.data;
}

/**
 * Export a multi-source report artifact. Regenerates server-side, persists to
 * private history storage, and downloads the file using the same blob +
 * content-disposition mechanism as the other report downloads.
 */
export async function downloadMultiSourceReport(format, request) {
  const allowed = ['pdf', 'csv', 'xlsx'];
  const chosen = allowed.includes(format) ? format : 'pdf';

  const response = await apiClient.post(`/api/reports/multi-source/report/${chosen}`, request, {
    responseType: 'blob',
  });

  const filename = getFilenameFromDisposition(response.headers?.['content-disposition'])
    || `multi-source-report.${chosen}`;
  saveBlob(response.data, filename);
  return filename;
}

export async function fetchReportData(reportTypeId, uploadId, { rightUploadId, includeVisuals } = {}) {
  const params = { ...(rightUploadId ? { rightUploadId } : {}), ...(includeVisuals ? { includeVisuals: true } : {}) };
  const response = await apiClient.get(`/api/reports/${uploadId}/${reportTypeId}`, {
    params: Object.keys(params).length ? params : undefined,
  });
  return response.data.data;
}

export async function downloadReport(reportTypeId, uploadId, format, { rightUploadId, includeVisuals, sheet, viewMode } = {}) {
  const params = {
    ...(rightUploadId ? { rightUploadId } : {}),
    ...(includeVisuals ? { includeVisuals: true } : {}),
    ...(sheet ? { sheet } : {}),
    ...(viewMode ? { viewMode } : {}),
  };
  const endpoint = (format === 'summary-csv' || format === 'summary/csv')
    ? `/api/reports/${uploadId}/${reportTypeId}/summary/csv`
    : `/api/reports/${uploadId}/${reportTypeId}/${format}`;

  const response = await apiClient.get(endpoint, {
    params: Object.keys(params).length ? params : undefined,
    responseType: 'blob',
  });

  const defaultName = (format === 'summary-csv' || format === 'summary/csv')
    ? `${reportTypeId}-summary.csv`
    : `${reportTypeId}-report.${format}`;
  const filename = getFilenameFromDisposition(response.headers?.['content-disposition']) || defaultName;
  saveBlob(response.data, filename);
  return filename;
}

function getFilenameFromDisposition(disposition) {
  if (!disposition) {
    return null;
  }

  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match) {
    return decodeURIComponent(utf8Match[1]);
  }

  const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
  return plainMatch ? plainMatch[1] : null;
}

function saveBlob(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(url);
}
