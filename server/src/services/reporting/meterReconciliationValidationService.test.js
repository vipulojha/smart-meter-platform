// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../../app.js';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import AnalyticsChunk from '../../models/AnalyticsChunk.js';
import AnalyticsSheet from '../../models/AnalyticsSheet.js';
import Dataset from '../../models/Dataset.js';
import ParsedDataset from '../../models/ParsedDataset.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';

const ENDPOINT = '/api/reports/reconciliation/validate';
const SECTION_IDS = ['execSummary', 'exceptionDetails', 'hesSummary', 'reconciliation', 'registrationAppendix', 'unobservedMeters'];
const SORTED_SECTION_IDS = [...SECTION_IDS].sort();
const SECTION_STATUSES = ['ready', 'ready_with_limitations', 'needs_attention', 'unavailable'];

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
const tmpDir = path.join(os.tmpdir(), 'recon-validation-tests');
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

const hesSheet = (rows, fields = ['date', 'installed', 'non_comm']) => ({
  sheetName: 'HES',
  fields,
  rows,
});

function postValidation(token, body) {
  return request(app).post(ENDPOINT).set('Authorization', `Bearer ${token}`).send(body);
}

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  owner = await createUser('owner@example.test');
  otherUser = await createUser('other@example.test');
  ownerToken = await login(owner.email);
});

afterAll(async () => {
  for (const storagePath of seededStoragePaths) {
    await fs.rm(storagePath, { force: true });
  }
  await fs.rmdir(tmpDir, { force: true }).catch(() => {});
  await disconnectDatabase();
});

