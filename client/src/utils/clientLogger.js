const sensitivePattern = /\b[A-Za-z0-9._~+/=-]{32,}\b/g;
const pathPattern = /[A-Za-z]:\\[^\s"']+|\/(?:Users|home|var|tmp|app|workspace|mnt|usr|node_modules)(?:\/[A-Za-z0-9._-]+)+/g;

export function logClientError(message, metadata = {}) {
  const payload = {
    message: sanitize(message),
    ...sanitizeMetadata(metadata),
  };

  if (import.meta.env.DEV) {
    globalThis.console?.error('[client-error]', payload);
  }
}

function sanitizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') {
    return {};
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [
        key,
        /password|secret|token|authorization|cookie/i.test(key) ? '[REDACTED]' : sanitizeValue(value),
      ]),
  );
}

function sanitizeValue(value) {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitize(value.message),
    };
  }

  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeValue(item));
  }

  if (typeof value === 'object') {
    return sanitizeMetadata(value);
  }

  return sanitize(value);
}

function sanitize(value) {
  return String(value || '')
    .replace(pathPattern, '[REDACTED_PATH]')
    .replace(sensitivePattern, '[REDACTED_SECRET]')
    .slice(0, 500);
}
