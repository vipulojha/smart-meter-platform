// @vitest-environment node
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import mongoose from 'mongoose';
import request from 'supertest';
import readXlsxFile from 'read-excel-file/node';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../../app.js';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import AnalyticsSheet from '../../models/AnalyticsSheet.js';
import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';

const ENDPOINT = '/api/reports/reconciliation/report';
const SUPPORTED_WITHOUT_OPTIONAL = ['execSummary', 'reconciliation', 'unobservedMeters', 'exceptionDetails'];
const ALL_SECTIONS = [
  'execSummary',
  'reconciliation',
  'hesSummary',
  'unobservedMeters',
  'exceptionDetails',
  'registrationAppendix',
];
const SECTIONS_WITH_REGISTRATION = [
  'execSummary',
  'reconciliation',
  'unobservedMeters',
  'exceptionDetails',
  'registrationAppendix',
];

const env = {
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'test-secret-that-is-long-enough-for-regression-tests',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 100 },
    upload: { windowMs: 60_000, max: 100 },
    report: { windowMs: 60_000, max: 100 },
    recommendation: { windowMs: 60_000, max: 100 },
    analytics: { windowMs: 60_000, max: 100 },
  },
};

let app;
let owner;
let otherUser;
let ownerToken;
let otherToken;
const tmpDir = path.join(os.tmpdir(), 'recon-report-tests');
const seededStoragePaths = new Set();

const testPassword = (stem) => `${stem}-Passw0rd-2026`;

async function createUser(email, role = 'ANALYST') {
  return User.create({
    name: email.split('@')[0],
    email,
    passwordHash: await hashPassword(testPassword('primary')),
    role,
    status: 'ACTIVE',
  });
}

async function login(email) {
  const response = await request(app).post('/api/auth/login').send({ email, password: testPassword('primary') });
  return response.body.token;
}

async function seedDataset({ ownerId, originalName = 'workbook.csv', sheets }) {
  const uploadId = new mongoose.Types.ObjectId();
  const storagePath = path.join(tmpDir, `${uploadId}.csv`);
  await fs.mkdir(tmpDir, { recursive: true });
  await fs.writeFile(storagePath, 'placeholder', 'utf8');
  seededStoragePaths.add(storagePath);

  const totalRows = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);

  await Dataset.create({
    _id: uploadId,
    filename: originalName,
    originalName,
    storagePath,
    size: 9,
    mimeType: 'text/csv',
    uploadedBy: ownerId,
  });

  await ParsedDataset.create({
    uploadId,
    parserType: 'CSV',
    status: 'PARSED',
    parserVersion: '1.1.1',
    rowCount: totalRows,
    columnCount: sheets[0]?.fields?.length ?? 0,
    columns: [],
    previewRows: [],
    sheetName: sheets[0]?.sheetName ?? 'Sheet1',
    sheetNames: sheets.map((sheet) => sheet.sheetName),
    excludedSheets: [],
    validation: { isValid: true, issues: [] },
    profile: { dataset: { totalRows, totalColumns: sheets[0]?.fields?.length ?? 0, fileSize: 9 } },
    parsedAt: new Date(),
    lastAttemptAt: new Date(),
  });

  for (const [sheetIndex, sheet] of sheets.entries()) {
    await AnalyticsSheet.create({
      uploadId,
      sheetName: sheet.sheetName,
      sheetIndex,
      rowCount: sheet.rows.length,
      columnCount: sheet.fields.length,
      parserVersion: '2.0.0',
      fields: sheet.fields.map((key, position) => ({
        key,
        label: key,
        inferredType: 'text',
        classification: 'text',
        position,
      })),
    });
    await AnalyticsChunk.create({ uploadId, sheetName: sheet.sheetName, chunkIndex: 0, rows: sheet.rows });
  }

  return { id: uploadId.toString(), originalName };
}

function installationSource(dataset, overrides = {}) {
  return {
    datasetId: dataset.id,
    worksheet: 'Installation',
    fields: { meterId: 'meter_id', installedOn: 'installed_on' },
    ...overrides,
  };
}

