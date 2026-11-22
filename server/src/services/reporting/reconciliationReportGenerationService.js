import {
  RECONCILIATION_SECTION_IDS,
  SECTION_STATUS,
} from './meterReconciliationService.js';
import { runMeterReconciliationValidation } from './meterReconciliationValidationService.js';

/**
 * Server-side reconciliation report generation.
 *
 * Generation never trusts client-supplied metrics: the current validation
 * pipeline is re-run against the referenced datasets, blocking issues and the
 * per-source row cap fail the request, and the complete unobserved/exception
 * sets are recomputed here (not sampled) before artifacts are produced.
 */

export const DEFAULT_RECONCILIATION_TITLE = 'Smart Meter Communication Reconciliation';

export const RECONCILIATION_REPORT_SECTIONS = Object.freeze([
  Object.freeze({ id: 'execSummary', label: 'Executive summary' }),
  Object.freeze({ id: 'reconciliation', label: 'Installed vs. telemetry reconciliation' }),
  Object.freeze({ id: 'hesSummary', label: 'HES communication summary' }),
  Object.freeze({ id: 'unobservedMeters', label: 'Meters not observed in the selected period' }),
  Object.freeze({ id: 'exceptionDetails', label: 'Meter-level exception details' }),
  Object.freeze({ id: 'registrationAppendix', label: 'Registration records appendix' }),
]);

const GENERATABLE_SECTION_STATUSES = new Set([
  SECTION_STATUS.READY,
  SECTION_STATUS.READY_WITH_LIMITATIONS,
]);

const MAX_TITLE_LENGTH = 120;

export async function generateReconciliationReport({ body, userId, role } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'A JSON request body is required.');
  }

  const title = parseTitle(body.title);
  const selectedSections = parseSections(body.sections);

  const { validation, detail } = await runMeterReconciliationValidation({
    body,
    userId,
    role,
    includeDetailSets: true,
  });

  const rowLimitWarning = validation.warnings.find((warning) => warning.code === 'source_row_limit_reached');
  if (rowLimitWarning) {
    throw createGeneratableError(
      422,
      'At least one source worksheet exceeds the row-processing limit, so the reconciliation could not be computed completely. The report was not generated from partial data. Reduce the source size or split the worksheet, then try again.',
      validation,
    );
  }

  if (validation.blockers.length) {
    throw createGeneratableError(
      422,
      `The current data check reported ${validation.blockers.length} blocking issue(s) that prevent report generation: ${validation.blockers
        .map((blocker) => blocker.message)
        .join(' ')}`,
      validation,
    );
  }

  const unsupported = selectedSections
    .map((sectionId) => ({ sectionId, status: validation.sections?.[sectionId]?.status ?? SECTION_STATUS.UNAVAILABLE }))
    .filter((entry) => !GENERATABLE_SECTION_STATUSES.has(entry.status));
  if (unsupported.length) {
    throw createGeneratableError(
      422,
      `The following selected section(s) are not supported by the current data and cannot be generated: ${unsupported
        .map((entry) => `${entry.sectionId} (${entry.status})`)
        .join(', ')}.`,
      validation,
    );
  }

  const orderedSelected = RECONCILIATION_REPORT_SECTIONS.filter((section) => selectedSections.includes(section.id)).map(
    (section) => section.id,
  );

  const report = {
    title,
    status: validation.status,
    generatedAt: new Date().toISOString(),
    selectedSections: orderedSelected,
    sections: Object.fromEntries(orderedSelected.map((sectionId) => [sectionId, validation.sections[sectionId]])),
    mappingConfirmation: validation.mappingConfirmation,
    matching: validation.matching,
    sources: validation.sources,
    unobservedMeters: validation.unobservedMeters,
    warnings: validation.warnings,
    detailCounts: {
      unobservedMeters: detail?.unobservedMeterIds?.length ?? 0,
      telemetryOnlyMeters: detail?.telemetryOnlyMeterIds?.length ?? 0,
      exceptions: detail?.exceptions?.length ?? 0,
    },
    unobservedMeterIds: detail?.unobservedMeterIds ?? [],
    telemetryOnlyMeterIds: detail?.telemetryOnlyMeterIds ?? [],
    exceptions: detail?.exceptions ?? [],
    completenessNote:
      'The unobserved-meter and exception tables contain the complete computed result set for the validated sources and the selected observation period.',
  };

  return {
    header: {
      appName: 'Smart Meter Platform',
      reportType: 'reconciliation',
      reportTitle: title,
      generatedAt: report.generatedAt,
    },
    report,
  };
}

/**
 * JSON response shape for the generate endpoint: identical metrics and
 * statuses, with the complete ID/exception tables replaced by bounded,
 * clearly-labelled samples (the full tables ship inside PDF/XLSX/CSV
 * artifacts so the JSON payload stays navigable).
 */
export function toReconciliationJsonResponse(reportData) {
  const {
    unobservedMeterIds,
    telemetryOnlyMeterIds,
    exceptions,
    ...report
  } = reportData.report;

  return {
    header: reportData.header,
    report: {
      ...report,
      exceptionSample: exceptions.slice(0, 20),
      detailSamples: {
        unobservedMeterIds: unobservedMeterIds.slice(0, 20),
        telemetryOnlyMeterIds: telemetryOnlyMeterIds.slice(0, 20),
      },
      detailTruncated: {
        unobservedMeterIds: unobservedMeterIds.length > 20,
        telemetryOnlyMeterIds: telemetryOnlyMeterIds.length > 20,
        exceptions: exceptions.length > 20,
      },
    },
  };
}

export function parseTitle(rawTitle) {
  if (rawTitle === undefined || rawTitle === null || rawTitle === '') {
    return DEFAULT_RECONCILIATION_TITLE;
  }
  if (typeof rawTitle !== 'string') {
    throw createHttpError(400, 'Report title must be a string.');
  }
  const title = rawTitle.trim();
  if (!title) {
    return DEFAULT_RECONCILIATION_TITLE;
  }
  if (title.length > MAX_TITLE_LENGTH) {
    throw createHttpError(400, `Report title must be at most ${MAX_TITLE_LENGTH} characters.`);
  }
  return title;
}

export function parseSections(rawSections) {
  if (!Array.isArray(rawSections) || !rawSections.length) {
    throw createHttpError(400, 'At least one report section must be selected.');
  }
  const known = new Set(RECONCILIATION_SECTION_IDS);
  const unique = [];
  for (const sectionId of rawSections) {
    if (typeof sectionId !== 'string' || !known.has(sectionId)) {
      throw createHttpError(400, `Unknown report section "${String(sectionId)}".`);
    }
    if (!unique.includes(sectionId)) unique.push(sectionId);
  }
  return unique;
}

function createGeneratableError(statusCode, message, validation) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = 'RECONCILIATION_REPORT_NOT_GENERATABLE';
  error.validation = validation;
  return error;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
