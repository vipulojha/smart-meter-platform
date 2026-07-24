import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

export async function connectDatabase(mongodbUri) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  await mongoose.connect(mongodbUri);
  return mongoose.connection;
}

export async function startInMemoryDatabase() {
  const memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
  return {
    connection: mongoose.connection,
    memoryServer,
  };
}
