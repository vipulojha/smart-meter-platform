import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Application-side contract for the portable Windows launcher (Phase 11C).
 * The launcher owns processes; this module owns what the server needs to run
 * in packaged mode: first-run secrets, the local MongoDB connection string and
 * the environment the server is started with.
 */

export const PACKAGED_APP_HOST = '127.0.0.1';
export const PACKAGED_APP_PORT = 5000;
export const PACKAGED_MONGO_PORT = 27917;
export const PACKAGED_DATABASE_NAME = 'smart_meter_platform';
export const PACKAGED_MONGO_APP_USER = 'smart_meter_app';
// Maintenance account (user setup, shutdown); the application itself never uses it.
export const PACKAGED_MONGO_ADMIN_USER = 'smart_meter_admin';
export const SECRETS_FILE_NAME = 'secrets.json';

const SECRETS_VERSION = 1;
const MIN_JWT_SECRET_LENGTH = 64;
const MIN_MONGO_PASSWORD_LENGTH = 32;

export function generateRuntimeSecrets() {
  return {
    version: SECRETS_VERSION,
    // 48 random bytes -> 64 base64url characters, well above the production minimum.
    jwtSecret: crypto.randomBytes(48).toString('base64url'),
    mongoAppPassword: crypto.randomBytes(32).toString('base64url'),
    mongoAdminPassword: crypto.randomBytes(32).toString('base64url'),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Reads secrets.json from the given (private) folder, creating it on first run. An existing but
 * unreadable file is an error rather than a reason to regenerate: new secrets
 * would sign every user out and lock the app out of its own database.
 * The file is created exclusively ('wx'), so two concurrent first runs cannot
 * overwrite each other. The launcher restricts its ACL to the current user.
 */
export async function loadOrCreateRuntimeSecrets(configDir) {
  const file = path.join(configDir, SECRETS_FILE_NAME);
  const existing = await readSecrets(file);
  if (existing) return { secrets: existing, created: false };

  await fs.mkdir(configDir, { recursive: true });
  const secrets = generateRuntimeSecrets();
  try {
    await fs.writeFile(file, `${JSON.stringify(secrets, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code === 'EEXIST') {
      return { secrets: await readSecrets(file), created: false };
    }
    throw error;
  }
  return { secrets, created: true };
}

async function readSecrets(file) {
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }

  let secrets;
  try {
    secrets = JSON.parse(raw);
  } catch {
    throw new Error(`${SECRETS_FILE_NAME} is unreadable. Restore it from a backup; it is not regenerated automatically.`);
  }
  if (
    typeof secrets?.jwtSecret !== 'string' || secrets.jwtSecret.length < MIN_JWT_SECRET_LENGTH
    || typeof secrets?.mongoAppPassword !== 'string' || secrets.mongoAppPassword.length < MIN_MONGO_PASSWORD_LENGTH
    || typeof secrets?.mongoAdminPassword !== 'string' || secrets.mongoAdminPassword.length < MIN_MONGO_PASSWORD_LENGTH
  ) {
    throw new Error(`${SECRETS_FILE_NAME} is incomplete. Restore it from a backup; it is not regenerated automatically.`);
  }
  return secrets;
}

/** Connection string for the bundled mongod, which only listens on 127.0.0.1. */
export function buildLocalMongoUri({ password, port = PACKAGED_MONGO_PORT, username = PACKAGED_MONGO_APP_USER, database = PACKAGED_DATABASE_NAME } = {}) {
  const credentials = password ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : '';
  const authSource = password ? '?authSource=admin' : '';
  return `mongodb://${credentials}${PACKAGED_APP_HOST}:${port}/${database}${authSource}`;
}

/**
 * The complete environment the launcher starts the server with. Secrets are
 * handed over in the process environment, never on a command line.
 */
export function buildPackagedServerEnv({ appPort = PACKAGED_APP_PORT, mongoPort = PACKAGED_MONGO_PORT, dataDir, secrets, clientDistDir }) {
  return {
    NODE_ENV: 'production',
    PACKAGED_MODE: 'true',
    HOST: PACKAGED_APP_HOST,
    PORT: String(appPort),
    CLIENT_URL: `http://${PACKAGED_APP_HOST}:${appPort}`,
    MONGODB_URI: buildLocalMongoUri({ password: secrets.mongoAppPassword, port: mongoPort }),
    JWT_SECRET: secrets.jwtSecret,
    JWT_EXPIRES_IN: '8h',
    DATA_DIR: dataDir,
    // Any temporary file the server writes stays inside the private data folder.
    TEMP: path.join(dataDir, 'temp'),
    TMP: path.join(dataDir, 'temp'),
    SMART_METER_PYTHON: 'off',
    MAIL_ENABLED: 'false',
    ...(clientDistDir ? { CLIENT_DIST_DIR: clientDistDir } : {}),
  };
}
