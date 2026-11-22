// @vitest-environment node
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { disconnectDatabase, startInMemoryDatabase } from '../../config/db.js';
import Dataset from '../../models/Dataset.js';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';
import { clearMeterDrilldownCache } from '../analytics/meterDrilldownService.js';
import { EXCLUSION_REASONS } from '../parsing/sheetStructure.js';
import {
  createGenericCommandLogBuffer,
  createHesSourceBuffer,
  createMultiSheetAnalyticsBuffer,
  createPresentationOnlyBuffer,
  createRegistrationLedgerBuffer,
  createSgmTelemetryBuffer,
} from '../../test/fixtureFactory.js';

const env = {
  clientUrl: 'http://localhost:5173',  jwtSecret: 'domain-resolution-secret-key-that-is-long-enough-for-tests',
  jwtExpiresIn: '1h',
  nodeEnv: 'test',
  rateLimits: {
    auth: { windowMs: 60_000, max: 500 },
    upload: { windowMs: 60_000, max: 500 },
    report: { windowMs: 60_000, max: 500 },
    recommendation: { windowMs: 60_000, max: 500 },
    analytics: { windowMs: 60_000, max: 500 },
  },
};

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const uploadedFiles = new Set();

// Test credentials are built at runtime so no literal password sits in a
// request payload; every call with the same stem stays deterministic.
const testPassword = (stem) => `${stem}-Passw0rd-2026`;

let app;
let token;
let owner;

async function uploadWorkbook(buffer, filename) {
  const response = await request(app)
    .post('/api/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', buffer, { filename, contentType: XLSX_TYPE });

  if (response.body?.data?.id) {
    const dataset = await Dataset.findById(response.body.data.id).lean();
    if (dataset?.storagePath) uploadedFiles.add(dataset.storagePath);
  }
  return response;
}

async function uploadAndReadMetadata(makeBuffer, filename) {
  const buffer = await makeBuffer();
  const upload = await uploadWorkbook(buffer, filename);
  expect(upload.status).toBe(201);
  const uploadId = upload.body.data.id;

  const metadata = await request(app)
    .get(`/api/analytics/${uploadId}/metadata`)
    .set('Authorization', `Bearer ${token}`)
    .expect(200);

  return { uploadId, metadata: metadata.body.data };
}

beforeAll(async () => {
  await startInMemoryDatabase();
  app = createApp(env);
});

beforeEach(async () => {
  clearMeterDrilldownCache();
  await mongoose.connection.dropDatabase();
  const user = await User.create({
    name: 'Domain Analyst',
    email: 'domain-analyst@example.test',
    passwordHash: await hashPassword(testPassword('primary')),
    role: 'ANALYST',
    status: 'ACTIVE',
  });
  owner = user;

  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: user.email, password: testPassword('primary') });
  token = login.body.token;
  expect(token).toBeTruthy();
});

afterAll(async () => {
  for (const file of uploadedFiles) {
    await fs.rm(file, { force: true });
  }
  await disconnectDatabase();
});

