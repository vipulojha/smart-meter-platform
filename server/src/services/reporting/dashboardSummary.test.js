// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import User from '../../models/User.js';
import { generateReport } from './reportGenerationService.js';
import { createReportCsv, createSummaryCsv } from './reportExportService.js';

const PARSER_VERSION = '1.1.1';
const WINDOW = 10;

let tempDir;
const createdFiles = new Set();

beforeAll(async () => {
  await startInMemoryDatabase();
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-summary-test-'));
});

afterAll(async () => {
  mongoose.set('debug', false);
  await disconnectDatabase();
  if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
});

afterEach(async () => {
  mongoose.set('debug', false);
  await Dataset.deleteMany({});
  await ParsedDataset.deleteMany({});
  await User.deleteMany({});
  for (const file of createdFiles) await fs.rm(file, { force: true }).catch(() => {});
  createdFiles.clear();
});

async function makeUser(email, role = 'VIEWER') {
  return User.create({
    name: email,
    email,
    passwordHash: 'not-used-in-this-suite',
    role,
    status: 'ACTIVE',
  });
}

/**
 * Creates a dataset with a stored profile.
 *
 * `profileStatus` decides whether a stored profile exists and whether it is a
 * successful parse, which is how a failed dataset is represented.
 */
async function makeDataset({
  owner,
  name,
  rows = 100,
  columns = 5,
  quality = 90,
  completeness = 95,
  uploadStatus = 'UPLOADED',
  profileStatus = 'PARSED',
  ageDays = 0,
  withProfile = true,
}) {
  const storagePath = path.join(tempDir, `${name}.csv`);
  await fs.writeFile(storagePath, 'a,b\n1,2\n', 'utf8');
  createdFiles.add(storagePath);

  const uploadDate = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
  const dataset = await Dataset.create({
    filename: `${name}.csv`,
    originalName: `${name}.csv`,
    uploadDate,
    size: 1024 * (rows + 1),
    mimeType: 'text/csv',
    uploadedBy: owner._id,
    status: uploadStatus,
    storagePath,
  });

  if (withProfile) {
    await ParsedDataset.create({
      uploadId: dataset._id,
      parserType: 'CSV',
      parserVersion: PARSER_VERSION,
      status: profileStatus,
      sheetName: 'Sheet1',
      rowCount: rows,
      columnCount: columns,
      errorMessage: profileStatus === 'FAILED' ? 'the file could not be parsed' : null,
      profile: {
        dataset: {
          totalRows: rows,
          totalColumns: columns,
          fileSize: 1024 * (rows + 1),
          completenessPercentage: completeness,
          validityPercentage: 90,
          overallQualityScore: quality,
        },
        columns: [],
      },
    });
  }

  return dataset;
}

/** Counts every database operation the code performs while building a report. */
async function withQueryCount(run) {
  const counts = {};
  mongoose.set('debug', (collection, method) => {
    const key = `${collection}.${method}`;
    counts[key] = (counts[key] ?? 0) + 1;
  });
  try {
    const result = await run();
    return { result, counts };
  } finally {
    mongoose.set('debug', false);
  }
}

function dashboardReport(report) {
  return report.report;
}

