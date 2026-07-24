import bcrypt from 'bcrypt';
import User from '../models/User.js';
import mongoose from 'mongoose';

export async function seedAdmin() {
  if (mongoose.connection.readyState !== 1) {
    throw new Error('Database connection is not ready.');
  }

  const userCount = await User.countDocuments();

  if (userCount > 0) {
    return { created: false };
  }

  const passwordHash = await bcrypt.hash('Admin@123', 10);

  await User.create({
    name: 'Administrator',
    email: 'admin@smartmeter.local',
    passwordHash,
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  return { created: true };
}
