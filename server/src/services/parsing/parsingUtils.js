const TYPE_NUMBER = 'number';
const TYPE_BOOLEAN = 'boolean';
const TYPE_DATE = 'date';
const TYPE_TEXT = 'string';
const TYPE_EMPTY = 'empty';

export function createValidationIssue(code, message, severity = 'warning', extras = {}) {
  return {
    code,
    message,
    severity,
    rowNumber: extras.rowNumber ?? null,
    columnName: extras.columnName ?? null,
  };
}

export function isBlankValue(value) {
  return value === null || value === undefined || String(value).trim() === '';
}

export function normalizeHeaderLabel(rawHeader, index) {
  const text = isBlankValue(rawHeader) ? '' : String(rawHeader).trim();
  return text || `Column ${index + 1}`;
}

export function normalizeHeaderKey(rawHeader, index) {
  const text = isBlankValue(rawHeader) ? '' : String(rawHeader).trim();
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return base || `column_${index + 1}`;
}

export function inferValueType(value) {
  if (isBlankValue(value)) {
    return TYPE_EMPTY;
  }

  if (typeof value === 'boolean') {
    return TYPE_BOOLEAN;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return TYPE_NUMBER;
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return TYPE_DATE;
  }

  const text = String(value).trim();
  if (!text) {
    return TYPE_EMPTY;
  }

  if (/^(true|false)$/i.test(text)) {
    return TYPE_BOOLEAN;
  }

  if (/^-?\d+(\.\d+)?$/.test(text)) {
    return TYPE_NUMBER;
  }

  const hasDateShape = /^\d{4}-\d{1,2}-\d{1,2}(?:[T\s].*)?$/.test(text)
    || /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?:[T\s].*)?$/.test(text);
  const parsedDate = hasDateShape ? Date.parse(text) : Number.NaN;
  if (!Number.isNaN(parsedDate)) {
    return TYPE_DATE;
  }

  return TYPE_TEXT;
}

export function inferColumnType(sampleValues) {
  const counts = new Map();

  for (const value of sampleValues) {
    const type = inferValueType(value);
    if (type === TYPE_EMPTY) {
      continue;
    }

    counts.set(type, (counts.get(type) || 0) + 1);
  }

  if (counts.size === 0) {
    return TYPE_EMPTY;
  }

  const sorted = [...counts.entries()].sort((left, right) => right[1] - left[1]);
  return sorted[0][0] || TYPE_TEXT;
}

export function buildColumns(headerRow, dataRows, previewLimit) {
  const columns = [];
  const issues = [];
  const seenKeys = new Map();

  headerRow.forEach((rawHeader, index) => {
    const label = normalizeHeaderLabel(rawHeader, index);
    const keyBase = normalizeHeaderKey(rawHeader, index);
    const duplicateCount = seenKeys.get(keyBase) || 0;
    seenKeys.set(keyBase, duplicateCount + 1);
    const hasBlankValue = dataRows.some((row) => isBlankValue(row?.[index]));

    const key = duplicateCount === 0 ? keyBase : `${keyBase}_${duplicateCount + 1}`;
    if (isBlankValue(rawHeader)) {
      issues.push(createValidationIssue('BLANK_HEADER', `Column ${index + 1} is blank.`, 'warning', { columnName: label }));
    }
    if (duplicateCount > 0) {
      issues.push(
        createValidationIssue(
          'DUPLICATE_HEADER',
          `Column name "${label}" appears more than once.`,
          'warning',
          { columnName: label },
        ),
      );
    }

    const sampleValues = dataRows
      .slice(0, previewLimit)
      .map((row) => row[index])
      .filter((value) => !isBlankValue(value))
      .slice(0, 5);

    columns.push({
      key,
      label,
      sourceHeader: isBlankValue(rawHeader) ? null : String(rawHeader).trim(),
      inferredType: inferColumnType(sampleValues),
      sampleValues,
      nullable: hasBlankValue,
      position: index,
    });
  });

  return { columns, issues };
}

export function mapPreviewRows(dataRows, columns, previewLimit) {
  return dataRows.slice(0, previewLimit).map((row) => {
    const mappedRow = {};

    columns.forEach((column, index) => {
      mappedRow[column.key] = row[index] ?? null;
    });

    return mappedRow;
  });
}

export function buildRowLengthIssues(headerRow, dataRows) {
  const issues = [];
  const expectedLength = headerRow.length;

  dataRows.forEach((row, rowIndex) => {
    if (row.length > expectedLength) {
      issues.push(
        createValidationIssue(
          'EXTRA_COLUMNS',
          `Row ${rowIndex + 2} has more values than the header row.`,
          'warning',
          { rowNumber: rowIndex + 2 },
        ),
      );
    }
  });

  return issues;
}