function telemetrySource(dataset, overrides = {}) {
  return {
    datasetId: dataset.id,
    worksheet: 'Telemetry',
    fields: { meterId: 'meter_id', timestamp: 'timestamp' },
    ...overrides,
  };
}

const installationSheet = (rows) => ({
  sheetName: 'Installation',
  fields: ['meter_id', 'installed_on'],
  rows,
});

const telemetrySheet = (rows) => ({
  sheetName: 'Telemetry',
  fields: ['meter_id', 'timestamp'],
  rows,
});

const hesFleetSheet = (rows) => ({
  sheetName: 'HES',
  fields: ['date', 'installed', 'non_comm'],
  rows,
});

const registrationSheet = (rows) => ({
  sheetName: 'Registry',
  fields: ['meter_number', 'replaced_meter'],
  rows,
});

function basePayload(installation, telemetry, extra = {}) {
  return {
    installation: installationSource(installation),
    telemetry: telemetrySource(telemetry, {
      period: { from: '2026-07-14', to: '2026-07-14' },
    }),
    confirmSameMeterIdentity: true,
    sections: SUPPORTED_WITHOUT_OPTIONAL,
    ...extra,
  };
}

async function seedStandardScenario({ ownerId }) {
  const installation = await seedDataset({
    ownerId,
    originalName: 'installation.csv',
    sheets: [
      installationSheet([
        { meter_id: 'MTR001', installed_on: '2026-01-10' },
        { meter_id: 'MTR002', installed_on: '2026-01-11' },
        { meter_id: 'MTR003', installed_on: '2026-01-12' },
      ]),
    ],
  });
  const telemetry = await seedDataset({
    ownerId,
    originalName: 'telemetry.csv',
    sheets: [
      telemetrySheet([
        { meter_id: 'MTR001', timestamp: '2026-07-14T08:00:00Z' },
        { meter_id: 'MTR001', timestamp: '2026-07-14T09:00:00Z' },
        { meter_id: 'MTR002', timestamp: '2026-07-14T10:00:00Z' },
        { meter_id: 'MTR004', timestamp: '2026-07-14T11:00:00Z' },
      ]),
    ],
  });
  return { installation, telemetry };
}

