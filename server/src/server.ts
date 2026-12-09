import path from 'path';
import dotenv from 'dotenv';
import { createApp } from './app';
import { connect, seedDemoData, seedDemoUsers } from './db';
import { migrate } from './migrations';

// The settings live in one .env file in the project root. See .env.example there.
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

async function main(): Promise<void> {
  const secret = process.env.JWT_SECRET ?? 'dev-only-secret-change-me';
  if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be set in production.');
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env in the project root and fill it in.');
  }

  const db = connect(url);
  await migrate(db);
  await seedDemoUsers(db);
  await seedDemoData(db);

  const port = Number(process.env.PORT ?? 3000);
  // 0.0.0.0 so a phone on the same Wi-Fi can reach the server.
  createApp(db, secret).listen(port, '0.0.0.0', () => {
    console.log(`Server listening on port ${port}`);
  });
}

main().catch((e: Error) => {
  console.error(`Could not start the server: ${e.message}`);
  process.exit(1);
});
