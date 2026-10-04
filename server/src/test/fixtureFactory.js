import writeExcelFile from 'write-excel-file/node';

/** A real Excel date cell, so the reader returns a Date and the date code path is exercised. */
const excelDate = (epochMillis) => ({ value: new Date(epochMillis), type: Date, format: 'dd/mm/yyyy' });

export async function createValidXlsxBuffer() {
  return writeExcelFile([
    {
      sheet: 'Readings',
      data: [
        ['meter_id', 'reading', 'status'],
        ['M-001', 12.5, 'active'],
        ['M-002', 9.25, 'inactive'],
      ],
    },
  ]).toBuffer();
}

/**
 * Minimal SGM telemetry workbook. Field names mirror the real source headers so
 * domain detection resolves the SGM telemetry domain end to end.
 */
export async function createSgmTelemetryBuffer() {
  return writeExcelFile([
    {
      sheet: 'Telemetry',
      data: [
        [
          'Meter ID',
          'Date Rx',
          'Timerx',
          'Record No',
          'Battery Voltage (V)',
          'NB-IoT RSSI',
          'Meter Internal Temperature (\u00b0C)',
          'SOV Status',
          'Account Balance (\u20b9)',
          'E-Balance (\u20b9)',
          'Gas Consumption (m\u00b3)',
          'Tarrif Name',
          'Battery Remove Tamper',
          'SOV Tamper',
          'Excessive Gas Flow',
          'Checksum',
        ],
        ['MTR001', '2026-07-13T10:00:00Z', '10:00:00', 1, 3.60, 88, 30, 'SOV Open', 500, 1000, 0.005, 'Standard', 0, 0, 0, 'ok'],
        ['MTR001', '2026-07-14T12:00:00Z', '12:00:00', 2, 3.50, 0, 42, 'SOV Open', 80, 200, 0.008, 'Standard', 0, 0, 0, 'ok'],
        ['MTR002', '2026-07-14T11:30:00Z', '11:30:00', 3, 3.65, 91, 32, 'SOV Stuck', 1500, 1000, 0.002, 'Standard', 1, 0, 0, 'ok'],
        ['MTR003', '2026-07-13T09:00:00Z', '09:00:00', 4, 0.00, 0, 28, 'SOV Close', 50, 0, 0.000, 'Standard', 1, 1, 0, 'ok'],
      ],
    },
  ]).toBuffer();
}

export async function createMultiSheetAnalyticsBuffer() {
  return writeExcelFile([
    {
      sheet: 'Energy',
      data: [
        ['timestamp', 'site', 'measurement', 'meter id', 'push key usage'],
        ['2026-07-06T00:00:00Z', 'North', 10, 1001, 0],
        ['2026-07-07T00:00:00Z', 'North', 20, 1001, 2],
        ['2026-07-07T00:00:00Z', 'South', 30, 1002, 1],
      ],
    },
    {
      sheet: 'Assets',
      data: [
        ['asset', 'enabled'],
        ['A-1', true],
        ['A-2', false],
      ],
    },
  ]).toBuffer();
}

/**
 * HES communication workbook shaped like the real source: a KPI dashboard sheet,
 * a report with a title row above the header, a pivot sheet with repeated
 * "Row Labels" blocks, a dated aggregate, an installation ledger, and a command
 * log. Only the tabular sheets may become analytics sources.
 */