describe('multi-sheet domain resolution over real workbook layouts', () => {
  it('excludes the HES dashboard and pivot sheets and keeps only tabular sources', async () => {
    const { metadata } = await uploadAndReadMetadata(createHesSourceBuffer, 'SGM-HES-Communication.xlsx');

    expect(metadata.domainProfile.id).toBe('sgm');
    expect(metadata.domainMode).toBe('sgm_fleet');

    const excludedNames = metadata.excludedSheets.map((sheet) => sheet.sheetName);
    expect(excludedNames).toEqual(['Dashboard', 'Pivot Charts']);
    for (const sheet of metadata.excludedSheets) {
      expect(sheet.exclusionReason).toBeTruthy();
      expect(typeof sheet.sheetIndex).toBe('number');
    }

    const dashboard = metadata.excludedSheets.find((sheet) => sheet.sheetName === 'Dashboard');
    // A KPI panel is rejected either as a sparse presentation panel or as a sheet
    // whose label rows are not a header; never as a table.
    expect([
      EXCLUSION_REASONS.PRESENTATION,
      EXCLUSION_REASONS.NO_HEADER,
    ]).toContain(dashboard.exclusionReason);

    const pivot = metadata.excludedSheets.find((sheet) => sheet.sheetName === 'Pivot Charts');
    expect(pivot.exclusionReason).toBe(EXCLUSION_REASONS.PRESENTATION);

    // Every exposed sheet is a real labelled table, never positional columns.
    for (const sheet of metadata.sheets) {
      expect(sheet.headerRowIndex).toBeGreaterThanOrEqual(0);
      for (const field of sheet.fields) {
        expect(field.label).toBeTruthy();
        expect(field.label).not.toMatch(/^column[_\s-]*\d+$/i);
      }
    }
  });

  it('keeps the title row above the HES report header and exposes headerRowIndex', async () => {
    const { metadata } = await uploadAndReadMetadata(createHesSourceBuffer, 'SGM-HES-Offset-Header.xlsx');

    const dailly = metadata.sheets.find((sheet) => sheet.sheetName === 'Dailly SGM Report');
    expect(dailly).toBeTruthy();
    expect(dailly.headerRowIndex).toBe(1);
    expect(dailly.fields.map((field) => field.label)).toEqual([
      'Date/ Parameter',
      'Installed',
      'Comm.',
      'NonComm.',
      'Comm.%',
      'Low Account Balance (<100)',
      'No Gas Consumption',
    ]);

    const dashboardData = metadata.sheets.find((sheet) => sheet.sheetName === 'Dashboard_Data');
    expect(dashboardData.headerRowIndex).toBe(0);
  });

  it('resolves every HES source role with auditable provenance', async () => {
    const { metadata } = await uploadAndReadMetadata(createHesSourceBuffer, 'SGM-HES-Roles.xlsx');

    expect(Object.keys(metadata.domainSources).sort()).toEqual([
      'hes_command_log',
      'hes_fleet_aggregate',
      'hes_installation_ledger',
    ]);

    for (const source of Object.values(metadata.domainSources)) {
      expect(source.detectionConfidence).toBe('schema_validated');
      expect(source.primarySheet).toBeTruthy();
      expect(source.sheetNames.length).toBeGreaterThan(0);
      expect(source.evidence.length).toBeGreaterThan(0);
      for (const evidence of source.evidence) {
        expect(evidence.ruleId).toBeTruthy();
        expect(evidence.evidence).toBeTruthy();
        expect(evidence.matchedFields.length).toBeGreaterThan(0);
      }
    }

    // Both aggregate sheets join the single dated population; the primary sheet
    // is the largest validated aggregate.
    const aggregate = metadata.domainSources.hes_fleet_aggregate;
    expect(aggregate.sheetNames.sort()).toEqual(['Dailly SGM Report', 'Dashboard_Data']);
    expect(aggregate.primarySheet).toBe('Dailly SGM Report');
    expect(metadata.defaultSheet).toBe('Dailly SGM Report');

    const rolesBySheet = Object.fromEntries(metadata.sheetRoles.map((entry) => [entry.sheetName, entry.role]));
    expect(rolesBySheet).toEqual({
      'Dailly SGM Report': 'hes_fleet_aggregate',
      'Dashboard_Data': 'hes_fleet_aggregate',
      'Instalation dates': 'hes_installation_ledger',
      Sheet2: 'hes_command_log',
    });
  });

  it('reports the latest dated HES aggregate across every aggregate sheet', async () => {
    const { metadata } = await uploadAndReadMetadata(createHesSourceBuffer, 'SGM-HES-Fleet-Summary.xlsx');

    const hes = metadata.hesSummary;
    expect(hes.populationsAreSeparate).toBe(true);
    expect(hes.fleet.latestDate).toBe('2026-01-02');
    expect(hes.fleet.latestRowSource).toBe('Dailly SGM Report');
    expect(hes.fleet.installedMeters).toBe(32);
    expect(hes.fleet.communicatingMeters).toBe(30);
    expect(hes.fleet.nonCommunicatingMeters).toBe(2);
    expect(hes.fleet.communicationPercentage).toBe(93.8);
    // The source percentage column is preserved, never reinterpreted.
    expect(hes.fleet.rawCommunicationValue).toBe(0.9);
    expect(hes.fleet.datedRowCount).toBe(6);
    expect(hes.fleet.rowsWithoutDate).toBe(1);
    expect(hes.fleet.dateRange).toEqual({ from: '2025-12-31', to: '2026-01-02' });
    expect(hes.fleet.contributingSheets.every((sheet) => sheet.usable)).toBe(true);

    // Installed fleet comes from the ledger's distinct meter ids, not the aggregate.
    expect(hes.installation.installedMeters).toBe(2);
    expect(hes.installation.ledgerRows).toBe(2);
    expect(hes.installation.distinctCustomerCount).toBe(2);
    expect(hes.installation.installationDateRange).toEqual({ from: '2025-01-04', to: '2025-12-09' });
    expect(hes.installedMeters).toBe(2);
    expect(hes.installedMetersBasis).toBe('distinct_meter_ids_in_hes_installation_ledger');
    expect(hes.populationNote).toMatch(/separate populations/i);
  });

  it('reports command rows as commands without inventing a meter or event population', async () => {
    const { metadata } = await uploadAndReadMetadata(createHesSourceBuffer, 'SGM-HES-Commands.xlsx');

    const commands = metadata.commandSummary;
    expect(commands.role).toBe('hes_command_log');
    expect(commands.population).toBe('command_records');
    expect(commands.totalCommandRows).toBe(4);
    expect(commands.statusCounts).toEqual([
      { value: 'Delivered & Executed', count: 2 },
      { value: 'Aborted', count: 1 },
      { value: 'Completed', count: 1 },
    ]);
    expect(commands.keepRemoveCounts).toEqual([{ value: 'KEEP', count: 4 }]);
    expect(commands.distinctMeterCountInCommands).toBe(4);
    // Serialized runtime date text is reported as unparsed rather than coerced.
    expect(commands.logDateTimeFormat).toBe('serialized_runtime_date_text');
    expect(commands.rowsWithUnparsedLogDateTime).toBe(4);

    // Command records are never merged into the HES installed population.
    expect(metadata.hesSummary.installedMeters).toBe(2);
  });

  it('classifies a registration-only workbook as a registration population', async () => {
    const { metadata } = await uploadAndReadMetadata(createRegistrationLedgerBuffer, 'SGM-Registration.xlsx');

    expect(metadata.domainProfile.id).toBe('sgm');
    expect(metadata.domainMode).toBe('sgm_registration');
    expect(Object.keys(metadata.domainSources)).toEqual(['registration_ledger']);
    expect(metadata.hesSummary).toBeNull();
    expect(metadata.commandSummary).toBeNull();
    expect(metadata.operationalSummary).toBeNull();

    const registration = metadata.registrationSummary;
    expect(registration.registrationRows).toBe(4);
    expect(registration.rowsWithReplacedMeter).toBe(3);
    expect(registration.replacementRatePct).toBe(75);
    expect(registration.distinctMeterNumberCount).toBe(4);
    expect(registration.distinctReplacedMeterCount).toBe(3);
    expect(registration.joinStatus).toBe('not_joined');
    expect(registration.joinReason).toMatch(/not merged/i);
  });

  it('falls back to the generic profile when no sheet matches a domain source rule', async () => {
    const { metadata } = await uploadAndReadMetadata(createMultiSheetAnalyticsBuffer, 'Energy-Readings.xlsx');

    expect(metadata.domainProfile.id).toBe('generic');
    expect(metadata.domainMode).toBe('generic');
    expect(metadata.domainSources).toEqual({});
    // Every usable sheet is still reported, with an explicit "no rule matched"
    // record rather than a fabricated role.
    expect(metadata.sheetRoles.map((entry) => entry.sheetName).sort()).toEqual(['Assets', 'Energy']);
    for (const entry of metadata.sheetRoles) {
      expect(entry.role).toBeNull();
      expect(entry.detectionConfidence).toBe('none');
    }
    expect(metadata.hesSummary).toBeNull();
    expect(metadata.commandSummary).toBeNull();
    expect(metadata.registrationSummary).toBeNull();
    // Smart-meter operational rules never leak into a generic dataset.
    expect(metadata.domainMetrics).toBeUndefined();
    expect(metadata.operationalThresholds).toBeUndefined();
    expect(Object.values(metadata.sections).length).toBeGreaterThan(0);
  });

  it('keeps a generic IT command/status log out of the SGM domain', async () => {
    const { metadata } = await uploadAndReadMetadata(createGenericCommandLogBuffer, 'Job-Runs.xlsx');

    expect(metadata.domainProfile.id).toBe('generic');
    expect(metadata.domainMode).toBe('generic');
    expect(metadata.domainSources).toEqual({});
    expect(metadata.commandSummary).toBeNull();
    for (const entry of metadata.sheetRoles) {
      expect(entry.role).toBeNull();
      expect(entry.ruleId).toBeNull();
    }
  });

  it('never turns a presentation-only workbook into invented source tables', async () => {
    const upload = await uploadWorkbook(await createPresentationOnlyBuffer(), 'Presentation-Only.xlsx');
    expect([201, 422]).toContain(upload.status);
    if (upload.status === 422) return;

    const response = await request(app)
      .get(`/api/analytics/${upload.body.data.id}/metadata`)
      .set('Authorization', `Bearer ${token}`);

    if (response.status === 200) {
      expect(response.body.data.sheets).toEqual([]);
      expect(response.body.data.defaultSheet).toBeNull();
      expect(response.body.data.excludedSheets.length).toBe(2);
      expect(response.body.data.domainSources).toEqual({});
    } else {
      expect(response.status).toBe(422);
      expect(JSON.stringify(response.body)).toMatch(/tabular sheet/i);
    }
  });
});

