import { assertCanAccessDataset } from '../datasets/datasetAccessService.js';
import { ensureParsedDataset } from '../datasets/datasetPreviewService.js';

const MAX_RECOMMENDATIONS = 12;
const MAX_COLUMN_RECOMMENDATIONS = 5;

export async function getDatasetRecommendations({ uploadId, userId, role }) {
  const upload = await assertCanAccessDataset(uploadId, { userId, role });
  const { parsedDataset } = await ensureParsedDataset(uploadId, { userId, role });
  const datasetProfile = parsedDataset.profile?.dataset || {};
  const columnProfiles = parsedDataset.profile?.columns || [];
  const recommendations = [];

  addQualityRecommendations(recommendations, datasetProfile);
  addCompletenessRecommendations(recommendations, datasetProfile, columnProfiles);
  addConsistencyRecommendations(recommendations, datasetProfile, parsedDataset.validation);
  addDuplicateRecommendations(recommendations, datasetProfile, columnProfiles);
  addOutlierRecommendations(recommendations, columnProfiles);
  addStructureRecommendations(recommendations, parsedDataset);

  return {
    uploadId: upload._id.toString(),
    originalName: upload.originalName,
    generatedAt: new Date().toISOString(),
    engine: {
      type: 'PROFILE_RULES',
      version: '1.0.0',
      description: 'Suggestions based on the dataset’s data quality and contents.',
    },
    summary: {
      totalRecommendations: recommendations.length,
      criticalCount: recommendations.filter((item) => item.severity === 'critical').length,
      warningCount: recommendations.filter((item) => item.severity === 'warning').length,
      infoCount: recommendations.filter((item) => item.severity === 'info').length,
      qualityScore: datasetProfile.overallQualityScore ?? 100,
      completenessPercentage: datasetProfile.completenessPercentage ?? 100,
      validityPercentage: datasetProfile.validityPercentage ?? 100,
    },
    recommendations: recommendations.slice(0, MAX_RECOMMENDATIONS),
  };
}

function addQualityRecommendations(recommendations, dataset) {
  const qualityScore = dataset.overallQualityScore ?? 100;

  if (qualityScore < 70) {
    recommendations.push(buildRecommendation({
      id: 'quality-score-critical',
      severity: 'critical',
      category: 'Quality',
      title: 'Review dataset quality',
      description: `Overall quality is ${qualityScore}%, which is below the production review threshold.`,
      action: 'Review data checks, missing values, duplicate rows, and inconsistent values before using this dataset in reports.',
      metric: `${qualityScore}% quality`,
      confidence: 'high',
    }));
    return;
  }

  if (qualityScore < 90) {
    recommendations.push(buildRecommendation({
      id: 'quality-score-warning',
      severity: 'warning',
      category: 'Quality',
      title: 'Improve dataset quality before analysis',
      description: `Overall quality is ${qualityScore}%, leaving room for cleanup before analytics decisions.`,
      action: 'Start with the biggest data quality issues, then review the dataset again.',
      metric: `${qualityScore}% quality`,
      confidence: 'high',
    }));
  }
}

function addCompletenessRecommendations(recommendations, dataset, columns) {
  const missingValues = dataset.missingValues ?? 0;
  const completeness = dataset.completenessPercentage ?? 100;

  if (missingValues > 0 || completeness < 95) {
    recommendations.push(buildRecommendation({
      id: 'missing-values',
      severity: completeness < 80 ? 'critical' : 'warning',
      category: 'Completeness',
      title: 'Address missing values',
      description: `Dataset completeness is ${completeness}% with ${missingValues} missing value${missingValues === 1 ? '' : 's'}.`,
      action: 'Fill in required meter columns, remove unusable rows, or explain why values are missing before export.',
      metric: `${completeness}% complete`,
      confidence: 'high',
    }));
  }

  columns
    .filter((column) => (column.profile?.nullPercentage ?? 0) >= 20)
    .sort((left, right) => (right.profile?.nullPercentage ?? 0) - (left.profile?.nullPercentage ?? 0))
    .slice(0, MAX_COLUMN_RECOMMENDATIONS)
    .forEach((column) => {
      const nullPercentage = column.profile?.nullPercentage ?? 0;
      recommendations.push(buildRecommendation({
        id: `column-missing-${column.key}`,
        severity: nullPercentage >= 50 ? 'critical' : 'warning',
        category: 'Completeness',
        title: `Review missing values in ${column.label}`,
        description: `${column.label} is ${100 - nullPercentage}% complete.`,
        action: 'Confirm whether the column is optional. If it is required, check the source file and how it was imported.',
        metric: `${nullPercentage}% missing`,
        confidence: 'high',
      }));
    });
}

