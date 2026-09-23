import dotenv from 'dotenv';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { requestPasswordReset } from '../services/auth/authService.js';

dotenv.config();

const email = process.argv[2];

if (!email) {
  console.error('Usage: node src/scripts/generateResetLink.js <user-email>');
  process.exit(1);
}

try {
  await connectDatabase(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/smart_meter_platform');
  const result = await requestPasswordReset(email);

  if (!result._rawToken) {
    console.error(`No active account found for: ${email}`);
    await disconnectDatabase();
    process.exit(1);
  }

  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  const resetUrl = `${clientUrl}/reset-password?token=${result._rawToken}`;

  console.log(`\n========================================`);
  console.log(`PASSWORD RESET LINK FOR ${email}`);
  console.log(`========================================`);
  console.log(resetUrl);
  console.log(`========================================\n`);

  await disconnectDatabase();
  process.exit(0);
} catch (error) {
  console.error('Error generating reset link:', error.message);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
}
