const REPORT_TYPES = {
  PROFILE: {
    id: 'profile',
    label: 'Dataset Summary Report',
    description: 'A summary of the file, its columns, and important values.',
    exportable: true,
  },
  QUALITY: {
    id: 'quality',
    label: 'Data Quality Report',
    description: 'A summary of missing values, repeated values, and data checks.',
    exportable: true,
  },
  SCHEMA_COMPARISON: {
    id: 'schema-comparison',
    label: 'Column Comparison Report',
    description: 'Changes in columns between two datasets.',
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
    label: 'Dataset Insights Report',
    description: 'Charts and summaries from the selected dataset.',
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