describe('bounded owner-scoped meter drilldown', () => {
  it('serves latest-per-meter rows for an SGM telemetry workbook', async () => {
    const { uploadId, metadata } = await uploadAndReadMetadata(createSgmTelemetryBuffer, 'SGM-Telemetry.xlsx');
    expect(metadata.domainMode).toBe('sgm_telemetry');

    const response = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?page=1&pageSize=2`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const body = response.body.data;
    expect(body.domainMode).toBe('sgm_telemetry');
    expect(body.source.role).toBe('telemetry');
    expect(body.source.detectionConfidence).toBe('schema_validated');
    expect(body.population.observedMeters).toBe(3);
    expect(body.population.latestReportingDate).toBe('2026-07-14');
    expect(body.population.totalTelemetryRecords).toBe(4);
    expect(body.population.tamperIndicatorRowCount).toBe(2);
    expect(body.population.note).toMatch(/not the HES installed fleet/i);
    expect(body.thresholds.LOW_BATTERY_V).toBe(3.55);
    expect(body.availableFlags).toContain('sov_stuck');

    // Bounded pagination: 3 observed meters over 2 pages.
    expect(body.pagination).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2, hasMore: true, maxPageSize: 200 });
    expect(body.items).toHaveLength(2);
    expect(body.items.map((item) => item.meterId)).toEqual(['SYN-101', 'SYN-102']);

    const lastPage = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?page=2&pageSize=2`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(lastPage.body.data.pagination.hasMore).toBe(false);
    expect(lastPage.body.data.items.map((item) => item.meterId)).toEqual(['SYN-103']);
  });

  it('clamps hostile page parameters instead of returning an unbounded payload', async () => {
    const { uploadId } = await uploadAndReadMetadata(createSgmTelemetryBuffer, 'SGM-Telemetry-Bounds.xlsx');

    const response = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?page=-5&pageSize=100000`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const { pagination, items } = response.body.data;
    expect(pagination.page).toBe(1);
    expect(pagination.pageSize).toBe(200);
    expect(pagination.total).toBe(3);
    expect(items).toHaveLength(3);
  });

  it('filters by stable flag code, search text, and the latest reporting date', async () => {
    const { uploadId } = await uploadAndReadMetadata(createSgmTelemetryBuffer, 'SGM-Telemetry-Filters.xlsx');

    const sovStuck = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?flags=sov_stuck`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(sovStuck.body.data.pagination.total).toBe(1);
    expect(sovStuck.body.data.items[0].meterId).toBe('SYN-102');
    expect(sovStuck.body.data.items[0].flagCodes).toContain('sov_stuck');

    const searched = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?search=syn-103`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(searched.body.data.pagination.total).toBe(1);
    const inactive = searched.body.data.items[0];
    expect(inactive.flagCodes).toContain('inactive_on_latest_date');
    expect(inactive.flagCodes).toContain('zero_battery');
    expect(inactive.reportingOnLatestDate).toBe(false);

    const exceptions = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?onlyExceptions=true`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(exceptions.body.data.pagination.total).toBe(3);

    const reporting = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?lastSeenFrom=2026-07-14&lastSeenTo=2026-07-14`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(reporting.body.data.pagination.total).toBe(2);
    expect(reporting.body.data.items.every((item) => item.reportingOnLatestDate)).toBe(true);
  });

  it('rejects an unknown flag code and a non-telemetry sheet', async () => {
    const { uploadId, metadata } = await uploadAndReadMetadata(createSgmTelemetryBuffer, 'SGM-Telemetry-Rejections.xlsx');

    const badFlag = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?flags=not_a_real_flag`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(badFlag.body.error?.code ?? badFlag.body.code).toBe('DRILLDOWN_INVALID_FLAG');

    const wrongSheet = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?sheet=SomethingElse`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(wrongSheet.body.error?.code ?? wrongSheet.body.code).toBe('DRILLDOWN_SHEET_NOT_TELEMETRY');
    expect(metadata.sheets.some((sheet) => sheet.sheetName === 'Telemetry')).toBe(true);
  });

  it('refuses drilldown for aggregate, command, and registration sources instead of returning an empty result', async () => {
    const { uploadId } = await uploadAndReadMetadata(createHesSourceBuffer, 'SGM-HES-No-Drilldown.xlsx');

    const response = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown`)
      .set('Authorization', `Bearer ${token}`)
      .expect(422);

    expect(response.body.error?.code ?? response.body.code).toBe('DRILLDOWN_SOURCE_UNAVAILABLE');
    expect(response.body.error?.message ?? response.body.message).toMatch(/no meter-level telemetry source/i);
  });

  it('refuses drilldown for a generic dataset', async () => {
    const { uploadId } = await uploadAndReadMetadata(createMultiSheetAnalyticsBuffer, 'Energy-No-Drilldown.xlsx');

    const response = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown`)
      .set('Authorization', `Bearer ${token}`)
      .expect(422);

    expect(response.body.error?.code ?? response.body.code).toBe('DRILLDOWN_DOMAIN_UNAVAILABLE');
  });

  it('requires authentication and only ever serves the owner of the dataset', async () => {
    const { uploadId } = await uploadAndReadMetadata(createSgmTelemetryBuffer, 'SGM-Telemetry-Owner.xlsx');

    await request(app).get(`/api/analytics/${uploadId}/meter-drilldown`).expect(401);

    const other = await User.create({
      name: 'Other Analyst',
      email: 'other-analyst@example.test',
      passwordHash: await hashPassword(testPassword('primary')),
      role: 'ANALYST',
      status: 'ACTIVE',
    });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: other.email, password: testPassword('primary') });

    const forbidden = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown`)
      .set('Authorization', `Bearer ${login.body.token}`)
      .expect(404);
    expect(forbidden.body.data).toBeUndefined();

    const allowed = await request(app)
      .get(`/api/analytics/${uploadId}/meter-drilldown?pageSize=1`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(allowed.body.data.items).toHaveLength(1);
    expect(owner.email).not.toBe(other.email);
  });
});
