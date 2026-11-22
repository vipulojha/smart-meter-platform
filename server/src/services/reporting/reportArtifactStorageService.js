import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getReportArtifactDirectory as getConfiguredReportArtifactDirectory } from '../../config/storagePaths.js';

/**
 * Private storage for generated report artifacts.
 *
 * Artifacts live outside every publicly served directory (the app serves no
 * static files at all) and are only reachable through the authenticated,
 * owner-checked history download route. Filenames are entirely
 * server-generated; user-controlled titles never touch the filesystem path.
 */

const FORMAT_CONTENT_TYPES = Object.freeze({
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
});

const FORMAT_EXTENSIONS = Object.freeze({
  pdf: '.pdf',
  csv: '.csv',
  xlsx: '.xlsx',
});

export function getReportArtifactDirectory() {
  // REPORT_ARTIFACT_DIR exists so tests can isolate artifact files; otherwise the
  // storage root (packaged) or the server working directory (development) is used.
  return getConfiguredReportArtifactDirectory();
}

export function getReportArtifactContentType(format) {
  return FORMAT_CONTENT_TYPES[format] || 'application/octet-stream';
}

export function createReportArtifactFilename(format) {
  const extension = FORMAT_EXTENSIONS[format] || '.bin';
  return `report-${Date.now()}-${crypto.randomUUID()}${extension}`;
}

function assertSafeFilename(filename) {
  if (
    !filename ||
    typeof filename !== 'string' ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('..') ||
    filename.includes('\0')
  ) {
    throw new Error('Invalid artifact filename.');
  }
  return filename;
}

/**
 * Write an artifact atomically: the bytes land in a temp file first and are
 * renamed into place, so history rows can never point at a half-written file.
 * Any failure removes both the temp and the final file.
 */
export async function saveReportArtifact(format, buffer) {
  const directory = getReportArtifactDirectory();
  await fs.mkdir(directory, { recursive: true });

  const filename = createReportArtifactFilename(format);
  const finalPath = path.join(directory, filename);
  const tempPath = `${finalPath}.tmp`;

  try {
    await fs.writeFile(tempPath, buffer);
    await fs.rename(tempPath, finalPath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    await fs.rm(finalPath, { force: true }).catch(() => {});
    throw error;
  }

  return {
    filename,
    contentType: getReportArtifactContentType(format),
    size: buffer.length,
  };
}

export async function readReportArtifact(filename) {
  assertSafeFilename(filename);
  const filePath = path.join(getReportArtifactDirectory(), assertSafeFilename(filename));
  return fs.readFile(filePath);
}

export async function removeReportArtifact(filename) {
  if (!filename) return;
  assertSafeFilename(filename);
  await fs.rm(path.join(getReportArtifactDirectory(), filename), { force: true });
}
