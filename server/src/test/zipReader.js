import { inflateRawSync } from 'node:zlib';

/**
 * A minimal zip reader, used by the export tests to inspect the produced
 * workbook XML directly. It reads the central directory, which always carries
 * the entry sizes, so it does not depend on how an entry was written.
 */
export function readZipEntries(buffer) {
  let eocd = -1;
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
  }
  if (eocd === -1) throw new Error('not a zip container');

  const entryCount = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();

  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);

    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, {
      method,
      compressedSize,
      read: () => {
        const raw = buffer.subarray(dataStart, dataStart + compressedSize);
        return method === 0 ? raw.toString('utf8') : inflateRawSync(raw).toString('utf8');
      },
    });

    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

/** The XML of every worksheet in a workbook, keyed by sheet part name. */
export function worksheetXml(buffer) {
  const entries = readZipEntries(buffer);
  const sheets = new Map();
  for (const [name, entry] of entries) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) sheets.set(name, entry.read());
  }
  return { entries, sheets };
}
