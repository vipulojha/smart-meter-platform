import fs from 'node:fs/promises';
import path from 'node:path';

const PRODUCT_DIRECTORY = 'SmartMeterPlatform';

/**
 * The persistent storage root, or null for the historical development layout.
 *
 * - DATA_DIR wins when set.
 * - PACKAGED_MODE uses %LOCALAPPDATA%\SmartMeterPlatform, which survives
 *   re-extracting or moving the application folder.
 * - Otherwise (development) there is no root and paths stay relative to the
 *   working directory exactly as before.
 *
 * Values are read at call time so tests and the launcher can set them per run.
 */
export function getStorageRoot(processEnv = process.env) {
  if (processEnv.DATA_DIR) return path.resolve(processEnv.DATA_DIR);
  if (processEnv.PACKAGED_MODE === 'true' && processEnv.LOCALAPPDATA) {
    return path.join(processEnv.LOCALAPPDATA, PRODUCT_DIRECTORY);
  }
  return null;
}

/** Directory layout for packaged mode, shared with the launcher. Null in development. */
export function getStorageLayout(processEnv = process.env) {
  const root = getStorageRoot(processEnv);
  if (!root) return null;
  return {
    root,
    database: path.join(root, 'database'),
    uploads: path.join(root, 'uploads'),
    derivedDatasets: path.join(root, 'uploads', 'generated-datasets'),
    reports: path.join(root, 'reports'),
    backups: path.join(root, 'backups'),
    logs: path.join(root, 'logs'),
    secrets: path.join(root, 'secrets'),
    config: path.join(root, 'config'),
    temp: path.join(root, 'temp'),
    run: path.join(root, 'run'),
    recovery: path.join(root, 'recovery'),
    // MongoDB Community Server, downloaded by the portable launcher on first start.
    runtime: path.join(root, 'runtime'),
  };
}

export function getUploadDirectory(processEnv = process.env) {
  return getStorageLayout(processEnv)?.uploads ?? path.resolve(process.cwd(), 'uploads');
}

export function getDerivedDatasetDirectory(processEnv = process.env) {
  if (processEnv.DERIVED_DATASET_DIR) return path.resolve(processEnv.DERIVED_DATASET_DIR);
  return getStorageLayout(processEnv)?.derivedDatasets ?? path.resolve(process.cwd(), 'uploads', 'generated-datasets');
}

export function getReportArtifactDirectory(processEnv = process.env) {
  if (processEnv.REPORT_ARTIFACT_DIR) return path.resolve(processEnv.REPORT_ARTIFACT_DIR);
  return getStorageLayout(processEnv)?.reports ?? path.resolve(process.cwd(), 'generated-reports');
}

/**
 * Finds a dataset's file on disk. Records keep the absolute path written at
 * upload time; when that location no longer exists (the data folder moved or
 * was restored elsewhere) the same file name is looked up in the currently
 * configured upload directories. Only the base name is reused, so a stored
 * path can never point the lookup outside those directories. Returns the
 * original path when nothing is found, so callers keep their "missing file"
 * handling.
 */
export async function resolveDatasetFilePath(storagePath, processEnv = process.env) {
  if (!storagePath) return storagePath;
  if (await isFile(storagePath)) return storagePath;

  const fileName = path.basename(storagePath);
  for (const directory of [getUploadDirectory(processEnv), getDerivedDatasetDirectory(processEnv)]) {
    const candidate = path.join(directory, fileName);
    if (await isFile(candidate)) return candidate;
  }
  return storagePath;
}

async function isFile(filePath) {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}
