import fs from 'node:fs';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const requiredKeys = ['PORT', 'CLIENT_URL', 'JWT_SECRET', 'JWT_EXPIRES_IN'];
const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;
const MIN_ADMIN_SEED_PASSWORD_LENGTH = 12;
const LOOPBACK_HOST = '127.0.0.1';
const LOOPBACK_DATABASE_HOSTS = new Set(['127.0.0.1', 'localhost']);
// Resolved from this file, not the working directory, so the launcher can start the server from anywhere.
const DEFAULT_CLIENT_DIST_DIR = fileURLToPath(new URL('../../../client/dist', import.meta.url));
const defaultRateLimits = {
  authWindowMs: 15 * 60 * 1000,
  authMax: 5,
  uploadWindowMs: 60 * 60 * 1000,
  uploadMax: 10,
  reportWindowMs: 15 * 60 * 1000,
  reportMax: 20,
  // History browsing is a cheap owner-scoped read, so it gets its own, larger allowance.
  reportHistoryWindowMs: 15 * 60 * 1000,
  reportHistoryMax: 300,
  grantWindowMs: 15 * 60 * 1000,
  grantMax: 20,
  recommendationWindowMs: 15 * 60 * 1000,
  recommendationMax: 20,
  analyticsWindowMs: 15 * 60 * 1000,
  // Each dashboard can query up to 50 saved visuals; allow normal edits and revisits.
  analyticsMax: 600,
};
const unsafeJwtSecretValues = new Set([
  'change-me',
  'changeme',
  'replace-me',
  'replace-with-a-strong-secret',
  'secret',
  'jwt-secret',
  'development-secret',
  'default-secret',
]);

export function validateEnv() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const useMemoryDb = process.env.USE_MEMORY_DB === 'true';
  const adminSeedEnabled = process.env.ADMIN_SEED_ENABLED === 'true';
  const mailEnabled = process.env.MAIL_ENABLED === 'true';
  const packaged = process.env.PACKAGED_MODE === 'true';
  const missing = requiredKeys.filter((key) => !process.env[key]);

  if (!useMemoryDb && !process.env.MONGODB_URI) {
    missing.push('MONGODB_URI');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  validateUrl('CLIENT_URL', process.env.CLIENT_URL);
  const extraClientUrls = getExtraClientUrls();
  for (const extraUrl of extraClientUrls) {
    validateUrl('EXTRA_CLIENT_URLS', extraUrl);
  }
  validatePort(process.env.PORT);

  if (isProduction) {
    validateProductionEnvironment({ useMemoryDb });
  }

  const clientDistDir = path.resolve(process.env.CLIENT_DIST_DIR || DEFAULT_CLIENT_DIST_DIR);
  if (packaged) {
    validatePackagedEnvironment({ isProduction, adminSeedEnabled, clientDistDir });
  }
  const host = resolveHost(packaged);

  const adminSeed = validateAdminSeed({ isProduction, enabled: adminSeedEnabled });
  const rateLimits = getRateLimitConfig();
  const mail = validateMailConfig({ enabled: mailEnabled, clientUrl: process.env.CLIENT_URL });

  return {
    nodeEnv,
    isProduction,
    port: process.env.PORT,
    host,
    packaged,
    // Packaged installs are single-supervisor: the administrator creates accounts.
    registrationEnabled: !packaged,
    serveClient: packaged || process.env.SERVE_CLIENT === 'true',
    clientDistDir,
    clientUrl: process.env.CLIENT_URL,
    clientUrls: [process.env.CLIENT_URL, ...extraClientUrls],
    mongodbUri: process.env.MONGODB_URI,
    jwtSecret: process.env.JWT_SECRET,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN,
    useMemoryDb,
    adminSeed,
    rateLimits,
    mail,
  };
}

/**
 * Packaged (portable Windows) mode runs one local instance for one supervisor:
 * production validation, loopback-only networking, no credentials in env, and a
 * built frontend to serve.
 */
