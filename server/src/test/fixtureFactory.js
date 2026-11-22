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
 * A compact, entirely synthetic SGM telemetry workbook used by the export
 * tests. It carries every column the canonical telemetry resolver can map, and
 * deliberately includes the edge cases the export policy has to handle:
 *
 *  - a gas reading with five decimal places (`0.005724`) that must never be
 *    displayed as `0.00572` or `0.01`
 *  - a running total that must never be substituted for interval gas
 *  - every tamper counter raised on a different meter
 *  - a low battery, a zero battery, an unmeasured signal, a low balance, an
 *    active E-Balance, a high temperature and a stuck valve
 *
 * No customer data and no real meter identifiers are used.
 */
export async function createSyntheticSgmTelemetryBuffer() {
  const header = [
    'Meter ID',
    'Date Rx',
    'Timerx',
    'Record No',
    'Gas Consumption (m3)',
    'Total Consumption (m3)',
    'Account Balance (Rs)',
    'E-Balance (Rs)',
    'SOV Status',
    'Battery Voltage (V)',
    'NB-IoT RSSI (raw)',
    'Meter Internal Temperature (C)',
    'Tarrif Name',
    'Magnet Tamper',
    'Case Tamper',
    'Battery Remove Tamper',
    'SOV Tamper',
    'Unmounted Tamper',
    'Invalid User Login Tamper',
    'Excessive Gas Flow',
    'Checksum',
  ];

  const row = (meter, date, time, record, gas, total, balance, eBalance, sov, battery, rssi, temp, tariff, counters) => [
    meter,
    date,
    time,
    record,
    gas,
    total,
    balance,
    eBalance,
    sov,
    battery,
    rssi,
    temp,
    tariff,
    counters[0], counters[1], counters[2], counters[3], counters[4], counters[5], counters[6],
    'ok',
  ];
  const none = [0, 0, 0, 0, 0, 0, 0];

  const data = [
    header,
    // SYN-001: healthy meter. The gas reading keeps five decimal places.
    row('SYN-001', '2026-07-13', '08:00:00', 1, 0.005724, 1.2, 900, 900, 'SOV Open', 3.6, 88, 30, 'Standard', none),
    row('SYN-001', '2026-07-14', '08:00:00', 2, 0.006125, 1.4, 900, 900, 'SOV Open', 3.6, 87, 30, 'Standard', none),
    // SYN-002: low battery, unmeasured signal, low balance, active E-Balance, stuck valve.
    row('SYN-002', '2026-07-13', '09:00:00', 1, 0.01, 2.1, 80, 200, 'SOV Stuck', 3.5, 0, 31, 'Standard', none),
    row('SYN-002', '2026-07-14', '09:00:00', 2, 0.012, 2.3, 80, 200, 'SOV Stuck', 3.5, 0, 31, 'Standard', none),
    // SYN-003: zero battery and a case tamper counter.
    row('SYN-003', '2026-07-13', '10:00:00', 1, 0, 0.4, 500, 500, 'SOV Close', 0, 70, 29, 'Standard', [0, 1, 0, 0, 0, 0, 0]),
    row('SYN-003', '2026-07-14', '10:00:00', 2, 0, 0.4, 500, 500, 'SOV Close', 0, 70, 29, 'Standard', [0, 2, 0, 0, 0, 0, 0]),
    // SYN-004: magnet and unmounted tamper counters.
    row('SYN-004', '2026-07-13', '11:00:00', 1, 0.02, 3.2, 700, 700, 'SOV Open', 3.7, 75, 32, 'Standard', [1, 0, 0, 0, 2, 0, 0]),
    row('SYN-004', '2026-07-14', '11:00:00', 2, 0.02, 3.4, 700, 700, 'SOV Open', 3.7, 75, 32, 'Standard', [2, 0, 0, 0, 3, 0, 0]),
    // SYN-005: battery remove, SOV, invalid user login and excessive flow counters.
    row('SYN-005', '2026-07-13', '12:00:00', 1, 0.03, 4.1, 600, 600, 'SOV Not Present', 3.8, 65, 30, 'Standard', [0, 0, 1, 1, 0, 1, 1]),
    row('SYN-005', '2026-07-14', '12:00:00', 2, 0.03, 4.3, 600, 600, 'SOV Not Present', 3.8, 65, 30, 'Standard', [0, 0, 2, 2, 0, 2, 2]),
    // SYN-006: high internal temperature and an active E-Balance.
    row('SYN-006', '2026-07-13', '13:00:00', 1, 0.04, 5.1, 300, 0, 'SOV Open', 3.9, 60, 42, 'Standard', none),
    row('SYN-006', '2026-07-14', '13:00:00', 2, 0.04, 5.3, 300, 0, 'SOV Open', 3.9, 60, 42, 'Standard', none),
  ];

  return writeExcelFile([{ sheet: 'Telemetry', data }]).toBuffer();
}