export function buildValidationState(issues) {
  const hasErrors = issues.some((issue) => issue.severity === 'error');
  return {
    isValid: !hasErrors,
    issues,
  };
}

function getValueSignature(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value);
  }

  return String(value);
}

function getNumericValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  const text = String(value).trim();
  if (/^-?\d+(?:\.\d+)?$/.test(text)) {
    return Number(text);
  }

  return null;
}

function calculateStatistics(sorted) {
  if (!sorted.length) {
    return {
      mean: null,
      median: null,
      stddev: null,
    };
  }

  const total = sorted.length;
  const sum = sorted.reduce((acc, value) => acc + value, 0);
  const mean = sum / total;
  const median = total % 2 === 1 ? sorted[(total - 1) / 2] : (sorted[total / 2 - 1] + sorted[total / 2]) / 2;
  const variance = sorted.reduce((acc, value) => acc + (value - mean) ** 2, 0) / total;
  const stddev = Math.sqrt(variance);

  return {
    mean,
    median,
    stddev,
  };
}

function calculatePercentile(sorted, percentile) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * percentile;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const value = sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
  return Math.round(value * 1e10) / 1e10;
}

function calculatePercentiles(sorted) {
  return {
    p10: calculatePercentile(sorted, 0.1),
    p25: calculatePercentile(sorted, 0.25),
    p50: calculatePercentile(sorted, 0.5),
    p75: calculatePercentile(sorted, 0.75),
    p90: calculatePercentile(sorted, 0.9),
  };
}

function calculateTypeConfidence(values, inferredType) {
  const observed = values.filter((value) => !isBlankValue(value));
  if (!observed.length || inferredType === TYPE_EMPTY) return null;
  const matching = observed.filter((value) => inferValueType(value) === inferredType).length;
  return Math.round((matching / observed.length) * 10000) / 100;
}

function calculateOutliers(sorted) {
  if (sorted.length < 4) {
    return [];
  }

  const q1 = sorted[Math.floor((sorted.length - 1) * 0.25)];
  const q3 = sorted[Math.floor((sorted.length - 1) * 0.75)];
  const iqr = q3 - q1;
  const lowerBound = q1 - 1.5 * iqr;
  const upperBound = q3 + 1.5 * iqr;

  return sorted.filter((value) => value < lowerBound || value > upperBound);
}

function computeMinMax(values, inferredType) {
  const nonEmpty = values.filter((value) => !isBlankValue(value));
  if (!nonEmpty.length) {
    return {
      minValue: null,
      maxValue: null,
    };
  }

  if (inferredType === TYPE_NUMBER) {
    const numeric = nonEmpty
      .map(getNumericValue)
      .filter((value) => value !== null);
    if (!numeric.length) {
      return {
        minValue: null,
        maxValue: null,
      };
    }
    let minValue = numeric[0];
    let maxValue = numeric[0];
    for (let index = 1; index < numeric.length; index += 1) {
      minValue = Math.min(minValue, numeric[index]);
      maxValue = Math.max(maxValue, numeric[index]);
    }
    return { minValue, maxValue };
  }

  if (inferredType === TYPE_DATE) {
    const dates = nonEmpty
      .map((value) => (value instanceof Date ? value : new Date(value)))
      .filter((value) => value instanceof Date && !Number.isNaN(value.getTime()));
    if (!dates.length) {
      return {
        minValue: null,
        maxValue: null,
      };
    }
    const sortedDates = dates.sort((left, right) => left - right);
    return {
      minValue: sortedDates[0].toISOString(),
      maxValue: sortedDates[sortedDates.length - 1].toISOString(),
    };
  }

  const stringValues = nonEmpty.map(getValueSignature);
  return {
    minValue: stringValues.reduce((left, right) => (left < right ? left : right)),
    maxValue: stringValues.reduce((left, right) => (left > right ? left : right)),
  };
}

