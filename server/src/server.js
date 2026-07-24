import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import { validateEnv } from './config/env.js';
import { connectDatabase, startInMemoryDatabase } from './config/db.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createUploadRoutes } from './routes/uploadRoutes.js';
import { seedAdmin } from './scripts/seedAdmin.js';
import { ensureUploadDirectory } from './services/upload/uploadService.js';

dotenv.config();

const env = validateEnv();
const app = express();

app.use(cors({ origin: env.clientUrl }));
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', createAuthRoutes(env));
app.use('/api/upload', createUploadRoutes(env));

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: 'Internal server error.' });
});

ensureUploadDirectory();
if (env.useMemoryDb) {
  await startInMemoryDatabase();
} else {
  await connectDatabase(env.mongodbUri);
}
await seedAdmin();

app.listen(env.port, () => {
  console.log(`Server running on port ${env.port}`);
});