/**
 * A compact, entirely synthetic SGM telemetry workbook used by the export
 * tests. Field names mirror the real source headers so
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
        ['SYN-101', '2026-07-13T10:00:00Z', '10:00:00', 1, 3.60, 88, 30, 'SOV Open', 500, 1000, 0.005, 'Standard', 0, 0, 0, 'ok'],
        ['SYN-101', '2026-07-14T12:00:00Z', '12:00:00', 2, 3.50, 0, 42, 'SOV Open', 80, 200, 0.008, 'Standard', 0, 0, 0, 'ok'],
        ['SYN-102', '2026-07-14T11:30:00Z', '11:30:00', 3, 3.65, 91, 32, 'SOV Stuck', 1500, 1000, 0.002, 'Standard', 1, 0, 0, 'ok'],
        ['SYN-103', '2026-07-13T09:00:00Z', '09:00:00', 4, 0.00, 0, 28, 'SOV Close', 50, 0, 0.000, 'Standard', 1, 1, 0, 'ok'],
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
  daillyRows.push([null, null, null, null, null, null, 'SYN-009[INR 67.70]']);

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
        [excelDate(Date.UTC(2025, 0, 4)), 556, 'SYN-CUST-001', 'SYN-001', 'SYN Customer One'],
        [excelDate(Date.UTC(2025, 11, 9)), 31, 'SYN-CUST-002', 'SYN-002', 'SYN Customer Two'],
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
        ['SYN-003', 'KEEP', 'Add Balance', 'Delivered & Executed', '/Date(1767856817273)/', 0],
        ['SYN-004', 'KEEP', 'Add Balance', 'Delivered & Executed', '/Date(1767847297000)/', 274],
        ['SYN-002', 'KEEP', 'Add Balance', 'Completed', '/Date(1767842325000)/', 20],
        ['SYN-001', 'KEEP', 'Mod Balance', 'Aborted', '/Date(1767836048523)/', null],
      ],
    },
  ]).toBuffer();
}

/**
 * A synthetic telemetry workbook that exercises the numeric edges and an
 * ambiguous column.
 *
 *  - a very large measurement (1,234,567,890,123.45) that must survive the
 *    export without losing its value
 *  - a very small measurement (1e-9) that must never be displayed as zero
 *  - a negative balance and a zero measurement
 *  - two columns with the same header, so the canonical resolver reports the
 *    field as ambiguous instead of guessing which one carries the counter
 *
 * Every identifier is synthetic.
 */
export async function createSyntheticEdgeCaseTelemetryBuffer() {
  const header = [
    'Meter ID',
    'Date Rx',
    'Timerx',
    'Record No',
    'Gas Consumption (m3)',
    'Total Consumption (m3)',
    'Account Balance (Rs)',
    'E-Balance (Rs)',
    'SOV Status',
    'Battery Voltage (V)',
    'NB-IoT RSSI (raw)',
    'Meter Internal Temperature (C)',
    'Tarrif Name',
    'Magnet Tamper',
    'Magnet Tamper',
    'Case Tamper',
    'Battery Remove Tamper',
    'SOV Tamper',
    'Unmounted Tamper',
    'Invalid User Login Tamper',
    'Excessive Gas Flow',
    'Checksum',
  ];

  const data = [
    header,
    ['SYN-201', '2026-07-14', '08:00:00', 1, 0.005724, 1234567890123.45, 1234567890123.45, 900, 'SOV Open', 3.6, 88, 30, 'Standard', 0, 0, 0, 0, 0, 0, 0, 'ok'],
    ['SYN-202', '2026-07-14', '09:00:00', 2, 0.000000001, 0, -50, 0, 'SOV Open', 3.6, 88, 0, 'Standard', 1, 2, 0, 0, 0, 0, 0, 'ok'],
  ];

  return writeExcelFile([{ sheet: 'Telemetry', data }]).toBuffer();
}

/**
 * A synthetic telemetry workbook that omits several telemetry columns, so the
 * canonical resolver reports those fields as unresolved rather than binding
 * them to the wrong column.
 */
export async function createSyntheticIncompleteTelemetryBuffer() {
  const header = [
    'Meter ID',
    'Date Rx',
    'Timerx',
    'Record No',
    'Gas Consumption (m3)',
    'Account Balance (Rs)',
    'SOV Status',
    'Battery Voltage (V)',
    'Tarrif Name',
  ];

  const data = [
    header,
    ['SYN-301', '2026-07-14', '08:00:00', 1, 0.01, 900, 'SOV Open', 3.6, 'Standard'],
    ['SYN-302', '2026-07-14', '09:00:00', 2, 0.02, 800, 'SOV Close', 3.5, 'Standard'],
  ];

  return writeExcelFile([{ sheet: 'Telemetry', data }]).toBuffer();
}

/** A workbook with a header row and no data rows. */
export async function createEmptyWorkbookBuffer() {
  return writeExcelFile([
    { sheet: 'Telemetry', data: [['Meter ID', 'Date Rx', 'Gas Consumption (m3)']] },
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
        ['SYN-CUST-003', 'SYN-005', 'SYN-006'],
        ['SYN-CUST-004', 'SYN-007', 'SYN-008'],
        ['SYN-CUST-005', 'SYN-009', ''],
        ['SYN-CUST-006', 'SYN-010', 'SYN-012'],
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
