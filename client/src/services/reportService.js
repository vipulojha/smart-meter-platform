import { apiClient } from './apiClient';

export const REPORT_TYPES = {
  profile: {
    id: 'profile',
    label: 'Dataset Profile Report',
    description: 'Dataset summary, file information, and important profiling statistics.',
  },
  quality: {
    id: 'quality',
    label: 'Data Quality Report',
    description: 'Quality score, missing-value summary, duplicate summary, and column quality metrics.',
  },
  'schema-comparison': {
    id: 'schema-comparison',
    label: 'Schema Comparison Report',
    description: 'Schema changes between two uploaded datasets.',
    requiresSecondDataset: true,
  },
  dashboard: {
    id: 'dashboard',
    label: 'Dashboard Summary Report',
    description: 'Relevant dashboard KPIs across your datasets.',
  },
  analytics: {
    id: 'analytics',
    label: 'Analytical Insights Report',
    description: 'Persisted visual definitions and bounded analytical results from the selected dataset.',
  },
};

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
