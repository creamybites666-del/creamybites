import mongoose from 'mongoose';

mongoose.set('strictQuery', true);

export async function connectDatabase(uri: string) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20,
  });
  // Make sure indexes declared on models exist (idempotent).
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes().catch(() => m.createIndexes())));
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