describe('POST /api/reports/reconciliation/validate', () => {
  test('validates source selections end to end and returns the full DTO', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      originalName: 'installation.csv',
      sheets: [installationSheet([
        { meter_id: 'MTR001', installed_on: '2026-01-10' },
        { meter_id: 'MTR002', installed_on: '2026-01-11' },
      ])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      originalName: 'telemetry.csv',
      sheets: [telemetrySheet([
        { meter_id: 'MTR001', timestamp: '2026-07-14T08:00:00Z' },
        { meter_id: 'MTR001', timestamp: '2026-07-14T09:00:00Z' },
        { meter_id: 'MTR002', timestamp: '2026-07-14T10:00:00Z' },
      ])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry, { period: { from: '2026-07-14', to: '2026-07-14' } }),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(SECTION_STATUSES).toContain(data.status);
    expect(Object.keys(data.sections).sort()).toEqual(SORTED_SECTION_IDS);
    for (const sectionId of SECTION_IDS) {
      expect(SECTION_STATUSES).toContain(data.sections[sectionId].status);
      expect(typeof data.sections[sectionId].summary).toBe('string');
    }
    expect(data.sources.installation).toMatchObject({
      datasetId: installation.id,
      worksheet: 'Installation',
      originalName: 'installation.csv',
      selectedFields: { meterId: 'meter_id', installedOn: 'installed_on' },
      rowCount: 2,
    });
    expect(data.sources.installation.summary.uniqueInstalledMeters).toBe(2);
    expect(data.sources.telemetry).toMatchObject({
      datasetId: telemetry.id,
      worksheet: 'Telemetry',
      selectedPeriod: { from: '2026-07-14', to: '2026-07-14' },
      rowCount: 3,
    });
    expect(data.sources.telemetry.summary.uniqueObservedMeters).toBe(2);
    expect(data.matching).toMatchObject({
      status: 'valid',
      trusted: true,
      matchedInstalledMeters: 2,
      installedNotObserved: 0,
      telemetryOnlyMeters: 0,
      identityConfirmed: true,
    });
    expect(data.sections.reconciliation.status).toBe('ready');
    expect(data.mappingConfirmation).toMatchObject({
      confirmed: true,
      selectedIdFields: { installation: 'meter_id', telemetry: 'meter_id' },
    });
    expect(data.warnings.some((warning) => warning.code === 'identity_mapping_not_confirmed')).toBe(false);
    expect(data.blockers).toEqual([]);
  });

  test('accepts different worksheets within one workbook for different roles', async () => {
    const dataset = await seedDataset({
      ownerId: owner._id,
      sheets: [
        installationSheet([
          { meter_id: 'A1', installed_on: '2026-01-01' },
          { meter_id: 'A2', installed_on: '2026-01-02' },
        ]),
        telemetrySheet([{ meter_id: 'A1', timestamp: '2026-07-14T08:00:00Z' }]),
      ],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(dataset),
      telemetry: telemetrySource(dataset),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    expect(response.body.data.matching.matchedInstalledMeters).toBe(1);
    expect(response.body.data.sources.installation.datasetId).toBe(dataset.id);
    expect(response.body.data.sources.telemetry.datasetId).toBe(dataset.id);
  });

  test('rejects missing required source references', async () => {
    const dataset = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([{ meter_id: 'A1', installed_on: '2026-01-01' }])],
    });

    const empty = await postValidation(ownerToken, {});
    expect(empty.status).toBe(400);

    const noTelemetry = await postValidation(ownerToken, { installation: installationSource(dataset) });
    expect(noTelemetry.status).toBe(400);
    expect(noTelemetry.body.error.message).toMatch(/telemetry source is required/i);

    const noInstallation = await postValidation(ownerToken, { telemetry: telemetrySource(dataset) });
    expect(noInstallation.status).toBe(400);

    const noIdField = await postValidation(ownerToken, {
      installation: installationSource(dataset, { fields: { installedOn: 'installed_on' } }),
      telemetry: telemetrySource(dataset),
    });
    expect(noIdField.status).toBe(400);
    expect(noIdField.body.error.message).toMatch(/meter-ID field/i);
  });

  test('requires authentication', async () => {
    const response = await request(app).post(ENDPOINT).send({});
    expect(response.status).toBe(401);
  });

  test('rejects datasets the authenticated user does not own', async () => {
    const foreignInstallation = await seedDataset({
      ownerId: otherUser._id,
      sheets: [installationSheet([{ meter_id: 'A1', installed_on: '2026-01-01' }])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'A1', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(foreignInstallation),
      telemetry: telemetrySource(telemetry),
    });

    expect(response.status).toBe(404);
  });

  test('rejects invalid and unknown dataset references with predictable errors', async () => {
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'A1', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const malformed = await postValidation(ownerToken, {
      installation: installationSource({ id: 'not-an-object-id' }),
      telemetry: telemetrySource(telemetry),
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.message).toMatch(/upload id/i);

    const unknown = await postValidation(ownerToken, {
      installation: installationSource({ id: new mongoose.Types.ObjectId().toString() }),
      telemetry: telemetrySource(telemetry),
    });
    expect(unknown.status).toBe(404);
  });

  test('rejects unknown worksheets and unknown fields', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([{ meter_id: 'A1', installed_on: '2026-01-01' }])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'A1', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const badWorksheet = await postValidation(ownerToken, {
      installation: installationSource(installation, { worksheet: 'Missing' }),
      telemetry: telemetrySource(telemetry),
    });
    expect(badWorksheet.status).toBe(400);
    expect(badWorksheet.body.error.message).toMatch(/Worksheet "Missing"/);

    const badField = await postValidation(ownerToken, {
      installation: installationSource(installation, { fields: { meterId: 'not_a_column' } }),
      telemetry: telemetrySource(telemetry),
    });
    expect(badField.status).toBe(400);
    expect(badField.body.error.message).toMatch(/Unknown field "not_a_column"/);
  });

  test('preserves leading zeros, reports numeric uncertainty and never equates 00412 with 412', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([
        { meter_id: '00412', installed_on: '2026-01-10' },
        { meter_id: '00789', installed_on: '2026-01-11' },
        { meter_id: 412, installed_on: '2026-01-12' },
      ])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([
        { meter_id: '00412', timestamp: '2026-07-14T08:00:00Z' },
      ])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.sources.installation.summary.uniqueInstalledMeters).toBe(3);
    expect(data.sources.installation.summary.suspectNumericIdRecords).toBe(1);
    expect(data.matching.matchedInstalledMeters).toBe(1);
    expect(data.matching.status).toBe('ambiguous');
    expect(data.matching.trusted).toBe(false);
    expect(data.sections.reconciliation.status).toBe('needs_attention');
    expect(data.warnings.some((warning) => warning.code === 'installation_numeric_identifier_risk')).toBe(true);
  });

  test('counts duplicate identifiers once and reports blank identifiers as invalid', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([
        { meter_id: 'M1', installed_on: '2026-01-10' },
        { meter_id: 'M1', installed_on: '2026-01-10' },
        { meter_id: '', installed_on: '2026-01-11' },
        { meter_id: null, installed_on: '2026-01-12' },
      ])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const summary = response.body.data.sources.installation.summary;
    expect(summary.uniqueInstalledMeters).toBe(1);
    expect(summary.invalidIdRecords).toBe(2);
    expect(summary.duplicateInstallationIds).toBe(1);
    expect(response.body.data.warnings.some((warning) => warning.code === 'installation_duplicate_rows')).toBe(true);
  });

  test('reports repeated telemetry records separately from unique observed meters', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([
        { meter_id: 'M1', installed_on: '2026-01-10' },
        { meter_id: 'M2', installed_on: '2026-01-11' },
      ])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([
        { meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' },
        { meter_id: 'M1', timestamp: '2026-07-14T09:00:00Z' },
        { meter_id: 'M1', timestamp: '2026-07-14T10:00:00Z' },
        { meter_id: 'M2', timestamp: '2026-07-14T11:00:00Z' },
      ])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const summary = response.body.data.sources.telemetry.summary;
    expect(summary.usableRecords).toBe(4);
    expect(summary.uniqueObservedMeters).toBe(2);
  });

  test('resolves the latest HES snapshot by maximum date regardless of row order', async () => {
    const rows = [
      { date: '2026-01-15', installed: 30, non_comm: 5 },
      { date: '2026-01-30', installed: 32, non_comm: 10 },
    ];
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([{ meter_id: 'M1', installed_on: '2026-01-10' }])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' }])],
    });
    const forward = await seedDataset({
      ownerId: owner._id,
      originalName: 'hes-forward.csv',
      sheets: [hesSheet(rows)],
    });
    const reversed = await seedDataset({
      ownerId: owner._id,
      originalName: 'hes-reversed.csv',
      sheets: [hesSheet([...rows].reverse())],
    });

    for (const hes of [forward, reversed]) {
      const response = await postValidation(ownerToken, {
        installation: installationSource(installation),
        telemetry: telemetrySource(telemetry),
        hes: { datasetId: hes.id, worksheet: 'HES', level: 'fleet_aggregate', fields: { date: 'date', installed: 'installed', nonCommunicating: 'non_comm' } },
        confirmSameMeterIdentity: true,
      });
      expect(response.status).toBe(200);
      expect(response.body.data.sources.hes.summary.latestDate).toBe('2026-01-30');
      expect(response.body.data.sources.hes.summary.counts).toMatchObject({
        installed: 32,
        communicating: 22,
        nonCommunicating: 10,
        basis: 'latest_valid_hes_aggregate_row',
      });
    }
  });

  test('keeps aggregate HES sources without per-meter status and derives counts only within the same snapshot', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([
        { meter_id: 'M1', installed_on: '2026-01-10' },
        { meter_id: 'M2', installed_on: '2026-01-11' },
        { meter_id: 'M3', installed_on: '2026-01-12' },
      ])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' }])],
    });
    const hes = await seedDataset({
      ownerId: owner._id,
      sheets: [hesSheet([{ date: '2026-01-30', installed: 32, non_comm: 10 }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      hes: { datasetId: hes.id, worksheet: 'HES', level: 'fleet_aggregate', fields: { date: 'date', installed: 'installed', nonCommunicating: 'non_comm' } },
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const summary = response.body.data.sources.hes.summary;
    expect(summary.level).toBe('fleet_aggregate');
    expect(summary.canShowPerMeterStatus).toBe(false);
    expect(summary.uniqueMeters).toBeNull();
    expect(summary.counts.installed).toBe(32);
    expect(summary.counts.communicating).toBe(22);
    expect(summary.counts.basis).toBe('latest_valid_hes_aggregate_row');
  });

  test('reports low overlap as a limitation even with a confirmed mapping', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([
        { meter_id: 'M1', installed_on: '2026-01-10' },
        { meter_id: 'M2', installed_on: '2026-01-11' },
        { meter_id: 'M3', installed_on: '2026-01-12' },
        { meter_id: 'M4', installed_on: '2026-01-13' },
      ])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.matching.matchQuality).toBe('low');
    expect(data.matching.identityConfirmed).toBe(true);
    expect(data.sections.reconciliation.status).toBe('ready_with_limitations');
    expect(data.warnings.some((warning) => warning.code === 'low_match_overlap')).toBe(true);
  });

  test('surfaces zero overlap as a blocker requiring investigation', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([
        { meter_id: 'M1', installed_on: '2026-01-10' },
        { meter_id: 'M2', installed_on: '2026-01-11' },
      ])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M9', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.matching.matchQuality).toBe('zero');
    expect(data.sections.reconciliation.status).toBe('needs_attention');
    expect(data.status).toBe('needs_attention');
    expect(data.blockers.some((blocker) => blocker.code === 'zero_overlap_requires_confirmation')).toBe(true);
  });

  test('warns when identity mapping is not confirmed while keeping counts informational', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([{ meter_id: 'M1', installed_on: '2026-01-10' }])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
    });

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.mappingConfirmation.confirmed).toBe(false);
    expect(data.matching.identityConfirmed).toBe(false);
    expect(data.matching.matchedInstalledMeters).toBe(1);
    expect(data.warnings.some((warning) => warning.code === 'identity_mapping_not_confirmed')).toBe(true);
  });

  test('validates the telemetry period format and reports periods beyond data coverage', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([{ meter_id: 'M1', installed_on: '2026-01-10' }])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const malformed = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry, { period: { from: '07/07/2026' } }),
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.message).toMatch(/YYYY-MM-DD/);

    const notAnObject = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry, { period: '2026-07-07' }),
    });
    expect(notAnObject.status).toBe(400);

    const beyondCoverage = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry, { period: { from: '2026-06-01', to: '2026-06-30' } }),
      confirmSameMeterIdentity: true,
    });
    expect(beyondCoverage.status).toBe(200);
    expect(beyondCoverage.body.data.sources.telemetry.selectedPeriod).toEqual({ from: '2026-06-01', to: '2026-06-30' });
    expect(beyondCoverage.body.data.sources.telemetry.summary.periodWithinCoverage).toBe(false);
    expect(beyondCoverage.body.data.warnings.some((warning) => warning.code === 'telemetry_period_exceeds_data_coverage')).toBe(true);
  });

  test('keeps registration supplementary and unlinked from reconciliation totals', async () => {
    const installationRows = [
      { meter_id: 'M1', installed_on: '2026-01-10' },
      { meter_id: 'M2', installed_on: '2026-01-11' },
    ];
    const telemetryRows = [{ meter_id: 'M1', timestamp: '2026-07-14T08:00:00Z' }];
    const installation = await seedDataset({ ownerId: owner._id, sheets: [installationSheet(installationRows)] });
    const telemetry = await seedDataset({ ownerId: owner._id, sheets: [telemetrySheet(telemetryRows)] });
    const registration = await seedDataset({
      ownerId: owner._id,
      originalName: 'registration.csv',
      sheets: [{
        sheetName: 'Registration',
        fields: ['meter_number', 'replaced_meter'],
        rows: [
          { meter_number: 'M1', replaced_meter: 'M0' },
          { meter_number: 'M2', replaced_meter: '' },
        ],
      }],
    });

    const baseBody = {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    };
    const without = await postValidation(ownerToken, baseBody);
    const withRegistration = await postValidation(ownerToken, {
      ...baseBody,
      registration: {
        datasetId: registration.id,
        worksheet: 'Registration',
        fields: { meterNumber: 'meter_number', replacedMeter: 'replaced_meter' },
      },
    });

    expect(without.status).toBe(200);
    expect(withRegistration.status).toBe(200);
    expect(withRegistration.body.data.matching.matchedInstalledMeters).toBe(without.body.data.matching.matchedInstalledMeters);
    expect(withRegistration.body.data.sources.registration.summary.joinStatus).toBe('not_joined');
    expect(withRegistration.body.data.sources.installation.summary.uniqueInstalledMeters).toBe(2);
    expect(withRegistration.body.data.sections.registrationAppendix.status).toBe('ready_with_limitations');
  });

  test('keeps blockers, warnings and section statuses internally consistent', async () => {
    const installation = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([{ meter_id: 'M1', installed_on: '2026-01-10' }])],
    });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M9', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const data = response.body.data;
    for (const finding of [...data.blockers, ...data.warnings]) {
      expect(finding).toMatchObject({ code: expect.any(String), message: expect.any(String), section: expect.any(String) });
      expect(SECTION_IDS).toContain(finding.section);
    }
    expect(Object.keys(data.sections).sort()).toEqual(SORTED_SECTION_IDS);
    expect(data.sections.execSummary.status).toBe('needs_attention');
    expect(data.status).toBe('needs_attention');
  });

  test('bounds the validation response instead of returning raw meter populations', async () => {
    const manyRows = Array.from({ length: 25 }, (_, index) => ({
      meter_id: `M${String(index + 1).padStart(3, '0')}`,
      installed_on: '2026-01-10',
    }));
    const installation = await seedDataset({ ownerId: owner._id, sheets: [installationSheet(manyRows)] });
    const telemetry = await seedDataset({
      ownerId: owner._id,
      sheets: [telemetrySheet([{ meter_id: 'M001', timestamp: '2026-07-14T08:00:00Z' }])],
    });

    const response = await postValidation(ownerToken, {
      installation: installationSource(installation),
      telemetry: telemetrySource(telemetry),
      confirmSameMeterIdentity: true,
    });

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.unobservedMeters.count).toBe(24);
    expect(data.unobservedMeters.sample.length).toBeLessThanOrEqual(20);
    expect(data.unobservedMeters.truncated).toBe(true);
    expect(JSON.stringify(data)).not.toContain('"records"');
  });

  test('rejects structurally invalid bodies with predictable errors', async () => {
    const dataset = await seedDataset({
      ownerId: owner._id,
      sheets: [installationSheet([{ meter_id: 'A1', installed_on: '2026-01-01' }])],
    });

    const arrayBody = await request(app)
      .post(ENDPOINT)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send([]);
    expect(arrayBody.status).toBe(400);

    const badLevel = await postValidation(ownerToken, {
      installation: installationSource(dataset),
      telemetry: telemetrySource(dataset),
      hes: { datasetId: dataset.id, worksheet: 'Installation', level: 'somewhere', fields: { date: 'installed_on' } },
    });
    expect(badLevel.status).toBe(400);
    expect(badLevel.body.error.message).toMatch(/fleet_aggregate/);

    const blankField = await postValidation(ownerToken, {
      installation: installationSource(dataset, { fields: { meterId: '   ' } }),
      telemetry: telemetrySource(dataset),
    });
    expect(blankField.status).toBe(400);

    const registrationWithoutSource = await postValidation(ownerToken, {
      installation: installationSource(dataset),
      telemetry: telemetrySource(dataset),
      registration: true,
    });
    expect(registrationWithoutSource.status).toBe(400);
    expect(registrationWithoutSource.body.error.message).toMatch(/registration source must be an object/i);
  });
});