function buildColumnProfile(column, values, totalRows) {
  const nullCount = values.filter((value) => isBlankValue(value)).length;
  const nonEmptyValues = values.filter((value) => !isBlankValue(value));
  const uniqueCount = new Set(nonEmptyValues.map(getValueSignature)).size;
  const duplicateCount = Math.max(0, nonEmptyValues.length - uniqueCount);
  const numericValues = column.inferredType === TYPE_NUMBER ? nonEmptyValues
    .map(getNumericValue)
    .filter((value) => value !== null) : [];
  const sortedNumericValues = [...numericValues].sort((left, right) => left - right);
  const { minValue, maxValue } = computeMinMax(values, column.inferredType);
  const { mean, median, stddev } = calculateStatistics(sortedNumericValues);
  const supportsNumericContext = column.inferredType === TYPE_NUMBER;
  const allOutliers = supportsNumericContext ? calculateOutliers(sortedNumericValues) : [];
  const percentiles = supportsNumericContext ? calculatePercentiles(sortedNumericValues) : null;
  const completenessScore = totalRows === 0 ? 100 : Math.round(((totalRows - nullCount) / totalRows) * 100);

  return {
    nullCount,
    nullPercentage: totalRows === 0 ? 0 : Math.round((nullCount / totalRows) * 100),
    uniqueCount,
    duplicateCount,
    minValue,
    maxValue,
    mean,
    median,
    stddev,
    sampleValues: Array.isArray(column.sampleValues) ? column.sampleValues.slice(0, 5) : [],
    percentiles,
    outlierCount: supportsNumericContext ? allOutliers.length : null,
    outlierMethod: supportsNumericContext ? 'IQR_1_5' : null,
    outliers: allOutliers.slice(0, 5),
    completenessScore,
  };
}

function buildDatasetProfile(headerRow, dataRows, columns, duplicateRows, emptyRows, missingValues, inconsistentTypes) {
  const totalRows = dataRows.length;
  const totalColumns = headerRow.length;
  const totalCells = totalRows * totalColumns;
  const completenessPercentage = totalCells === 0 ? 100 : Math.round(((totalCells - missingValues) / totalCells) * 100);
  const validityPercentage = totalCells === 0 ? 100 : Math.round(((totalCells - missingValues - inconsistentTypes) / totalCells) * 100);
  const overallQualityScore = Math.round((completenessPercentage + validityPercentage) / 2);

  return {
    totalRows,
    totalColumns,
    duplicateRows,
    emptyRows,
    missingValues,
    inconsistentTypes,
    completenessPercentage,
    validityPercentage,
    overallQualityScore,
    columnCount: columns.length,
  };
}

export function buildProfileFromRows({ headerRow, dataRows, previewLimit }) {
  const { columns, issues: headerIssues } = buildColumns(headerRow, dataRows, previewLimit);
  const previewRows = mapPreviewRows(dataRows, columns, previewLimit);
  const rowLengthIssues = buildRowLengthIssues(headerRow, dataRows);
  const issues = [...headerIssues, ...rowLengthIssues];
  const columnValues = Array.from({ length: headerRow.length }, () => []);
  const rowSignatures = new Map();
  let emptyRows = 0;
  let missingValues = 0;
  let inconsistentTypes = 0;

  dataRows.forEach((row) => {
    const normalizedRow = row.map((value) => (value instanceof Date ? value.toISOString() : value));
    const rowKey = JSON.stringify(normalizedRow);
    rowSignatures.set(rowKey, (rowSignatures.get(rowKey) || 0) + 1);

    const isEmptyRow = row.every((value) => isBlankValue(value));
    if (isEmptyRow) {
      emptyRows += 1;
    }

    columns.forEach((column, index) => {
      const value = row[index];
      columnValues[index].push(value);

      if (isBlankValue(value)) {
        missingValues += 1;
        return;
      }

      const actualType = inferValueType(value);
      if (column && actualType !== TYPE_EMPTY && actualType !== column.inferredType) {
        inconsistentTypes += 1;
      }
    });
  });

  const duplicateRows = [...rowSignatures.values()].reduce((count, occurrences) => count + Math.max(0, occurrences - 1), 0);
  const columnsWithProfile = columns.map((column, index) => ({
    ...column,
    typeConfidence: calculateTypeConfidence(columnValues[index], column.inferredType),
    profile: buildColumnProfile(column, columnValues[index], dataRows.length),
  }));
  const freshnessFields = columnsWithProfile
    .filter((column) => column.inferredType === TYPE_DATE && column.profile.minValue && column.profile.maxValue)
    .map((column) => ({
      fieldKey: column.key,
      fieldLabel: column.label,
      earliestObservedAt: column.profile.minValue,
      latestObservedAt: column.profile.maxValue,
    }));
  const datasetProfile = buildDatasetProfile(headerRow, dataRows, columnsWithProfile, duplicateRows, emptyRows, missingValues, inconsistentTypes);
  datasetProfile.freshnessFields = freshnessFields;

  return {
    columns: columnsWithProfile,
    previewRows,
    rowCount: dataRows.length,
    columnCount: columnsWithProfile.length,
    validation: buildValidationState(issues),
    profile: {
      dataset: datasetProfile,
      columns: columnsWithProfile.map((column) => ({
        key: column.key,
        label: column.label,
        inferredType: column.inferredType,
        typeConfidence: column.typeConfidence,
        nullable: column.nullable,
        profile: column.profile,
      })),
    },
  };
}
