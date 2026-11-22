import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

const standardLimiterOptions = {
  standardHeaders: 'draft-8',
  legacyHeaders: false,
};

export function createAuthRateLimiter(rateLimits) {
  return createLimiter(rateLimits.auth, 'Too many login attempts. Please try again later.', keyByIpAndEmail);
}

export function createRegistrationRateLimiter(rateLimits) {
  return createLimiter(rateLimits.auth, 'Too many account creation attempts. Please try again later.',
    (req) => ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown'));
}

export function createUploadRateLimiter(rateLimits) {
  return createLimiter(rateLimits.upload, 'Too many upload attempts. Please try again later.', keyByUserOrIp);
}

export function createReportRateLimiter(rateLimits) {
  return createLimiter(rateLimits.report, 'Too many report requests. Please try again later.', keyByUserOrIp);
}

// Fallback for app configs built before the history limit existed (tests, older env files).
const DEFAULT_REPORT_HISTORY_LIMIT = { windowMs: 15 * 60 * 1000, max: 300 };

export function createReportHistoryRateLimiter(rateLimits) {
  return createLimiter(
    rateLimits.reportHistory || DEFAULT_REPORT_HISTORY_LIMIT,
    'Too many report history requests. Please try again later.',
    keyByUserOrIp,
  );
}

// Each grant attempt reveals whether an email belongs to an active account, so
// attempts are throttled per user to keep that lookup from being used to enumerate accounts.
const DEFAULT_GRANT_LIMIT = { windowMs: 15 * 60 * 1000, max: 20 };

export function createGrantRateLimiter(rateLimits) {
  return createLimiter(rateLimits.grant || DEFAULT_GRANT_LIMIT, 'Too many sharing requests. Please try again later.', keyByUserOrIp);
}

export function createRecommendationRateLimiter(rateLimits) {
  return createLimiter(rateLimits.recommendation, 'Too many recommendation requests. Please try again later.', keyByUserOrIp);
}

export function createAnalyticsRateLimiter(rateLimits) {
  return createLimiter(rateLimits.analytics || rateLimits.recommendation, 'Too many analytics requests. Please try again later.', keyByUserOrIp);
}

function createLimiter(config, message, keyGenerator) {
  return rateLimit({
    ...standardLimiterOptions,
    windowMs: config.windowMs,
    limit: config.max,
    keyGenerator,
    handler: (_req, res) => {
      const error = {
        code: 'RATE_LIMITED',
        message,
      };

      return res.status(429).json({
        success: false,
        error,
        message,
      });
    },
  });
}

function keyByUserOrIp(req) {
  return req.user?.id || ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown');
}

function keyByIpAndEmail(req) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return `${ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown')}:${email}`;
}