export async function createHesSourceBuffer() {
  const daillyRows = [['SGM-ATGL-200-2025', 'SGM Net'], [
    'Date/ Parameter',
    'Installed',
    'Comm.',
    'NonComm.',
    'Comm.%',
    'Low Account Balance (<100)',
    'No Gas Consumption',
  ]];

  // Newest dated row first, mirroring a descending daily report.
  const datedRows = [
    { date: [2026, 0, 2], comm: 30, nonComm: 2, rate: 0.9, noGas: 4 },
    { date: [2026, 0, 1], comm: 32, nonComm: 0, rate: 1, noGas: 0 },
    { date: [2025, 11, 31], comm: 32, nonComm: 0, rate: 1, noGas: 0 },
  ];
  for (const entry of datedRows) {
    daillyRows.push([
      excelDate(Date.UTC(entry.date[0], entry.date[1], entry.date[2])),
      32,
      entry.comm,
      entry.nonComm,
      entry.rate,
      0,
      entry.noGas,
    ]);
  }
  // Spill rows carry multi-line detail with no date of their own.
  daillyRows.push([null, null, null, null, null, null, '25000309[INR 67.70]']);

  return writeExcelFile([
    {
      sheet: 'Dashboard',
      data: [
        [null, 'Command Monitoring summary'],
        [null, 'Delivered  & Executed', null, 274],
        [null, 'Aborted', null, 20],
      ],
    },
    { sheet: 'Dailly SGM Report', data: daillyRows },
    {
      sheet: 'Pivot Charts',
      data: [
        ['Row Labels', 'Average of Comm.', null, 'Row Labels', 'Max of NonComm.', null, 'Row Labels', 'Max of Installed'],
        [excelDate(Date.UTC(2026, 0, 2)), 32, null, excelDate(Date.UTC(2026, 0, 2)), 0, null, excelDate(Date.UTC(2026, 0, 2)), 32],
        ['Grand Total', 32, null, 'Grand Total', 0, null, 'Grand Total', 32],
        [null, null, null, null, null, null, null, null],
        ['Row Labels', 'Installed', 'Comm.', 'NonComm.'],
        [excelDate(Date.UTC(2026, 0, 2)), 32, 32, 0],
      ],
    },
    {
      sheet: 'Instalation dates',
      data: [
        ['Date of Installation/  Replacement', 'Days Since Installation/Replacement', 'Customer ID', 'Meter ID', 'Full Name'],
        [excelDate(Date.UTC(2025, 0, 4)), 556, '1000039476', '24000219', 'Nirmit Jani'],
        [excelDate(Date.UTC(2025, 11, 9)), 31, '1000792977', '25000397', 'RAKESHKUMAR MOHANBHAI'],
      ],
    },
    {
      sheet: 'Dashboard_Data',
      data: [
        ['Date/ Parameter', 'Installed', 'Comm.', 'NonComm.', 'Comm.%', 'Low Account Balance (<100)', 'No Gas Consumption'],
        [excelDate(Date.UTC(2026, 0, 2)), 32, 32, 0, 1, 0, 0],
        [excelDate(Date.UTC(2026, 0, 1)), 32, 32, 0, 1, 0, 0],
        [excelDate(Date.UTC(2025, 11, 31)), 32, 30, 2, 0.9, 1, 4],
      ],
    },
    {
      sheet: 'Sheet2',
      data: [
        ['Meter ID', 'Keep/Remove', 'Event Name', 'Status', 'Log DateTime', 'Actions'],
        ['25000247', 'KEEP', 'Add Balance', 'Delivered & Executed', '/Date(1767856817273)/', 0],
        ['25000394', 'KEEP', 'Add Balance', 'Delivered & Executed', '/Date(1767847297000)/', 274],
        ['25000397', 'KEEP', 'Add Balance', 'Completed', '/Date(1767842325000)/', 20],
        ['24000219', 'KEEP', 'Mod Balance', 'Aborted', '/Date(1767836048523)/', null],
      ],
    },
  ]).toBuffer();
}

/** Registration ledger shaped like the real source workbook. */
export async function createGenericCommandLogBuffer() {
  return writeExcelFile([
    {
      sheet: 'Jobs',
      data: [
        ['Command', 'Status', 'Output', 'Duration (s)'],
        ['deploy-app', 'Success', 'build 4021', '38'],
        ['cleanup-cache', 'Success', 'skipped', '1'],
        ['sync-indices', 'Failed', 'timeout', '12'],
      ],
    },
  ]).toBuffer();
}

export async function createRegistrationLedgerBuffer() {
  return writeExcelFile([
    {
      sheet: 'Sheet',
      data: [
        ['CustomerID', 'Meter Number', 'Replaced Meter'],
        ['1000314882', '25000292', '24000208'],
        ['1000082138', '25000348', '24000020'],
        ['1000615190', '24000003', ''],
        ['1000251148', '25000262', '24000218'],
      ],
    },
  ]).toBuffer();
}

/** Presentation-only workbook: no sheet may become an analytics source. */
export async function createPresentationOnlyBuffer() {
  return writeExcelFile([
    {
      sheet: 'Dashboard',
      data: [
        [null, 'Fleet Summary', null, null],
        [null, 'Installed', null, 32],
        [null, 'Communicating', null, 30],
      ],
    },
    {
      sheet: 'Pivot Charts',
      data: [
        ['Row Labels', 'Sum of Comm.', 'Row Labels', 'Max of Installed'],
        ['Grand Total', 32, 'Grand Total', 32],
        [null, null, null, null],
        ['Row Labels', 'Installed', 'Comm.', 'NonComm.'],
        ['Grand Total', 32, 32, 0],
      ],
    },
  ]).toBuffer();
}