describe('dashboard summary populations', () => {
  it('reports a single dataset scope', async () => {
    const owner = await makeUser('empty@example.test');
    const selected = await makeDataset({ owner, name: 'only-one' });

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const report = dashboardReport(result);
    expect(report.kpis.totalDatasets).toBe(1);
    expect(report.population.scope.totalDatasets).toBe(1);
    expect(report.population.window.size).toBe(1);
    expect(report.kpis.parsedDatasets).toBe(1);
    expect(report.kpis.totalRows).toBe(100);
    expect(report.narrative).toContain('1 all datasets available to the signed-in user');
  });

  it('refuses to summarise a scope with no datasets', async () => {
    const owner = await makeUser('no-datasets@example.test');

    // There is nothing to summarise, so the request is refused rather than
    // answered with an invented set of figures.
    await expect(generateReport({
      reportTypeId: 'dashboard',
      uploadId: new mongoose.Types.ObjectId().toString(),
      userId: owner._id.toString(),
      role: owner.role,
    })).rejects.toThrow();
  });

  it.each([
    { count: 1, expectedWindow: 1 },
    { count: 10, expectedWindow: 10 },
    { count: 11, expectedWindow: 10 },
    { count: 34, expectedWindow: 10 },
  ])('keeps the populations consistent for $count datasets', async ({ count, expectedWindow }) => {
    const owner = await makeUser(`owner-${count}@example.test`);
    for (let index = 0; index < count; index += 1) {
      await makeDataset({ owner, name: `ds-${count}-${index}`, rows: 10 + index, ageDays: index });
    }
    const selected = await Dataset.findOne({ uploadedBy: owner._id }).lean();

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const report = dashboardReport(result);
    expect(report.kpis.totalDatasets).toBe(count);
    expect(report.population.scope.totalDatasets).toBe(count);
    expect(report.population.window.size).toBe(expectedWindow);
    expect(report.kpis.parsedDatasets).toBe(expectedWindow);
    expect(report.kpis.datasetsNotProfiled).toBe(0);
    expect(report.recentDatasets).toHaveLength(expectedWindow);

    // The row figure covers the window only, and never the whole scope.
    const windowRows = report.recentDatasets.reduce((sum, entry) => sum + entry.rowCount, 0);
    expect(report.kpis.totalRows).toBe(windowRows);
    expect(report.narrative).toContain(`${count} all datasets available to the signed-in user`);
    expect(report.narrative).toContain(`the ${WINDOW} most recent datasets`);
  });

  it('keeps a failed dataset visible and excludes it from the figures', async () => {
    const owner = await makeUser('failed@example.test');
    const ok = await makeDataset({ owner, name: 'ok-dataset', rows: 100, quality: 90 });
    await makeDataset({ owner, name: 'upload-failed', uploadStatus: 'FAILED', withProfile: false, ageDays: 1 });
    await makeDataset({ owner, name: 'parse-failed', profileStatus: 'FAILED', ageDays: 2 });
    await makeDataset({ owner, name: 'no-profile', withProfile: false, ageDays: 3 });

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: ok._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const report = dashboardReport(result);
    expect(report.kpis.totalDatasets).toBe(4);
    expect(report.kpis.parsedDatasets).toBe(1);
    expect(report.kpis.datasetsNotProfiled).toBe(3);
    expect(report.kpis.totalRows).toBe(100);
    expect(report.population.window.failed).toBe(2);
    expect(report.population.window.unavailable).toBe(1);

    const byName = Object.fromEntries(report.recentDatasets.map((entry) => [entry.originalName, entry]));
    expect(byName['upload-failed.csv'].status).toBe('FAILED');
    expect(byName['upload-failed.csv'].statusReason).toBeTruthy();
    expect(byName['parse-failed.csv'].status).toBe('FAILED');
    expect(byName['no-profile.csv'].status).toBe('UNAVAILABLE');

    // A failed dataset is never counted as zero rows.
    expect(byName['upload-failed.csv'].rowCount).toBeNull();
    expect(byName['parse-failed.csv'].overallQualityScore).toBeNull();

    expect(report.warnings.length).toBe(3);
    expect(report.narrative).toContain('3 could not be included');
  });

  it('averages quality over the profiled datasets only', async () => {
    const owner = await makeUser('averages@example.test');
    const first = await makeDataset({ owner, name: 'high-quality', rows: 10, quality: 100, ageDays: 0 });
    await makeDataset({ owner, name: 'low-quality', rows: 30, quality: 60, ageDays: 1 });
    await makeDataset({ owner, name: 'not-profiled', withProfile: false, ageDays: 2 });

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: first._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const report = dashboardReport(result);
    expect(report.kpis.averageQualityScore).toBe(80);
    expect(report.kpis.averageCompleteness).toBe(95);
    expect(report.kpis.totalRows).toBe(40);
  });

  it('never shows an average when nothing could be profiled', async () => {
    const owner = await makeUser('no-profiles@example.test');
    const selected = await makeDataset({ owner, name: 'never-profiled', withProfile: false });

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const report = dashboardReport(result);
    expect(report.kpis.averageQualityScore).toBeNull();
    expect(report.kpis.averageCompleteness).toBeNull();
    expect(report.kpis.parsedDatasets).toBe(0);
    expect(report.narrative).toContain('No dataset in that window could be profiled');
  });
});