function addConsistencyRecommendations(recommendations, dataset, validation) {
  const inconsistentTypes = dataset.inconsistentTypes ?? 0;
  const issues = validation?.issues || [];
  const errorCount = issues.filter((issue) => issue.severity === 'error').length;

  if (inconsistentTypes > 0) {
    recommendations.push(buildRecommendation({
      id: 'inconsistent-types',
      severity: 'warning',
      category: 'Columns',
      title: 'Make column values consistent',
      description: `${inconsistentTypes} value${inconsistentTypes === 1 ? '' : 's'} do not follow a consistent format.`,
      action: 'Check that numbers, dates, and category names use a consistent format before comparing columns.',
      metric: `${inconsistentTypes} inconsistent values`,
      confidence: 'medium',
    }));
  }

  if (issues.length > 0) {
    recommendations.push(buildRecommendation({
      id: 'validation-issues',
      severity: errorCount > 0 ? 'critical' : 'warning',
      category: 'Data checks',
      title: 'Review file import notes',
      description: `${issues.length} data check${issues.length === 1 ? '' : 's'} need review; ${errorCount} require immediate attention.`,
      action: 'Open the dataset summary, review the notes, and upload corrected data if needed.',
      metric: `${issues.length} data checks`,
      confidence: 'high',
    }));
  }
}

function addDuplicateRecommendations(recommendations, dataset, columns) {
  const duplicateRows = dataset.duplicateRows ?? 0;

  if (duplicateRows > 0) {
    recommendations.push(buildRecommendation({
      id: 'duplicate-rows',
      severity: duplicateRows > 10 ? 'warning' : 'info',
      category: 'Duplicates',
      title: 'Review duplicate rows',
      description: `${duplicateRows} duplicate row${duplicateRows === 1 ? '' : 's'} detected.`,
      action: 'Check whether repeated rows are separate meter readings or duplicate rows from the same upload before reporting.',
      metric: `${duplicateRows} duplicate rows`,
      confidence: 'medium',
    }));
  }

  columns
    .filter((column) => (column.profile?.duplicateCount ?? 0) > 0)
    .sort((left, right) => (right.profile?.duplicateCount ?? 0) - (left.profile?.duplicateCount ?? 0))
    .slice(0, 3)
    .forEach((column) => {
      recommendations.push(buildRecommendation({
        id: `column-duplicates-${column.key}`,
        severity: 'info',
        category: 'Duplicates',
        title: `Check repeated values in ${column.label}`,
        description: `${column.label} contains ${column.profile?.duplicateCount ?? 0} duplicate value${(column.profile?.duplicateCount ?? 0) === 1 ? '' : 's'}.`,
        action: 'Decide whether repeated values are expected for this column.',
        metric: `${column.profile?.duplicateCount ?? 0} duplicates`,
        confidence: 'medium',
      }));
    });
}

function addOutlierRecommendations(recommendations, columns) {
  columns
    .filter((column) => (column.profile?.outliers?.length ?? 0) > 0)
    .sort((left, right) => (right.profile?.outliers?.length ?? 0) - (left.profile?.outliers?.length ?? 0))
    .slice(0, MAX_COLUMN_RECOMMENDATIONS)
    .forEach((column) => {
      const outlierCount = column.profile?.outliers?.length ?? 0;
      recommendations.push(buildRecommendation({
        id: `column-outliers-${column.key}`,
        severity: 'warning',
        category: 'Unusual values',
        title: `Review unusual values in ${column.label}`,
        description: `${outlierCount} unusual value${outlierCount === 1 ? '' : 's'} found in ${column.label}.`,
        action: 'Compare these values with expected meter operating ranges before using this column in trend analysis.',
        metric: `${outlierCount} unusual values`,
        confidence: 'medium',
      }));
    });
}

function addStructureRecommendations(recommendations, parsedDataset) {
  if ((parsedDataset.columnCount ?? 0) === 0 || (parsedDataset.rowCount ?? 0) === 0) {
    recommendations.push(buildRecommendation({
      id: 'empty-structure',
      severity: 'critical',
      category: 'Structure',
      title: 'Check the uploaded file',
      description: 'No usable rows or columns were found in this dataset.',
      action: 'Check that the file has a header row and contains data on the selected sheet, then upload it again.',
      metric: `${parsedDataset.rowCount ?? 0} rows, ${parsedDataset.columnCount ?? 0} columns`,
      confidence: 'high',
    }));
    return;
  }

  if ((parsedDataset.columnCount ?? 0) < 2) {
    recommendations.push(buildRecommendation({
      id: 'narrow-dataset',
      severity: 'info',
      category: 'Structure',
      title: 'Check whether the dataset has enough columns',
      description: 'With fewer than two columns, there is less information to analyze.',
      action: 'Check whether the file should include additional columns, such as meter IDs, dates, readings, or status.',
      metric: `${parsedDataset.columnCount ?? 0} column${parsedDataset.columnCount === 1 ? '' : 's'}`,
      confidence: 'medium',
    }));
  }

  if (!recommendations.length) {
    recommendations.push(buildRecommendation({
      id: 'healthy-dataset',
      severity: 'info',
      category: 'Readiness',
      title: 'Dataset is ready for reporting',
      description: 'Data quality and unusual-value checks found no issues that need immediate attention.',
      action: 'Explore the dashboard, compare columns, or create a report.',
      metric: `${parsedDataset.rowCount ?? 0} profiled rows`,
      confidence: 'high',
    }));
  }
}

function buildRecommendation({ id, severity, category, title, description, action, metric, confidence }) {
  return {
    id,
    severity,
    category,
    title,
    description,
    action,
    metric,
    confidence,
  };
}