function post(token, body, suffix = '') {
  return request(app)
    .post(`${ENDPOINT}${suffix}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

function extractPdfText(buffer) {
  let text = '';
  let idx = 0;
  while ((idx = buffer.indexOf('stream', idx)) !== -1) {
    const start = buffer[idx + 6] === 10 ? idx + 7 : (buffer[idx + 6] === 13 && buffer[idx + 7] === 10 ? idx + 8 : idx + 6);
    const end = buffer.indexOf('endstream', start);
    if (end !== -1) {
      try {
        const inflated = zlib.inflateSync(buffer.subarray(start, end)).toString();
        for (const hm of inflated.matchAll(/<([0-9a-fA-F]+)>/g)) {
          text += Buffer.from(hm[1], 'hex').toString('utf8') + ' ';
        }
      } catch {
        // Not every stream is Flate-compressed; skip non-compressed ones.
      }
    }
    idx = end !== -1 ? end + 9 : idx + 6;
  }
  return text;
}

beforeAll(async () => {
  // Export routes now persist artifacts; keep them inside the suite tmp dir
  // so test runs never write into the workspace-level generated-reports/.
  process.env.REPORT_ARTIFACT_DIR = path.join(tmpDir, 'artifacts');
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  owner = await createUser('owner@example.test');
  otherUser = await createUser('other@example.test');
  ownerToken = await login(owner.email);
  otherToken = await login(otherUser.email);
});

afterAll(async () => {
  delete process.env.REPORT_ARTIFACT_DIR;
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rm(tmpDir, { force: true, recursive: true }).catch(() => {});
  await disconnectDatabase();
});

describe('POST /api/reports/reconciliation/report', () => {
  test('generates a report from the current sources with default title and canonical section order', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const response = await post(ownerToken, basePayload(installation, telemetry, {
      sections: ['exceptionDetails', 'unobservedMeters', 'reconciliation', 'execSummary'],
    }));

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const { header, report } = response.body.data;
    expect(header.reportType).toBe('reconciliation');
    expect(header.reportTitle).toBe('Smart Meter Communication Reconciliation');
    expect(report.title).toBe('Smart Meter Communication Reconciliation');
    expect(report.selectedSections).toEqual(['execSummary', 'reconciliation', 'unobservedMeters', 'exceptionDetails']);
    expect(Object.keys(report.sections).sort()).toEqual([...report.selectedSections].sort());
    expect(report.matching.uniqueInstalledMeters).toBe(3);
    expect(report.matching.uniqueTelemetryMeters).toBe(3);
    expect(report.matching.matchedInstalledMeters).toBe(2);
    expect(report.matching.installedNotObserved).toBe(1);
    expect(report.matching.telemetryOnlyMeters).toBe(1);
    expect(report.sections.execSummary.status).toBe('ready_with_limitations');
    expect(report.sections.reconciliation.status).toBe('ready');
    expect(report.sections.unobservedMeters.status).toBe('ready');
    expect(report.sections.exceptionDetails.status).toBe('ready');
    expect(report.detailCounts.unobservedMeters).toBe(1);
    expect(report.detailSamples.unobservedMeterIds).toEqual(['MTR003']);
    expect(report.detailSamples.telemetryOnlyMeterIds).toEqual(['MTR004']);
    expect(report.detailTruncated.unobservedMeterIds).toBe(false);
    expect(report.exceptions).toBeUndefined();
    expect(report.unobservedMeterIds).toBeUndefined();
    expect(report.telemetryOnlyMeterIds).toBeUndefined();
    expect(report.completenessNote).toMatch(/complete computed result set/);
  });

  test('honors a custom title and only the selected sections', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const response = await post(ownerToken, basePayload(installation, telemetry, {
      title: 'Quarterly Comms Audit',
      sections: ['reconciliation', 'execSummary'],
    }));

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const { report } = response.body.data;
    expect(report.title).toBe('Quarterly Comms Audit');
    expect(report.selectedSections).toEqual(['execSummary', 'reconciliation']);
    expect(report.sections.unobservedMeters).toBeUndefined();
    expect(report.sections.exceptionDetails).toBeUndefined();
  });

  test('rejects invalid titles and section selections with 400', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const noSections = await post(ownerToken, basePayload(installation, telemetry, { sections: [] }));
    expect(noSections.status).toBe(400);

    const unknownSection = await post(ownerToken, basePayload(installation, telemetry, { sections: ['nope'] }));
    expect(unknownSection.status).toBe(400);
    expect(unknownSection.body.error.message).toContain('Unknown report section');

    const longTitle = await post(ownerToken, basePayload(installation, telemetry, { title: 'x'.repeat(121) }));
    expect(longTitle.status).toBe(400);
    expect(longTitle.body.error.message).toContain('at most 120');
  });

  test('refuses unsupported sections and reports their current statuses (422)', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const response = await post(ownerToken, basePayload(installation, telemetry, { sections: ALL_SECTIONS }));

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('RECONCILIATION_REPORT_NOT_GENERATABLE');
    expect(response.body.error.message).toContain('hesSummary');
    expect(response.body.error.message).toContain('unavailable');
    expect(response.body.data.validation.sections.hesSummary.status).toBe('unavailable');
    expect(response.body.data.validation.sections.registrationAppendix.status).toBe('unavailable');
  });

  test('refuses to generate when blockers exist (zero overlap)', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      originalName: 'installation.csv',
      sheets: [installationSheet([{ meter_id: 'MTR001', installed_on: '2026-01-10' }])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      originalName: 'telemetry.csv',
      sheets: [telemetrySheet([{ meter_id: 'MTR999', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await post(ownerToken, basePayload(installation, telemetry));

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('RECONCILIATION_REPORT_NOT_GENERATABLE');
    expect(response.body.error.message).toContain('blocking issue');
    expect(response.body.data.validation.blockers.length).toBeGreaterThan(0);
  });

  test('fails cleanly for missing datasets and datasets owned by another user', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const missing = await post(ownerToken, basePayload(
      { id: new mongoose.Types.ObjectId().toString() },
      telemetry,
    ));
    expect([400, 403, 404]).toContain(missing.status);
    expect(missing.body.success).toBe(false);

    const crossUser = await post(otherToken, basePayload(installation, telemetry));
    expect([400, 403, 404]).toContain(crossUser.status);
    expect(crossUser.body.success).toBe(false);
  });

  test('requires authentication', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const response = await request(app).post(ENDPOINT).send(basePayload(installation, telemetry));
    expect(response.status).toBe(401);
  });

  test('registration sources never change installed or telemetry totals', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    const registration = await seedDataset({
      ownerId: owner._id,
      originalName: 'registry.csv',
      sheets: [registrationSheet([{ meter_number: 'MTR001', replaced_meter: '' }])],
    });

    const without = await post(ownerToken, basePayload(installation, telemetry));
    const withRegistration = await post(ownerToken, basePayload(installation, telemetry, {
      registration: {
        datasetId: registration.id,
        worksheet: 'Registry',
        fields: { meterNumber: 'meter_number', replacedMeter: 'replaced_meter' },
      },
      sections: SECTIONS_WITH_REGISTRATION,
    }));

    expect(without.status).toBe(200);
    expect(withRegistration.status, JSON.stringify(withRegistration.body)).toBe(200);
    expect(withRegistration.body.data.report.matching.uniqueInstalledMeters).toBe(
      without.body.data.report.matching.uniqueInstalledMeters,
    );
    expect(withRegistration.body.data.report.matching.matchedInstalledMeters).toBe(
      without.body.data.report.matching.matchedInstalledMeters,
    );
    expect(withRegistration.body.data.report.matching.telemetryOnlyMeters).toBe(
      without.body.data.report.matching.telemetryOnlyMeters,
    );
    expect(withRegistration.body.data.report.sections.registrationAppendix.status).toBe('ready_with_limitations');
  });

  test('includes HES and registration sections when valid sources are supplied', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    const hes = await seedDataset({
      ownerId: owner._id,
      originalName: 'hes.csv',
      sheets: [hesFleetSheet([
        { date: '2026-07-14', installed: '3', non_comm: '1' },
        { date: '2026-07-13', installed: '3', non_comm: '2' },
      ])],
    });
    const registration = await seedDataset({
      ownerId: owner._id,
      originalName: 'registry.csv',
      sheets: [registrationSheet([
        { meter_number: 'MTR001', replaced_meter: '' },
        { meter_number: 'MTR002', replaced_meter: 'MTR009' },
      ])],
    });

    const response = await post(ownerToken, basePayload(installation, telemetry, {
      hes: {
        datasetId: hes.id,
        worksheet: 'HES',
        level: 'fleet_aggregate',
        fields: { date: 'date', installed: 'installed', nonCommunicating: 'non_comm' },
      },
      registration: {
        datasetId: registration.id,
        worksheet: 'Registry',
        fields: { meterNumber: 'meter_number', replacedMeter: 'replaced_meter' },
      },
      sections: ALL_SECTIONS,
    }));

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const { report } = response.body.data;
    expect(report.selectedSections).toEqual(ALL_SECTIONS);
    expect(report.sections.hesSummary.status).toBe('ready');
    expect(report.sections.registrationAppendix.status).toBe('ready_with_limitations');
    expect(report.sources.hes.summary.level).toBe('fleet_aggregate');
    expect(report.sources.registration.summary.distinctMeterNumbers).toBe(2);
  });
});

describe('POST /api/reports/reconciliation/report/{format}', () => {
  test('PDF export contains the title, key metrics and matches the JSON values', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    const payload = basePayload(installation, telemetry);

    const json = await post(ownerToken, payload);
    expect(json.status).toBe(200);
    const matching = json.body.data.report.matching;

    const res = await post(ownerToken, payload, '/pdf')
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('reconciliation');
    expect(res.body.slice(0, 4).toString()).toBe('%PDF');

    const pdfText = extractPdfText(res.body);
    const normalized = pdfText.toLowerCase().replace(/\s+/g, '');
    expect(normalized).toContain('smartmetercommunicationreconciliation');
    expect(normalized).toContain('installedvs.telemetryreconciliation');
    expect(pdfText).toContain(String(matching.matchedInstalledMeters));
    expect(pdfText).toContain(`${matching.matchPercentage}%`);
    expect(pdfText).toContain('MTR003');
  });

  test('XLSX export carries per-section sheets and the complete unobserved list beyond the sample limit', async () => {
    const meterIds = Array.from({ length: 30 }, (_, index) => `MTR${String(index + 1).padStart(4, '0')}`);
    const installation = await seedDataset({
      ownerId: owner._id,
      originalName: 'installation.csv',
      sheets: [installationSheet(meterIds.map((id) => ({ meter_id: id, installed_on: '2026-01-10' })))],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      originalName: 'telemetry.csv',
      sheets: [telemetrySheet([
        { meter_id: 'MTR0001', timestamp: '2026-07-14T08:00:00Z' },
        { meter_id: 'MTR0001', timestamp: '2026-07-14T09:00:00Z' },
      ])],
    });
    const payload = basePayload(installation, telemetry);

    const json = await post(ownerToken, payload);
    expect(json.status).toBe(200);
    const report = json.body.data.report;
    expect(report.detailCounts.unobservedMeters).toBe(29);
    expect(report.detailSamples.unobservedMeterIds.length).toBe(20);
    expect(report.detailTruncated.unobservedMeterIds).toBe(true);

    const res = await post(ownerToken, payload, '/xlsx')
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.body.slice(0, 2).toString()).toBe('PK');

    const sheets = await readXlsxFile(res.body);
    const sheetNames = sheets.map((sheet) => sheet.sheet);
    expect(sheetNames).toContain('Executive Summary');
    expect(sheetNames).toContain('Reconciliation');
    expect(sheetNames).toContain('Unobserved Meters');
    expect(sheetNames).toContain('Exception Details');
    expect(sheetNames).not.toContain('HES Communication');
    expect(sheetNames).not.toContain('Registration Appendix');

    const unobservedSheet = sheets.find((sheet) => sheet.sheet === 'Unobserved Meters');
    const idsInSheet = unobservedSheet.data
      .map((row) => row[0])
      .filter((value) => typeof value === 'string' && value.startsWith('MTR'));
    expect(idsInSheet.length).toBe(29);
    expect(idsInSheet).toContain('MTR0030');
    expect(idsInSheet).not.toContain('MTR0001');
  });

  test('CSV export starts with a BOM, has a Section column, and lists every unobserved meter', async () => {
    const meterIds = Array.from({ length: 25 }, (_, index) => `MTR${String(index + 1).padStart(4, '0')}`);
    const installation = await seedDataset({
      ownerId: owner._id,
      originalName: 'installation.csv',
      sheets: [installationSheet(meterIds.map((id) => ({ meter_id: id, installed_on: '2026-01-10' })))],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      originalName: 'telemetry.csv',
      sheets: [telemetrySheet([{ meter_id: 'MTR0001', timestamp: '2026-07-14T08:00:00Z' }])],
    });
    const payload = basePayload(installation, telemetry);

    const res = await post(ownerToken, payload, '/csv');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toContain('Section,Item,Value,Detail');
    expect(res.text).toContain('MTR0025');
    expect(res.text).toContain('not_observed');
    expect(res.text).toContain('Match rate');

    const json = await post(ownerToken, payload);
    expect(res.text).toContain(`${json.body.data.report.matching.matchPercentage}%`);
  });

  test('export endpoints require authentication', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });
    const payload = basePayload(installation, telemetry);

    for (const suffix of ['/pdf', '/csv', '/xlsx']) {
      const response = await request(app).post(`${ENDPOINT}${suffix}`).send(payload);
      expect(response.status).toBe(401);
    }
  });

  test('export endpoints refuse unsupported sections with the same 422 gate', async () => {
    const { installation, telemetry } = await seedStandardScenario({ ownerId: owner._id });

    const response = await post(ownerToken, basePayload(installation, telemetry, { sections: ALL_SECTIONS }), '/pdf');

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('RECONCILIATION_REPORT_NOT_GENERATABLE');
  });
});
