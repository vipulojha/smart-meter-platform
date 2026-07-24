const requiredKeys = ['PORT', 'CLIENT_URL', 'JWT_SECRET', 'JWT_EXPIRES_IN'];

export function validateEnv() {
  const useMemoryDb = process.env.USE_MEMORY_DB === 'true';
  const missing = requiredKeys.filter((key) => !process.env[key]);

  if (!useMemoryDb && !process.env.MONGODB_URI) {
    missing.push('MONGODB_URI');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    port: process.env.PORT,
    clientUrl: process.env.CLIENT_URL,
    mongodbUri: process.env.MONGODB_URI,
    jwtSecret: process.env.JWT_SECRET,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN,
    useMemoryDb,
  };
}
