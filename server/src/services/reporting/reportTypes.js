const REPORT_TYPES = {
  PROFILE: {
    id: 'profile',
    label: 'Dataset Profile Report',
    description: 'Dataset summary, file information, and important profiling statistics.',
    exportable: true,
  },
  QUALITY: {
    id: 'quality',
    label: 'Data Quality Report',
    description: 'Quality score, missing-value summary, duplicate summary, and column quality metrics.',
    exportable: true,
  },
  SCHEMA_COMPARISON: {
    id: 'schema-comparison',
    label: 'Schema Comparison Report',
    description: 'Schema changes between two uploaded datasets.',
    exportable: true,
  },
  DASHBOARD: {
    id: 'dashboard',
    label: 'Dashboard Summary Report',
    description: 'Relevant dashboard KPIs across uploaded datasets.',
    exportable: true,
  },
  ANALYTICS: {
    id: 'analytics',
    label: 'Analytical Insights Report',
    description: 'Persisted visualization definitions and bounded analytical results for a dataset sheet.',
    exportable: true,
  },
};

export const reportTypes = Object.values(REPORT_TYPES);

export function getReportType(reportTypeId) {
  const reportType = REPORT_TYPES[Object.keys(REPORT_TYPES).find((key) => REPORT_TYPES[key].id === reportTypeId)];

  if (!reportType) {
    const error = new Error(`Unsupported report type "${reportTypeId}".`);
    error.statusCode = 400;
    throw error;
  }

  return reportType;
}
