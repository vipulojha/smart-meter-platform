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
