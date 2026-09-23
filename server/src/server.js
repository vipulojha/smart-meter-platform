import dotenv from 'dotenv';
import { validateEnv } from './config/env.js';
import {
  connectDatabaseWithRetry,
  startInMemoryDatabase,
  disconnectDatabase,
} from './config/db.js';
import { createApp } from './app.js';
import { seedAdmin } from './scripts/seedAdmin.js';
import { ensureUploadDirectory } from './services/upload/uploadService.js';
import { createLogger } from './utils/logger.js';

dotenv.config();

let env;
try {
  env = validateEnv();
} catch (error) {
  createLogger().error('Invalid server environment', { error });
  process.exit(1);
}
const logger = createLogger({ nodeEnv: env.nodeEnv });
const app = createApp(env);

ensureUploadDirectory();

// Boot with graceful handling: a Mongo outage triggers bounded retries
// (connectDatabaseWithRetry) instead of an uncaught rejection, and any
// remaining failure is reported clearly before a clean, handle-free exit.
try {
  if (env.useMemoryDb) {
    await startInMemoryDatabase();
  } else {
    await connectDatabaseWithRetry({ mongodbUri: env.mongodbUri });
  }

  const seedResult = await seedAdmin(env.adminSeed);
  if (seedResult.created) {
    logger.info('Seeded configured administrator account');
  }
} catch (error) {
  logger.error('Failed to start server', { error });
  await disconnectDatabase().catch(() => {});
  process.exit(1);
}

const server = app.listen(env.port, () => {
  logger.info('Server started', { port: env.port });
});

let isShuttingDown = false;

/**
 * Stop the HTTP server (stops accepting new connections), close the database
 * connection (and any in-memory mongod), then exit. A bounded force-exit timer
 * guarantees the process always terminates even if keep-alive connections are
 * stuck, so no handles are left holding the process open.
 */
async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info('Graceful shutdown started', { signal });

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, 10_000);
  // Don't let the timer itself keep the process alive.
  forceExitTimer.unref();

  const finish = async () => {
    clearTimeout(forceExitTimer);
    try {
      await disconnectDatabase();
      logger.info('Database connection closed');
    } catch (error) {
      logger.error('Error while closing the database connection', { error });
    }
    process.exit(exitCode);
  };

  if (server && server.listening) {
    server.close(() => {
      finish();
    });
  } else {
    await finish();
  }
}

// Registered once at startup â€” required for a leak-free process lifecycle.
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// The process is in an undefined state; log and shut down cleanly instead of
// leaving the HTTP server sockets or DB connection open.
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { error });
  shutdown('uncaughtException', 1);
});

// Log, don't crash: a transient request failure shouldn't take the server down.
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { reason });
});
