import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

const DEFAULT_CONNECT_OPTIONS = {
  // Fail fast when the server is unreachable instead of hanging for the
  // driver default (30s). Keeps retries snappy and avoids hanging timers.
  serverSelectionTimeoutMS: 5000,
  // Give queries a bounded timeout so a hung socket can't pin memory/OS
  // resources forever.
  socketTimeoutMS: 45000,
  // Bound the connection pool; a small pool is plenty for this app and
  // prevents unbounded socket allocation under spiky load.
  maxPoolSize: 10,
  // Do NOT buffer commands in memory while the DB is/isn't connected.
  // With buffering enabled, mongoose queues unanswered operations
  // indefinitely during an outage (a real source of unbounded memory
  // growth). With it disabled, operations fail fast with an error instead.
  bufferCommands: false,
};

// Single in-flight connection attempt. Guards against duplicate
// `mongoose.connect` calls (and therefore duplicate driver connection
// pools) if connectDatabase is invoked concurrently from several callers.
let pendingConnection = null;

// Kept at module scope so disconnectDatabase() can stop the in-memory mongod
// during a graceful shutdown. Without this, the spawned mongod binary and
// its open handles would keep running after the process exits.
let memoryServer = null;

// Connection lifecycle listeners are attached ONCE at module import time.
// Attaching them inside connectDatabase()/retry loops instead would register
// a new listener on every attempt and leak memory over time.
mongoose.connection.on('error', (error) => {
  logger.error('MongoDB connection error', { error });
});

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected. The driver will attempt to reconnect automatically');
});

mongoose.connection.on('reconnected', () => {
  logger.info('MongoDB reconnected');
});

export function connectDatabase(mongodbUri, options = {}) {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose.connection);
  }

  if (pendingConnection) {
    return pendingConnection;
  }

  pendingConnection = mongoose
    .connect(mongodbUri, { ...DEFAULT_CONNECT_OPTIONS, ...options })
    .then(() => {
      pendingConnection = null;
      return mongoose.connection;
    })
    .catch((error) => {
      pendingConnection = null;
      throw error;
    });

  return pendingConnection;
}

/**
 * Connect to MongoDB with bounded retries and backoff so a temporary Mongo
 * outage doesn't hard-crash startup or spin forever.
 */
export async function connectDatabaseWithRetry({ mongodbUri, retries = 5, retryDelayMs = 2000 } = {}) {
  let lastError;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await connectDatabase(mongodbUri);
      return mongoose.connection;
    } catch (error) {
      lastError = error;

      if (attempt === retries) {
        break;
      }

      // Release any partially initialised connection/sockets before retrying
      // so stale resources are freed instead of accumulating between attempts.
      await resetConnectionState();

      logger.warn('MongoDB connection attempt failed; retrying', {
        attempt,
        retries,
        retryDelayMs,
        error,
      });
      await sleep(retryDelayMs);
    }
  }

  // Release whatever state the failed attempts left behind before surfacing
  // the error to the caller.
  await disconnectDatabase().catch(() => {});
  throw lastError;
}

export async function startInMemoryDatabase() {
  if (mongoose.connection.readyState === 1) {
    return { connection: mongoose.connection, memoryServer };
  }

  // mongodb-memory-server is a devDependency: load it only when memory mode is
  // explicitly selected, so a production install never needs to resolve it.
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  memoryServer = await MongoMemoryServer.create();
  // The in-memory mongod is alive but can miss the production fail-fast
  // 5s selection window when the full suite runs several mongods in
  // parallel; authenticate swallows those blips as 401s.
  await mongoose.connect(memoryServer.getUri(), {
    ...DEFAULT_CONNECT_OPTIONS,
    serverSelectionTimeoutMS: 20_000,
  });

  return { connection: mongoose.connection, memoryServer };
}

/**
 * Tear down the Mongoose connection and any in-memory mongod. Safe to call
 * when no connection exists (idempotent) — required for a leak-free shutdown.
 */
export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  if (memoryServer) {
    await memoryServer.stop().catch(() => {});
    memoryServer = null;
  }
}

async function resetConnectionState() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close().catch(() => {});
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
