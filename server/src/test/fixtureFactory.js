import writeExcelFile from 'write-excel-file/node';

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
