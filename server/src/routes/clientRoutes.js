import path from 'node:path';
import express, { Router } from 'express';

// Server-owned paths that must never fall through to the React app.
const SERVER_PREFIXES = ['/api', '/health'];

/**
 * Serves the built React app from `clientDistDir` only (never the server tree),
 * and answers browser navigations to client routes such as /dashboard with
 * index.html so refreshes and deep links work. Unknown API paths and missing
 * asset files fall through to the JSON 404 handler.
 */
export function createClientRoutes(clientDistDir) {
  const router = Router();
  const indexFile = path.join(clientDistDir, 'index.html');

  router.use(express.static(clientDistDir, { index: false, dotfiles: 'ignore', redirect: false }));

  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (SERVER_PREFIXES.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))) return next();
    // A path with an extension is a file request; a missing file is a 404, not the app.
    if (path.extname(req.path)) return next();
    // Dot-paths (/.env, /.git/...) are never app routes.
    if (req.path.split('/').some((segment) => segment.startsWith('.'))) return next();
    if (!req.accepts('html')) return next();

    // index.html must not be cached so a new version is picked up after an upgrade.
    res.set('Cache-Control', 'no-cache');
    return res.sendFile(indexFile);
  });

  return router;
}
