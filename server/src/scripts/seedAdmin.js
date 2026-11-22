import User from '../models/User.js';
import mongoose from 'mongoose';
import { hashPassword } from '../services/auth/authService.js';

export async function seedAdmin(adminSeedConfig = { enabled: false }) {
  if (mongoose.connection.readyState !== 1) {
    throw new Error('Database connection is not ready.');
  }

  if (!adminSeedConfig.enabled) {
    return { created: false, skipped: true };
  }

  const userCount = await User.countDocuments();

  if (userCount > 0) {
    return { created: false };
  }

  const passwordHash = await hashPassword(adminSeedConfig.password);

  await User.create({
    name: adminSeedConfig.name,
    email: adminSeedConfig.email.toLowerCase(),
    passwordHash,
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  return { created: true };
}