function validatePackagedEnvironment({ isProduction, adminSeedEnabled, clientDistDir }) {
  if (!isProduction) {
    throw new Error('PACKAGED_MODE requires NODE_ENV=production.');
  }

  if (process.env.HOST && process.env.HOST !== LOOPBACK_HOST) {
    throw new Error(`PACKAGED_MODE only listens on ${LOOPBACK_HOST}; remove HOST or set it to ${LOOPBACK_HOST}.`);
  }

  const databaseHost = new URL(process.env.MONGODB_URI).hostname;
  if (!LOOPBACK_DATABASE_HOSTS.has(databaseHost)) {
    throw new Error('PACKAGED_MODE requires MONGODB_URI to point at the local database on 127.0.0.1.');
  }

  if (adminSeedEnabled) {
    throw new Error('ADMIN_SEED_ENABLED is not allowed in PACKAGED_MODE; create the administrator with the first-run bootstrap.');
  }

  if (!process.env.DATA_DIR && !process.env.LOCALAPPDATA) {
    throw new Error('PACKAGED_MODE needs DATA_DIR or LOCALAPPDATA to locate persistent data.');
  }

  if (!fs.existsSync(path.join(clientDistDir, 'index.html'))) {
    throw new Error('PACKAGED_MODE needs the built frontend (index.html missing from CLIENT_DIST_DIR).');
  }
}

/**
 * Process-wide settings packaged mode always enforces, whatever the launcher
 * passed: no native-chart Python, so no interpreter found on the supervisor's
 * PATH is ever executed.
 */
export function applyPackagedRuntimeDefaults(env, target = process.env) {
  if (!env.packaged) return;
  target.SMART_METER_PYTHON = 'off';
}

function resolveHost(packaged) {
  if (packaged) return LOOPBACK_HOST;
  // Development keeps the historical all-interfaces default unless HOST is set.
  return process.env.HOST || undefined;
}

function validateMailConfig({ enabled, clientUrl }) {
  if (!enabled) return { enabled: false };

  const missing = ['GMAIL_USER', 'GMAIL_APP_PASSWORD'].filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required Gmail environment variables: ${missing.join(', ')}`);
  }

  validateEmail('GMAIL_USER', process.env.GMAIL_USER);
  const from = process.env.MAIL_FROM || process.env.GMAIL_USER;
  validateEmail('MAIL_FROM', from);

  return {
    enabled: true,
    user: process.env.GMAIL_USER,
    appPassword: process.env.GMAIL_APP_PASSWORD,
    from,
    clientUrl,
  };
}

function validateProductionEnvironment({ useMemoryDb }) {
  const jwtSecret = process.env.JWT_SECRET;

  if (useMemoryDb) {
    throw new Error('USE_MEMORY_DB cannot be enabled in production.');
  }

  if (!process.env.MONGODB_URI) {
    throw new Error('Missing required environment variables: MONGODB_URI');
  }

  validateUrl('MONGODB_URI', process.env.MONGODB_URI, ['mongodb:', 'mongodb+srv:']);

  if (isUnsafeJwtSecret(jwtSecret)) {
    throw new Error('JWT_SECRET must be a strong non-placeholder value in production.');
  }

  if (jwtSecret.length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters in production.`);
  }
}

function validateAdminSeed({ isProduction, enabled }) {
  if (!enabled) {
    return {
      enabled: false,
    };
  }

  const missing = ['ADMIN_SEED_EMAIL', 'ADMIN_SEED_PASSWORD'].filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required admin seed environment variables: ${missing.join(', ')}`);
  }

  validateEmail('ADMIN_SEED_EMAIL', process.env.ADMIN_SEED_EMAIL);

  if (process.env.ADMIN_SEED_PASSWORD.length < MIN_ADMIN_SEED_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_SEED_PASSWORD must be at least ${MIN_ADMIN_SEED_PASSWORD_LENGTH} characters.`);
  }

  if (isProduction && isUnsafeAdminPassword(process.env.ADMIN_SEED_PASSWORD)) {
    throw new Error('ADMIN_SEED_PASSWORD must be a strong non-placeholder value in production.');
  }

  return {
    enabled: true,
    name: process.env.ADMIN_SEED_NAME || 'Administrator',
    email: process.env.ADMIN_SEED_EMAIL,
    password: process.env.ADMIN_SEED_PASSWORD,
  };
}

