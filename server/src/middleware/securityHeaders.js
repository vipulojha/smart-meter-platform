import { URL } from 'node:url';
import helmet from 'helmet';

export function createSecurityHeadersMiddleware(env) {
  const clientOrigins = [...new Set((env.clientUrls ?? [env.clientUrl])
    .map((value) => new URL(value).origin))];
  // Packaged mode serves the app over plain HTTP on 127.0.0.1. Upgrading its own
  // sub-resources to HTTPS would break loading and HSTS has no meaning there, so
  // both are off; fonts are local, so font-src drops Helmet's default https:.
  const packaged = Boolean(env.packaged);
  const helmetMiddleware = helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'connect-src': ["'self'", ...clientOrigins],
        'img-src': ["'self'", 'data:'],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        ...(packaged
          ? {
              // data: covers the small font subsets Vite inlines into the CSS bundle.
              'font-src': ["'self'", 'data:'],
              'upgrade-insecure-requests': null,
            }
          : {}),
      },
    },
    crossOriginResourcePolicy: false,
    hsts: env.isProduction && !packaged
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
