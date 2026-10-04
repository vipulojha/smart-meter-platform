import { URL } from 'node:url';
import helmet from 'helmet';

export function createSecurityHeadersMiddleware(env) {
  const clientOrigins = [...new Set((env.clientUrls ?? [env.clientUrl])
    .map((value) => new URL(value).origin))];
  const helmetMiddleware = helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'connect-src': ["'self'", ...clientOrigins],
        'img-src': ["'self'", 'data:'],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
      },
    },
    crossOriginResourcePolicy: false,
    hsts: env.isProduction
      ? {
          maxAge: 15552000,
          includeSubDomains: true,
        }
      : false,
    referrerPolicy: {
      policy: 'no-referrer',
    },
    frameguard: {
      action: 'deny',
    },
  });

  return (req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    return helmetMiddleware(req, res, next);
  };
}
