import { Buffer } from 'node:buffer';
import fs from 'node:fs/promises';
import zlib from 'node:zlib';

/**
 * Pre-parse safety check for XLSX (ZIP) uploads. The XLSX reader inflates
 * every sheet fully into memory, so a small "zip bomb" (for example 1.7 MB
 * that inflates to 200 MB) can exhaust the server process. This guard walks
 * the ZIP central directory and inflates each entry as a stream, counting the
 * bytes actually produced, so forged size fields cannot hide a bomb. Nothing
 * is written to disk and memory use stays at one stream chunk.
 */

// A real 25 MB workbook rarely inflates past ~150 MB; parsing more than that
// would already cost the server well over a gigabyte of memory.
export const MAX_XLSX_UNCOMPRESSED_BYTES = 150 * 1024 * 1024;
export const MAX_XLSX_ENTRIES = 5000;

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const LOCAL_FILE_HEADER = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED_FLAG = 0x1;

export async function assertSafeXlsxArchive(filePath, {
  maxUncompressedBytes = MAX_XLSX_UNCOMPRESSED_BYTES,
  maxEntries = MAX_XLSX_ENTRIES,
} = {}) {
  const archive = await fs.readFile(filePath);
  const entries = readCentralDirectory(archive);
  if (entries.length > maxEntries) {
    throw guardError('The workbook contains too many parts.');
  }

  let total = 0;
  for (const entry of entries) {
    if (isUnsafeEntryName(entry.name)) {
      throw guardError('The workbook contains an unsafe entry.');
    }
    if (entry.flags & ENCRYPTED_FLAG) {
      throw unreadable();
    }
    const data = entryData(archive, entry);
    total += await inflatedSize(data, entry.method, maxUncompressedBytes - total);
    if (total > maxUncompressedBytes) {
      throw tooLarge();
    }
  }
}

function readCentralDirectory(archive) {
  const endOffset = findEndOfCentralDirectory(archive);
  const count = archive.readUInt16LE(endOffset + 10);
  const size = archive.readUInt32LE(endOffset + 12);
  let offset = archive.readUInt32LE(endOffset + 16);
  // 0xFFFF / 0xFFFFFFFF mean ZIP64, which no genuine 25 MB workbook needs.
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff || offset + size > endOffset) {
    throw unreadable();
  }

  const entries = [];
  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > archive.length || archive.readUInt32LE(offset) !== CENTRAL_FILE_HEADER) {
      throw unreadable();
    }
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    entries.push({
      flags: archive.readUInt16LE(offset + 8),
      method: archive.readUInt16LE(offset + 10),
      compressedSize: archive.readUInt32LE(offset + 20),
      localOffset: archive.readUInt32LE(offset + 42),
      name: archive.toString('utf8', offset + 46, offset + 46 + nameLength),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function findEndOfCentralDirectory(archive) {
  // The record is 22 bytes plus a comment of at most 65535 bytes.
  const earliest = Math.max(0, archive.length - 22 - 0xffff);
  for (let offset = archive.length - 22; offset >= earliest; offset -= 1) {
    if (archive.readUInt32LE(offset) === END_OF_CENTRAL_DIRECTORY) return offset;
  }
  throw unreadable();
}

function entryData(archive, entry) {
  const local = entry.localOffset;
  if (local + 30 > archive.length || archive.readUInt32LE(local) !== LOCAL_FILE_HEADER) {
    throw unreadable();
  }
  const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
  const end = start + entry.compressedSize;
  if (end > archive.length) {
    throw unreadable();
  }
  return archive.subarray(start, end);
}

function inflatedSize(data, method, remaining) {
  if (method === STORED) return Promise.resolve(data.length);
  if (method !== DEFLATED) return Promise.reject(unreadable());

  return new Promise((resolve, reject) => {
    const inflater = zlib.createInflateRaw();
    let produced = 0;
    let settled = false;
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    inflater.on('data', (chunk) => {
      produced += chunk.length;
      if (produced > remaining) {
        inflater.destroy();
        settle(reject, tooLarge());
      }
    });
    inflater.on('end', () => settle(resolve, produced));
    inflater.on('error', () => settle(reject, unreadable()));
    inflater.end(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  });
}

function isUnsafeEntryName(name) {
  return name.includes('\0')
    || name.startsWith('/')
    || name.startsWith('\\')
    || /^[A-Za-z]:/.test(name)
    || name.split(/[\\/]/).includes('..');
}

function tooLarge() {
  return guardError('The workbook is too large when uncompressed.');
}

function unreadable() {
  return guardError('The workbook could not be read.');
}

function guardError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.isUploadValidationError = true;
  return error;
}
