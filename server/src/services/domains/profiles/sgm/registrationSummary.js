import { iterateSheetRows, resolveSourceFields, toText } from '../../sheetReader.js';

const REGISTRATION_FIELD_SPECS = {
  customerId: [/^customer\s*id$/i, /^customer/i, /customer/i],
  meterNumber: [/^meter\s*number$/i, /meter.*(id|number|no)/i],
  replacedMeter: [/^replaced\s*meter$/i, /replaced/i],
};

/**
 * Registration ledger counts.
 *
 * The ledger is reported on its own population. Customer identifiers are not
 * treated as a validated key for joining registration records to telemetry or
 * HES meter records.
 */
export async function computeRegistrationSummary(uploadId, sourceRef) {
  const documents = sourceRef.sheetDocuments || [];
  if (!documents.length) return null;

  let totalRows = 0;
  let rowsWithReplacedMeter = 0;
  const meterNumbers = new Set();
  const replacedMeters = new Set();
  const customerIds = new Set();
  const replacedValues = new Map();

  for (const sheet of documents) {
    const fields = resolveSourceFields(sheet, REGISTRATION_FIELD_SPECS);
    if (!fields.customerId.key) continue;

    for await (const row of iterateSheetRows(uploadId, sheet.sheetName)) {
      const customerId = toText(row[fields.customerId.key]);
      if (!customerId) continue;
      totalRows += 1;
      customerIds.add(customerId);

      if (fields.meterNumber.key) {
        const meterNumber = toText(row[fields.meterNumber.key]);
        if (meterNumber) meterNumbers.add(meterNumber);
      }

      if (fields.replacedMeter.key) {
        const replaced = toText(row[fields.replacedMeter.key]);
        if (replaced) {
          rowsWithReplacedMeter += 1;
          replacedMeters.add(replaced);
          replacedValues.set(replaced, (replacedValues.get(replaced) || 0) + 1);
        }
      }
    }
  }

  if (!totalRows) return null;

  return {
    source: 'SGM registration ledger',
    role: 'registration_ledger',
    registrationRows: totalRows,
    rowsWithReplacedMeter,
    replacementRatePct: Number(((rowsWithReplacedMeter / totalRows) * 100).toFixed(1)),
    distinctCustomerCount: customerIds.size,
    distinctMeterNumberCount: meterNumbers.size,
    distinctReplacedMeterCount: replacedMeters.size,
    mostReplacedMeters: [...replacedValues.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([meterNumber, count]) => ({ meterNumber, count })),
    joinStatus: 'not_joined',
    joinReason:
      'No validated customer/meter key relationship exists between the registration ledger and telemetry or HES records, so ledger rows are not merged into any meter population.',
    population: 'registration_records',
  };
}
