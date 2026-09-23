const LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const sensitiveKeys = /password|secret|token|authorization|cookie|storagePath|filename|path/i;
const windowsPathPattern = /[A-Za-z]:\\[^\s"']+/g;
const unixPathPattern = /\/(?:Users|home|var|tmp|app|workspace|mnt|usr|node_modules)(?:\/[A-Za-z0-9._-]+)+/g;
const secretLikePattern = /\b[A-Za-z0-9._~+/=-]{32,}\b/g;

export function createLogger({ nodeEnv = null } = {}) {
  function write(level, message, metadata = {}) {
    const activeNodeEnv = nodeEnv || process.env.NODE_ENV || 'development';
    const isDevelopment = activeNodeEnv === 'development';
    const activeLevel = LEVELS[activeNodeEnv === 'test' ? 'error' : isDevelopment ? 'debug' : 'info'];

    if (LEVELS[level] > activeLevel) {
      return;
    }

    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message: sanitizeText(message),
      ...sanitizeMetadata(metadata, { includeStack: isDevelopment }),
    };

    const output = JSON.stringify(entry);
    if (level === 'error') {
      console.error(output);
      return;
    }
    if (level === 'warn') {
      console.warn(output);
      return;
    }
    console.log(output);
  }

  return {
    error(message, metadata) {
      write('error', message, metadata);
    },
    warn(message, metadata) {
      write('warn', message, metadata);
    },
    info(message, metadata) {
      write('info', message, metadata);
    },
    debug(message, metadata) {
      write('debug', message, metadata);
    },
  };
}

export const logger = createLogger();

export function sanitizeMetadata(metadata, { includeStack = false } = {}) {
  if (!metadata || typeof metadata !== 'object') {
    return {};
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [
        key,
        sensitiveKeys.test(key) ? '[REDACTED]' : sanitizeValue(value, { includeStack }),
      ]),
  );
}

function sanitizeValue(value, { includeStack }) {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeText(value.message),
      statusCode: value.statusCode || value.status || undefined,
      stack: includeStack ? sanitizeText(value.stack) : undefined,
    };
  }

  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, { includeStack }));
  }

  if (typeof value === 'object') {
    return sanitizeMetadata(value, { includeStack });
  }

  return sanitizeText(value);
}

function sanitizeText(value) {
  return String(value || '')
    .replace(windowsPathPattern, '[REDACTED_PATH]')
    .replace(unixPathPattern, '[REDACTED_PATH]')
    .replace(secretLikePattern, '[REDACTED_SECRET]')
    .slice(0, 1000);
}