function validatePort(port) {
  const numericPort = Number(port);
  if (!Number.isInteger(numericPort) || numericPort <= 0 || numericPort > 65535) {
    throw new Error('PORT must be a valid TCP port.');
  }
}

function validateUrl(key, value, protocols = ['http:', 'https:']) {
  try {
    const url = new URL(value);
    if (!protocols.includes(url.protocol)) {
      throw new Error();
    }
  } catch {
    throw new Error(`${key} must be a valid URL.`);
  }
}

// Optional comma-separated list of additional browser origins allowed by CORS
// (e.g. the deployed frontend origin when it differs from CLIENT_URL).
function getExtraClientUrls() {
  const raw = (process.env.EXTRA_CLIENT_URLS || '').trim();
  if (!raw) return [];
  return raw.split(',').map((value) => value.trim()).filter(Boolean);
}

function validateEmail(key, value) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new Error(`${key} must be a valid email address.`);
  }
}

function getRateLimitConfig() {
  return {
    auth: {
      windowMs: getOptionalPositiveInteger('AUTH_RATE_LIMIT_WINDOW_MS', defaultRateLimits.authWindowMs),
      max: getOptionalPositiveInteger('AUTH_RATE_LIMIT_MAX', defaultRateLimits.authMax),
    },
    upload: {
      windowMs: getOptionalPositiveInteger('UPLOAD_RATE_LIMIT_WINDOW_MS', defaultRateLimits.uploadWindowMs),
      max: getOptionalPositiveInteger('UPLOAD_RATE_LIMIT_MAX', defaultRateLimits.uploadMax),
    },
    report: {
      windowMs: getOptionalPositiveInteger('REPORT_RATE_LIMIT_WINDOW_MS', defaultRateLimits.reportWindowMs),
      max: getOptionalPositiveInteger('REPORT_RATE_LIMIT_MAX', defaultRateLimits.reportMax),
    },
    reportHistory: {
      windowMs: getOptionalPositiveInteger('REPORT_HISTORY_RATE_LIMIT_WINDOW_MS', defaultRateLimits.reportHistoryWindowMs),
      max: getOptionalPositiveInteger('REPORT_HISTORY_RATE_LIMIT_MAX', defaultRateLimits.reportHistoryMax),
    },
    grant: {
      windowMs: getOptionalPositiveInteger('GRANT_RATE_LIMIT_WINDOW_MS', defaultRateLimits.grantWindowMs),
      max: getOptionalPositiveInteger('GRANT_RATE_LIMIT_MAX', defaultRateLimits.grantMax),
    },
    recommendation: {
      windowMs: getOptionalPositiveInteger('RECOMMENDATION_RATE_LIMIT_WINDOW_MS', defaultRateLimits.recommendationWindowMs),
      max: getOptionalPositiveInteger('RECOMMENDATION_RATE_LIMIT_MAX', defaultRateLimits.recommendationMax),
    },
    analytics: {
      windowMs: getOptionalPositiveInteger('ANALYTICS_RATE_LIMIT_WINDOW_MS', defaultRateLimits.analyticsWindowMs),
      max: getOptionalPositiveInteger('ANALYTICS_RATE_LIMIT_MAX', defaultRateLimits.analyticsMax),
    },
  };
}

function getOptionalPositiveInteger(key, fallback) {
  if (!process.env[key]) {
    return fallback;
  }

  const value = Number(process.env[key]);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${key} must be a positive integer.`);
  }

  return value;
}

function isUnsafeJwtSecret(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return unsafeJwtSecretValues.has(normalized) || normalized.includes('replace') || normalized.includes('change-me');
}

function isUnsafeAdminPassword(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return normalized.includes('password') || normalized.includes('admin') || normalized.includes('replace') || normalized.includes('change-me');
}