describe('dashboard summary data isolation', () => {
  it('counts only the datasets the signed-in user owns', async () => {
    const owner = await makeUser('owner@example.test');
    const other = await makeUser('other@example.test');
    const selected = await makeDataset({ owner, name: 'mine' });
    await makeDataset({ owner: other, name: 'theirs' });

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const report = dashboardReport(result);
    expect(report.kpis.totalDatasets).toBe(1);
    expect(report.recentDatasets.map((entry) => entry.originalName)).toEqual(['mine.csv']);
  });

  it('refuses to build a summary for a dataset the user does not own', async () => {
    const owner = await makeUser('owner2@example.test');
    const other = await makeUser('other2@example.test');
    const theirs = await makeDataset({ owner: other, name: 'not-mine' });

    await expect(generateReport({
      reportTypeId: 'dashboard',
      uploadId: theirs._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    })).rejects.toThrow();
  });
});

describe('dashboard summary query behaviour', () => {
  it('does not grow its query count with the number of datasets', async () => {
    const owner = await makeUser('queries@example.test');
    for (let index = 0; index < 34; index += 1) {
      await makeDataset({ owner, name: `q-${index}`, ageDays: index });
    }
    const selected = await Dataset.findOne({ uploadedBy: owner._id }).lean();

    const { counts } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    // One window query and one batched profile query, not one per dataset.
    expect(counts['datasets.find'] ?? 0).toBeLessThanOrEqual(2);
    expect(counts['parseddatasets.find'] ?? 0).toBe(1);
    expect(counts['parseddatasets.findOne'] ?? 0).toBe(0);
    expect(total).toBeLessThanOrEqual(10);
  });

  it('reads the stored profiles in one batch and never re-parses a dataset', async () => {
    const owner = await makeUser('no-reparse@example.test');
    for (let index = 0; index < 12; index += 1) {
      await makeDataset({ owner, name: `nr-${index}`, ageDays: index });
    }
    const selected = await Dataset.findOne({ uploadedBy: owner._id }).lean();

    const { counts } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    // One batched profile read for the whole window, and no per-dataset
    // profile lookup, which is what would trigger a re-parse.
    expect(counts['parseddatasets.find'] ?? 0).toBe(1);
    expect(counts['parseddatasets.findOne'] ?? 0).toBe(0);
  });

  it('does not load every dataset document into memory', async () => {
    const owner = await makeUser('bounded@example.test');
    for (let index = 0; index < 34; index += 1) {
      await makeDataset({ owner, name: `b-${index}`, ageDays: index });
    }
    const selected = await Dataset.findOne({ uploadedBy: owner._id }).lean();

    const { counts } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    // The window query is the only unbounded find, and it is limited to the
    // summary window rather than the whole scope.
    expect(counts['datasets.find'] ?? 0).toBeLessThanOrEqual(2);
    expect(counts['datasets.countDocuments'] ?? 0).toBeGreaterThanOrEqual(2);
    expect(counts['parseddatasets.find'] ?? 0).toBe(1);
  });
});

describe('dashboard summary export agreement', () => {
  it('publishes the same figures in the summary CSV and the workbook', async () => {
    const owner = await makeUser('export@example.test');
    const selected = await makeDataset({ owner, name: 'exported', rows: 250, quality: 84 });
    await makeDataset({ owner, name: 'export-failed', uploadStatus: 'FAILED', withProfile: false, ageDays: 1 });

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const report = dashboardReport(result);
    const csv = createSummaryCsv(result).toString();

    expect(csv).toContain('Total Datasets');
    expect(csv).toContain('Datasets Not Profiled');
    expect(csv).toContain('Population:');
    expect(csv).toContain(String(report.kpis.totalDatasets));
    expect(csv).toContain(String(report.kpis.datasetsNotProfiled));

    // The metric rows are generated once and reused by every export.
    const metricRows = csv.split(/\r?\n/).filter((line) => line.startsWith('Total Datasets,'));
    expect(metricRows).toHaveLength(1);
    expect(metricRows[0]).toContain(String(report.kpis.totalDatasets));
  });

  it('writes readable values rather than serialized objects', async () => {
    const owner = await makeUser('readable@example.test');
    const selected = await makeDataset({ owner, name: 'readable-dataset' });

    const { result } = await withQueryCount(() => generateReport({
      reportTypeId: 'dashboard',
      uploadId: selected._id.toString(),
      userId: owner._id.toString(),
      role: owner.role,
    }));

    const csv = createReportCsv(result).toString();
    expect(csv).not.toContain('{"');
    expect(csv).not.toContain('":');
  });
});
